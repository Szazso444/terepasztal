/**
 * The current of the Hyperloop Tube. It takes no wire: a straight stretch of tube is live while a
 * Tube Terminal standing on it is on the power poles' grid.
 */
import { DIR_DX, DIR_DY, opposite } from '../engine/iso';
import type { TrackGraph } from '../world/track';
import { depotTrackTiles, type Station } from './stations';

/** The tile keys of the tube that runs through a tile, kept while the track stays as it is. */
const RUNS = new WeakMap<TrackGraph, { version: number; runs: Map<number, ReadonlySet<number>> }>();

function runThrough(track: TrackGraph, x: number, y: number): ReadonlySet<number> {
  let kept = RUNS.get(track);
  if (kept?.version !== track.version)
    RUNS.set(track, (kept = { version: track.version, runs: new Map() }));
  const found = kept.runs.get(track.key(x, y));
  if (found) return found;
  const run = new Set<number>([track.key(x, y)]);
  // a tube is straight, its own axis the first of its piece's links
  for (const d of track.get(x, y)!.links[0]) {
    let cx = x,
      cy = y;
    while (track.connected(cx, cy, d)) {
      cx += DIR_DX[d];
      cy += DIR_DY[d];
      const piece = track.get(cx, cy)!;
      if (piece.cls !== 'hyperloop' || !piece.links[0].includes(opposite(d))) break;
      run.add(track.key(cx, cy));
    }
  }
  for (const k of run) kept.runs.set(k, run);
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
