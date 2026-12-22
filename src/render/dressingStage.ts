/*
 * How developed the surroundings of a house or of a civic building are. Pure: read from what the
 * town already holds (a house's level and residents, the houses round it), never from the time or
 * from what drew last, so a yard follows whatever makes the town grow, by hand or by itself.
 */

/**
 * 0 a bare plot with a dirt path; 1 a picket fence, a vegetable bed, a wood pile; 2 a full garden
 * with flower beds, a fruit tree, a shed or a well; 3 stone walls, shrubs in bloom, a lamp at the
 * gate, paving at the door; 4 a town plot: cobbles, clipped hedges, benches, planters.
 */
export type YardStage = 0 | 1 | 2 | 3 | 4;

/** How far (tiles, along either axis) another house counts as standing near. */
export const NEIGHBOUR_RADIUS = 3;
/** How far round a town hall or a station the houses it serves are counted. */
export const CIVIC_RADIUS = 10;

export interface HouseState {
  level: number;
  residents: number;
  /** other houses within `NEIGHBOUR_RADIUS` */
  neighbours: number;
  /** false while the house itself is still going up */
  finished?: boolean;
}

/** The residents at which a house earns one more point. */
const PEOPLE_STEPS = [12, 40, 100] as const;
/** The neighbours at which a house earns one more point. */
const NEIGHBOUR_STEPS = [3, 7] as const;
/** The points at which each stage above 0 begins. */
const STAGE_POINTS = [1, 3, 5, 8] as const;

const passed = (steps: readonly number[], v: number) => steps.filter((s) => v >= s).length;

/**
 * A house's stage. It never falls when the level, the residents or the neighbours rise. A level 1
 * house does not pass stage 2 however crowded, and a house still being built has a bare plot.
 */
export function yardStage(h: HouseState): YardStage {
  if (h.finished === false) return 0;
  const points =
    (Math.max(1, h.level) - 1) * 2 +
    passed(PEOPLE_STEPS, h.residents) +
    passed(NEIGHBOUR_STEPS, h.neighbours);
  return Math.min(Math.max(1, h.level) + 1, passed(STAGE_POINTS, points)) as YardStage;
}

/** The stage of a town hall's or a station's forecourt, from the houses round it and their stages. */
export function civicStage(houses: readonly YardStage[]): YardStage {
  if (!houses.length) return 0;
  const size = passed([1, 6, 16], houses.length),
    mean = houses.reduce<number>((a, b) => a + b, 0) / houses.length;
  return (size + (mean >= 2.5 && houses.length >= 6 ? 1 : 0)) as YardStage;
}
