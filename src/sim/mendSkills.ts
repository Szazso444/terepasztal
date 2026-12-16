/**
 * What each maintenance machine does that no other does (the track wear spec, section 6), and the
 * rate a train of several mends at. The skills stand in the data (`mendSkill`); the numbers here.
 */
import type { MendSkill, WagonDef } from '../data/content';
import type { TrackPiece } from '../world/track';

export const MEND = {
  /** share of its own rate each machine but the fastest adds to the train's */
  helper: 0.5,
  /** `broken`, `junctions`, `wire`: times the machine's own rate where it is at home */
  home: 2,
  /** `cheap`: share of the repair price the train pays */
  price: 0.75,
  /** `neighbours`: share of the train's rate the pieces beside its job get */
  beside: 0.5,
  /** `early`: health share below which the train looks after a piece, in place of `trackCloseAt` */
  earlyAt: 0.7,
  /** `bedding`: game days a mended piece lies in fresh ballast, and the wear it takes meanwhile */
  beddingDays: 10,
  beddingWear: 0.7,
  /** `thrifty`: share of the fuel the train burns on the Maintenance mode */
  fuel: 0.5,
} as const;

/** The piece a train works on, as its machines see it. */
export interface MendPlace {
  kind: TrackPiece['kind'];
  /** the job began on an unusable piece */
  broken: boolean;
  /** overhead wire or a conductor rail runs over it */
  wired: boolean;
}

function atHome(skill: MendSkill | undefined, at: MendPlace): boolean {
  switch (skill) {
    case 'broken':
      return at.broken;
    case 'wire':
      return at.wired;
    case 'junctions':
      return at.kind === 'switch' || at.kind === 'switch3' || at.kind === 'crossing';
    default:
      return false;
  }
}

/**
 * How many times the plain repair rate these machines mend at together: the fastest in full, every
 * other at `MEND.helper` of its own rate. With `at`, the machines at home there count double.
 * Wagons that are no maintenance machines add nothing; with no machine at all it is 1.
 */
export function mendRate(
  wagons: readonly Pick<WagonDef, 'maintenance' | 'mendSpeed' | 'mendSkill'>[],
  at?: MendPlace,
): number {
  let best = 0,
    sum = 0;
  for (const w of wagons) {
    if (!w.maintenance) continue;
    const rate = (w.mendSpeed ?? 1) * (at && atHome(w.mendSkill, at) ? MEND.home : 1);
    best = Math.max(best, rate);
    sum += rate;
  }
  return best + (sum - best) * MEND.helper || 1;
}

/** Is there nothing in the train but maintenance machines and refuelling carts, one machine at least? */
export function isWorksTrain(wagons: readonly Pick<WagonDef, 'maintenance' | 'service'>[]) {
  return wagons.some((w) => w.maintenance) && wagons.every((w) => w.maintenance || w.service);
}
