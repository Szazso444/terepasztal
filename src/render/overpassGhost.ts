import type { Builder } from '../sim/build';
import { planOverpasses } from '../world/overpass';
import { railProfile, type RailBed } from '../world/railProfile';
import { makePiece, TrackGraph, type TrackClass, type TrackKind } from '../world/track';

/** How far past the pieces in hand the track that is there already is looked at, tiles. */
const AROUND = 20;

/**
 * The beds of the tiles whose guideway or tube would stand off the ground with the pieces of
 * `ghosts` laid, by their frames, on the track there is: the ramps on standing line as well as those
 * in hand. `roads` are the tiles a road in hand would lie on.
 */
export function overpassAhead(
  builder: Builder,
  ghosts: readonly { x: number; y: number; frame: string }[],
  roads: readonly { x: number; y: number }[] = [],
  platforms: readonly { x: number; y: number; defId: string }[] = [],
  /** the tiles of a standing bridge about to be raised */
  raise: readonly { x: number; y: number }[] = [],
): Map<number, RailBed> {
  const out = new Map<number, RailBed>(),
    laid = ghosts.flatMap((g) => {
      const m = /^track\/(straight|crossing)_([a-z]+)(?:_([a-z]+))?_(\d)$/.exec(g.frame);
      return m ? [{ ...g, kind: m[1] as TrackKind, cls: m[2], cls2: m[3], rot: Number(m[4]) }] : [];
    });
  const over = (c: string | undefined) => c === 'maglev' || c === 'hyperloop',
    under = [...roads, ...platforms, ...raise];
  if (
    !laid.some((p) => over(p.cls) || over(p.cls2)) &&
    !under.some((r) => over(builder.track.get(r.x, r.y)?.cls))
  )
    return out;
  // what is built under a line is judged in a world that has it built (`previewBuiltUnder`)
  const after = raise.length
      ? builder.previewRaised(raise[0].x, raise[0].y)
      : under.length
        ? builder.previewBuiltUnder(roads, platforms)
        : builder,
    { map, track } = after,
    near = new TrackGraph(map.w, map.h),
    xs = [...laid, ...under].map((p) => p.x),
    ys = [...laid, ...under].map((p) => p.y);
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
    laid.length ? near : track,
    (x, y) => !!after.bridgeAt(x, y),
    after.underground,
    (x, y) => after.bridgeAt(x, y)?.deck,
    // with no track in hand it is the very plan the building would leave
    laid.length ? planOverpasses(map, near, after.overpassGround()) : after.overpasses(),
  );
  // a line that stands off the ground today and is not laid anew is there to see already
  const today = builder.overpasses().raised,
    anew = new Set(laid.map((p) => near.key(p.x, p.y)));
  for (const [k, bed] of beds)
    // what rises on longer ramps than today is told whole; the renderer passes over what is alike
    if (bed.raised && (under.length || anew.has(k) || !today.has(k))) out.set(k, bed);
  return out;
}
