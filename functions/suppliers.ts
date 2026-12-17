import apiClient from '@/utils/axiosConfig';
import { failure, type StockResult } from '@/functions/vendorStock';

// Saved suppliers (builder side) and customers (vendor side), Xsite-Vendor-Plan.md step 14.
// Money is whole paise, as everywhere in the vendor API.
//
// Connecting: a builder orders only from shops it is connected to. The owner or
// an admin finds a shop (searchShops) and sends a request (connectToShop); the
// shop accepts or declines it in its Customers tab (respondToRequest).

export type Result<T> = StockResult<T>;

/** none → requested → connected (or declined). Only "connected" can be ordered from. */
export type Connection = 'none' | 'requested' | 'connected' | 'declined';

export interface ShopAddress {
  line: string;
  city: string;
  state: string;
  pincode: string;
}

/** One line: "Shop 4, Vazirabad, Nanded 431601" */
export const formatAddress = (a?: Partial<ShopAddress> | null) =>
  [a?.line, [a?.city, a?.pincode].filter(Boolean).join(' ')].filter((x) => !!x && String(x).trim()).join(', ');

/** A live shop found by name or address (GET /api/suppliers/search) */
export interface FoundShop {
  vendorId: string;
  shopName: string;
  ownerName: string | null;
  /** Only once connected */
  phone: string | null;
  address: ShopAddress;
  categories: string[];
  ratingAvg: number;
  ratingCount: number;
  gstRegistered: boolean;
  isNew: boolean;
  deliveryRadiusKm: number;
  minOrderValue: number;
  deliveryCharge: number;
  isFavourite: boolean;
  connection: Connection;
  requestedAt: string | null;
  respondedAt: string | null;
}

/** A builder waiting for the shop to accept (vendor side) */
export interface CustomerRequest {
  linkId: string;
  clientId: string;
  name: string;
  phone: string | null;
  city: string | null;
  requestedByName: string | null;
  note: string | null;
  requestedAt: string | null;
}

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
  /** Orders need "connected": the shop accepted your request */
  connection: Connection;
  requestedAt: string | null;
  orderCount: number;
  totalValue: number;
  lastOrderAt: string | null;
  /** paise: billed for what arrived, paid so far, and still owed */
  billed: number;
  paid: number;
  due: number;
}

export interface SupplierTotals {
  /** paise owed across all shops */
  due: number;
  shopsOwed: number;
}

export type PaymentMethod = 'cash' | 'upi' | 'bank' | 'cheque' | 'other';

export const PAYMENT_METHODS: { key: PaymentMethod; label: string; icon: 'cash-outline' | 'phone-portrait-outline' | 'business-outline' | 'document-text-outline' | 'ellipsis-horizontal-circle-outline' }[] = [
  { key: 'cash', label: 'Cash', icon: 'cash-outline' },
  { key: 'upi', label: 'UPI', icon: 'phone-portrait-outline' },
  { key: 'bank', label: 'Bank transfer', icon: 'business-outline' },
  { key: 'cheque', label: 'Cheque', icon: 'document-text-outline' },
  { key: 'other', label: 'Other', icon: 'ellipsis-horizontal-circle-outline' },
];

export interface SupplierAccount {
  shop: {
    vendorId: string;
    shopName: string;
    ownerName: string | null;
    phone: string | null;
    city: string | null;
    categories: string[];
    ratingAvg: number;
    ratingCount: number;
    upiId: string | null;
    available: boolean;
    isFavourite: boolean;
    blocked: boolean;
    address?: ShopAddress;
    gstRegistered?: boolean;
    connection: Connection;
    requestedAt: string | null;
    requestedByName: string | null;
    respondedAt: string | null;
  };
  /** paise */
  balance: { billed: number; paid: number; due: number; unpaidOrders: number };
  orders: {
    _id: string;
    orderNo: string;
    status: import('./orders').OrderStatus;
    projectId: string;
    projectName: string | null;
    createdAt: string | null;
    grand: number;
    billed: number;
    paid: number;
    due: number;
    paymentStatus: 'unpaid' | 'partial' | 'paid';
  }[];
  payments: {
    orderId: string;
    orderNo: string;
    amount: number;
    method: PaymentMethod | null;
    note: string | null;
    atReceipt: boolean;
    at: string;
    byName: string | null;
  }[];
}

export interface PaymentOutcome {
  /** paise */
  total: number;
  applied: { orderId: string; orderNo: string; amount: number }[];
  warnings: string[];
}

export interface SupplierInvite {
  _id: string;
  name: string;
  phone: string | null;
  email: string | null;
  createdAt: string;
}

export interface InviteOutcome {
  /** linked: the shop was already on Xsite and was sent a request; connected: already connected */
  kind: 'invited' | 'already_invited' | 'linked' | 'connected';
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
  connectedAt?: string | null;
  orderCount: number;
  totalValue: number;
  firstOrderAt: string | null;
  lastOrderAt: string | null;
  creditLimit: number;
  creditDays: number;
  /** paise this builder still owes for what arrived */
  outstanding: number | null;
}

// ─── Builder ────────────────────────────────────────────────────────────────

