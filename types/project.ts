import { StaffMembers } from "./staff";

// Types
export interface Project {
  id?: number | string;
  _id?: string;
  name: string;
  address: string;
  description?: string;
  images?: string[]; // Project photos (Cloudinary URLs); the first is the cover
  assignedStaff?: StaffMembers[] | string;
  budget?: number;
  spent?: number;
  progress?: number;
  status?: string;
  endDate?: string;
  totalMaterials?: number;
  materialsReceived?: number;
  materialsIssued?: number;
  recentActivities?: Activity[];
  section?: ProjectSection[];
  MaterialAvailable?: MaterialItem[];
  MaterialUsed?: MaterialItem[];
  Labors?: LaborItem[]; // Added for labor expense tracking
  clientName?: string; // Added for staff users to show client name
  clientId?: string; // Added for staff users to show client ID
  hasOnlyOneBuilding?: boolean; // Added for single building projects
  isAccessible?: boolean; // Added for license control - indicates if staff can access this project
  licenseStatus?: string; // Added for license control - 'active', 'expired', 'lifetime', 'unknown'
  blockReason?: string; // Added for license control - reason why project is blocked
  isCompleted?: boolean; // Added for project completion tracking
  isPinned?: boolean; // Added for project pinning functionality
  isFeatured?: boolean; // Added for project featured toggle (shows the budget ring)
  startDate?: string; // Added for project setup step (ISO date string)
  projectType?: string; // Added for project setup step
  notes?: string; // Added for project setup step
  slabsCount?: number;
  hasTerrace?: boolean;
  buildings?: Array<{ name: string; slabsCount: number; hasTerrace: boolean }>;
}

export interface MaterialItem {
  _id: string;
  name: string;
  unit: string;
  specs: Record<string, any>;
  qnt: number;
  cost: number;
  totalCost?: number; // Added for consistency with labor items
}

export interface LaborItem {
  _id?: string;
  type: string;
  category: string;
  count: number;
  perLaborCost: number;
  totalCost: number;
  status?: string;
  addedAt?: Date;
  notes?: string;
  workDate?: Date;
  miniSectionId?: string;
  miniSectionName?: string;
  sectionId?: string;
}

export interface ProjectSection {
  _id: string;
  sectionId: string;
  name: string;
  type: string;

  // progress: number;
  // status: "not_started" | "in_progress" | "completed" | "delayed";
}

export interface Activity {
  id?: number | string;
  type: "received" | "issued" | "ordered";
  material: string;
  quantity: string;
  date: string;
  sectionId?: string; // Which section this activity belongs to
}

export interface BudgetAnalysis {
  totalBudget: number;
  totalSpent: number;
  remainingBudget: number;
  budgetUtilization: number;
  projectedOverspend?: number;
  sectionBreakdown: SectionBudget[];
}

export interface SectionBudget {
  sectionId: string;
  sectionName: string;
  allocatedBudget: number;
  spentBudget: number;
  remainingBudget: number;
  utilizationPercentage: number;
}
