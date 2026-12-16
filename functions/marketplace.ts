import apiClient from '@/utils/axiosConfig';
import { failure, type StockResult, type StockStatus } from '@/functions/vendorStock';

// Builder marketplace (Xsite-Vendor-Plan.md step 16): shops that deliver to a
// project site, their products, and price comparison. Money is whole paise.
// Builders see only In stock / Low / Out, never quantities (plan Q6).

export type Result<T> = StockResult<T> | { success: false; error: string; needsLocation: true };

export interface MarketplaceSite {
  projectId: string;
  name: string;
  city: string | null;
  /** false when matched by city because the site isn't pinned */
  pinned: boolean;
}

export interface NearbyVendor {
  vendorId: string;
  shopName: string;
  city: string | null;
  categories: string[];
  distanceKm: number | null;
  deliveryRadiusKm: number;
  ratingAvg: number;
  ratingCount: number;
  minOrderValue: number;
  deliveryCharge: number;
  isFavourite: boolean;
  /** Step 25 badges: live for under 30 days, has a GSTIN, orders delivered on Xsite */
  isNew: boolean;
  gstRegistered: boolean;
  completedOrders: number;
  /** Only connected shops (they accepted your request) take your orders */
  connection: import('./suppliers').Connection;
}

export interface MarketplaceProduct {
  productId: string;
  vendorId: string;
  shopName: string;
  distanceKm: number | null;
  isFavourite: boolean;
  masterSku: string | null;
  name: string;
  category: string;
  subcategory: string | null;
  brand: string | null;
  grade: string | null;
  size: string | null;
  unit: string;
  specs: Record<string, string>;
  image: string | null;
  price: { amount: number; gstRate: number; inclGst: boolean; withGst: number; asOf: string | null };
  availability: StockStatus;
  minOrderValue: number;
  deliveryCharge: number;
  ratingAvg: number;
  ratingCount: number;
  isNew: boolean;
}

/** 409 needs_location: the site has no pin and no city; ask to pin it */
const marketplaceFailure = (error: any, fallback: string) =>
  error?.response?.status === 409 && error?.response?.data?.code === 'needs_location'
    ? { success: false as const, error: error.response.data.message as string, needsLocation: true as const }
    : failure(error, fallback);

export const isNeedsLocation = (r: { success: boolean }): r is { success: false; error: string; needsLocation: true } =>
  !r.success && 'needsLocation' in r && !!(r as { needsLocation?: boolean }).needsLocation;

export const getNearbyVendors = async (
  projectId: string,
  category?: string
): Promise<Result<{ site: MarketplaceSite; matchedBy: 'distance' | 'city'; vendors: NearbyVendor[] }>> => {
  try {
    const res = await apiClient.get<any>('/api/marketplace/vendors', { params: { projectId, ...(category ? { category } : {}) } });
    return { success: true, data: res.data.data, message: res.data.message };
  } catch (error) {
    return marketplaceFailure(error, "Couldn't find shops near the site.");
  }
};

export const searchMarketplace = async (input: {
  projectId: string;
  q?: string;
  category?: string;
  vendorId?: string;
  page?: number;
  limit?: number;
}): Promise<
  Result<{ site: MarketplaceSite; matchedBy: 'distance' | 'city'; products: MarketplaceProduct[]; page: number; total: number; hasMore: boolean }>
> => {
  try {
    const params = Object.fromEntries(Object.entries(input).filter(([, v]) => v !== undefined && v !== ''));
    const res = await apiClient.get<any>('/api/marketplace/products', { params });
    return { success: true, data: res.data.data };
  } catch (error) {
    return marketplaceFailure(error, "Couldn't search products.");
  }
};

export const comparePrices = async (
  projectId: string,
  masterSku: string
): Promise<
  Result<{ site: MarketplaceSite; masterSku: string; name: string | null; unit: string | null; offers: MarketplaceProduct[]; lowest: number | null; highest: number | null }>
> => {
  try {
    const res = await apiClient.get<any>('/api/marketplace/compare', { params: { projectId, masterSku } });
    return { success: true, data: res.data.data, message: res.data.message };
  } catch (error) {
    return marketplaceFailure(error, "Couldn't compare prices.");
  }
};

export const pinProjectSite = async (
  projectId: string,
  point: { latitude: number; longitude: number }
): Promise<StockResult<{ projectId: string; latitude: number; longitude: number }>> => {
  try {
    const res = await apiClient.patch<any>(`/api/project/${projectId}/location`, point);
    return { success: true, data: res.data.data, message: res.data.message };
  } catch (error) {
    return failure(error, "Couldn't save the site location.");
  }
};

/**
 * Reads coordinates from what people paste: "19.1383, 77.3210", or a Google Maps
 * link with @lat,lng, ?q=lat,lng, ?query=lat,lng or !3dlat!4dlng in it.
 * Short links (maps.app.goo.gl) hide the coordinates, so they return null.
 */
export const parseCoordinates = (text: string): { latitude: number; longitude: number } | null => {
  const t = decodeURIComponent(text.trim());
  const patterns = [
    /!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/,
    /@(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)/,
    /[?&](?:q|query|ll|destination)=(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)/,
    /^\s*(-?\d+(?:\.\d+)?)\s*[,\s]\s*(-?\d+(?:\.\d+)?)\s*$/,
  ];
  for (const rx of patterns) {
    const m = t.match(rx);
    if (!m) continue;
    const latitude = Number(m[1]);
    const longitude = Number(m[2]);
    if (Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180 && !(latitude === 0 && longitude === 0)) {
      return { latitude, longitude };
    }
  }
  return null;
};
