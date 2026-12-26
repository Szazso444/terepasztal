/**
 * Where the Maglev Guideway rises over a railway. Derived from the pieces and the ground, never
 * saved: at their crossing the guideway stands `OVERPASS_LEVELS` over its own ground and ramps
 * down over `RAMP_TILES` straight tiles each side; crossings close together share one hump. A
 * crossing with no room for its ramps stays on the level, where the trains of the two lines wait
 * for each other.
 */
import { Dir, DIR_DX, DIR_DY, opposite } from '../engine/iso';
import { levelAt, type Elevated } from './elevation';
import { OVERPASS_LEVELS, RAMP_TILES, rampShare, SHARED_HUMP } from './clearance';
import { portClass, type TrackGraph, type TrackPiece } from './track';

export interface Overpasses {
  /** by tile key, the crossings the guideway passes over and the level its bed stands at there */
  decks: ReadonlyMap<number, number>;
  /**
   * by tile key, every tile whose bed a hump shapes: the first and last crossing it carries, along
   * the guideway's axis
   */
  humps: ReadonlyMap<number, { from: number; to: number }>;
  /** the tiles the bed stands off the ground on: the crossings, between them and the ramps */
  raised: ReadonlySet<number>;
}
export const NO_OVERPASSES: Overpasses = { decks: new Map(), humps: new Map(), raised: new Set() };

/** What the plan asks of everything that is not track or ground. */
export interface OverpassGround {
  /** the guideway cannot be lifted here: a station, a raised platform, a tunnel or a cut */
  stays?: (x: number, y: number) => boolean;
  /** no overpass stands on this crossing: a bridge platform or a tunnel */
  flat?: (x: number, y: number) => boolean;
}

/** A crossing piece of the guideway and a rail line: the one that rises where it has room. */
export function isGuidewayOverRail(p: TrackPiece | undefined): boolean {
  return (
    p?.kind === 'crossing' &&
    p.cls === 'maglev' &&
    !!p.cls2 &&
    p.cls2 !== 'maglev' &&
    p.cls2 !== 'hyperloop'
  );
}

/** Does the guideway run on into `p`, reached heading `d`? */
function onward(p: TrackPiece | undefined, d: Dir): boolean {
  const back = opposite(d);
  return !!p && p.links.some((l) => l.includes(back)) && portClass(p, back) === 'maglev';
}

/** A straight of guideway a ramp or a hump may stand on. */
function plain(p: TrackPiece | undefined, d: Dir): boolean {
  return !!p && !p.unit && p.cls === 'maglev' && p.links.length === 1 && p.links[0].includes(d);
}

export function planOverpasses(
  map: Elevated,
  track: TrackGraph,
  ground: OverpassGround = {},
): Overpasses {
  const { stays = () => false, flat = () => false } = ground;
  const candidates = new Set<number>();
  for (const [k, p] of track.pieces)
    if (isGuidewayOverRail(p) && !flat(k % map.w, Math.floor(k / map.w))) candidates.add(k);
  if (!candidates.size) return NO_OVERPASSES;
  const decks = new Map<number, number>(),
    humps = new Map<number, { from: number; to: number }>(),
    raised = new Set<number>(),
    done = new Set<number>();
  for (const first of candidates) {
    if (done.has(first)) continue;
    // the crossings one hump carries, found outwards from the first along the guideway's axis
    const axis = track.pieces.get(first)!.links[0],
      group = [first];
    let room = true;
    for (let i = 0; i < group.length; i++)
      for (const d of axis) {
        const walked: number[] = [];
        let x = group[i] % map.w,
          y = Math.floor(group[i] / map.w);
        for (let step = 1; step < SHARED_HUMP; step++) {
          x += DIR_DX[d];
          y += DIR_DY[d];
          const k = track.key(x, y),
            q = track.get(x, y);
          if (candidates.has(k) && q?.links[0].includes(d)) {
            if (!group.includes(k)) {
              // the tiles between the two carry the hump as a ramp does
              if (walked.some((w) => !takes(w, d))) room = false;
              group.push(k);
            }
            break;
          }
          // the guideway ends here
          if (!onward(q, d)) break;
          if (step <= RAMP_TILES && !takes(k, d)) room = false;
          walked.push(k);
        }
      }
    for (const k of group) done.add(k);
    if (!room) continue;
    const alongX = axis[0] === Dir.E || axis[0] === Dir.W,
      at = group.map((k) => (alongX ? k % map.w : Math.floor(k / map.w))),
      hump = { from: Math.min(...at), to: Math.max(...at) };
    for (const k of group)
      decks.set(k, levelAt(map, k % map.w, Math.floor(k / map.w)) + OVERPASS_LEVELS);
    // along the guideway itself, and one tile past the ramp's foot as well, so that the bed reads
    // the same from both sides of it
    const mark = (k: number) => {
      const t = alongX ? k % map.w : Math.floor(k / map.w),
        off = Math.max(hump.from - t, 0, t - hump.to);
      if (off > RAMP_TILES && humps.has(k)) return;
      humps.set(k, hump);
      if (off <= RAMP_TILES) raised.add(k);
    };
    for (const from of group) {
      mark(from);
      for (const d of axis) {
        let x = from % map.w,
          y = Math.floor(from / map.w);
        for (;;) {
          x += DIR_DX[d];
          y += DIR_DY[d];
          const t = alongX ? x : y;
          if (t < hump.from - RAMP_TILES - 1 || t > hump.to + RAMP_TILES + 1) break;
          if (!onward(track.get(x, y), d)) break;
          mark(track.key(x, y));
        }
      }
    }
  }
  return { decks, humps, raised };

  /** May a hump stand on the tile: a plain straight of the guideway with nothing in its way? */
  function takes(k: number, d: Dir) {
    const x = k % map.w,
      y = Math.floor(k / map.w);
    return plain(track.get(x, y), d) && !stays(x, y);
  }
}

/** The level the guideway's bed stands at on the middle of tile `k`: its ground and the hump. */
export function bedOnHump(map: Elevated, track: TrackGraph, plan: Overpasses, k: number): number {
  const x = k % map.w,
    y = Math.floor(k / map.w),
    hump = plan.humps.get(k);
  if (!hump) return levelAt(map, x, y);
  const [d] = track.pieces.get(k)!.links[0],
    t = d === Dir.E || d === Dir.W ? x : y,
    off = Math.max(hump.from - t, 0, t - hump.to);
  return levelAt(map, x, y) + OVERPASS_LEVELS * rampShare(off);
}
