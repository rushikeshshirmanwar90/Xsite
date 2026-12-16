import type { Href } from 'expo-router';

// Builder order screens (Xsite-Vendor-Plan.md steps 17-21). Cast once here
// because typed-route generation lags behind new screens.

export const ORDERS = '/orders' as Href;

export const ordersHref = (projectId?: string) =>
  (projectId ? { pathname: '/orders', params: { projectId } } : '/orders') as unknown as Href;

export const orderHref = (id: string) => ({ pathname: '/order/[id]', params: { id } }) as unknown as Href;

export const orderMaterialHref = (p: { projectId: string; projectName?: string; sectionId?: string; sectionName?: string; miniSectionId?: string; vendorId?: string; shopName?: string; q?: string }) =>
  ({ pathname: '/order-material', params: p }) as unknown as Href;

// Builder: the Vendors tab, and one shop's account (what's owed, payments)
export const SUPPLIERS = '/vendors' as Href;
// Builder: find a shop by name or address and send it a request
export const FIND_SHOPS = '/find-shops' as Href;
export const supplierHref = (vendorId: string) => ({ pathname: '/supplier/[vendorId]', params: { vendorId } }) as unknown as Href;
