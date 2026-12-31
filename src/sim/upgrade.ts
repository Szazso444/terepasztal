/**
 * An upgrade under way. Pressing Upgrade pays and starts a work; the building stays closed (it
 * makes nothing, takes nothing in and has no crew) until the work's game time has passed, and
 * then its level rises by one. The times are game hours of a day (`daySeconds`), scaled by
 * `rules.upgradeTimeMul`; at 0 every upgrade is instant. The depot's upgrade never takes time.
 */
import type { Cost } from '../data/content';
import { hasResearch } from './researchEffects';
import { rules, daySeconds } from './rules';
import type { ResourceStore } from './stores';

/**
 * What a construction site waits for (Hard): the material it needs in all and what has come.
 * A site is a work whose progress is material, not time.
 */
export interface Site {
  need: Cost;
  got: Cost;
}

/**
 * A work under way: the level it brings, and what is left and in all. For a timed work these are
 * game seconds; for a site (`site` set) they are units of material, not seconds: the sum of
 * `need`, and what is still short. Tell the two apart with `isSite`.
 */
export interface Work {
  to: number;
  left: number;
  total: number;
  site?: Site;
  /** the town council started it: it is told quietly */
  council?: true;
}

/** Game hours an upgrade takes, to level 2, 3, 4, 5 and 6. */
export const UPGRADE_HOURS: readonly number[] = [6, 9, 12, 18, 24];

/**
 * Game seconds below which a work counts as done, so that steps adding up to its time finish it
 * whatever their sizes and the rounding of their sum.
 */
const DONE_EPSILON = 1e-6;

/** Game seconds the upgrade to `toLevel` takes under the rules now; 0 when it is instant. */
export function upgradeSeconds(toLevel: number): number {
  if (!(toLevel >= 2)) return 0;
  const hours = UPGRADE_HOURS[Math.min(toLevel - 2, UPGRADE_HOURS.length - 1)];
  const fast = hasResearch('prefab_parts') ? 0.5 : 1;
  return ((hours * daySeconds()) / 24) * rules.upgradeTimeMul * fast;
}

/** A new work towards `toLevel`, or null when it takes no time and is done at once. */
export function startWork(toLevel: number): Work | null {
  const total = upgradeSeconds(toLevel);
  return total > 0 ? { to: toLevel, left: total, total } : null;
}

/** Whether a work is a construction site, which waits for material and not for time. */
export function isSite(w: Work): boolean {
  return !!w.site;
}

/**
 * Whether a work keeps a station or works at `level` shut. Every work does, until the card Open
 * During Works: then only a site that has never stood (`to` not above its level) does.
 */
export function shutByWork(w: Work | null | undefined, level: number): boolean {
  if (!w) return false;
  return !hasResearch('open_during_works') || (isSite(w) && w.to <= level);
}

/** The sum of a cost's units. */
function costUnits(c: Cost): number {
  let n = 0;
  for (const v of Object.values(c)) n += v;
  return n;
}

/** A site that opens at `toLevel` once all of `need` has been delivered. */
export function startSite(toLevel: number, need: Cost): Work {
  const total = costUnits(need);
  return { to: toLevel, left: total, total, site: { need: { ...need }, got: {} } };
}

/** What a site is still short of: each good that has not all come, and how much of it. */
export function siteShort(w: Work): Cost {
  const out: Cost = {};
  if (!w.site) return out;
  for (const [id, n] of Object.entries(w.site.need)) {
    const short = n - (w.site.got[id] ?? 0);
    if (short > 0) out[id] = short;
  }
  return out;
}

/**
 * Move material to a site: up to `units` in all, from the stores in the order given (the nearest
 * first), only what the site is short of, and no more than a store holds. Returns what was moved.
 * `gave`, when given, gets each store that gave anything, in the order they did.
 */
