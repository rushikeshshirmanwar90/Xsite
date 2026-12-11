// services/customerService.ts
// Read-only calls for the customer (flat/house buyer) screens. The server resolves ownership
// from the signed-in customer's token, so nothing here passes a client or customer id.
import apiClient from '@/utils/axiosConfig';
import type { CustomerProject, CustomerUpdatesPage, OwnedProperty, SectionProgress } from '@/types/customer';

const unwrap = <T>(res: { data: unknown }): T => (res.data as any)?.data as T;

export const getMyProperties = async (): Promise<OwnedProperty[]> =>
  unwrap<OwnedProperty[]>(await apiClient.get('/api/customer/me/properties')) || [];

export const getMyProperty = async (id: string): Promise<OwnedProperty> =>
  unwrap<OwnedProperty>(await apiClient.get(`/api/customer/me/properties?id=${encodeURIComponent(id)}`));

export const getMyProject = async (projectId: string): Promise<CustomerProject> =>
  unwrap<CustomerProject>(await apiClient.get(`/api/customer/me/project?id=${encodeURIComponent(projectId)}`));

export const getMyProgress = async (sectionId: string): Promise<SectionProgress> =>
  unwrap<SectionProgress>(
    await apiClient.get(`/api/customer/me/progress?sectionId=${encodeURIComponent(sectionId)}`)
  );

/** Updates sent to me. No sectionId → feed across all my homes. */
export const getMyUpdates = async (opts: {
  sectionId?: string;
  scope?: 'mine' | 'building';
  unitId?: string;
  page?: number;
} = {}): Promise<CustomerUpdatesPage> => {
  const q = new URLSearchParams();
  if (opts.sectionId) q.set('sectionId', opts.sectionId);
  if (opts.scope) q.set('scope', opts.scope);
  if (opts.unitId) q.set('unitId', opts.unitId);
  q.set('page', String(opts.page || 1));
  return (
    unwrap<CustomerUpdatesPage>(await apiClient.get(`/api/customer/me/updates?${q.toString()}`)) || {
      items: [],
      page: 1,
      hasMore: false,
      total: 0,
    }
  );
};

/** Server message from an API error, for inline error states */
export const customerErrorMessage = (error: any, fallback: string): string =>
  error?.response?.data?.message || error?.response?.data?.error || fallback;

// ---- display helpers shared by the customer screens ----

/** "Flat 302" / "House 4" */
export const propertyTitle = (p: OwnedProperty): string =>
  p.kind === 'flat' ? `Flat ${p.unit?.number ?? ''}`.trim() : p.houseName || p.section.name;

/** "2BHK · 1,050 sq ft · 3rd floor, Tower A" */
export const propertySubtitle = (p: OwnedProperty): string => {
  if (p.kind === 'house') return [p.rowHouse?.name, p.project.name].filter(Boolean).join(' · ');
  const parts: string[] = [];
  if (p.unit?.type) parts.push(p.unit.type);
  if (p.unit?.area) parts.push(`${p.unit.area.toLocaleString('en-IN')} sq ft`);
  const floor = p.floor ? p.floor.name || floorLabel(p.floor.number) : null;
  parts.push([floor, p.section.name].filter(Boolean).join(', '));
  return parts.filter(Boolean).join(' · ');
};

export const floorLabel = (n: number): string => {
  if (n < 0) return n === -1 ? 'Basement' : `Basement ${-n}`;
  if (n === 0) return 'Ground floor';
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return `${n}${s[(v - 20) % 10] || s[v] || s[0]} floor`;
};

export const placeLine = (p: { address?: string | null; city?: string | null; state?: string | null }): string =>
  [p.address, p.city, p.state].filter(Boolean).join(', ');

/** "Updated 3 days ago" */
export const relativeTime = (iso: string | null): string | null => {
  if (!iso) return null;
  const diff = Date.now() - new Date(iso).getTime();
  if (Number.isNaN(diff)) return null;
  const day = 86_400_000;
  if (diff < 60_000) return 'just now';
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} min ago`;
  if (diff < day) return `${Math.floor(diff / 3_600_000)} h ago`;
  if (diff < 2 * day) return 'yesterday';
  if (diff < 30 * day) return `${Math.floor(diff / day)} days ago`;
  return new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
};
