import type { Builder } from '../sim/build';
import { planOverpasses } from '../world/overpass';
import { railProfile, type RailBed } from '../world/railProfile';
import { makePiece, TrackGraph, type TrackClass, type TrackKind } from '../world/track';

/** How far past the pieces in hand the track that is there already is looked at, tiles. */
const AROUND = 20;

/**
 * The beds of the tiles whose guideway or tube would stand off the ground with the pieces of
 * `ghosts` laid, by their frames, on the track there is: the ramps on standing line as well as those
 * in hand.
 */
export function overpassAhead(
  builder: Builder,
  ghosts: readonly { x: number; y: number; frame: string }[],
): Map<number, RailBed> {
  const out = new Map<number, RailBed>(),
    laid = ghosts.flatMap((g) => {
      const m = /^track\/(straight|crossing)_([a-z]+)(?:_([a-z]+))?_(\d)$/.exec(g.frame);
      return m ? [{ ...g, kind: m[1] as TrackKind, cls: m[2], cls2: m[3], rot: Number(m[4]) }] : [];
    });
  if (!laid.some((p) => [p.cls, p.cls2].some((c) => c === 'maglev' || c === 'hyperloop')))
    return out;
  const { map, track } = builder,
    near = new TrackGraph(map.w, map.h),
    xs = laid.map((p) => p.x),
    ys = laid.map((p) => p.y);
  for (let y = Math.min(...ys) - AROUND; y <= Math.max(...ys) + AROUND; y++)
    for (let x = Math.min(...xs) - AROUND; x <= Math.max(...xs) + AROUND; x++) {
      const p = track.get(x, y);
      if (p) near.set(x, y, p);
    }
  for (const p of laid)
    if (near.inBounds(p.x, p.y))
      near.set(
        p.x,
        p.y,
        makePiece(p.kind, p.rot, p.cls as TrackClass, p.cls2 as TrackClass | undefined),
      );
  const beds = railProfile(
    map,
    near,
    (x, y) => !!builder.bridgeAt(x, y),
    builder.underground,
    (x, y) => builder.bridgeAt(x, y)?.deck,
    planOverpasses(map, near, builder.overpassGround()),
  );
  // a line that stands off the ground today and is not laid anew is there to see already
  const today = builder.overpasses().raised,
    anew = new Set(laid.map((p) => near.key(p.x, p.y)));
  for (const [k, bed] of beds) if (bed.raised && (anew.has(k) || !today.has(k))) out.set(k, bed);
  return out;
}
