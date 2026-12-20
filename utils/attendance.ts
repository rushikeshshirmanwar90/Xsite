// Attendance view of the labor entries: how many skilled and unskilled workers were on site.

type Worker = { count: number; type: string; skillLevel?: string };

/** The saved skill level decides; entries from before it was saved ('na' or none) go by their type name */
export const isUnskilled = (w: Pick<Worker, 'type' | 'skillLevel'>) =>
  w.skillLevel === 'unskilled' || (w.skillLevel !== 'skilled' && /helper|unskilled|labou?r\b/i.test(w.type ?? ''));

export const skillCounts = (workers: Worker[]) => {
  let skilled = 0;
  let unskilled = 0;
  for (const w of workers) {
    if (isUnskilled(w)) unskilled += w.count || 0;
    else skilled += w.count || 0;
  }
  const round = (n: number) => Math.round(n * 100) / 100;
  return { skilled: round(skilled), unskilled: round(unskilled) };
};
