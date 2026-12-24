// Adding staff: the owner or an admin finds a registered staff member and sends a
// request; the staff member joins the team when they accept it.
import AsyncStorage from '@react-native-async-storage/async-storage';
import apiClient from '@/utils/axiosConfig';

export interface FoundStaff {
  _id: string;
  name: string;
  role: string;
  /** Last digits only: the full number stays private until they join */
  phone: string;
  state: 'none' | 'pending' | 'member';
}

/** A request this company sent */
export interface SentStaffRequest {
  _id: string;
  status: 'pending' | 'declined';
  createdAt: string;
  staff: Omit<FoundStaff, 'state'>;
}

/** A request waiting for the signed-in staff member's answer */
export interface ReceivedStaffRequest {
  _id: string;
  createdAt: string;
  company: { name: string; city: string };
}

const URL = '/api/staff-requests';
const dataOf = <T>(res: { data: unknown }): T => (res.data as { data: T }).data;

export const searchStaff = async (q: string) =>
  dataOf<FoundStaff[]>(await apiClient.get(`${URL}/search`, { params: { q } }));

export const sendStaffRequest = async (staffId: string) => {
  await apiClient.post(URL, { staffId });
};

export const getSentRequests = async () => dataOf<SentStaffRequest[]>(await apiClient.get(URL));
export const getReceivedRequests = async () => dataOf<ReceivedStaffRequest[]>(await apiClient.get(URL));

export const cancelStaffRequest = async (id: string) => {
  await apiClient.patch(`${URL}/${id}`, { action: 'cancel' });
};

export const answerStaffRequest = async (id: string, action: 'accept' | 'decline') => {
  await apiClient.patch(`${URL}/${id}`, { action });
  // The saved push registration names the company, so register again after joining
  if (action === 'accept') await AsyncStorage.removeItem('pushTokenRegistrationTime').catch(() => undefined);
};

/** "site-engineer" → "Site engineer" */
export const roleLabel = (role: string) => {
  const words = (role || '').replace(/[-_]/g, ' ').trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : 'Staff';
};
