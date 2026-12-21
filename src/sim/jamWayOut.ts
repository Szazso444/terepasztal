import type { Train } from './trains';

/** What the choice of the train to recall reads of a train. */
export interface RecallFacts {
  id: number;
  /** units of cargo aboard */
  cargo: number;
  /** contracts it works or has queued */
  jobs: number;
}

export function recallFactsOf(t: Pick<Train, 'id' | 'jobs' | 'job' | 'totalCargo'>): RecallFacts {
  return { id: t.id, cargo: t.totalCargo(), jobs: t.jobs.length + (t.job ? 1 : 0) };
}

/**
 * The train of a jam to recall so that the others can go on: one with nothing aboard and no
 * contract job if there is one; if every train carries or works something, the one with less
 * (cargo first, then jobs). The newest wins a tie: it is the one the player sent last. Null for
 * an empty jam.
 */
export function trainToRecall(group: readonly RecallFacts[]): number | null {
  const worth = (f: RecallFacts) => [f.cargo > 0.5 || f.jobs > 0 ? 1 : 0, f.cargo, f.jobs];
  let best: RecallFacts | null = null;
  for (const f of group) {
    if (!best) {
      best = f;
      continue;
    }
    const a = worth(f);
    const b = worth(best);
    let cmp = 0;
    for (let i = 0; i < a.length && cmp === 0; i++) cmp = a[i] - b[i];
    if (cmp < 0 || (cmp === 0 && f.id > best.id)) best = f;
  }
  return best?.id ?? null;
}
