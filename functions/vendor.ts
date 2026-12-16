import apiClient from '@/utils/axiosConfig';
import { getCurrentLocationWithStatus, type LocationUnavailableReason } from '@/utils/locationPhoto';
import { matchIndianState } from '@/constants/vendor';
import * as Location from 'expo-location';
import type { Product } from '@/functions/vendorStock';

// API calls for vendor (shop) accounts. See Xsite-Vendor-Plan.md, Phase 1.

/** Which form field a server error is about (the API sends it with 400/409 errors) */
export type VendorField =
  | 'email'
  | 'shopName'
  | 'ownerName'
  | 'phone'
  | 'gstin'
  | 'address.line'
  | 'address.city'
  | 'address.state'
  | 'address.pincode'
  | 'location'
  | 'categories'
  | 'deliveryRadiusKm'
  | 'minOrderValue'
  | 'deliveryCharge'
  | 'upiId'
  | 'bank.name'
  | 'bank.account'
  | 'bank.ifsc';

export interface VendorRegistration {
  shopName: string;
  ownerName: string;
  phone: string;
  email: string;
  gstin?: string;
  address: { line: string; city: string; state: string; pincode: string };
  location: { latitude: number; longitude: number };
  categories: string[];
  deliveryRadiusKm: number;
}

export type VendorStatus = 'setup' | 'active' | 'suspended';

export interface VendorProfile {
  _id: string;
  vendorId: string;
  userType: 'vendor';
  email: string;
  shopName: string;
  ownerName: string;
  phoneNumber: string;
  gstin: string | null;
  address: { line: string; city: string; state: string; pincode: string };
  location: { latitude: number; longitude: number } | null;
  categories: string[];
  deliveryRadiusKm: number;
  /** paise; 0 = no minimum */
  minOrderValue: number;
  /** paise; 0 = free delivery */
  deliveryCharge: number;
  upiId: string | null;
  /** The full account number never leaves the server */
  bank: { name: string; ifsc: string; accountLast4: string } | null;
  status: VendorStatus;
  /** What the "go live" banner asks for; null once live */
  goLiveBlocker: string | null;
  emailVerified: boolean;
  liveAt: string | null;
  clientId: null;
}

export type VendorResult<T> =
  | { success: true; data: T; message?: string }
  | { success: false; error: string; field?: VendorField; status?: number };

const failure = (error: any, fallback: string): { success: false; error: string; field?: VendorField; status?: number } => ({
  success: false,
  error: error?.response?.data?.message || (error?.response ? fallback : 'No connection. Check your internet and try again.'),
  field: error?.response?.data?.field,
  status: error?.response?.status,
});

/** POST /api/vendor/register: creates the shop in "setup". The app then emails a code. */
export const registerVendor = async (
  details: VendorRegistration
): Promise<VendorResult<{ vendorId: string; email: string; status: VendorStatus }>> => {
  try {
    const res = await apiClient.post<any>('/api/vendor/register', details);
    return { success: true, data: res.data.data, message: res.data.message };
  } catch (error) {
    return failure(error, "Couldn't register your shop. Please try again.");
  }
};

/** GET /api/vendor/me: the signed-in vendor's shop */
export const getVendorProfile = async (): Promise<VendorResult<VendorProfile>> => {
  try {
    const res = await apiClient.get<any>('/api/vendor/me');
    return { success: true, data: res.data.data };
  } catch (error) {
    return failure(error, "Couldn't load your shop.");
  }
};

/** PATCH /api/vendor/me: saves the fields given; adding a valid GSTIN takes the shop live */
/** Shop settings only the edit screen sends (step 13). Money in paise; '' or null removes UPI or bank. */
export interface VendorSettingsChanges {
  minOrderValue?: number;
  deliveryCharge?: number;
  upiId?: string | null;
  bank?: { name: string; account: string; ifsc: string } | null;
}

export const updateVendorProfile = async (
  changes: Partial<Omit<VendorRegistration, 'email'>> & VendorSettingsChanges
): Promise<VendorResult<VendorProfile & { wentLive: boolean }>> => {
  try {
    const res = await apiClient.patch<any>('/api/vendor/me', changes);
    return { success: true, data: res.data.data, message: res.data.message };
  } catch (error) {
    return failure(error, "Couldn't save your shop details.");
  }
};

export interface VendorSummary {
  stock: { products: number; available: number; low: number; out: number; unpriced: number };
  lowStockItems: Product[];
  orders: { new: number; toDispatch: number; monthSales: number; recent: import('@/functions/orders').VendorOrder[] };
  /** false until builder ordering is switched on (plan steps 15-18) */
  ordersEnabled: boolean;
  /** Builders waiting for the shop to accept their request to connect */
  requests?: number;
}

/** GET /api/vendor/me/summary: the numbers on vendor Home */
export const getVendorSummary = async (): Promise<VendorResult<VendorSummary>> => {
  try {
    const res = await apiClient.get<any>('/api/vendor/me/summary');
    return { success: true, data: res.data.data };
  } catch (error) {
    return failure(error, "Couldn't load your shop summary.");
  }
};

export interface ShopLocation {
  latitude: number;
  longitude: number;
  /** One-line address from the phone's geocoder, for the person to confirm */
  label: string;
  /** Parts to pre-fill the address fields; any may be missing */
  line?: string;
  city?: string;
  state?: string | null;
  pincode?: string;
}

/**
 * The phone's current position plus the address it maps to. Uses the same
 * permission and GPS handling as site photos.
 */
export const getShopLocation = async (): Promise<
  { location: ShopLocation; reason?: undefined } | { location: null; reason: LocationUnavailableReason; canAskAgain?: boolean }
> => {
  const result = await getCurrentLocationWithStatus();
  if (!result.location) {
    return { location: null, reason: result.reason ?? 'unavailable', canAskAgain: result.canAskAgain };
  }

  const { latitude, longitude, address } = result.location;
  const location: ShopLocation = { latitude, longitude, label: address };
  try {
    const [place] = await Location.reverseGeocodeAsync({ latitude, longitude });
    if (place) {
      const line = [place.name, place.street, place.district].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join(', ');
      location.line = line || undefined;
      location.city = place.city || place.subregion || undefined;
      location.state = matchIndianState(place.region);
      location.pincode = place.postalCode?.replace(/\s/g, '') || undefined;
      if (!location.label) {
        location.label = [line, place.city, place.region, place.postalCode].filter(Boolean).join(', ');
      }
    }
  } catch {
    // The coordinates are what matters; the address parts are only a convenience
  }
  return { location };
};

/** A maps link to check the pin (opens Google Maps, or the browser) */
export const mapsLink = (latitude: number, longitude: number) =>
  `https://www.google.com/maps/search/?api=1&query=${latitude.toFixed(6)},${longitude.toFixed(6)}`;
