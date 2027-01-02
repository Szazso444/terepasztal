// Where a switch held in the hand joins track that stands: the ghost moves there. Two turn legs
// meet head on, when the lines they leave are 2n − 1 rows apart (each leg reaches n − 0.5 across),
// or with straights of the held line between them when the lines are further apart. On closer lines,
// down to neighbouring ones, two switches of one line that face each other run into each other as
// one S (the `join` forms, trackGeom.ts). A port of the held switch also snaps to an open track end.
// Only the place changes, never the turn the player holds, and nothing that stands is moved.

import { DIRS, DIR_DX, DIR_DY, opposite, type Dir } from '../engine/iso';
import {
  CLASS_N,
  classesJoin,
  footprintOf,
  isUnitKind,
  portClass,
  type TrackGraph,
  type TrackItem,
} from '../world/track';
import {
  facingSwitch,
  isNear,
  joinSpans,
  nearAnchor,
  unitDef,
  type UnitKind,
} from '../world/trackGeom';
import type { Builder, LinePiece, PlacementCheck } from './build';

/** A way out of a tile: the tile's place and the edge the rail leaves by. */
export interface Port {
  x: number;
  y: number;
  out: Dir;
}
export interface SwitchPorts {
  /** the toe and the far end of the straight road */
  through: Port[];
  /** where the turns leave the block */
  legs: Port[];
}

/** The ways out of a switch block with its anchor at (0,0), its turns laid as turns. */
export function switchPorts(kind: 'switch' | 'switch3', n: number, rot: number): SwitchPorts {
  const def = unitDef(kind as UnitKind, n, rot);
  const port = (route: number, end: 'in' | 'out'): Port => {
    const seq = def.routes[route].members;
    const m = def.members[seq[end === 'in' ? 0 : seq.length - 1]];
    const link = m.links.find((l) => l.route === route)!;
    return { x: m.dx, y: m.dy, out: link[end] };
  };
  return {
    through: [port(0, 'in'), port(0, 'out')],
    legs: def.routes.slice(1).map((_, i) => port(i + 1, 'out')),
  };
}

/** A join the held switch can make: its anchor, and everything that would be laid for it. */
export interface SwitchSnap {
  x: number;
  y: number;
  /** straights between the two legs first, the switch last */
  pieces: Extract<LinePiece, { kind: 'track' }>[];
  /** `pieces` with what they need under them, as they are laid */
  laid: LinePiece[];
  check: PlacementCheck;
}

interface Candidate {
  x: number;
  y: number;
  gap: Port[];
  /** 0 two legs, and the held switch carries a line on; 1 two legs; 2 an open track end */
  tier: number;
  dist: number;
  /** how far the held switch leaves the line it is held on, in tiles */
  off: number;
  /** its turn meets another: it needs its full block there */
  turn?: boolean;
}

/**
 * The join nearest to the pointer's tile (px, py) that can be built, no further from it than the
 * switch is wide; null when the switch is better left where the pointer holds it.
 * `under` adds to the rails what they need to stand on, such as a bridge's platforms over water;
 * the place is judged with it.
 */