export function deliverToSite(
  w: Work,
  from: readonly ResourceStore[],
  units: number,
  gave?: ResourceStore[],
): number {
  const site = w.site;
  if (!site) return 0;
  let moved = 0;
  for (const store of from) {
    let gives = 0;
    for (const [id, short] of Object.entries(siteShort(w))) {
      const room = units - moved;
      if (!(room > 0)) break;
      const n = store.take(id, Math.min(short, room), false, true);
      if (n > 0) {
        site.got[id] = (site.got[id] ?? 0) + n;
        moved += n;
        gives += n;
      }
    }
    if (gives > 0) gave?.push(store);
  }
  w.left = costUnits(siteShort(w));
  return moved;
}

/** Advance a work by `gameDt` game seconds; true when it is done. A site ignores the time. */
export function advanceWork(w: Work, gameDt: number): boolean {
  if (w.site) return w.left <= DONE_EPSILON;
  if (gameDt > 0) w.left = Math.max(0, w.left - gameDt);
  return w.left <= DONE_EPSILON;
}

/** How far a work has come: 0 when it starts, 1 when it is done. */
export function workProgress(w: Work): number {
  if (!(w.total > 0)) return 1;
  return Math.min(1, Math.max(0, 1 - w.left / w.total));
}

/** Game hours a timed work has left, under the day length now; 0 for a site, which has no hours. */
export function hoursLeft(w: Work): number {
  if (w.site) return 0;
  return w.left / (daySeconds() / 24);
}

/** A work as a save holds it: a copy, or null when there is none. */
export function workToJSON(w: Work | null | undefined): Work | null {
  if (!w) return null;
  const j: Work = { to: w.to, left: w.left, total: w.total };
  if (w.council) j.council = true;
  if (w.site) j.site = { need: { ...w.site.need }, got: { ...w.site.got } };
  return j;
}

/** Whether `v` is a cost of finite non-negative numbers. */
function isCost(v: unknown): v is Cost {
  return (
    !!v &&
    typeof v === 'object' &&
    Object.values(v).every((n) => typeof n === 'number' && Number.isFinite(n) && n >= 0)
  );
}

/** A site read from a save (see `workFromJSON`). */
function siteFromJSON(to: unknown, site: unknown, level: number, max: number): Work | null {
  if (typeof to !== 'number' || (to !== level && to !== level + 1) || to > max) return null;
  if (!site || typeof site !== 'object') return null;
  const { need, got } = site as Record<string, unknown>;
  if (!isCost(need) || !isCost(got)) return null;
  for (const [id, n] of Object.entries(got)) if (n > (need[id] ?? 0)) return null;
  const w: Work = {
    to,
    left: 0,
    total: costUnits(need),
    site: { need: { ...need }, got: { ...got } },
  };
  w.left = costUnits(siteShort(w));
  return w;
}

/**
 * A work read from a save for a building at `level`: null for none, and for anything that is not
 * a work towards `level + 1` (at most `max`) with a positive time. The time left is kept within
 * the work's time. A site may also wait at `level` itself, as a new placement does; its numbers
 * come from its `need` and `got`, which must be costs of finite non-negative numbers, `got` never
 * above `need`.
 */
export function workFromJSON(v: unknown, level: number, max = Infinity): Work | null {
  if (!v || typeof v !== 'object') return null;
  const { to, left, total, site, council } = v as Record<string, unknown>;
  if (site !== undefined) return siteFromJSON(to, site, level, max);
  if (typeof to !== 'number' || typeof left !== 'number' || typeof total !== 'number') return null;
  if (to !== level + 1 || to > max) return null;
  if (!Number.isFinite(total) || !(total > 0) || !Number.isFinite(left)) return null;
  const w: Work = { to, left: Math.min(total, Math.max(0, left)), total };
  if (council === true) w.council = true;
  return w;
}

/** What `onUpgraded` reports when a level rises: what rose, where it stands, how big, and to what. */
export interface Upgraded {
  kind: 'station' | 'works' | 'house';
  /** the footprint's corner tile */
  x: number;
  y: number;
  /** the footprint's width along x and depth along y, in tiles */
  w: number;
  h: number;
  name: string;
  level: number;
  /** the town council's own upgrade: no chime and no notice */
  council?: true;
}

/** A work under way where it stands, for the bars drawn over the world. */
export interface WorkSite {
  x: number;
  y: number;
  w: number;
  h: number;
  /** 0 .. 1 (`workProgress`) */
  progress: number;
}
