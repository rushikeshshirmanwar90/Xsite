import apiClient from '@/utils/axiosConfig';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as ImageManipulator from 'expo-image-manipulator';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';

// API calls for the vendor Stock tab (Xsite-Vendor-Plan.md steps 9-12).
// Money from the API is whole paise; the app shows rupees.

export type StockStatus = 'available' | 'low' | 'out';
export type CatalogueSource = 'xsite' | 'shops';

export interface VendorProductRow {
  _id: string;
  masterSku: string | null;
  fromCatalogue: boolean;
  name: string;
  category: string;
  subcategory: string | null;
  brand: string | null;
  grade: string | null;
  size: string | null;
  unit: string;
  price: { amount: number | null; gstRate: number; inclGst: boolean; asOf: string | null };
  priceWithGst: number | null;
  qtyOnHand: number;
  qtyReserved: number;
  freeQty: number;
  reorderLevel: number;
  status: StockStatus;
  images: { url: string; publicId: string | null }[];
  hsn: string | null;
  isActive: boolean;
  updatedAt: string | null;
}

export interface StatusCounts {
  total: number;
  available: number;
  low: number;
  out: number;
}

export interface ProductList {
  products: VendorProductRow[];
  total: number;
  page: number;
  limit: number;
  counts: StatusCounts;
  categories: ({ category: string } & StatusCounts)[];
}

export interface CatalogueItem {
  masterSku: string;
  name: string;
  category: string;
  subcategory: string;
  brand: string;
  grade: string;
  size: string;
  unit: string;
  gstRate: number;
  core: boolean;
  source: CatalogueSource;
  added: boolean;
}

export interface CatalogueTreeNode {
  name: string;
  count: number;
  subcategories: { name: string; count: number }[];
}

export interface Movement {
  _id: string;
  productId: string;
  productName?: string | null;
  unit?: string | null;
  type: 'inward' | 'adjust' | 'reserve' | 'release' | 'dispatch' | 'return';
  label: string;
  qty: number;
  onHandChange: number;
  reservedChange: number;
  balanceAfter: number;
  reservedAfter: number;
  freeAfter: number;
  note: string | null;
  at: string | null;
}

export type ApiResult<T> =
  | { success: true; data: T; message?: string }
  | { success: false; error: string; field?: string; status?: number };

const failure = (error: any, fallback: string) => ({
  success: false as const,
  error: error?.response?.data?.message || (error?.response ? fallback : 'No connection. Check your internet and try again.'),
  field: error?.response?.data?.field as string | undefined,
  status: error?.response?.status as number | undefined,
});

export const call = async <T,>(request: () => Promise<{ data: any }>, fallback: string): Promise<ApiResult<T>> => {
  try {
    const res = await request();
    return { success: true, data: res.data?.data as T, message: res.data?.message };
  } catch (error) {
    return failure(error, fallback);
  }
};

const qs = (params: Record<string, string | number | undefined | null>) =>
  Object.entries(params)
    .filter(([, v]) => v !== undefined && v !== null && v !== '')
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
    .join('&');

// ── Products ────────────────────────────────────────────────────────────────

const STOCK_CACHE_KEY = 'vendor:stock:lastList';

export const listProducts = async (query: {
  category?: string;
  subcategory?: string;
  status?: StockStatus;
  q?: string;
  page?: number;
  limit?: number;
}): Promise<ApiResult<ProductList> & { fromCache?: boolean }> => {
  const result = await call<ProductList>(() => apiClient.get(`/api/vendor/products?${qs(query)}`), "Couldn't load your products.");
  const unfiltered = !query.category && !query.subcategory && !query.status && !query.q && (query.page ?? 1) === 1;
  if (result.success && unfiltered) {
    AsyncStorage.setItem(STOCK_CACHE_KEY, JSON.stringify(result.data)).catch(() => {});
  }
  // Weak network: show the last list that loaded
  if (!result.success && !result.status && unfiltered) {
    try {
      const cached = await AsyncStorage.getItem(STOCK_CACHE_KEY);
      if (cached) return { success: true, data: JSON.parse(cached) as ProductList, fromCache: true };
    } catch {
      // fall through to the error
    }
  }
  return result;
};

export const getProduct = (id: string) =>
  call<VendorProductRow>(() => apiClient.get(`/api/vendor/products/${id}`), "Couldn't load this product.");

export const updateProduct = (
  id: string,
  changes: { price?: { amount?: number | null; gstRate?: number; inclGst?: boolean }; reorderLevel?: number; hsn?: string }
) => call<VendorProductRow>(() => apiClient.patch(`/api/vendor/products/${id}`, changes), "Couldn't save the product.");

export const removeProduct = (id: string) =>
  call<{ _id: string }>(() => apiClient.delete(`/api/vendor/products/${id}`), "Couldn't remove the product.");

export const addProduct = (body: Record<string, unknown>) =>
  call<{ product: VendorProductRow; restored: boolean; catalogue?: { masterSku: string; source: CatalogueSource; addedToCatalogue: boolean } }>(
    () => apiClient.post('/api/vendor/products', body),
    "Couldn't add the product."
  );

/** Adds catalogue products, each with the quantity the shop has (0 = none yet) */
export const addFromCatalogue = (items: { masterSku: string; qty: number }[]) =>
  call<{ added: number; restored: number; alreadyAdded: string[]; unknown: string[]; stocked: number; stockFailed: string[] }>(
    () => apiClient.post('/api/vendor/products/from-catalogue', { items }),
    "Couldn't add the products."
  );