export function snapSwitch(
  builder: Builder,
  px: number,
  py: number,
  item: TrackItem,
  rot: number,
  under: (pieces: SwitchSnap['pieces']) => LinePiece[] = (pieces) => pieces,
): SwitchSnap | null {
  if (item.kind !== 'switch' && item.kind !== 'switch3') return null;
  if (!isUnitKind(item.kind, item.cls)) return null;
  const n = CLASS_N[item.cls];
  const track = builder.track;
  const held = switchPorts(item.kind, n, rot);
  const heldPorts = [
    ...held.through.map((p) => ({ ...p, leg: false })),
    ...held.legs.map((p) => ({ ...p, leg: true })),
  ];
  const { ends, legs } = openEnds(track, px, py, 4 * n + 2);
  // does a port of the held switch, anchored at (x, y), meet an end that stands?
  const meets = (x: number, y: number, p: Port) =>
    ends.has(portKey(x + p.x + DIR_DX[p.out], y + p.y + DIR_DY[p.out], opposite(p.out), track.w));
  // the held switch joins something where it is: an open end alone does not pull it away
  const narrowAt = (x: number, y: number) =>
    item.kind === 'switch' && isNear(n, track.switchPlace(x, y, rot, item.cls).form);
  const settled = heldPorts.some((p) => meets(px, py, p) && !(p.leg && narrowAt(px, py)));
  // held in a line of its own, it leaves it only for a place where it carries a line on as well
  const inLine = held.through.some((p) => meets(px, py, p));
  const alongX = DIR_DX[held.through[0].out] !== 0;
  const offLine = (x: number, y: number) => Math.abs(alongX ? y - py : x - px);

  const found: Candidate[] = [];
  for (const [key, end] of ends) {
    if (!classesJoin(item.cls, end.cls)) continue;
    const isLeg = legs.has(key);
    for (const p of heldPorts) {
      if (p.out !== opposite(end.out)) continue;
      const toLeg = isLeg && p.leg;
      if (!toLeg && settled) continue;
      for (let k = 0; k <= (toLeg ? n : 0); k++) {
        const gap = Array.from({ length: k }, (_, i) => ({
          x: end.x + DIR_DX[end.out] * (i + 1),
          y: end.y + DIR_DY[end.out] * (i + 1),
          out: end.out,
        }));
        const x = end.x + DIR_DX[end.out] * (k + 1) - p.x;
        const y = end.y + DIR_DY[end.out] * (k + 1) - p.y;
        const dist = Math.max(Math.abs(x - px), Math.abs(y - py));
        if (dist > n) continue;
        const carries = toLeg && held.through.some((q) => meets(x, y, q));
        // rails in between are only offered where a second line asks for them
        if ((k > 0 || (toLeg && inLine)) && !carries) continue;
        const tier = toLeg ? (carries ? 0 : 1) : 2;
        found.push({ x, y, gap, tier, dist, off: offLine(x, y), turn: p.leg });
      }
    }
  }
  // the places where the held switch would face one that stands and run into it
  if (item.kind === 'switch')
    for (const s of plainSwitches(track, px, py, 3 * n, item.cls))
      for (const d of joinSpans(n)) {
        const f = facingSwitch(n, s.rot, d);
        if (f.rot !== rot) continue;
        const near = d < n,
          own = near ? nearAnchor(n, s.rot, d) : { dx: 0, dy: 0 },
          mine = near ? nearAnchor(n, rot, d) : { dx: 0, dy: 0 },
          x = s.x + own.dx + f.dx - mine.dx,
          y = s.y + own.dy + f.dy - mine.dy,
          dist = Math.max(Math.abs(x - px), Math.abs(y - py));
        if (dist > n) continue;
        const other = near
          ? track.nearPartner(x, y, rot, item.cls)
          : track.joinAt(x, y, rot, item.cls);
        if (!other || (near && !('form' in other && other.form === `join${d}`))) continue;
        const carries = held.through.some((q) => meets(x, y, q));
        if (inLine && !carries) continue;
        found.push({ x, y, gap: [], tier: carries ? 0 : 1, dist, off: offLine(x, y) });
      }
  found.sort(
    (a, b) => a.tier - b.tier || a.dist - b.dist || a.off - b.off || a.gap.length - b.gap.length,
  );
  for (const c of found) {
    const pieces: SwitchSnap['pieces'] = c.gap.map((g) => ({
      kind: 'track',
      x: g.x,
      y: g.y,
      item: { kind: 'straight', cls: item.cls },
      rot: DIR_DX[g.out] ? 1 : 0,
    }));
    pieces.push({ kind: 'track', x: c.x, y: c.y, item, rot });
    // a straight that stands on a gap tile would be skipped by the line: the gap must be bare
    // (asked before the line is judged, which copies the whole world)
    const site =
      item.kind === 'switch'
        ? track.switchPlace(c.x, c.y, rot, item.cls)
        : { ...c, form: undefined };
    if (c.turn && isNear(n, site.form)) continue;
    const freed = builder.freedBy(c.x, c.y, item, rot);
    const taken = [...c.gap, ...footprintOf(site.x, site.y, item.kind, rot, item.cls, site.form)];
    if (taken.some((g) => track.has(g.x, g.y) && !freed.some((f) => f.x === g.x && f.y === g.y)))
      continue;
    const laid = under(pieces),
      line = builder.checkLine(laid);
    // the rules decide where it may snap; a short stock shows there, as on any ghost
    if (line.steps.every((s) => s.ok))
      return {
        x: c.x,
        y: c.y,
        pieces,
        laid,
        check: { ok: line.ok, cost: line.cost, reason: line.reason },
      };
  }
  return null;
}

/**
 * The switches of line `cls` with their anchor within `r` tiles of (px, py), each by the anchor of
 * its full block (`TrackGraph.fullAnchor`).
 */
function plainSwitches(
  track: TrackGraph,
  px: number,
  py: number,
  r: number,
  cls: TrackItem['cls'],
): { x: number; y: number; rot: number }[] {
  const out: { x: number; y: number; rot: number }[] = [];
  for (let y = Math.max(0, py - r); y <= Math.min(track.h - 1, py + r); y++)
    for (let x = Math.max(0, px - r); x <= Math.min(track.w - 1, px + r); x++) {
      const p = track.get(x, y);
      if (p?.kind === 'switch' && p.cls === cls && p.unit?.ax === x && p.unit.ay === y)
        out.push({ ...track.fullAnchor(x, y), rot: p.rot });
    }
  return out;
}

function portKey(x: number, y: number, out: Dir, w: number) {
  return (y * w + x) * 4 + out;
}

/**
 * The open ends of the track within `r` tiles of (px, py) (rail leaving a tile onto bare ground),
 * and which of them are the turn legs of a switch.
 */
function openEnds(track: TrackGraph, px: number, py: number, r: number) {
  const ends = new Map<number, Port & { cls: TrackItem['cls'] }>();
  const legs = new Set<number>();
  for (let y = Math.max(0, py - r); y <= Math.min(track.h - 1, py + r); y++)
    for (let x = Math.max(0, px - r); x <= Math.min(track.w - 1, px + r); x++) {
      const piece = track.get(x, y);
      if (!piece || !track.railOn(x, y)) continue;
      for (const d of DIRS) {
        // a mouth's edge leads below: it is no open end of a line
        if (!track.opensTo(x, y, d) || track.nearLaneEnds(piece, d) || piece.mouth === d) continue;
        const nx = x + DIR_DX[d],
          ny = y + DIR_DY[d];
        if (!track.inBounds(nx, ny) || track.has(nx, ny)) continue;
        ends.set(portKey(x, y, d, track.w), { x, y, out: d, cls: portClass(piece, d) });
      }
      if (
        (piece.kind === 'switch' || piece.kind === 'switch3') &&
        piece.unit &&
        (piece.form ?? 'turn') === 'turn'
      ) {
        const { ax, ay } = piece.unit;
        for (const p of switchPorts(piece.kind, CLASS_N[piece.cls], piece.rot).legs)
          legs.add(portKey(ax + p.x, ay + p.y, p.out, track.w));
      }
    }
  return { ends, legs };
}
