// A project's watchman: name, phone, monthly salary and the salary paid so far.
import { getClientId } from '@/functions/clientId';
import { currentActor, PaidBy, reportLedgerResult } from '@/functions/partnership';
import { invalidateProjectPartnership } from '@/hooks/useProjectPartnership';
import { logOtherCostAdded } from '@/utils/activityLogger';
import apiClient from '@/utils/axiosConfig';

export interface SalaryPayment {
  _id: string;
  /** "2026-12" */
  salaryMonth: string;
  amount: number;
  addedAt: string;
  addedByName?: string;
}

export interface Watchman {
  _id: string;
  name: string;
  phone?: string;
  monthlySalary: number;
  active: boolean;
  payments: SalaryPayment[];
}

export type WatchmanFields = { name: string; phone: string; monthlySalary: number };

export const fetchWatchmen = async (projectId: string): Promise<Watchman[]> =>
  (await apiClient.get('/api/watchman', { params: { projectId } })).data.data;

export const addWatchman = (projectId: string, fields: WatchmanFields) =>
  apiClient.post('/api/watchman', { projectId, ...fields });

export const updateWatchman = (watchmanId: string, changes: Partial<WatchmanFields> & { active?: boolean }) =>
  apiClient.patch('/api/watchman', { watchmanId, ...changes });

export const paidFor = (watchman: Watchman, month: string) =>
  watchman.payments.reduce((sum, p) => (p.salaryMonth === month ? sum + p.amount : sum), 0);

/** Saved as an other cost of the project, so Spent, reports and partners' shares count it. */
export const paySalary = async (input: {
  projectId: string;
  projectName: string;
  watchman: Watchman;
  month: string;
  monthLabel: string;
  amount: number;
  paidBy?: PaidBy | null;
}) => {
  const { projectId, projectName, watchman, amount, paidBy } = input;
  const [clientId, actor] = await Promise.all([getClientId(), currentActor()]);
  const name = `Watchman salary - ${watchman.name}`;
  const res = await apiClient.post('/api/otherCost', {
    entityType: 'project',
    entityId: projectId,
    clientId,
    addedBy: actor?.userId,
    user: actor && { userId: actor.userId, fullName: actor.fullName },
    otherCostEntries: [{ name, description: input.monthLabel, amount, watchmanId: watchman._id, salaryMonth: input.month }],
    ...(paidBy ? { paidBy } : {}),
  });
  reportLedgerResult(res.data?.data?.partnershipLedger);
  if (paidBy) invalidateProjectPartnership(projectId);
  // The payment is saved; a failed activity line must not look like a failed payment
  logOtherCostAdded(projectId, projectName, [{ name, category: 'Watchman salary', unitCost: amount, totalCost: amount, description: input.monthLabel }])
    .catch((error) => console.warn('Could not log the salary payment:', error));
};