export const listSuppliers = async (
  clientId: string
): Promise<Result<{ suppliers: Supplier[]; invites: SupplierInvite[]; totals?: SupplierTotals }>> => {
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

/** One shop's account: contact, what's owed, its orders and payments */
export const getSupplierAccount = async (clientId: string, vendorId: string): Promise<Result<SupplierAccount>> => {
  try {
    const res = await apiClient.get<any>(`/api/suppliers/${vendorId}`, { params: { clientId } });
    return { success: true, data: res.data.data };
  } catch (error) {
    return failure(error, "Couldn't load this shop.");
  }
};

/** Records money paid to a shop (rupees). Without orderId it settles the oldest unpaid orders first. */
export const recordSupplierPayment = async (
  clientId: string,
  vendorId: string,
  input: { amount: number; method: string; note?: string; orderId?: string; requestId?: string }
): Promise<Result<PaymentOutcome>> => {
  try {
    const res = await apiClient.post<any>(`/api/suppliers/${vendorId}/payments`, { clientId, ...input });
    return { success: true, data: res.data.data, message: res.data.message };
  } catch (error) {
    return failure(error, "Couldn't record the payment.");
  }
};

/** Live shops by name, owner, address, city or pin code (2+ letters) */
export const searchShops = async (clientId: string, q: string): Promise<Result<{ shops: FoundShop[] }>> => {
  try {
    const res = await apiClient.get<any>('/api/suppliers/search', { params: { clientId, q } });
    return { success: true, data: res.data.data, message: res.data.message };
  } catch (error) {
    return failure(error, "Couldn't search shops.");
  }
};

/** Ask a shop to connect; orders open once it accepts. Owner and admins only. */
export const connectToShop = async (
  clientId: string,
  vendorId: string,
  note?: string
): Promise<Result<{ vendorId: string; connection: Connection; already: boolean }>> => {
  try {
    const res = await apiClient.post<any>(`/api/suppliers/${vendorId}/connect`, { clientId, ...(note ? { note } : {}) });
    return { success: true, data: res.data.data, message: res.data.message };
  } catch (error) {
    return failure(error, "Couldn't send the request.");
  }
};

/** Take back a request the shop hasn't answered */
export const cancelConnectRequest = async (clientId: string, vendorId: string): Promise<Result<{ vendorId: string }>> => {
  try {
    const res = await apiClient.delete<any>(`/api/suppliers/${vendorId}/connect`, { params: { clientId } });
    return { success: true, data: res.data.data, message: res.data.message };
  } catch (error) {
    return failure(error, "Couldn't take back the request.");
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

export const listCustomers = async (q?: string): Promise<Result<{ customers: Customer[]; requests?: CustomerRequest[] }>> => {
  try {
    const res = await apiClient.get<any>('/api/vendor/links', { params: q ? { q } : {} });
    return { success: true, data: res.data.data };
  } catch (error) {
    return failure(error, "Couldn't load your customers.");
  }
};

/** One builder's account with the shop: GET /api/vendor/customers/[clientId] */
export interface CustomerAccount {
  customer: {
    /** null for a builder who only has orders (no saved link) */
    linkId: string | null;
    clientId: string;
    name: string;
    phone: string | null;
    city: string | null;
    blocked: boolean;
    invitedYou: boolean;
    connectedAt: string | null;
    requestNote: string | null;
    creditLimit: number;
    creditDays: number;
  };
  stats: {
    /** not counting rejected or cancelled orders */
    orderCount: number;
    totalValue: number;
    openOrders: number;
    completedOrders: number;
    firstOrderAt: string | null;
    lastOrderAt: string | null;
  };
  balance: { billed: number; paid: number; due: number; unpaidOrders: number };
  orders: CustomerOrder[];
  payments: { orderId: string; orderNo: string; amount: number; method: PaymentMethod | null; note: string | null; at: string; byName: string | null }[];
}

export interface CustomerOrder {
  _id: string;
  orderNo: string;
  status: import('@/functions/orders').OrderStatus;
  projectName: string | null;
  deliveryCity: string | null;
  items: { name: string; unit: string; qty: number; qtyDelivered: number }[];
  /** paise */
  grand: number;
  billed: number;
  paid: number;
  due: number;
  paymentStatus: 'unpaid' | 'partial' | 'paid';
  closedReason: string | null;
  dates: {
    orderedAt: string | null;
    requiredBy: string | null;
    acceptedAt: string | null;
    packedAt: string | null;
    dispatchedAt: string | null;
    deliveredAt: string | null;
    /** the builder confirmed receipt */
    receivedAt: string | null;
    /** rejected or cancelled */
    closedAt: string | null;
  };
}

export const getCustomerAccount = async (clientId: string): Promise<Result<CustomerAccount>> => {
  try {
    const res = await apiClient.get<any>(`/api/vendor/customers/${clientId}`);
    return { success: true, data: res.data.data };
  } catch (error) {
    return failure(error, "Couldn't load this customer.");
  }
};

/** The shop accepts (the builder can then order) or declines a builder's request */
export const respondToRequest = async (linkId: string, accept: boolean): Promise<Result<{ linkId: string; connection: Connection }>> => {
  try {
    const res = await apiClient.post<any>(`/api/vendor/links/${linkId}/respond`, { accept });
    return { success: true, data: res.data.data, message: res.data.message };
  } catch (error) {
    return failure(error, "Couldn't answer the request.");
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
