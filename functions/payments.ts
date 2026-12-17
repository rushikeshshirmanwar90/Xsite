import apiClient from '@/utils/axiosConfig';
import type { MaterialPurchasesAnswer } from '@/utils/materialPurchases';
import type { OtherCostRow, OverviewAnswer, PageOf, PayeeRow, PaymentRow } from '@/utils/payments';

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
