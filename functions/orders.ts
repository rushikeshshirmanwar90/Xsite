import apiClient from '@/utils/axiosConfig';
import { failure, type StockResult } from '@/functions/vendorStock';
import * as ImageManipulator from 'expo-image-manipulator';

// Material orders (Xsite-Vendor-Plan.md steps 17-25), for builders and shops.
// Money is whole paise, except amountPaid sent when receiving, which is rupees
// like the rest of Add Stock.

export type OrderStatus =
  | 'requested'
  | 'placed'
  | 'accepted'
  | 'packed'
  | 'dispatched'
  | 'delivered'
  | 'partially_received'
  | 'received'
  | 'rejected'
  | 'cancelled';

export type VendorAction = 'accept' | 'reject' | 'pack' | 'dispatch' | 'deliver' | 'cancel' | 'dispatch_rest' | 'close_shortfall';

export interface OrderItem {
  productId?: string;
  masterSku: string | null;
  name: string;
  brand: string | null;
  size: string | null;
  unit: string;
  specs: Record<string, string>;
  qty: number;
  qtyDelivered: number;
  priceAtOrder: number;
  gstRate: number;
}

interface OrderBase {
  _id: string;
  orderNo: string;
  status: OrderStatus;
  projectId: string;
  projectName: string | null;
  vendorId: string;
  items: OrderItem[];
  totals: { subtotal: number; gst: number; delivery: number; grand: number };
  requiredBy: string | null;
  note: string | null;
  deliveryAddress: {
    line: string;
    city: string;
    state: string;
    pincode: string | null;
    contactName: string | null;
    contactPhone: string | null;
    /** [longitude, latitude] */
    location: [number, number] | null;
  } | null;
  dispatchInfo: { driverName?: string; driverPhone?: string; vehicleNo?: string; at?: string } | null;
  deliveryProof: { images?: { url: string }[]; receivedBy?: string; at?: string } | null;
  closedReason: string | null;
  timeline: { status: OrderStatus; at: string; byType: string; note: string | null }[];
  payment: { status: 'unpaid' | 'partial' | 'paid'; amountPaid: number };
  /** paise owed for what arrived (from the server; 0 before receipt) */
  billed?: number;
  due?: number;
  createdAt: string | null;
}

export interface BuilderOrder extends OrderBase {
  vendor: { shopName: string; phone: string | null; city: string | null; upiId: string | null } | null;
  placedByName: string | null;
  canReview: boolean;
}

export interface VendorOrder extends OrderBase {
  builder: { name: string; phone: string | null };
  allowedActions: VendorAction[];
}

export interface OrderPage<T> {
  orders: T[];
  total: number;
  page: number;
  hasMore: boolean;
}

// ─── Labels ─────────────────────────────────────────────────────────────────

export const STATUS_LABEL: Record<OrderStatus, string> = {
  requested: 'Waiting for approval',
  placed: 'Sent to shop',
  accepted: 'Accepted',
  packed: 'Packed',
  dispatched: 'On the way',
  delivered: 'Delivered',
  partially_received: 'Part received',
  received: 'Received',
  rejected: 'Rejected',
  cancelled: 'Cancelled',
};

/** For the shop: an order it hasn't answered is "New" */
export const VENDOR_STATUS_LABEL: Record<OrderStatus, string> = { ...STATUS_LABEL, placed: 'New' };

export type Tone = 'info' | 'warn' | 'good' | 'bad' | 'muted';
export const STATUS_TONE: Record<OrderStatus, Tone> = {
  requested: 'warn',
  placed: 'info',
  accepted: 'info',
  packed: 'info',
  dispatched: 'warn',
  delivered: 'warn',
  partially_received: 'warn',
  received: 'good',
  rejected: 'bad',
  cancelled: 'muted',
};

