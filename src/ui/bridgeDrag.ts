/**
 * What a drag with the Bridge tool lays, and the bridge a line of track brings with it: which tiles
 * of it want a platform, of which kind, and which rail goes on them. Pure over the builder's state,
 * so the ghost and the release read the same answer.
 */
import type { Cost } from '../data/content';
import type { Builder, LineCheck, LinePiece, LineStep } from '../sim/build';
import { levelAt } from '../world/elevation';
import { inBounds, Terrain, terrainAt } from '../world/tiles';
import type { TrackClass, TrackItem } from '../world/track';

interface Tile {
  x: number;
  y: number;
}
type TrackPiece = Extract<LinePiece, { kind: 'track' }>;

/** The most tracks one drag of the Bridge tool lays side by side. */
export const MAX_LANES = 4;

/** One tile of a dragged bridge. */
export interface BridgeTile extends Tile {
  rot: number;
  /** a platform stands or goes here; without one the rail lies on the ground */
  deck: boolean;
  /** the line of the straight laid here, or null where the line that stands goes on */
  cls: TrackClass | null;
}

/** Does the track on (x, y) run along the axis of a drag turned `rot`? */
function along(builder: Builder, x: number, y: number, rot: number): TrackClass | null {
  const p = inBounds(builder.map, x, y) ? builder.track.get(x, y) : undefined;
  const sides = rot === 1 ? [1, 3] : [0, 2];
  return p?.links.some((l) => l.some((d) => sides.includes(d))) ? p.cls : null;
}

/**
 * The tiles a drag along `line` lays, `lanes` tracks side by side: the first where the cursor ran,
 * the rest beside it towards the viewer. Platforms go from the first water it meets to the last,
 * over a single tile of land between, and over ground lower than both its ends; on the banks the
 * rail lies on the ground. The lanes share one length of bridge, so its ends are straight. A drag
 * that meets neither water nor a dip is a viaduct: platforms all along.
 *
 * Each lane takes the line of the track it meets at either end, else that of the lane beside it,
 * else that of the bridge it lies beside, else Branch. Track that stands at an end and runs the
 * drag's way is left as it is.
 */
export function bridgeDrag(
  builder: Builder,
  line: readonly (Tile & { rot: number })[],
  lanes = 1,
): BridgeTile[] {
  const { map } = builder,
    rot = line[0].rot,
    [sx, sy] = rot === 1 ? [0, 1] : [1, 0],
    rows = Array.from({ length: lanes }, (_, k) =>
      line.map((t) => ({ x: t.x + sx * k, y: t.y + sy * k })),
    ),
    last = line.length - 1,
    wet = (t: Tile) =>
      inBounds(map, t.x, t.y) &&
      (terrainAt(map, t.x, t.y) === Terrain.Water || !!builder.platformAt(t.x, t.y)),
    level = (t: Tile) => (inBounds(map, t.x, t.y) ? levelAt(map, t.x, t.y) : 0);
  // the steps of the drag at which some lane wants a platform
  const wants = line.map((_, i) =>
    rows.some((r) => wet(r[i]) || level(r[i]) < Math.min(level(r[0]), level(r[last]))),
  );
  for (let i = 1; i < last; i++) if (!wants[i] && wants[i - 1] && wants[i + 1]) wants[i] = true;
  const viaduct = !wants.includes(true);
  const [dx, dy] = [Math.sign(line[last].x - line[0].x), Math.sign(line[last].y - line[0].y)];
  const met = rows.map(
    (r) =>
      along(builder, r[0].x, r[0].y, rot) ??
      along(builder, r[0].x - dx, r[0].y - dy, rot) ??
      along(builder, r[last].x, r[last].y, rot) ??
      along(builder, r[last].x + dx, r[last].y + dy, rot),
  );
  const beside = () => {
    for (const r of [rows[0], rows[lanes - 1]])
      for (const t of r)
        for (const side of [-1, 1]) {
          const at = { x: t.x + sx * side, y: t.y + sy * side };
          if (!builder.platformAt(at.x, at.y)) continue;
          const cls = along(builder, at.x, at.y, rot);
          if (cls) return cls;
        }
    return null;
  };
  const common = met.find((c) => c) ?? beside() ?? 'branch';
  return rows.flatMap((r, k) => {
    // the nearest lane that met a line lends it
    let cls = met[k];
    for (let d = 1; !cls && d < lanes; d++) cls = met[k - d] ?? met[k + d] ?? null;
    return r.map((t, i) => {
      const end = i === 0 || i === last,
        deck = viaduct || wants[i];
      return {
        ...t,
        rot,
        deck,
        cls: end && along(builder, t.x, t.y, rot) ? null : (cls ?? common),
      };
    });
  });
}

