import apiClient from '@/utils/axiosConfig';
import { call } from '@/functions/vendorStock';

// Builder ↔ shop links (Xsite-Vendor-Plan.md step 14): the builder's "My
// suppliers" and the shop's Customers tab. Money is whole paise.

export interface SupplierRow {
  _id: string;
  vendorId: string;
  shopName: string;
  phone: string | null;
  city: string | null;
  state: string | null;
  categories: string[];
  /** false while the shop is suspended or not live */
  takingOrders: boolean;
  deliveryRadiusKm: number | null;
  minOrderValue: number;
  deliveryCharge: number;
  isFavourite: boolean;
  blocked: boolean;
  source: 'order' | 'invite';
  orderCount: number;
  totalValue: number;
  lastOrderAt: string | null;
}

export interface SupplierInvite {
  _id: string;
  name: string;
  phone: string | null;
  email: string | null;
  sentBy: { sms: boolean; email: boolean };
  sendCount: number;
  lastSentAt: string | null;
}

export interface SupplierList {
  suppliers: SupplierRow[];
  invites: SupplierInvite[];
  /** Company owner: may favourite, block and invite */
  canManage: boolean;
  smsEnabled: boolean;
}

export interface CustomerRow {
  _id: string;
  clientId: string;
  name: string;
  city: string | null;
  phone: string | null;
  /** "invite": they invited the shop and haven't ordered yet */
  source: 'order' | 'invite';
  orderCount: number;
  totalValue: number;
  outstanding: number;
  creditLimit: number;
  creditDays: number;
  blocked: boolean;
  firstOrderAt: string | null;
  lastOrderAt: string | null;
  since: string | null;
}

export type InviteResult =
  | { result: 'linked' | 'registered'; shopName: string }
  | { result: 'sent' | 'saved'; inviteId: string; sentBy: { sms: boolean; email: boolean }; shareMessage: string };

// ── Builder ─────────────────────────────────────────────────────────────────

export const listSuppliers = (clientId: string) =>
  call<SupplierList>(() => apiClient.get(`/api/vendor/links?clientId=${encodeURIComponent(clientId)}`), "Couldn't load your suppliers.");

export const updateSupplier = (linkId: string, changes: { isFavourite?: boolean; blocked?: boolean }) =>
  call<SupplierRow>(() => apiClient.patch(`/api/vendor/links/${linkId}`, changes), "Couldn't save.");

export const inviteSupplier = (body: { clientId: string; name: string; phone?: string; email?: string }) =>
  call<InviteResult>(() => apiClient.post('/api/vendor/invites', body), "Couldn't send the invite.");

// ── Shop ────────────────────────────────────────────────────────────────────

export const listCustomers = () =>
  call<{ customers: CustomerRow[] }>(() => apiClient.get('/api/vendor/links'), "Couldn't load your customers.");

export const updateCustomer = (linkId: string, changes: { creditLimit?: number; creditDays?: number; blocked?: boolean }) =>
  call<CustomerRow>(() => apiClient.patch(`/api/vendor/links/${linkId}`, changes), "Couldn't save.");