export const ACTION_LABEL: Record<VendorAction, string> = {
  accept: 'Accept',
  reject: 'Reject',
  pack: 'Mark packed',
  dispatch: 'Dispatch',
  deliver: 'Mark delivered',
  cancel: 'Cancel order',
  dispatch_rest: 'Send the rest',
  close_shortfall: 'Close as short',
};

export const formatOrderDate = (iso: string | null | undefined, withTime = false) =>
  iso
    ? new Date(iso).toLocaleString('en-IN', {
        day: 'numeric',
        month: 'short',
        ...(withTime ? { hour: 'numeric', minute: '2-digit' } : { year: 'numeric' }),
      })
    : '';

export const itemsSummary = (items: OrderItem[]) =>
  items.length === 1 ? `${items[0].qty} ${items[0].unit} ${items[0].name}` : `${items.length} items`;

/** Line total with GST, in paise */
export const lineTotal = (i: Pick<OrderItem, 'qty' | 'priceAtOrder' | 'gstRate'>) =>
  Math.round(i.qty * i.priceAtOrder * (1 + i.gstRate / 100));

/** Opens Google Maps (or Apple Maps) at the site */
export const mapsUrl = (o: Pick<OrderBase, 'deliveryAddress'>) => {
  const a = o.deliveryAddress;
  if (!a) return null;
  if (a.location) return `https://www.google.com/maps/search/?api=1&query=${a.location[1]},${a.location[0]}`;
  const text = [a.line, a.city, a.state, a.pincode].filter(Boolean).join(', ');
  return text ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(text)}` : null;
};

/** upi://pay link to pay the shop from any UPI app */
export const upiUrl = (upiId: string, shopName: string, amountPaise: number, orderNo: string) =>
  `upi://pay?pa=${encodeURIComponent(upiId)}&pn=${encodeURIComponent(shopName)}&am=${(amountPaise / 100).toFixed(2)}&cu=INR&tn=${encodeURIComponent(orderNo)}`;

// ─── Builder ────────────────────────────────────────────────────────────────

export type PlaceOrderResult =
  | { success: true; data: { order: BuilderOrder; requested: boolean }; message?: string }
  | { success: false; error: string; field?: string; status?: number; code?: string };

export const placeOrder = async (input: {
  projectId: string;
  vendorId: string;
  items: { productId: string; qty: number }[];
  requiredBy?: string;
  note?: string;
  sectionId?: string;
  miniSectionId?: string;
}): Promise<PlaceOrderResult> => {
  try {
    const res = await apiClient.post<any>('/api/orders', input);
    return { success: true, data: res.data.data, message: res.data.message };
  } catch (error: any) {
    return { ...failure(error, "Couldn't place the order."), code: error?.response?.data?.code };
  }
};

export const listOrders = async (params: {
  clientId?: string;
  projectId?: string;
  status?: string;
  page?: number;
}): Promise<StockResult<OrderPage<BuilderOrder>>> => {
  try {
    const res = await apiClient.get<any>('/api/orders', { params });
    return { success: true, data: res.data.data };
  } catch (error) {
    return failure(error, "Couldn't load orders.");
  }
};

export const getOrder = async (id: string): Promise<StockResult<BuilderOrder>> => {
  try {
    const res = await apiClient.get<any>(`/api/orders/${id}`);
    return { success: true, data: res.data.data };
  } catch (error) {
    return failure(error, "Couldn't load the order.");
  }
};

export const cancelOrder = async (id: string, reason: string): Promise<StockResult<BuilderOrder>> => {
  try {
    const res = await apiClient.post<any>(`/api/orders/${id}/cancel`, { reason });
    return { success: true, data: res.data.data, message: res.data.message };
  } catch (error) {
    return failure(error, "Couldn't cancel the order.");
  }
};

export const decideRequest = async (id: string, approve: boolean, reason?: string): Promise<StockResult<BuilderOrder>> => {
  try {
    const res = await apiClient.post<any>(`/api/orders/${id}/approve`, { approve, ...(reason ? { reason } : {}) });
    return { success: true, data: res.data.data, message: res.data.message };
  } catch (error) {
    return failure(error, approve ? "Couldn't approve the order." : "Couldn't decline the order.");
  }
};

