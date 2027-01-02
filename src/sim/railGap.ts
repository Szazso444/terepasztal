/**
 * Stations whose rails do not reach a depot. A piece turned the wrong way looks joined and is not,
 * so no train can come and nothing else says why: this finds the station and the tile to look at.
 */
import { DIR_DX, DIR_DY, DIRS, opposite, type Dir } from '../engine/iso';
import { networkOf, type TrackGraph } from '../world/track';
import type { Gauge } from '../data/content';
import { gaugeNetwork, gaugeOf } from './compat';
import type { Station } from './stations';

export interface RailGap {
  station: Station;
  /** the tile to look at: the piece that breaks the line, or the end of the rails that stop short */
  at: { x: number; y: number };
  /** `turned`: rails meet there and do not join; `short`: track is missing from there on */
  kind: 'turned' | 'short';
}

interface GapWorld {
  track: TrackGraph;
  readonly stations: readonly Station[];
  platformTiles(s: Station): { x: number; y: number }[];
}

type Spot = Pick<RailGap, 'at' | 'kind'>;

/**
 * Every station that stands on rails of its own no depot's rails join; none while there is no depot.
 * With a `gauge`, only that gauge's depots count, and only stations with track of its network: rails
 * of another gauge never join them, so mending track would not help there.
 */
export function railGaps(w: GapWorld, gauge?: Gauge): RailGap[] {
  const { track } = w;
  const keys = (s: Station) => w.platformTiles(s).map((t) => track.key(t.x, t.y));
  const network = gauge && gaugeNetwork(gauge);
  const ours = (t: { x: number; y: number }) => {
    const p = track.get(t.x, t.y);
    return !!p && (networkOf(p.cls) === network || (!!p.cls2 && networkOf(p.cls2) === network));
  };
  const depots = w.stations.filter((s) => s.def.depot && (!gauge || gaugeOf(s.def) === gauge));
  const gates = depots.flatMap(keys);
  if (!gates.length) return [];
  const joined = track.reach(gates);
  const out: RailGap[] = [];
  const parts: { tiles: Set<number>; spot: Spot }[] = [];
  for (const station of w.stations) {
    if (station.def.depot) continue;
    if (network && !w.platformTiles(station).some(ours)) continue;
    const seeds = keys(station);
    if (!seeds.length || seeds.some((k) => joined.has(k))) continue;
    let part = parts.find((p) => seeds.some((k) => p.tiles.has(k)));
    if (!part) {
      const tiles = track.reach(seeds);
      part = { tiles, spot: turned(track, tiles, joined) ?? short(track, tiles, joined) };
      parts.push(part);
    }
    out.push({ station, ...part.spot });
  }
  return out;
}

const tileOf = (track: TrackGraph, k: number) => ({ x: k % track.w, y: Math.floor(k / track.w) });

/** The piece that one line runs into and that does not take it; one at the depot's own rails first. */
function turned(track: TrackGraph, tiles: Set<number>, joined: Set<number>): Spot | null {
  let found: Spot | null = null;
  for (const k of tiles) {
    const a = tileOf(track, k);
    for (const d of DIRS) {
      const b = { x: a.x + DIR_DX[d], y: a.y + DIR_DY[d] };
      if (!track.inBounds(b.x, b.y) || !track.has(b.x, b.y)) continue;
      const other = track.key(b.x, b.y);
      if (tiles.has(other)) continue;
      const out = track.opensTo(a.x, a.y, d);
      const back = track.opensTo(b.x, b.y, opposite(d));
      // side by side, or both open and of lines that never join: the second is a break as well
      if (!out && !back) continue;
      const spot: Spot = { at: out && !back ? b : a, kind: 'turned' };
      if (joined.has(other)) return spot;
      found ??= spot;
    }
  }
  return found;
}

/** The end of the station's rails nearest to the depot's. */
function short(track: TrackGraph, tiles: Set<number>, joined: Set<number>): Spot {
  const goals = [...joined].map((k) => tileOf(track, k));
  const all = [...tiles].map((k) => tileOf(track, k));
  const ends = all.filter((t) =>
    DIRS.some((d: Dir) => track.opensTo(t.x, t.y, d) && !track.connected(t.x, t.y, d)),
  );
  let at = all[0];
  let best = Infinity;
  for (const t of ends.length ? ends : all)
    for (const g of goals) {
      const far = Math.abs(t.x - g.x) + Math.abs(t.y - g.y);
      if (far < best) {
        best = far;
        at = t;
      }
    }
  return { at, kind: 'short' };
}
