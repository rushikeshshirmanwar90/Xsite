import apiClient from '@/utils/axiosConfig';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as ImageManipulator from 'expo-image-manipulator';

// API calls for a vendor's products and stock (Xsite-Vendor-Plan.md steps 9-12).
// The server keeps money in paise (₹1 = 100); screens show and take rupees, so
// convert with toPaise / fromPaise at the edges.

export const PRODUCT_UNITS = [
  'kg', 'bags', 'pieces', 'brass', 'cubic feet', 'cubic meter',
  'liters', 'boxes', 'sqft', 'meter', 'sheets', 'tons',
] as const;
export type ProductUnit = (typeof PRODUCT_UNITS)[number];

export const GST_RATES = [0, 5, 12, 18, 28, 40] as const;

export type StockStatus = 'available' | 'low' | 'out';

export interface Product {
  _id: string;
  masterSku: string | null;
  name: string;
  category: string;
  subcategory: string | null;
  brand: string | null;
  grade: string | null;
  size: string | null;
  hsn: string | null;
  unit: ProductUnit;
  specs: Record<string, string>;
  price: { amount: number | null; gstRate: number; inclGst: boolean; asOf: string | null };
  /** What the shop paid per unit (paise), from its last stock-in. Only the shop sees it. */
  purchasePrice?: { amount: number | null; asOf: string | null };
  qtyOnHand: number;
  qtyReserved: number;
  /** What builders can still order: on hand minus reserved */
  qtyFree: number;
  reorderLevel: number;
  status: StockStatus;
  images: { url: string; publicId: string | null }[];
  searchTokens: string[];
  isActive: boolean;
  updatedAt: string | null;
}

export type CategoryCounts = Record<string, Record<StockStatus, number>>;

export interface ProductPage {
  products: Product[];
  page: number;
  limit: number;
  total: number;
  hasMore: boolean;
  counts: CategoryCounts;
}

export interface Movement {
  _id: string;
  type: 'inward' | 'adjust' | 'reserve' | 'release' | 'dispatch' | 'return';
  qty: number;
  balanceAfter: number;
  reservedAfter: number;
  refOrderId: string | null;
  /** inward: what the shop paid per unit for this lot (paise) */
  unitCost?: number | null;
  note: string | null;
  at: string;
}

export interface MasterItem {
  masterSku: string;
  name: string;
  category: string;
  subcategory?: string;
  brand?: string;
  grade?: string;
  size?: string;
  unit: ProductUnit;
  gstRate: number;
  hsn?: string;
  reorderLevel: number;
  searchTokens: string[];
  core: boolean;
  inList: boolean;
  productId: string | null;
}

export interface ImportSummary {
  added: number;
  updated: number;
  stockChanged: number;
  errors: { row: number; message: string }[];
  errorCount: number;
}

/** Fields the add and edit forms send. Price is in paise here. */
export interface ProductInput {
  masterSku?: string;
  name?: string;
  category?: string;
  subcategory?: string;
  brand?: string;
  grade?: string;
  size?: string;
  unit?: ProductUnit;
  price?: { amount?: number | null; gstRate?: number; inclGst?: boolean };
  /** paise per unit, what the shop pays; null removes it */
  purchasePrice?: number | null;
  reorderLevel?: number;
  searchTokens?: string[];
  qtyOnHand?: number;
  images?: string[];
}

export type StockResult<T> =
  | { success: true; data: T; message?: string }
  | { success: false; error: string; field?: string; status?: number };

export const failure = (error: any, fallback: string): { success: false; error: string; field?: string; status?: number } => ({
  success: false,
  error: error?.response?.data?.message || (error?.response ? fallback : 'No connection. Check your internet and try again.'),
  field: error?.response?.data?.field,
  status: error?.response?.status,
});

// ─── Money and quantities ───────────────────────────────────────────────────

/** "380.50" → 38050. null for empty; NaN for text that isn't a price. */
/** One of a unit, for "per bag", "per brass": bags → bag, boxes → box */
const ONE_UNIT: Record<string, string> = {
  bags: 'bag',
  pieces: 'piece',
  boxes: 'box',
  sheets: 'sheet',
  tons: 'ton',
  liters: 'liter',
  'cubic feet': 'cubic foot',
};
export const oneUnit = (unit: string): string => ONE_UNIT[unit] ?? unit;