/** Resizes and uploads a photo for a product (max 6 per product) */
export const addProductImage = async (id: string, uri: string, width?: number): Promise<ApiResult<VendorProductRow>> => {
  try {
    const processed = await ImageManipulator.manipulateAsync(uri, width && width <= 1600 ? [] : [{ resize: { width: 1600 } }], {
      compress: 0.8,
      format: ImageManipulator.SaveFormat.JPEG,
    });
    const form = new FormData();
    form.append('file', { uri: processed.uri, name: `product-${Date.now()}.jpg`, type: 'image/jpeg' } as any);
    const res = await apiClient.post(`/api/vendor/products/${id}/images`, form, {
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: 60000,
    });
    return { success: true, data: (res.data as any)?.data };
  } catch (error) {
    return failure(error, "The photo didn't upload.");
  }
};

export const removeProductImage = (id: string, url: string) =>
  call<VendorProductRow>(() => apiClient.delete(`/api/vendor/products/${id}/images?${qs({ url })}`), "Couldn't remove the photo.");

// ── Catalogue ───────────────────────────────────────────────────────────────

export const browseCatalogue = (query: { category?: string; subcategory?: string; q?: string; page?: number; limit?: number }) =>
  call<{ items: CatalogueItem[]; total: number; page: number; limit: number; categories: CatalogueTreeNode[] }>(
    () => apiClient.get(`/api/vendor/catalogue?${qs(query)}`),
    "Couldn't load the catalogue."
  );

// ── Stock ───────────────────────────────────────────────────────────────────

export type StockChange =
  | { productId: string; type: 'inward'; qty: number; note?: string }
  | { productId: string; type: 'adjust'; qty: number; direction: 'up' | 'down'; note?: string }
  | { productId: string; type: 'adjust'; countedQty: number; note?: string };

export const adjustStock = (change: StockChange) =>
  call<{ product: VendorProductRow; movement: Movement }>(() => apiClient.post('/api/vendor/stock/adjust', change), "Couldn't update the stock.");

export const getMovements = (query: { productId?: string; page?: number; limit?: number }) =>
  call<{ movements: Movement[]; total: number; page: number; limit: number }>(
    () => apiClient.get(`/api/vendor/stock/movements?${qs(query)}`),
    "Couldn't load the stock history."
  );

// ── Spreadsheet import / export ─────────────────────────────────────────────

export interface ImportRow {
  row: number;
  action: 'add' | 'update' | 'unchanged' | 'error';
  masterSku: string | null;
  name: string | null;
  addsToCatalogue: boolean;
  changes: string[];
  field?: string;
  message?: string;
}

export interface ImportResult {
  dryRun: boolean;
  summary: { rows: number; add: number; update: number; unchanged: number; errors: number; addsToCatalogue: number };
  ignoredColumns: string[];
  rows: ImportRow[];
}

export const importProductsCsv = (file: { uri: string; name: string; mimeType?: string | null }, dryRun: boolean) => {
  const form = new FormData();
  form.append('file', { uri: file.uri, name: file.name || 'products.csv', type: file.mimeType || 'text/csv' } as any);
  form.append('dryRun', String(dryRun));
  return call<ImportResult>(
    () => apiClient.post('/api/vendor/products/import', form, { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 120000 }),
    "Couldn't read the file."
  );
};

/** Downloads the template or the shop's export and opens the share sheet */
export const shareCsv = async (which: 'template' | 'export'): Promise<ApiResult<null>> => {
  const url = which === 'template' ? '/api/vendor/products/import' : '/api/vendor/products/export';
  const name = which === 'template' ? 'xsite-products-template.csv' : `xsite-products-${new Date().toISOString().slice(0, 10)}.csv`;
  try {
    const res = await apiClient.get(url, { responseType: 'text', transformResponse: (d: unknown) => d });
    const text = String(res.data ?? '');
    if (Platform.OS === 'web') return { success: false, error: 'Downloading files works in the phone app' };
    const file = new File(Paths.cache, name);
    if (file.exists) file.delete();
    file.create();
    file.writeSync(text);
    if (!(await Sharing.isAvailableAsync())) return { success: false, error: 'Sharing is not available on this phone' };
    await Sharing.shareAsync(file.uri, { mimeType: 'text/csv', dialogTitle: which === 'template' ? 'Save the template' : 'Save or share your products' });
    return { success: true, data: null };
  } catch (error) {
    return failure(error, which === 'template' ? "Couldn't download the template." : "Couldn't export your products.");
  }
};

// ── Formatting ──────────────────────────────────────────────────────────────

/** 12, 0.5, 1,250.25 */
export const formatQty = (n: number) => n.toLocaleString('en-IN', { maximumFractionDigits: 3 });

/** ₹4,100 or ₹410.50 */
export const formatRupees = (paise: number) =>
  `₹${(paise / 100).toLocaleString('en-IN', { minimumFractionDigits: paise % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;

/** "bag" for one, "bags" otherwise, for the units the app uses */
export const unitLabel = (unit: string, qty = 2) => {
  if (Math.abs(qty) !== 1) return unit;
  const singular: Record<string, string> = { bags: 'bag', pieces: 'piece', liters: 'liter', boxes: 'box', sheets: 'sheet', tons: 'ton' };
  return singular[unit] ?? unit;
};

export const STATUS_LABEL: Record<StockStatus, string> = { available: 'In stock', low: 'Low', out: 'Out' };
