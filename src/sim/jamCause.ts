import type { Train, TrainState } from './trains';

/** Standing for a reason of its own: whoever waits behind it is not in a jam of their making. */
const DEAD: readonly TrainState[] = ['stranded', 'noFuel', 'noPower', 'overweight'];

type Held = Pick<Train, 'id' | 'state' | 'blockedBy' | 'claimBlocker'>;

/**
 * Whether the line of waiting from `t` (each train behind the one it names) ends at a train that
 * stands dry, unpowered, stranded or overloaded. A ring of trains waiting on each other does not.
 */
export function waitsOnDead(t: Held, byId: (id: number) => Held | undefined): boolean {
  const seen = new Set<number>();
  for (let at: Held | undefined = t; at && !seen.has(at.id);) {
    if (DEAD.includes(at.state)) return true;
    seen.add(at.id);
    const next: number | null = at.blockedBy ?? at.claimBlocker;
    at = next === null ? undefined : byId(next);
  }
  return false;
}
