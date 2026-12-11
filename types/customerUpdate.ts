// types/customerUpdate.ts
// "Update to Customer" as the builder's team sees it (/api/customer-updates, customerlogin.md §3.4).

export type UpdateAudience = 'section' | 'unit';

export interface UpdateOwner {
  customerId: string;
  name: string;
  /** null for a house */
  unitId: string | null;
  unitNumber: string | null;
  floorId: string | null;
  floorNumber: number | null;
}

/** GET /api/customer-updates/recipients?sectionId= */
export interface UpdateRecipients {
  sectionId: string;
  sectionName: string;
  sectionKind: 'building' | 'house';
  projectId: string;
  projectName: string;
  owners: UpdateOwner[];
  ownerCount: number;
  phaseNames: string[];
}

export interface UpdateImage {
  url: string;
  publicId?: string;
  width?: number | null;
  height?: number | null;
}

export interface StaffCustomerUpdate {
  _id: string;
  projectId: string;
  projectName: string;
  sectionId: string;
  sectionName: string;
  sectionKind: 'building' | 'house';
  audience: UpdateAudience;
  unitId: string | null;
  unitNumber: string | null;
  recipientCount: number;
  recipientNames: string[];
  title: string;
  message: string;
  images: UpdateImage[];
  phaseName: string | null;
  postedBy: { name: string; role: string; loginUserId: string | null };
  createdAt: string | null;
  canDelete: boolean;
}

export interface SendUpdateInput {
  sectionId: string;
  audience: UpdateAudience;
  unitId?: string | null;
  title: string;
  message?: string;
  images: UpdateImage[];
  phaseName?: string | null;
}
