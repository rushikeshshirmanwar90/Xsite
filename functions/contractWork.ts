import type { WorkBillCost } from '@/utils/workBillCosts';
import type { WorkDetail, WorkList } from '@/utils/workCostView';
import apiClient from '@/utils/axiosConfig';
import type { WorkChoice, WorkInput } from '@/utils/usageWork';

// Contract works and work bills (payments plan, Steps 16 to 18). Amounts are whole paise.
// Every function throws when the request fails; the screens show the server's words.

export interface ContractSummary {
    contract: number;
    approved: number;
    discount: number;
    held: number;
    paid: number;
    dueNow: number;
    /** money given that no bill has used yet */
    advance: number;
    /** all payments marked as an advance (missing from an older server) */
    advanceGiven?: number;
    /** what is left to give on the contract (missing from an older server) */
    balance?: number;
    toBeBilled: number;
    waitingApproval: number;
    /** paise of material used in these sections with no work chosen (owner only) */
    materialNoWork?: number;
    /** paise of material recorded for the contract's work type as a whole (owner only) */
    materialContract?: number;
    works: Array<{
        id: string; name: string; unit: string; rate: number; qty: number; amount: number;
        billedQty: number; billedAmount: number; percent: number; isActive: boolean; closedQty: number;
        /** paise of material used for this work (owner only; 0 for the contractor) */
        materialCost?: number;
    }>;
}

export interface WorkBillItem {
    name: string; unit?: string; qty?: number; rate?: number; amount: number; workItemId?: string; sentQty?: number; sentAmount?: number;
}
export interface WorkBill {
    _id: string;
    status: 'submitted' | 'rejected' | 'open' | 'paid' | 'void';
    items: WorkBillItem[];
    total: number;
    sentTotal?: number;
    held: number;
    paid: number;
    discount: number;
    billDate: string;
    note?: string;
    photos?: string[];
    rejectReason?: string;
}

const unwrap = <T>(res: { data?: unknown }): T => {
    const data = (res.data as { data?: T } | undefined)?.data;
    if (!data) throw new Error('Unexpected answer from the server');
    return data;
};

export const fetchWorkBills = async (contractId: string): Promise<{ bills: WorkBill[]; summary: ContractSummary }> =>
    unwrap(await apiClient.get(`/api/contractor/${contractId}/bills`));

/** Approved work bills of a project as cost lines; none for a caller who may not see the amounts */
export const fetchWorkBillCosts = async (projectId: string): Promise<WorkBillCost[]> =>
    unwrap<{ costs: WorkBillCost[] }>(await apiClient.get('/api/contractor/costs', { params: { projectId } })).costs;

/** The project's contractor works with their cost (owner, admin, partner on the site) */
export const fetchWorkCosts = async (projectId: string): Promise<WorkList> =>
    unwrap(await apiClient.get('/api/analytics/work-costs', { params: { projectId } }));

/** One work: its material, each contractor's bills and attendance */
export const fetchWorkDetail = async (projectId: string, work: string): Promise<WorkDetail> =>
    unwrap(await apiClient.get('/api/analytics/work-costs', { params: { projectId, work } }));

export const sendWorkBill = async (contractId: string, body: Record<string, unknown>): Promise<WorkBill> =>
    unwrap(await apiClient.post(`/api/contractor/${contractId}/bills`, body));

export const approveWorkBill = async (
    contractId: string,
    billId: string,
    body: { corrections?: Array<{ workItemId: string; qty?: number; amount?: number }>; confirmOverPlan?: boolean; overPlanReason?: string; requestId: string }
): Promise<{ bill: WorkBill; advanceUsed: number }> =>
    unwrap(await apiClient.patch(`/api/contractor/${contractId}/bills/${billId}`, { action: 'approve', ...body }));

export const rejectWorkBill = async (contractId: string, billId: string, reason: string, requestId: string): Promise<void> => {
    await apiClient.patch(`/api/contractor/${contractId}/bills/${billId}`, { action: 'reject', reason, requestId });
};

export const settleContract = async (
    contractId: string,
    body: { action: 'release' } | { action: 'complete'; closeReason?: string }
): Promise<{ released?: number; advanceUsed?: number; due?: number }> => unwrap(await apiClient.post(`/api/contractor/${contractId}/settle`, body));

/** Owner, admin, partner on the site, or staff allowed to manage contractors: add works, change a rate or a quantity */
export const changeWorks = async (
    contractId: string,
    body: { add?: Array<Record<string, unknown>>; change?: Array<{ workItemId: string; rate?: number; qty?: number; amount?: number }>; reason?: string }
): Promise<void> => {
    await apiClient.patch(`/api/contractor/${contractId}/work-items`, body);
};

// ─── Material usage: "What work is this for?" (Step 19) ─────────────────────


/** The works a usage can be for in these sections: names only (the server never sends a rate or an amount here) */
export const fetchWorkChoices = async (projectId: string, sectionIds: string[]): Promise<WorkChoice[]> => {
    const res = await apiClient.get('/api/contractor/works', { params: { projectId, sectionId: sectionIds.filter(Boolean).join(',') } });
    return ((res.data as { data?: WorkChoice[] }).data ?? []) as WorkChoice[];
};

/** Add, change or clear (null) the work of a usage afterwards; the quantity and the cost never change */
export const setUsageWork = async (usageId: string, projectId: string, work: WorkInput | null): Promise<void> => {
    await apiClient.patch(`/api/material-usage/${usageId}/work`, { projectId, work });
};