/** A dragged bridge as a line: each tile's platform before the rail on it. */
export function bridgePieces(tiles: readonly BridgeTile[], defId: string): LinePiece[] {
  return tiles.flatMap((t): LinePiece[] => [
    ...(t.deck ? [{ kind: 'platform' as const, x: t.x, y: t.y, defId }] : []),
    ...(t.cls
      ? [
          {
            kind: 'track' as const,
            x: t.x,
            y: t.y,
            item: { kind: 'straight', cls: t.cls } as TrackItem,
            rot: t.rot,
          },
        ]
      : []),
  ]);
}

/** A platform a line of track brings with it, and the straight on it, if it carries one. */
export interface AutoDeck extends Tile {
  defId: string;
  /** the index of the piece it goes under */
  owner: number;
  rail: { cls: TrackClass; rot: number } | null;
}

/**
 * The line `track` with the platforms it needs over water put in before each piece: under a
 * straight its own tile, under a curve or a switch that touches water every tile it covers. A
 * stretch of water is bridged in one kind (`Builder.routeBridge`). Where no platform may stand the
 * piece is left without, and `checkLine` says why. `owner[i]` is the piece of `track` that
 * `pieces[i]` belongs to.
 */
export function withBridges(builder: Builder, track: readonly TrackPiece[]) {
  const { map } = builder,
    key = (t: Tile) => t.y * map.w + t.x,
    bare = (t: Tile) => inBounds(map, t.x, t.y) && !builder.platformAt(t.x, t.y),
    wet = (t: Tile) => bare(t) && terrainAt(map, t.x, t.y) === Terrain.Water;
  const needs = track.map((p) => {
    // the guideway and the tube stand on piers of their own, a rail that crosses them does not
    const own = (c: TrackClass) => c === 'maglev' || c === 'hyperloop';
    if (own(p.item.cls) && (p.item.kind !== 'crossing' || own(p.item.cls2 ?? p.item.cls)))
      return [];
    const tiles =
      p.item.kind === 'straight'
        ? [{ x: p.x, y: p.y }]
        : builder.pieceTiles(p.x, p.y, p.item, p.rot);
    return tiles.some(wet) ? tiles.filter(bare) : [];
  });
  const under = new Map<number, AutoDeck>();
  for (let i = 0; i < track.length; i++) {
    if (!needs[i].length) continue;
    // the pieces that follow one another over water share one bridge
    let j = i;
    while (j + 1 < track.length && needs[j + 1].length) j++;
    const run = needs.slice(i, j + 1).flat(),
      defId = builder.routeBridge(run, track[i].item.cls);
    if (defId)
      for (let k = i; k <= j; k++)
        for (const t of needs[k])
          if (!under.has(key(t)))
            under.set(key(t), {
              ...t,
              defId,
              owner: k,
              rail:
                track[k].item.kind === 'straight'
                  ? { cls: track[k].item.cls, rot: track[k].rot }
                  : null,
            });
    i = j;
  }
  const decks = [...under.values()],
    pieces: LinePiece[] = [],
    owner: number[] = [];
  track.forEach((p, i) => {
    for (const d of decks)
      if (d.owner === i) {
        pieces.push({ kind: 'platform', x: d.x, y: d.y, defId: d.defId });
        owner.push(i);
      }
    pieces.push(p);
    owner.push(i);
  });
  return { pieces, owner, decks };
}

/**
 * What `checkLine` found for a line with bridges, told by its `count` pieces of track: a piece is
 * refused with its platforms, and costs what they cost.
 */
export function foldCheck(check: LineCheck, owner: readonly number[], count: number): LineCheck {
  const steps: LineStep[] = Array.from({ length: count }, () => ({
    ok: true,
    cost: {},
    skip: true,
  }));
  check.steps.forEach((s, i) => {
    const to = steps[owner[i]],
      cost: Cost = { ...to.cost };
    for (const [k, v] of Object.entries(s.cost)) cost[k] = (cost[k] ?? 0) + v;
    steps[owner[i]] = {
      ok: to.ok && s.ok,
      cost,
      reason: to.ok ? s.reason : to.reason,
      ...(to.skip && s.skip ? { skip: true } : {}),
    };
  });
  return { ...check, steps, ...(check.at === undefined ? {} : { at: owner[check.at] }) };
}
