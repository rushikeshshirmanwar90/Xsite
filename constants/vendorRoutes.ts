// constants/vendorRoutes.ts
import type { Href } from 'expo-router';

// Routes of the vendor (shop) section, app/vendor/ (Xsite-Vendor-Plan.md step 6).
// It lives under a real "/vendor" path, like /customer, so its screens never clash
// with the builder (tabs) routes. Cast once here because typed-route generation
// lags behind new screens.
export const VENDOR_HOME = '/vendor' as Href;

export const vendorProfileHref = (focus?: 'gstin') =>
  (focus ? { pathname: '/vendor/profile', params: { focus } } : '/vendor/profile') as unknown as Href;

// Product screens (Xsite-Vendor-Plan.md step 12), under /vendor so the vendor guard applies
export const vendorProductHref = (id: string) =>
  ({ pathname: '/vendor/product/[id]', params: { id } }) as unknown as Href;

export const vendorAddProductHref = (category?: string) =>
  (category ? { pathname: '/vendor/product/add', params: { category } } : '/vendor/product/add') as unknown as Href;

// Edit shop details, address, delivery and payment settings (step 13)
export const VENDOR_EDIT_SHOP = '/vendor/edit-shop' as Href;

// Orders (steps 18 and 22)
export const VENDOR_ORDERS = '/vendor/orders' as Href;

export const vendorOrderHref = (id: string) =>
  ({ pathname: '/vendor/order/[id]', params: { id } }) as unknown as Href;

export const VENDOR_STOCK = '/vendor/stock' as Href;
export const VENDOR_CUSTOMERS = '/vendor/customers' as Href;

// One builder: their orders with dates, what they owe, payments, credit terms
export const vendorCustomerHref = (clientId: string) =>
  ({ pathname: '/vendor/customer/[clientId]', params: { clientId } }) as unknown as Href;
