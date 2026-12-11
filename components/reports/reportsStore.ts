import type { Project } from '@/types/project';
import { useSyncExternalStore } from 'react';

// Home loads the projects (and works out who may see their costs), so it shares
// them here for the Reports tab instead of that tab fetching everything again.
// null = this user has no reports (not an owner/admin or an active partner), which
// also hides the Reports button in the tab bar.

export interface ReportsContext {
  /** Projects whose reports this user may open */
  projects: Project[];
  companyName: string;
  /** Owners/admins can also download every project in one Excel file */
  canExportAll: boolean;
  loading: boolean;
  refresh: () => Promise<void>;
}

let current: ReportsContext | null = null;
const listeners = new Set<() => void>();

export const setReportsContext = (next: ReportsContext | null) => {
  if (current === next) return;
  current = next;
  listeners.forEach((l) => l());
};

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

export const useReportsContext = () => useSyncExternalStore(subscribe, () => current, () => current);