export interface ReceiveInput {
  items: { productId: string; qtyReceived: number }[];
  paymentStatus?: 'full' | 'partial' | 'unpaid';
  /** rupees */
  amountPaid?: number;
  commitmentDate?: string;
  billImages?: { url: string; publicId?: string }[];
  materialImages?: { url: string; publicId?: string; uploadedAt?: string; location?: { latitude?: number; longitude?: number; address?: string; timestamp?: string } }[];
  receivedBy?: string;
}

export const receiveOrder = async (
  id: string,
  input: ReceiveInput
): Promise<StockResult<{ order: BuilderOrder; failed: unknown[] }>> => {
  try {
    const res = await apiClient.post<any>(`/api/orders/${id}/receive`, input, { timeout: 60000 });
    return { success: true, data: res.data.data, message: res.data.message };
  } catch (error) {
    return failure(error, "Couldn't save what arrived.");
  }
};

export const rateShop = async (input: {
  orderId: string;
  rating: number;
  onTime: boolean;
  qualityOk: boolean;
  comment?: string;
}): Promise<StockResult<unknown>> => {
  try {
    const res = await apiClient.post<any>('/api/vendor/reviews', input);
    return { success: true, data: res.data.data, message: res.data.message };
  } catch (error) {
    return failure(error, "Couldn't save the rating.");
  }
};

export const reportShop = async (input: { vendorId: string; reason: string; orderId?: string }): Promise<StockResult<{ held: boolean }>> => {
  try {
    const res = await apiClient.post<any>('/api/vendor/report', input);
    return { success: true, data: res.data.data, message: res.data.message };
  } catch (error) {
    return failure(error, "Couldn't send the report.");
  }
};

// ─── Vendor ─────────────────────────────────────────────────────────────────

export type VendorOrderGroup = 'new' | 'active' | 'done';

export const listVendorOrders = async (
  status: VendorOrderGroup,
  page = 1
): Promise<StockResult<OrderPage<VendorOrder> & { counts: Record<VendorOrderGroup, number> }>> => {
  try {
    const res = await apiClient.get<any>('/api/vendor/orders', { params: { status, page } });
    return { success: true, data: res.data.data };
  } catch (error) {
    return failure(error, "Couldn't load orders.");
  }
};

export const getVendorOrder = async (id: string): Promise<StockResult<VendorOrder>> => {
  try {
    const res = await apiClient.get<any>(`/api/vendor/orders/${id}`);
    return { success: true, data: res.data.data };
  } catch (error) {
    return failure(error, "Couldn't load the order.");
  }
};

export const vendorOrderAction = async (
  id: string,
  action: VendorAction,
  extra: Record<string, unknown> = {}
): Promise<StockResult<VendorOrder>> => {
  try {
    const res = await apiClient.post<any>(`/api/vendor/orders/${id}/action`, { action, ...extra });
    return { success: true, data: res.data.data, message: res.data.message };
  } catch (error) {
    return failure(error, "Couldn't update the order.");
  }
};

/** Delivery photo: shrunk, then uploaded; send the result with "deliver" */
export const uploadDeliveryPhoto = async (id: string, uri: string): Promise<StockResult<{ url: string; publicId: string | null }>> => {
  try {
    const processed = await ImageManipulator.manipulateAsync(uri, [{ resize: { width: 1200 } }], {
      compress: 0.7,
      format: ImageManipulator.SaveFormat.JPEG,
    });
    const form = new FormData();
    form.append('file', { uri: processed.uri, name: `delivery-${Date.now()}.jpg`, type: 'image/jpeg' } as any);
    const res = await apiClient.post<any>(`/api/vendor/orders/${id}/photo`, form, {
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: 60000,
    });
    return { success: true, data: res.data.data };
  } catch (error) {
    return failure(error, "Couldn't upload the photo.");
  }
};
