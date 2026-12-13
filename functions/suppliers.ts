import apiClient from '@/utils/axiosConfig';
import { failure, type StockResult } from '@/functions/vendorStock';

// Saved suppliers (builder side) and customers (vendor side), Xsite-Vendor-Plan.md step 14.
// Money is whole paise, as everywhere in the vendor API.

export type Result<T> = StockResult<T>;

export interface Supplier {
  linkId: string;
  vendorId: string;
  shopName: string;
  ownerName: string;
  phone: string;
  city: string | null;
  categories: string[];
  ratingAvg: number;
  ratingCount: number;
  minOrderValue: number;
  deliveryCharge: number;
  /** false when the shop is suspended or has stopped taking orders from you */
  available: boolean;
  isFavourite: boolean;
  blocked: boolean;
  orderCount: number;
  totalValue: number;
  lastOrderAt: string | null;
}

export interface SupplierInvite {
  _id: string;
  name: string;
  phone: string | null;
  email: string | null;
  createdAt: string;
}

export interface InviteOutcome {
  kind: 'invited' | 'already_invited' | 'linked';
  inviteId: string | null;
  shopName?: string;
  emailSent: boolean;
  /** Ready-made text to send on WhatsApp or SMS */
  shareText: string;
}

export interface Customer {
  linkId: string;
  clientId: string;
  name: string;
  phone: string | null;
  city: string | null;
  blocked: boolean;
  invitedYou: boolean;
  orderCount: number;
  totalValue: number;
  firstOrderAt: string | null;
  lastOrderAt: string | null;
  creditLimit: number;
  creditDays: number;
  /** null until order payments exist (plan steps 19 and 29) */
  outstanding: number | null;
}

// ─── Builder ────────────────────────────────────────────────────────────────

export const listSuppliers = async (
  clientId: string
): Promise<Result<{ suppliers: Supplier[]; invites: SupplierInvite[] }>> => {
  try {
    const res = await apiClient.get<any>('/api/suppliers', { params: { clientId } });
    return { success: true, data: res.data.data };
  } catch (error) {
    return failure(error, "Couldn't load your suppliers.");
  }
};

export const setSupplierPreference = async (
  clientId: string,
  vendorId: string,
  change: { isFavourite?: boolean; blocked?: boolean }
): Promise<Result<{ vendorId: string; isFavourite: boolean; blocked: boolean }>> => {
  try {
    const res = await apiClient.patch<any>(`/api/suppliers/${vendorId}`, { clientId, ...change });
    return { success: true, data: res.data.data, message: res.data.message };
  } catch (error) {
    return failure(error, "Couldn't save.");
  }
};

export const inviteSupplier = async (
  clientId: string,
  input: { name: string; phone?: string; email?: string }
): Promise<Result<InviteOutcome>> => {
  try {
    const res = await apiClient.post<any>('/api/suppliers/invite', { clientId, ...input });
    return { success: true, data: res.data.data, message: res.data.message };
  } catch (error) {
    return failure(error, "Couldn't invite the supplier.");
  }
};

export const cancelSupplierInvite = async (clientId: string, inviteId: string): Promise<Result<{ _id: string }>> => {
  try {
    const res = await apiClient.delete<any>(`/api/suppliers/invite/${inviteId}`, { params: { clientId } });
    return { success: true, data: res.data.data, message: res.data.message };
  } catch (error) {
    return failure(error, "Couldn't cancel the invite.");
  }
};

// ─── Vendor ─────────────────────────────────────────────────────────────────

export const listCustomers = async (q?: string): Promise<Result<{ customers: Customer[] }>> => {
  try {
    const res = await apiClient.get<any>('/api/vendor/links', { params: q ? { q } : {} });
    return { success: true, data: res.data.data };
  } catch (error) {
    return failure(error, "Couldn't load your customers.");
  }
};

export const updateCustomerTerms = async (
  linkId: string,
  change: { creditLimit?: number; creditDays?: number; blocked?: boolean }
): Promise<Result<{ linkId: string; creditLimit: number; creditDays: number; blocked: boolean }>> => {
  try {
    const res = await apiClient.patch<any>(`/api/vendor/links/${linkId}`, change);
    return { success: true, data: res.data.data, message: res.data.message };
  } catch (error) {
    return failure(error, "Couldn't save.");
  }
};