export const toPaise = (rupees: string): number | null => {
  const clean = rupees.replace(/[₹,\s]/g, '');
  if (!clean) return null;
  const n = Number(clean);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : NaN;
};

/** 38050 → "380.50"; 38000 → "380" (for inputs) */
export const fromPaise = (paise: number | null | undefined): string => {
  if (paise === null || paise === undefined) return '';
  const rupees = paise / 100;
  return Number.isInteger(rupees) ? String(rupees) : rupees.toFixed(2);
};

/** 38050 → "₹380.50" (for display) */
export const formatPrice = (paise: number | null | undefined): string => {
  if (paise === null || paise === undefined) return 'No price';
  return `₹${(paise / 100).toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
};

/** 1234.5 → "1,234.5" */
export const formatQty = (qty: number): string =>
  qty.toLocaleString('en-IN', { maximumFractionDigits: 3 });

/** Numbers typed by the vendor: "12.5" → 12.5; NaN for anything else */
export const parseQtyInput = (text: string): number => {
  const clean = text.replace(/,/g, '').trim();
  return clean === '' ? NaN : Number(clean);
};

/** Size, brand and grade on one line, e.g. "50 kg · UltraTech · OPC 53" */
export const productSubtitle = (p: Pick<Product, 'size' | 'brand' | 'grade'>): string =>
  [p.size, p.brand, p.grade].filter(Boolean).join(' · ');

// ─── Products ───────────────────────────────────────────────────────────────

export const listProducts = async (params: {
  category?: string;
  q?: string;
  /** in_stock: available + low (leaves out products at 0 stock) */
  status?: StockStatus | 'in_stock';
  page?: number;
  limit?: number;
}): Promise<StockResult<ProductPage>> => {
  try {
    const res = await apiClient.get<any>('/api/vendor/products', { params });
    return { success: true, data: res.data.data };
  } catch (error) {
    return failure(error, "Couldn't load your products.");
  }
};

export const getProduct = async (id: string): Promise<StockResult<Product>> => {
  try {
    const res = await apiClient.get<any>(`/api/vendor/products/${id}`);
    return { success: true, data: res.data.data };
  } catch (error) {
    return failure(error, "Couldn't load this product.");
  }
};

export const createProduct = async (input: ProductInput): Promise<StockResult<Product>> => {
  try {
    const res = await apiClient.post<any>('/api/vendor/products', input);
    return { success: true, data: res.data.data, message: res.data.message };
  } catch (error) {
    return failure(error, "Couldn't add the product.");
  }
};

export const updateProduct = async (id: string, changes: ProductInput): Promise<StockResult<Product>> => {
  try {
    const res = await apiClient.patch<any>(`/api/vendor/products/${id}`, changes);
    return { success: true, data: res.data.data, message: res.data.message };
  } catch (error) {
    return failure(error, "Couldn't save the product.");
  }
};

export const deleteProduct = async (id: string): Promise<StockResult<{ _id: string }>> => {
  try {
    const res = await apiClient.delete<any>(`/api/vendor/products/${id}`);
    return { success: true, data: res.data.data, message: res.data.message };
  } catch (error) {
    return failure(error, "Couldn't remove the product.");
  }
};

/** Shrinks the photo, then uploads it (multipart, streamed from disk like bill photos). */
export const uploadProductPhoto = async (id: string, uri: string): Promise<StockResult<Product>> => {
  try {
    const processed = await ImageManipulator.manipulateAsync(uri, [{ resize: { width: 1200 } }], {
      compress: 0.7,
      format: ImageManipulator.SaveFormat.JPEG,
    });
    const form = new FormData();
    form.append('file', { uri: processed.uri, name: `product-${Date.now()}.jpg`, type: 'image/jpeg' } as any);
    const res = await apiClient.post<any>(`/api/vendor/products/${id}/images`, form, {
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: 60000,
    });
    return { success: true, data: res.data.data, message: res.data.message };
  } catch (error) {
    return failure(error, "Couldn't upload the photo.");
  }
};

// ─── Stock ──────────────────────────────────────────────────────────────────

/** inward: goods came in (qty > 0). adjust: a correction, + or −. */
export const adjustStock = async (input: {
  productId: string;
  type: 'inward' | 'adjust';
  qty: number;
  note?: string;
  /** inward only, paise per unit: what the shop paid for this lot */
  purchasePrice?: number;
  /** inward only, paise per unit: the price builders pay (puts the product on sale) */
  sellingPrice?: number;
}): Promise<StockResult<{ product: Product; movementId: string }>> => {
  try {
    const res = await apiClient.post<any>('/api/vendor/stock/adjust', input);
    return { success: true, data: res.data.data, message: res.data.message };
  } catch (error) {
    return failure(error, "Couldn't update the stock.");
  }
};

export const getMovements = async (
  productId: string,
  page = 1
): Promise<StockResult<{ movements: Movement[]; hasMore: boolean; total: number }>> => {
  try {
    const res = await apiClient.get<any>('/api/vendor/stock/movements', { params: { productId, page } });
    return { success: true, data: res.data.data };
  } catch (error) {
    return failure(error, "Couldn't load the stock history.");
  }
};

// ─── Bulk: master list and CSV ──────────────────────────────────────────────

export const searchMasterItems = async (params: {
  q?: string;
  category?: string;
  page?: number;
  /** leave out items the shop already has */
  hideAdded?: boolean;
}): Promise<StockResult<{ items: MasterItem[]; hasMore: boolean; total: number }>> => {
  try {
    const { hideAdded, ...rest } = params;
    const res = await apiClient.get<any>('/api/vendor/master-items', { params: { ...rest, ...(hideAdded ? { hideAdded: 1 } : {}) } });
    return { success: true, data: res.data.data };
  } catch (error) {
    return failure(error, "Couldn't search the item list.");
  }
};

/** The one-tap pre-filled list; by default the everyday items of the shop's categories */
export const addMasterList = async (opts: { coreOnly?: boolean; categories?: string[] } = {}): Promise<
  StockResult<{ added: number; skipped: number }>
> => {
  try {
    const res = await apiClient.post<any>('/api/vendor/products/import-master', opts, { timeout: 60000 });
    return { success: true, data: res.data.data, message: res.data.message };
  } catch (error) {
    return failure(error, "Couldn't add the items.");
  }
};

export const importProductsCsv = async (file: {
  uri: string;
  name: string;
  mimeType?: string;
}): Promise<StockResult<ImportSummary>> => {
  try {
    const form = new FormData();
    form.append('file', { uri: file.uri, name: file.name || 'products.csv', type: file.mimeType || 'text/csv' } as any);
    const res = await apiClient.post<any>('/api/vendor/products/import', form, {
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: 120000,
    });
    return { success: true, data: res.data.data, message: res.data.message };
  } catch (error) {
    return failure(error, "Couldn't import the file.");
  }
};

/** The columns a CSV may have, for the help text */
export const IMPORT_COLUMNS =
  'masterSku, name, category, subcategory, brand, grade, size, unit, price (₹), gstRate, inclGst, hsn, qtyOnHand, reorderLevel, searchTokens';

// ─── Offline cache ──────────────────────────────────────────────────────────
// The last full first page (no search or filter) is kept so the Stock tab shows
// something at once, and on a weak network.

const cacheKey = (vendorId: string) => `vendor-stock:${vendorId}`;

export const readCachedStock = async (vendorId: string): Promise<ProductPage | null> => {
  try {
    const raw = await AsyncStorage.getItem(cacheKey(vendorId));
    return raw ? (JSON.parse(raw) as ProductPage) : null;
  } catch {
    return null;
  }
};

export const writeCachedStock = async (vendorId: string, page: ProductPage) => {
  try {
    await AsyncStorage.setItem(cacheKey(vendorId), JSON.stringify(page));
  } catch {
    // A missing cache only means a slower first paint
  }
};
