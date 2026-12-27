/**
 * The Hyperloop Tube's current and its travellers. It takes no wire: a straight stretch of tube is
 * live while a Tube Terminal standing on it is on the power poles' grid. A live stretch that joins
 * two passenger Stations far apart brings them long-distance travellers.
 */
import { DIR_DX, DIR_DY, opposite } from '../engine/iso';
import { portClass, type TrackGraph } from '../world/track';
import { depotTrackTiles, type Station } from './stations';
import { inGame } from './unlocks';

/** The tile keys of the tube that runs through a tile: one set a stretch, while the track stays. */
const RUNS = new WeakMap<TrackGraph, { version: number; runs: Map<number, ReadonlySet<number>> }>();

function runThrough(track: TrackGraph, x: number, y: number): ReadonlySet<number> {
  let kept = RUNS.get(track);
  if (kept?.version !== track.version)
    RUNS.set(track, (kept = { version: track.version, runs: new Map() }));
  const found = kept.runs.get(track.key(x, y));
  if (found) return found;
  const run = new Set<number>([track.key(x, y)]),
    start = track.get(x, y)!;
  // every side of the tile a tube leaves by: two where one tube runs, both where two cross
  for (const d of start.links.flat()) {
    if (portClass(start, d) !== 'hyperloop') continue;
    let cx = x,
      cy = y;
    while (track.connected(cx, cy, d)) {
      cx += DIR_DX[d];
      cy += DIR_DY[d];
      const piece = track.get(cx, cy)!,
        from = opposite(d);
      if (!piece.links.some((l) => l.includes(from)) || portClass(piece, from) !== 'hyperloop')
        break;
      run.add(track.key(cx, cy));
    }
  }
  // the tile where two tubes cross lies on both: it keeps a run of its own
  for (const k of run) {
    const p = track.pieces.get(k)!;
    if (p.cls !== 'hyperloop' || p.cls2 !== 'hyperloop' || k === track.key(x, y))
      kept.runs.set(k, run);
  }
  return run;
}

/** Does the tube on (x, y) carry current? False where no tube runs. */
export function tubeLive(
  track: TrackGraph,
  stations: readonly Station[],
  x: number,
  y: number,
  onGrid: (x: number, y: number) => boolean,
): boolean {
  if (track.get(x, y)?.cls !== 'hyperloop') return false;
  const run = runThrough(track, x, y);
  return stations.some(
    (s) =>
      s.def.gauge === 'hyperloop' &&
      !s.closed &&
      depotTrackTiles(s.def, s.x, s.y, s.rot).some((t) => run.has(track.key(t.x, t.y))) &&
      s.footprint().some((t) => onGrid(t.x, t.y)),
  );
}

/** How far apart, in tiles, two Stations on one stretch must be for travellers to ride between. */
export const LONG_RIDE = 40;
/** What a Station's passengers a week are multiplied by while long-distance travellers come. */
export const TRAVELLER_MUL = 3;

/** What the multipliers were last worked out from. */
const WORKED = new WeakMap<TrackGraph, unknown[]>();

/**
 * Long-distance travellers: set `travellerMul` on every passenger Station. A Station a pod can
 * call at, on a live stretch of tube that joins it to another such Station at least `LONG_RIDE`
 * tiles away with people living round it, gets `TRAVELLER_MUL`; every other gets 1, as all do while the tube is not in the
 * game. Derived, never saved: asked every step, it works anew only when the track, a Station, a
 * terminal or the current at a terminal has changed.
 */
export function boostTravellers(
  track: TrackGraph,
  stations: readonly Station[],
  onGrid: (x: number, y: number) => boolean,
): void {
  const from: unknown[] = [track.version];
  for (const s of stations) {
    if (s.def.id === 'station') from.push(s, s.closed, s.passengerPopulation > 0);
    else if (s.def.gauge === 'hyperloop')
      from.push(s, !s.closed && s.footprint().some((t) => onGrid(t.x, t.y)));
  }
  const was = WORKED.get(track);
  if (was && was.length === from.length && was.every((v, i) => v === from[i])) return;
  WORKED.set(track, from);
  const halts = stations.filter((s) => s.def.id === 'station');
  for (const s of halts) s.travellerMul = 1;
  if (!inGame('line:hyperloop')) return;
  // the platforms on the tube, by the stretch they lie on
  const runs = new Map<ReadonlySet<number>, { s: Station; x: number; y: number }[]>();
  for (const s of halts) {
    if (s.closed) continue;
    for (const g of s.gateTiles()) {
      if (!tubeLive(track, stations, g.x, g.y, onGrid)) continue;
      const run = runThrough(track, g.x, g.y);
      const list = runs.get(run) ?? [];
      list.push({ s, ...g });
      runs.set(run, list);
    }
  }
  for (const list of runs.values())
    for (const a of list)
      if (
        list.some(
          (b) =>
            b.s !== a.s &&
            b.s.passengerPopulation > 0 &&
            Math.abs(a.x - b.x) + Math.abs(a.y - b.y) >= LONG_RIDE,
        )
      )
        a.s.travellerMul = TRAVELLER_MUL;
}
