// constants/customerRoutes.ts
import type { Href } from 'expo-router';

// Routes of the customer (flat/house buyer) section, app/customer/.
// Typed-route generation lists the home only as "/customer/index" and lags behind new
// screens, so the paths are cast here once instead of at every call site.
export const CUSTOMER_HOME = '/customer' as Href;
export const CUSTOMER_UPDATES = '/customer/updates' as Href;

export const customerPropertyHref = (id: string) =>
  ({ pathname: '/customer/property/[id]', params: { id } }) as unknown as Href;

export const customerProjectHref = (id: string) =>
  ({ pathname: '/customer/project/[id]', params: { id } }) as unknown as Href;

// "Update to Customer" screens for the builder's team (app/customer-update/)
export const customerUpdateNewHref = (p: { sectionId: string; sectionName?: string; unitId?: string }) =>
  ({ pathname: '/customer-update/new', params: p }) as unknown as Href;

export const customerUpdateHistoryHref = (p: { sectionId: string; sectionName?: string }) =>
  ({ pathname: '/customer-update/history', params: p }) as unknown as Href;
