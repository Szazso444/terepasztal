/**
 * Where one line passes over another. Derived from the pieces, the roads and the ground, never
 * saved: at their crossing the upper line stands the least whole number of levels over its own bed
 * that clears what runs below at its own height (`riseOver`), and ramps down over plain straight
 * tiles each side (`rampTiles`); crossings close together share one hump. The tube is above the
 * guideway, the guideway above rails and roads, and of two of a kind the piece's first line is
 * above. A crossing with no room for its ramps stays on the level, where the trains of the two
 * lines wait for each other.
 */
import { Dir, DIR_DX, DIR_DY, opposite } from '../engine/iso';
import { levelAt, type Elevated } from './elevation';
import {
  MAX_RISE,
  rampLength,
  rampShare,
  rampTiles,
  riseOver,
  type Lower,
  type UpperLine,
} from './clearance';
import { baseLevel, type BedsUnder, type DeckAt } from './railProfile';
import { portClass, type TrackClass, type TrackGraph, type TrackPiece } from './track';

/** The stretch of one line a hump carries at its full height, along its axis, and that height. */
export interface Hump {
  from: number;
  to: number;
  rise: number;
  /** tiles of each ramp where it is longer than `rampTiles` gives: a guideway built under since */
  ramp?: number;
}
export interface Overpasses {
  /** by tile key, where a line passes over another, the level its bed stands at there */
  decks: ReadonlyMap<number, number>;
  /** by `humpKey`, every tile whose bed a hump shapes along that axis */
  humps: ReadonlyMap<number, Hump>;
  /** the tiles a line stands off its own bed on: crossings, between them and the ramps */
  raised: ReadonlySet<number>;
  /**
   * by tile key, the passages that stay on the level for want of room, and how many more straight
   * tiles their ramps need; 0 where what runs below stands too high for any rise
   */
  short: ReadonlyMap<number, number>;
  /** by tile key of a passage short of room, the first tile in the way of its ramps */
  stopped: ReadonlyMap<number, number>;
  /**
   * by `humpKey`, the tiles a line passes over another on: no platform there carries it, so its own
   * bed takes no notice of one
   */
  passes: ReadonlySet<number>;
}
export const NO_OVERPASSES: Overpasses = {
  decks: new Map(),
  humps: new Map(),
  raised: new Set(),
  short: new Map(),
  stopped: new Map(),
  passes: new Set(),
};
/** The key of tile `k` for the line that runs along x, or along y. */
export const humpKey = (k: number, alongX: boolean) => k * 2 + (alongX ? 0 : 1);

/** What the plan asks of everything that is not track or ground. */
export interface OverpassGround {
  /** no ramp may stand here: a station or its platform tiles, a raised platform, a tunnel or a cut */
  stays?: (x: number, y: number) => boolean;
  /** no line passes over another here: a station or its platform tiles, or a tunnel */
  flat?: (x: number, y: number) => boolean;
  /** no longer ramp than `rampTiles` may stand here: what is on the tile stands as high already */
  cramped?: (x: number, y: number) => boolean;
  /** a road crosses the tile */
  road?: (x: number, y: number) => boolean;
  /** what the beds are read from, as `railProfile` reads it */
  bridge?: (x: number, y: number) => boolean;
  drilled?: BedsUnder;
  deck?: DeckAt;
}

const alongX = (d: Dir) => d === Dir.E || d === Dir.W;
const isUpper = (c: TrackClass | undefined): c is UpperLine => c === 'maglev' || c === 'hyperloop';

/** Which line passes over what on a piece: the upper one, its link and what runs below. */
export interface Passage {
  line: UpperLine;
  /** the index of the upper line's link in the piece */
  link: 0 | 1;
  lower: Lower;
}
/**
 * What a guideway or a tube passes over: a line, a road, or a `deck`, a bare platform raised under
 * it since it was built, whose height it takes on ramps of its own.
 */
type Below = Lower | 'deck';
/**
 * The passage over a platform of a straight guideway or tube built under since (`eased`), where the
 * platform has a height stored and no road on it; null elsewhere.
 */
function onDeck(p: TrackPiece, deck: number | undefined): Omit<Passage, 'lower'> | null {
  if (!p.eased || deck === undefined || p.kind !== 'straight' || !isUpper(p.cls)) return null;
  return p.links.length === 1 ? { line: p.cls, link: 0 } : null;
}
/** The passage a piece asks for, `road` saying whether a road crosses its tile; null for none. */
export function passingOver(p: TrackPiece | undefined, road = false): Passage | null {
  if (!p || p.unit) return null;
  if (p.kind === 'straight')
    return road && isUpper(p.cls) && p.links.length === 1
      ? { line: p.cls, link: 0, lower: 'road' }
      : null;
  if (p.kind !== 'crossing' || !p.cls2 || p.links.length < 2) return null;
  const [a, b] = [p.cls, p.cls2];
  if (a === 'hyperloop') return { line: a, link: 0, lower: b };
  if (b === 'hyperloop') return { line: b, link: 1, lower: a };
  if (a === 'maglev') return { line: a, link: 0, lower: b };
  if (b === 'maglev') return { line: b, link: 1, lower: a };
  return null;
}

