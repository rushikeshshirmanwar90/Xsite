import apiClient from '@/utils/axiosConfig';
import type { SheetResult } from '@/components/payments/RecordPaymentSheet';
import { reportLedgerResult } from '@/functions/partnership';
import { materialPaymentBody, type SheetInput } from '@/utils/recordPayment';
import { answerWarnings, isNoAnswer, PAYMENT_UNKNOWN_MESSAGE, serverMessage } from '@/utils/serverMessage';
import type { MaterialPurchasesAnswer } from '@/utils/materialPurchases';
import type { OtherCostRow, OverviewAnswer, PageOf, PayeeAccount, PayeeRow, PaymentRow, PromiseRow } from '@/utils/payments';

// Payments screens. API: GET /api/material/purchases (payments plan, Step 6).

export interface MaterialRef {
    name: string;
    unit: string;
    specs?: Record<string, unknown>;
}

/**
 * One material's vendors on one site, with quantity and amounts (paise). Staff
 * who may not see amounts get names and quantities only. Throws when the request
 * fails, so the screen can show its error and a retry button.
 */
export const fetchMaterialPurchases = async (
    clientId: string,
    projectId: string,
    material: MaterialRef
): Promise<MaterialPurchasesAnswer> => {
    const res = await apiClient.get('/api/material/purchases', {
        params: {
            clientId,
            projectId,
            name: material.name,
            unit: material.unit,
            specs: JSON.stringify(material.specs ?? {}),
        },
    });
    const data = (res.data as { data?: MaterialPurchasesAnswer })?.data;
    if (!data || !Array.isArray(data.vendors)) throw new Error('Unexpected answer from the server');
    return data;
};

// ─── The Payments screen (payments plan, Step 13) ───────────────────────────
// API: GET /api/payments/overview, /api/payments, /api/payments/[id], /api/payments/other-costs,
// /api/payees and POST /api/payments/[id]/reverse. Amounts are whole paise.
// Every function throws when the request fails, so the screen can show the server's words and a retry.

const unwrap = <T>(res: { data?: unknown }): T => {
    const data = (res.data as { data?: T } | undefined)?.data;
    if (!data) throw new Error('Unexpected answer from the server');
    return data;
};

export const fetchPaymentsOverview = async (clientId: string, projectId?: string | null): Promise<OverviewAnswer> =>
    unwrap<OverviewAnswer>(await apiClient.get('/api/payments/overview', { params: { clientId, ...(projectId ? { projectId } : {}) } }));

export const fetchPaymentsPage = async (params: Record<string, string | number>): Promise<PageOf<PaymentRow> & { sum: number }> =>
    unwrap(await apiClient.get('/api/payments', { params }));

export const fetchPayeesPage = async (params: Record<string, string | number>): Promise<PageOf<PayeeRow>> =>
    unwrap(await apiClient.get('/api/payees', { params }));

export const fetchOtherCostsPage = async (params: Record<string, string | number>): Promise<PageOf<OtherCostRow> & { sum: number }> =>
    unwrap(await apiClient.get('/api/payments/other-costs', { params }));

export const fetchPayment = async (id: string): Promise<PaymentRow> => unwrap<PaymentRow>(await apiClient.get(`/api/payments/${id}`));

/** Owner or admin only. The reason is required; the same requestId sent again reverses once. */
export const reversePayment = async (id: string, body: { clientId: string; reason: string; requestId: string }): Promise<void> => {
    await apiClient.post(`/api/payments/${id}/reverse`, body);
};

/** Dates given for payments that are still open, on every site the caller may see */
export const fetchPromises = async (clientId: string): Promise<PromiseRow[]> =>
    unwrap<PromiseRow[]>(await apiClient.get('/api/payment-commitment', { params: { clientId } }));

/** Moves a promised date. The payment itself is recorded in the vendor's or contractor's account */
export const changePromiseDate = async (commitmentId: string, date: string): Promise<void> => {
    await apiClient.patch('/api/payment-commitment', { commitmentId, action: 'recommit', newCommitmentDate: date });
};

/** Every contract of the company, with its figures */
export const fetchContracts = async (clientId: string): Promise<any[]> =>
    unwrap<any[]>(await apiClient.get('/api/contractor', { params: { clientId } }));

/** Every page of a list (a report needs all of it), up to `maxPages` */
export const loadAllPages = async <T>(fetchPage: (page: number) => Promise<PageOf<T>>, maxPages = 25): Promise<T[]> => {
    const items: T[] = [];
    for (let page = 1; page <= maxPages; page++) {
        const result = await fetchPage(page);
        items.push(...result.items);
        if (!result.hasMore) break;
    }
    return items;
};

/** One vendor's account: balance, dues by site, materials, bills and payments (pages start at 1) */
export const fetchPayeeAccount = async (id: string, params: { billPage?: number; paymentPage?: number; limit?: number } = {}): Promise<PayeeAccount> =>
    unwrap<PayeeAccount>(await apiClient.get(`/api/payees/${id}`, { params }));

/** Owner or admin: join this vendor into another; its bills and payments move over */
export const mergePayee = async (id: string, mergeInto: string): Promise<void> => {
    await apiClient.patch(`/api/payees/${id}`, { mergeInto });
};

/** Owner or admin: fix the name, phone or UPI id */
export const editPayee = async (id: string, body: { name?: string; phone?: string; upiId?: string }): Promise<void> => {
    await apiClient.patch(`/api/payees/${id}`, body);
};

/**
 * Pays a vendor's stock batches of one site through the material payment route (it also keeps the
 * old paid amounts that older apps read). Answers the way the Record payment sheet wants it.
 */
export const payBatches = async (clientId: string, projectId: string, batchIds: string[], input: SheetInput): Promise<SheetResult> => {
    try {
        const res = await apiClient.post('/api/material/payment', materialPaymentBody(clientId, projectId, batchIds, input, !!input.paidBy));
        const data = res.data as { success?: boolean; message?: string; data?: { partnershipLedger?: unknown } };
        if (data?.success) {
            reportLedgerResult(data.data?.partnershipLedger as never);
            return { ok: true, message: data.message || 'Payment recorded.', warnings: answerWarnings(data) };
        }
        return { ok: false, message: serverMessage({ data }, 'Failed to record payment.'), status: 400 };
    } catch (e) {
        if (isNoAnswer(e)) return { ok: false, message: PAYMENT_UNKNOWN_MESSAGE };
        return { ok: false, message: serverMessage(e, 'Failed to record payment.'), status: (e as { response?: { status?: number } })?.response?.status ?? 500 };
    }
};
