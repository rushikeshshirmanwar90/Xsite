import type { ProjectSection } from '@/types/project';
import apiClient from '@/utils/axiosConfig';

/** A building (or one house of a row house) that a record can belong to */
export type Place = { id: string; name: string };

export const placeId = (section: ProjectSection): string => section.sectionId || section._id || '';

/** Saved as "rowhouse" by the app and "row house" by the server */
export const isRowHouseType = (type?: string) =>
  ['rowhouse', 'row house', 'row-house'].includes((type || '').trim().toLowerCase());

// Buildings inside a row house are stored as "Building N" but shown to users as "House N".
export const toHouseLabel = (name?: string) =>
  (name || '').replace(/buildings?/i, 'House').trim() || (name || '');

const houseNumber = (name?: string) => {
  const m = (name || '').match(/(\d+)/);
  return m ? parseInt(m[1], 10) : Number.MAX_SAFE_INTEGER;
};

/** The houses of one row house, in number order. Throws if they can't be loaded. */
export const fetchHouses = async (rowHouseId: string): Promise<any[]> => {
  const res = await apiClient.get(`/api/building?rowHouseId=${rowHouseId}`);
  const list: any[] = (res.data as any)?.data || [];
  return [...list]
    .sort((a, b) => houseNumber(a.name) - houseNumber(b.name))
    .map((b) => ({ ...b, sectionId: b._id, name: toHouseLabel(b.name), type: 'Buildings' }));
};

/** Every building of a project, with each row house replaced by its houses. */
export const listPlaces = async (sections: ProjectSection[]): Promise<Place[]> => {
  const groups = await Promise.all(
    sections.map(async (s): Promise<Place[]> =>
      isRowHouseType(s.type)
        ? (await fetchHouses(placeId(s))).map((h) => ({ id: h._id, name: `${s.name} · ${h.name}` }))
        : [{ id: placeId(s), name: s.name }]
    )
  );
  return groups.flat().filter((p) => p.id);
};