interface Candidate extends Omit<Passage, 'link' | 'lower'> {
  lower: Below;
  k: number;
  x: number;
  y: number;
  /** the way the upper line runs */
  dir: Dir;
  /** the levels it must rise, as last worked out */
  rise: number;
}

export function planOverpasses(
  map: Elevated,
  track: TrackGraph,
  ground: OverpassGround = {},
): Overpasses {
  const {
    stays = () => false,
    flat = () => false,
    road = () => false,
    cramped = () => false,
  } = ground;
  let candidates: Candidate[] = [];
  for (const [k, p] of track.pieces) {
    // what runs below the ground passes over nothing
    if (p.bore && p.bore !== 'ramp') continue;
    const x = k % map.w,
      y = Math.floor(k / map.w),
      over = passingOver(p, p.kind === 'straight' && isUpper(p.cls) && road(x, y)),
      decked = over ? null : onDeck(p, ground.deck?.(x, y)),
      pass = over ?? (decked && { ...decked, lower: 'deck' as const });
    if (pass && !flat(x, y))
      candidates.push({
        k,
        x,
        y,
        line: pass.line,
        lower: pass.lower,
        dir: p.links[pass.link][0],
        rise: 0,
      });
  }
  if (!candidates.length) return NO_OVERPASSES;

  const own = new Set(candidates.map((c) => humpKey(c.k, alongX(c.dir)))),
    /** a platform under the line along x or y on (bx, by) that carries it */
    carries = (x: boolean) => (bx: number, by: number) =>
      !!ground.bridge?.(bx, by) && !own.has(humpKey(by * map.w + bx, x)),
    levels = new Map<number, number>(),
    /** the bed of the line along x or y through tile `k`, its hump apart */
    base = (k: number, x: boolean) => {
      const key = humpKey(k, x);
      let level = levels.get(key);
      if (level === undefined)
        levels.set(
          key,
          (level = baseLevel(
            map,
            track,
            k % map.w,
            Math.floor(k / map.w),
            x ? 'x' : 'y',
            carries(x),
            ground.drilled,
            ground.deck,
          )),
        );
      return level;
    };
  let humps = new Map<number, Hump>(),
    raised = new Set<number>(),
    decks = new Map<number, number>();
  const short = new Map<number, number>(),
    stopped = new Map<number, number>();
  // a line's rise depends on the humps of what runs below it: worked out until nothing changes.
  // Rises only grow and candidates only drop out, so it ends
  for (let round = 0; round <= MAX_RISE * 2; round++) {
    let changed = false;
    candidates = candidates.filter((c) => {
      if (c.lower === 'deck') {
        // the line stands on the deck, as much over its own bed as the deck was raised
        const rise = Math.min(MAX_RISE, ground.deck!(c.x, c.y)! - base(c.k, alongX(c.dir)));
        if (rise > c.rise) {
          c.rise = rise;
          changed = true;
        }
        return rise > 0;
      }
      const x = alongX(c.dir),
        // a road lies on the ground, or on the deck of its bridge with the line over it
        below =
          c.lower === 'road'
            ? ground.bridge?.(c.x, c.y)
              ? baseLevel(
                  map,
                  track,
                  c.x,
                  c.y,
                  x ? 'x' : 'y',
                  ground.bridge,
                  ground.drilled,
                  ground.deck,
                )
              : levelAt(map, c.x, c.y)
            : base(c.k, !x) + humpRise(humps.get(humpKey(c.k, !x)), x ? c.y : c.x),
        rise = riseOver(c.line, base(c.k, x), c.lower, below);
      if (rise === null) {
        short.set(c.k, 0);
        return !(changed = true);
      }
      if (rise > c.rise) {
        c.rise = rise;
        changed = true;
      }
      return true;
    });
    if (!changed && round) break;
    const built = build(candidates);
    humps = built.humps;
    raised = built.raised;
    decks = built.decks;
    candidates = built.kept;
  }
  const passes = new Set(
    candidates.filter((c) => decks.has(c.k)).map((c) => humpKey(c.k, alongX(c.dir))),
  );
  return { decks, humps, raised, short, stopped, passes };

  /** Is the line `c` runs on reached on tile `k`, heading `d`? */
  function onward(p: TrackPiece | undefined, d: Dir, line: UpperLine): boolean {
    const back = opposite(d);
    return !!p && p.links.some((l) => l.includes(back)) && portClass(p, back) === line;
  }
  /** May a hump of `line` stand on the tile: a plain straight, or a crossing it runs under? */
  function takes(k: number, d: Dir, line: UpperLine, long: boolean): boolean {
    const x = k % map.w,
      y = Math.floor(k / map.w),
      p = track.get(x, y);
    if (!p || p.unit || stays(x, y) || (long && cramped(x, y))) return false;
    if (p.kind === 'straight') return p.links.length === 1 && p.links[0].includes(d);
    const pass = passingOver(p);
    return !!pass && !p.links[pass.link].includes(d) && onward(p, d, line);
  }
  /** The tiles of `c`'s line outwards heading `d`, at most `n` of them, while the line runs on. */
  function walk(c: Candidate, d: Dir, n: number): number[] {
    const out: number[] = [];
    let x = c.x,
      y = c.y;
    for (let i = 0; i < n; i++) {
      x += DIR_DX[d];
      y += DIR_DY[d];
      if (!onward(track.get(x, y), d, c.line)) break;
      out.push(track.key(x, y));
    }
    return out;
  }
  /** The humps the candidates ask for, those without room left out. */
  function build(all: Candidate[]) {
    const out = {
      humps: new Map<number, Hump>(),
      raised: new Set<number>(),
      decks: new Map<number, number>(),
      kept: [] as Candidate[],
    };
    const at = new Map(all.map((c) => [humpKey(c.k, alongX(c.dir)), c])),
      done = new Set<Candidate>();
    /** The crossings that share a hump with `first`, its ramps the longer ones or not. */
    function shape(first: Candidate, long: boolean) {
      const ramps = (rise: number) =>
          long && rise ? rampLength(first.line, rise) : rampTiles(rise),
        x = alongX(first.dir),
        axis: Dir[] = x ? [Dir.W, Dir.E] : [Dir.N, Dir.S],
        group = [first];
      let rise = first.rise;
      // every crossing whose ramps would run into these shares their hump, at the highest rise
      for (let grew = true; grew;) {
        grew = false;
        for (const c of group)
          for (const d of axis)
            for (const [i, k] of walk(c, d, ramps(rise) + ramps(MAX_RISE)).entries()) {
              const other = at.get(humpKey(k, x));
              if (!other || done.has(other) || group.includes(other)) continue;
              if (i >= ramps(rise) + ramps(other.rise)) continue;
              group.push(other);
              rise = Math.max(rise, other.rise);
              grew = true;
            }
      }
      const where = group.map((c) => (x ? c.x : c.y)),
        n = ramps(rise),
        hump: Hump = {
          from: Math.min(...where),
          to: Math.max(...where),
          rise,
          ...(long && rise && { ramp: n }),
        },
        /** how far past the hump's full height tile `t` of the line lies */
        off = (t: number) => Math.max(hump.from - t, 0, t - hump.to),
        along = (k: number) => (x ? k % map.w : Math.floor(k / map.w)),
        members = new Set(group.map((c) => c.k)),
        tiles = new Map<number, Dir>();
      if (rise)
        for (const c of group)
          for (const d of axis)
            for (const k of walk(c, d, hump.to - hump.from + n + 1))
              if (off(along(k)) <= n + 1 && !members.has(k)) tiles.set(k, d);
      // the tiles the ramps want and cannot have, the first in the way counted with all beyond it
      let missing = 0,
        inWay: number | undefined;
      for (const c of group)
        for (const d of axis) {
          const line = walk(c, d, hump.to - hump.from + n),
            stop = line.findIndex(
              (k) => !members.has(k) && off(along(k)) <= n && !takes(k, d, first.line, long),
            );
          if (stop < 0) continue;
          inWay ??= line[stop];
          missing = Math.max(missing, n + 1 - off(along(line[stop])));
        }
      return { group, x, hump, n, off, along, members, tiles, missing, inWay };
    }
    for (const first of all) {
      if (done.has(first)) continue;
      // built under since: the longer ramps of a bridge where there is room for them
      let plan = shape(first, false);
      if (plan.group.some((c) => track.get(c.x, c.y)?.eased)) {
        const long = shape(first, true);
        if (!long.missing) plan = long;
      }
      const { group, x, hump, n, off, along, members, tiles, missing, inWay } = plan;
      for (const c of group) done.add(c);
      if (missing) {
        for (const c of group) {
          short.set(c.k, missing);
          stopped.set(c.k, inWay!);
        }
        continue;
      }
      const rise = hump.rise;
      for (const c of group) {
        out.kept.push(c);
        out.decks.set(c.k, base(c.k, x) + rise);
      }
      if (!rise) continue;
      for (const k of [...members, ...tiles.keys()]) {
        const key = humpKey(k, x),
          d = off(along(k));
        if (d > n && out.humps.has(key)) continue;
        out.humps.set(key, hump);
        if (d <= n) out.raised.add(k);
      }
    }
    return out;
  }
}

/** Tiles of each ramp of a hump. */
export const humpTiles = (hump: Hump) => hump.ramp ?? rampTiles(hump.rise);

/** The levels a hump lifts its line over its own bed at `t` along the axis. */
export function humpRise(hump: Hump | undefined, t: number): number {
  if (!hump) return 0;
  const off = Math.max(hump.from - t, 0, t - hump.to);
  return hump.rise * rampShare(off, humpTiles(hump) + 0.5);
}
