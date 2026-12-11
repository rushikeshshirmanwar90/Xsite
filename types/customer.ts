// types/customer.ts
// Data the customer (flat/house buyer) screens read from /api/customer/me/* (customerlogin.md §3.5).

export interface BuildingProgress {
  /** 0–100; null when the builder hasn't started tracking work stages yet */
  overallProgress: number | null;
  stagesTotal: number;
  stagesCompleted: number;
  lastUpdatedAt: string | null;
}

export interface OwnedProperty {
  /** unitId for a flat, buildingId for a house */
  id: string;
  kind: 'flat' | 'house';
  project: { id: string; name: string; address: string | null; city: string | null; state: string | null };
  section: { id: string; name: string; images: string[] };
  rowHouse: { id: string; name: string } | null;
  floor: { id: string; number: number; name: string | null } | null;
  unit: { id: string; number: string; type: string | null; area: number | null } | null;
  houseName: string | null;
  assignedAt: string | null;
  buildingProgress: BuildingProgress;
}

export interface CustomerProject {
  _id: string;
  name: string;
  images: string[];
  address: string | null;
  area: string | null;
  city: string | null;
  state: string | null;
  description: string | null;
  projectType: 'ongoing' | 'upcoming' | 'completed' | string;
  isCompleted: boolean;
  sections: { name: string; type: string; kindLabel: string }[];
  overallProgress: number | null;
  builder: { name: string | null; phoneNumber: string | null; email: string | null; logo: string | null } | null;
  createdAt: string | null;
}

export type PhaseStatus = 'NOT_STARTED' | 'IN_PROGRESS' | 'ON_HOLD' | 'COMPLETED';

export interface CustomerPhase {
  name: string;
  order: number;
  status: PhaseStatus;
  progress: number;
  subPhases: { name: string; status: PhaseStatus; progress: number }[];
}

/** One work stage of the building (a mini-section: Foundation, 1st slab…) */
export interface CustomerStage {
  id: string;
  name: string;
  isCompleted: boolean;
  progress: number;
  currentPhase: string | null;
  lastUpdatedAt: string | null;
  phases: CustomerPhase[];
}

/** GET /api/customer/me/progress?sectionId= */
export interface SectionProgress extends BuildingProgress {
  sectionId: string;
  stages: CustomerStage[];
}

/** An update the site team sent, as the customer sees it (GET /api/customer/me/updates) */
export interface CustomerUpdate {
  _id: string;
  /** 'unit' = sent only to this customer's flat; 'section' = to every owner of the building/house */
  audience: 'section' | 'unit';
  sectionId: string;
  sectionName: string;
  sectionKind: 'building' | 'house';
  projectName: string;
  unitNumber: string | null;
  /** The customer's home this update belongs to: id for the property route + "Flat 302" */
  property: { id: string; label: string } | null;
  title: string;
  message: string;
  images: { url: string; width: number | null; height: number | null }[];
  phaseName: string | null;
  /** "Site Engineer", "Builder"… (staff names aren't shown to customers) */
  postedByRole: string;
  createdAt: string | null;
}

export interface CustomerUpdatesPage {
  items: CustomerUpdate[];
  page: number;
  hasMore: boolean;
  total: number;
}
