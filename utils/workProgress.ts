// Slab progress rules. No imports, so `node --test` can run them.

export interface PhaseLike {
  _id?: string;
  name: string;
  order?: number;
  progress?: number;
}

/** One line of a slab's phase list; `phase` is null until work on it is started */
export interface Stage<P extends PhaseLike = PhaseLike> {
  name: string;
  phase: P | null;
}

// The standard phase lists. Mirrors real-estate-apis/lib/utils/constructionTracker.ts.
export const FLOOR_PHASES = [
  'Column Work', 'Slab Work', 'Brickwork', 'Electrical Concealed', 'Plumbing Concealed', 'Plastering',
  'Waterproofing', 'Flooring', 'Putty', 'Painting', 'Doors & Windows', 'Electrical Fixtures',
  'Plumbing Fixtures', 'Finishing', 'Completed',
];
export const FOUNDATION_PHASES = [
  'Excavation', 'PCC', 'Footing Reinforcement', 'Footing Concrete', 'Column Starter', 'Plinth Beam',
  'Backfilling', 'Compaction', 'Foundation Complete',
];
export const TERRACE_PHASES = [
  'Slab Work', 'Waterproofing', 'Parapet Wall', 'Water Tank Work', 'Solar Installation',
  'Terrace Finishing', 'Completed',
];

export const phaseTemplate = (slabName: string): string[] => {
  const lower = (slabName || '').toLowerCase();
  if (lower.includes('foundation')) return FOUNDATION_PHASES;
  if (lower.includes('terrace')) return TERRACE_PHASES;
  return FLOOR_PHASES;
};

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const clampPct = (n: unknown): number => Math.min(100, Math.max(0, Number(n) || 0));

/** A whole-number average that never rounds "almost done" up to 100 */
export const wholePct = (sum: number, count: number): number => {
  if (count <= 0) return 0;
  const pct = Math.round(sum / count);
  return pct >= 100 && sum < count * 100 ? 99 : pct;
};

/** Every phase of a slab: the standard ones in order (started or not), then custom ones */
export const stageList = <P extends PhaseLike>(slabName: string, phases: P[] = []): Stage<P>[] => {
  const saved = [...phases].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const template = phaseTemplate(slabName);
  const standard = template.flatMap((name): Stage<P>[] => {
    const matches = saved.filter((p) => same(p.name, name));
    return matches.length ? matches.map((phase) => ({ name: phase.name, phase })) : [{ name, phase: null }];
  });
  const custom = saved.filter((p) => !template.some((name) => same(p.name, name)));
  return [...standard, ...custom.map((phase) => ({ name: phase.name, phase }))];
};

export const stageIndex = (stages: Stage[], name: string): number => stages.findIndex((s) => same(s.name, name));

export const isDone = (stage: Stage): boolean => (stage.phase?.progress ?? 0) >= 100;

/** Same rule as the server: all phases count, and a slab marked complete is 100 */
export const slabPct = (slabName: string, phases: PhaseLike[] = [], isCompleted = false): number => {
  if (isCompleted) return 100;
  const stages = stageList(slabName, phases);
  return wholePct(stages.reduce((sum, s) => sum + clampPct(s.phase?.progress), 0), stages.length);
};

export const sectionPct = (slabPercents: number[]): number =>
  wholePct(slabPercents.reduce((sum, p) => sum + p, 0), slabPercents.length);

/**
 * The phase the team is on: the one they chose, else Excavation for a Foundation
 * slab, else the column phase, else the first. Material usage is labelled with it.
 */
export const currentPhase = <P extends PhaseLike>(slabName: string, phases: P[] = [], activePhaseId?: string): P | null => {
  const chosen = activePhaseId ? phases.find((p) => String(p._id) === String(activePhaseId)) : undefined;
  if (chosen) return chosen;
  const fallback = (slabName || '').toLowerCase().includes('foundation')
    ? phases.find((p) => same(p.name, 'excavation'))
    : phases.find((p) => p.name.toLowerCase().includes('column'));
  return fallback ?? phases[0] ?? null;
};

/** What to start after `afterName`: the first unfinished phase below it, else the first unfinished one */
export const nextStage = <P extends PhaseLike>(stages: Stage<P>[], afterName: string): Stage<P> | null => {
  const from = stageIndex(stages, afterName);
  return stages.slice(from + 1).find((s) => !isDone(s)) ?? stages.find((s) => !isDone(s) && !same(s.name, afterName)) ?? null;
};

/** True when starting `targetName` jumps past a current phase that was chosen or begun and isn't finished */
export const skipsAhead = (stages: Stage[], current: PhaseLike | null, targetName: string, chosen: boolean): boolean => {
  if (!current) return false;
  const progress = current.progress ?? 0;
  if (progress >= 100 || (!chosen && progress === 0)) return false;
  return stageIndex(stages, targetName) > stageIndex(stages, current.name);
};

const SLAB_ORDINALS = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth'];

// Foundation first, then Slab 1..n, then other names, Terrace last
const slabSortOrder = (name: string): number => {
  const lower = (name || '').toLowerCase().trim();
  if (lower.includes('foundation')) return 0;
  if (lower.includes('terrace')) return Number.MAX_SAFE_INTEGER;
  // "Slab 1", "slab-2", "Slab No. 4", "1st Slab", "2 slab"
  const num = lower.match(/slab\s*(?:no\.?\s*)?[-#]?\s*(\d+)|(\d+)\s*(?:st|nd|rd|th)?\s*slab/);
  if (num) return parseInt(num[1] || num[2], 10);
  const word = SLAB_ORDINALS.findIndex((o) => lower.includes(`${o} slab`));
  return word !== -1 ? word + 1 : 1_000_000;
};

export const sortSlabs = <T extends { name?: string }>(slabs: T[]): T[] =>
  [...slabs].sort((a, b) => slabSortOrder(a.name || '') - slabSortOrder(b.name || ''));
