// services/customerLinkService.ts
// Owner/admin: link a buyer's customer login to a flat or row-house house (customerlogin.md §3.3, §4.4).
import apiClient from '@/utils/axiosConfig';

export interface LinkCustomerInput {
  buildingId: string;
  /** Flat to link; omit for a row-house house (the whole house building) */
  unitId?: string;
  firstName: string;
  lastName: string;
  phoneNumber: string;
  email: string;
}

export interface LinkCustomerResult {
  customer: {
    _id: string;
    name: string;
    email: string;
    phoneNumber: string;
    isNew: boolean;
    /** false → they haven't signed in yet; first sign-in verifies the email by code */
    hasLogin?: boolean;
  };
  kind: 'flat' | 'house';
  alreadyLinked: boolean;
}

/** Pulls the server's message out of an API error so forms can show it */
export const linkErrorMessage = (error: any, fallback: string): string =>
  error?.response?.data?.message || error?.response?.data?.error || error?.message || fallback;

export const linkCustomer = async (input: LinkCustomerInput): Promise<{ data: LinkCustomerResult; message: string }> => {
  const res = await apiClient.post('/api/customer/assign', input);
  const body = res.data as any;
  return { data: body.data, message: body.message };
};

export const unlinkCustomer = async (buildingId: string, unitId?: string): Promise<string> => {
  const params = new URLSearchParams({ buildingId });
  if (unitId) params.append('unitId', unitId);
  const res = await apiClient.delete(`/api/customer/assign?${params.toString()}`);
  return (res.data as any)?.message || 'Unlinked';
};

// ---- Customer directory (Profile → Customers) ----

export interface DirectoryHome {
  kind: 'flat' | 'house';
  buildingId: string;
  unitId: string | null;
  label: string;
  buildingName: string;
  projectId: string;
  projectName: string;
}

export interface DirectoryCustomer {
  _id: string;
  firstName: string;
  lastName: string;
  email: string;
  phoneNumber: string;
  verified: boolean;
  createdAt: string | null;
  homes: DirectoryHome[];
}

/** Every customer of this builder, with their linked homes */
export const getCustomers = async (): Promise<DirectoryCustomer[]> => {
  const res = await apiClient.get('/api/customer/directory');
  return ((res.data as any)?.data as DirectoryCustomer[]) || [];
};

/**
 * Reads a customer QR code: JSON { customerId, mobile, timestamp }, made by the xsite customer
 * Profile tab and by the real-estate-app. Returns null when it isn't a customer code.
 */
export const parseCustomerQr = (raw: string): { customerId: string; mobile: string } | null => {
  try {
    const data = JSON.parse(raw);
    const customerId = typeof data?.customerId === 'string' ? data.customerId : '';
    const mobile = data?.mobile != null ? String(data.mobile) : '';
    if (!/^[a-f0-9]{24}$/i.test(customerId) || mobile.replace(/\D/g, '').length < 10) return null;
    return { customerId, mobile };
  } catch {
    return null;
  }
};

/** Looks up the scanned customer; the server checks the id and mobile match and that they're yours */
export const lookupCustomerByQr = async (qr: { customerId: string; mobile: string }): Promise<DirectoryCustomer> => {
  const params = new URLSearchParams({ customerId: qr.customerId, mobile: qr.mobile });
  const res = await apiClient.get(`/api/customer/directory?${params.toString()}`);
  return (res.data as any)?.data as DirectoryCustomer;
};
