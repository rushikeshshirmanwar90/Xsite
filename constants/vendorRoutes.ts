// constants/vendorRoutes.ts
import type { Href } from 'expo-router';

// Routes of the vendor (shop) section, app/vendor/ (Xsite-Vendor-Plan.md step 6).
// It lives under a real "/vendor" path, like /customer, so its screens never clash
// with the builder (tabs) routes. Cast once here because typed-route generation
// lags behind new screens.
export const VENDOR_HOME = '/vendor' as Href;

export const vendorProfileHref = (focus?: 'gstin') =>
  (focus ? { pathname: '/vendor/profile', params: { focus } } : '/vendor/profile') as unknown as Href;

// Stock screens (plan step 12)
export const vendorProductHref = (id: string) => ({ pathname: '/vendor/product/[id]', params: { id } }) as unknown as Href;
export const VENDOR_CATALOGUE = '/vendor/catalogue' as Href;
export const VENDOR_PRODUCT_NEW = '/vendor/product-new' as Href;
export const VENDOR_IMPORT = '/vendor/import' as Href;
export const VENDOR_STOCK = '/vendor/stock' as Href;

// Edit shop details (plan step 13)
export const VENDOR_PROFILE_EDIT = '/vendor/profile-edit' as Href;
