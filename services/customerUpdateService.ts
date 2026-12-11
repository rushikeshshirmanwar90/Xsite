// services/customerUpdateService.ts
// "Update to Customer": the builder's team sends photos + a note to the buyers of a building,
// one flat, or a row-house house (customerlogin.md §4.3).
import apiClient from '@/utils/axiosConfig';
import * as ImageManipulator from 'expo-image-manipulator';
import type {
  SendUpdateInput,
  StaffCustomerUpdate,
  UpdateImage,
  UpdateRecipients,
} from '@/types/customerUpdate';

export const MAX_UPDATE_PHOTOS = 10;
export const MAX_TITLE = 120;
export const MAX_MESSAGE = 2000;

const UPLOAD_WIDTH = 1600;
const UPLOAD_COMPRESSION = 0.78;

const unwrap = <T>(res: { data: unknown }): T => (res.data as any)?.data as T;

export const getUpdateRecipients = async (sectionId: string): Promise<UpdateRecipients> =>
  unwrap<UpdateRecipients>(
    await apiClient.get(`/api/customer-updates/recipients?sectionId=${encodeURIComponent(sectionId)}`)
  );

export const sendCustomerUpdate = async (
  input: SendUpdateInput
): Promise<{ update: StaffCustomerUpdate; sentTo: string }> =>
  unwrap(await apiClient.post('/api/customer-updates', input));

export const listSectionUpdates = async (
  sectionId: string,
  page = 1
): Promise<{ items: StaffCustomerUpdate[]; page: number; hasMore: boolean; total: number }> =>
  unwrap(
    await apiClient.get(`/api/customer-updates?sectionId=${encodeURIComponent(sectionId)}&page=${page}`)
  );

export const deleteCustomerUpdate = async (id: string): Promise<string> => {
  const res = await apiClient.delete(`/api/customer-updates?id=${encodeURIComponent(id)}`);
  return (res.data as any)?.message || 'Update deleted';
};

/**
 * Shrinks a photo and uploads it to the `customer-updates` folder.
 * `onProgress` gets 0–1 while the upload is in flight.
 */
export const uploadUpdatePhoto = async (
  uri: string,
  knownWidth?: number,
  onProgress?: (fraction: number) => void
): Promise<UpdateImage> => {
  const processed = await ImageManipulator.manipulateAsync(
    uri,
    knownWidth && knownWidth <= UPLOAD_WIDTH ? [] : [{ resize: { width: UPLOAD_WIDTH } }],
    { compress: UPLOAD_COMPRESSION, format: ImageManipulator.SaveFormat.JPEG }
  );

  const form = new FormData();
  form.append('file', { uri: processed.uri, name: `update-${Date.now()}.jpg`, type: 'image/jpeg' } as any);
  form.append('folder', 'customer-updates');

  const res = await apiClient.post('/api/material/bill-upload', form, {
    headers: { 'Content-Type': 'multipart/form-data' },
    timeout: 60000,
    onUploadProgress: (e) => {
      if (onProgress && e.total) onProgress(Math.min(1, e.loaded / e.total));
    },
  });
  const data = (res.data as any)?.data;
  if (!data?.url) throw new Error((res.data as any)?.message || "The photo didn't upload.");
  return { url: data.url, publicId: data.publicId, width: processed.width, height: processed.height };
};

export const updateErrorMessage = (error: any, fallback: string): string =>
  error?.response?.data?.message || error?.response?.data?.error || error?.message || fallback;

/** "Site Engineer", "Owner" */
export const roleLabel = (role: string | null | undefined): string => {
  if (!role || role === 'admin') return 'Owner';
  return role
    .split(/[-_\s]+/)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
};
