import { crossLine } from './autoCrossing';
import type { StationDef } from '../data/content';
import { structureFrame } from '../art/frames';
import { semaphoreFrame } from '../art/structures';
import { DIRS, Dir, HALF_H as HALF_H_PX, tileToWorld } from '../engine/iso';
import { buildingDef, buildingFrame, buildingSpan, type Building } from '../sim/buildings';
import { decorOffset } from '../sim/build';
import { depotTrackTiles, stationSpan } from '../sim/stations';
import type { SupplyKind } from '../sim/catenary';
import type { Builder, LinePiece } from '../sim/build';
import { bridgeSpan, onDeck } from '../sim/bridges';
import { Terrain, terrainAt } from '../world/tiles';
import { levelAt } from '../world/elevation';
import { climbAxes } from '../world/railProfile';
import type { TrackClass, TrackItem } from '../world/track';
import type { TexturedBridge } from '../render/worldRenderer';
import type { Footprint } from '../render/depthTies';

/** Whether the atlas has a frame: the registry, or a set of names in a test. */
export interface FrameNames {
  has(key: string): boolean;
}

/**
 * Where and with what a placed thing is drawn: the arguments of `WorldRenderer.setStructure`
 * (the tile the picture sorts with, the layer, and the offset in world pixels from that tile's
 * surface). The game draws every placed station, works and decor from one of these, and the build
 * ghost of the same thing is drawn from the same one, so a ghost cannot show a picture, a facing,
 * a size or a spot the placed thing would not have.
 */
export interface Picture {
  frame: string;
  x: number;
  y: number;
  layer: number;
  dx: number;
  dy: number;
  /** the tiles it stands on, for a building: of two that sort alike the nearer is drawn over */
  foot?: Footprint;
}

/** The footprint of a building of `w` x `h` tiles with its corner at (x, y). */
function footOf(x: number, y: number, w: number, h: number): Footprint {
  return { x0: x, y0: y, x1: x + w, y1: y + h };
}
/** The span of a station of `def` turned to `rot`, as the arguments of `footOf`. */
function spanOf(def: StationDef, rot: number): [number, number] {
  const { w, h } = stationSpan(def, rot);
  return [w, h];
}

/** What a station is drawn from: a placed `Station`, or the one a ghost stands for. */
export interface StationLook {
  def: StationDef;
  x: number;
  y: number;
  rot: number;
  spriteLevel: number;
  elevatorStage?: number;
}

/** A platform station on a line that runs through it also has a front drawn over the trains. */
export interface StationPicture extends Picture {
  /** the tiles its track runs through, when its picture sorts under the trains of the first */
  line?: { x: number; y: number }[];
  /** the near side and roof, drawn again over the trains: where it is anchored and its frame */
  over?: { x: number; y: number; frame: string };
}

/** The picture of a station, by the four ways stations are drawn (a shed with track rows, a long shed, a wide depot, any other). */
export function stationPicture(atlas: FrameNames, s: StationLook): StationPicture {
  const def = s.def,
    size = def.size ?? 1,
    axis = s.rot % 2;
  if (def.depot && def.trackRows) {
    // a platform station on a line that runs through it: its picture sorts under the trains
    // of its first track tile, and its near side and roof are drawn again over them
    const { w, h } = stationSpan(def, s.rot);
    const tiles = depotTrackTiles(def, s.x, s.y, s.rot);
    const first = tiles.reduce((a, b) => (b.x + b.y < a.x + a.y ? b : a));
    const off = tileToWorld(s.x + (w - 1) / 2 - first.x, s.y + (h - 1) / 2 - first.y);
    // until the atlas holds its own picture, a platform station wears the Maglev Depot's
    const own = `structures/${def.art}`;
    const art = atlas.has(`${own}_r0`) ? own : 'structures/depot_maglev';
    return {
      frame: structureFrame(atlas, `${art}_r${axis}`, s.rot),
      x: first.x,
      y: first.y,
      layer: 8,
      dx: off.x,
      dy: off.y,
      line: tiles,
      over: {
        x: s.x + w - 1,
        y: s.y + h - 1,
        frame: structureFrame(atlas, `${art}_front_r${axis}`, s.rot),
      },
    };
  }
  if (def.elevator) {
    // one picture a stage, on its footprint's centre, sorted with the tile nearest the camera
    const { w, h } = stationSpan(def, s.rot);
    const off = tileToWorld(-(w - 1) / 2, -(h - 1) / 2);
    return {
      frame: atlas.has(`structures/${def.art}_s${s.elevatorStage ?? 0}`)
        ? `structures/${def.art}_s${s.elevatorStage ?? 0}`
        : `structures/${def.art}_1`,
      x: s.x + w - 1,
      y: s.y + h - 1,
      layer: 20,
      dx: off.x,
      dy: off.y,
      foot: footOf(s.x, s.y, w, h),
    };
  }
  if (def.long) {
    // anchored between its two tiles, sorted with the one nearer the camera
    const front = axis === 0 ? { x: s.x + 1, y: s.y } : { x: s.x, y: s.y + 1 };
    const off = axis === 0 ? tileToWorld(-0.5, 0) : tileToWorld(0, -0.5);
    return {
      frame: structureFrame(atlas, `structures/${def.art}_r${axis}`, s.rot),
      x: front.x,
      y: front.y,
      layer: 20,
      dx: off.x,
      dy: off.y,
      foot: footOf(s.x, s.y, ...spanOf(def, s.rot)),
    };
  }
  if (size === 2) {
    // the sprite is anchored at the footprint centre; sort it with its front tile
    return {
      frame: structureFrame(
        atlas,
        `structures/${def.art}_r${axis}${s.spriteLevel > 1 ? '_lv' + s.spriteLevel : ''}`,
        s.rot,
      ),
      x: s.x + 1,
      y: s.y + 1,
      layer: 20,
      dx: 0,
      dy: -HALF_H_PX,
      foot: footOf(s.x, s.y, ...spanOf(def, s.rot)),
    };
  }
  // one picture on its footprint's centre, sorted with its front tile (a Town Hall of 2 x 1)
  const { w, h } = stationSpan(def, s.rot);
  const off = tileToWorld(-(w - 1) / 2, -(h - 1) / 2);
  const fam = `structures/${def.art}_${s.spriteLevel}`;
  return {
    frame: structureFrame(
      atlas,
      atlas.has(fam) ? fam : `structures/station_${s.spriteLevel}`,
      s.rot,
    ),
    x: s.x + w - 1,
    y: s.y + h - 1,
    layer: 20,
    dx: off.x,
    dy: off.y,
    foot: footOf(s.x, s.y, w, h),
  };
}

/** The picture of a works (not a bridge platform): its level's frame, turned, on its footprint's centre. */
export function buildingPicture(
  atlas: FrameNames,
  b: Pick<Building, 'id' | 'x' | 'y' | 'rot' | 'level'>,
): Picture {
  const { w, h } = buildingSpan(buildingDef(b.id), b.rot ?? 0);
  // a works' picture stands with its anchor on its footprint's centre, sorted with its front tile
  const off = tileToWorld(-(w - 1) / 2, -(h - 1) / 2);
  return {
    frame: structureFrame(atlas, buildingFrame(b as Building), b.rot ?? 0),
    x: b.x + w - 1,
    y: b.y + h - 1,
    layer: 20,
    dx: off.x,
    dy: off.y,
    foot: footOf(b.x, b.y, w, h),
  };
}

/**
 * The picture of a decor piece: a signal is its semaphore (`arms` the step of the main and the
 * distant arm, both raised when it is placed), a power pole stands beside its tile, anything else
 * is its frame (`key`, which the houses choose by stage) turned. The signal and the pole sit off
 * the tile centre by `decorOffset`; the rest stand on it.
 */
export function decorPicture(
  atlas: FrameNames,
  d: { id: string; x: number; y: number; rot: number },
  key: string = `structures/${d.id}`,
  arms: { m: number; d: number } = { m: 3, d: 3 },
): Picture {
  const off = decorOffset(d);
  // a pylon is turned by the line it stands in (`PowerGrid.postAxis`), which `key` names
  if (d.id === 'pylon') {
    const turned = key === `structures/${d.id}` ? 'structures/pylon_x' : key;
    // an atlas with no pylon picture shows the wooden pole in its place
    const frame = atlas.has(turned) ? turned : 'structures/power_line';
    return { frame, x: d.x, y: d.y, layer: 20, dx: 0, dy: 0 };
  }
  if (d.id === 'power_line')
    return { frame: 'structures/power_line', x: d.x, y: d.y, layer: 14, dx: off.dx, dy: off.dy };
  if (d.id === 'signal')
    return {
      frame: semaphoreFrame(arms.m, arms.d),
      x: d.x,
      y: d.y,
      layer: 12,
      dx: off.dx,
      dy: off.dy,
    };
  return { frame: structureFrame(atlas, key, d.rot), x: d.x, y: d.y, layer: 20, dx: 0, dy: 0 };
}

/**
 * The frame of a supply post (catenary, third rail) on a tile whose track has `links`: along its
 * axis, or the crossing's when the track runs both ways.
 */
export function supplyFrame(kind: SupplyKind, links: readonly (readonly number[])[]): string {
  const ns = links.some((l) => l.includes(0) && l.includes(2));
  const ew = links.some((l) => l.includes(1) && l.includes(3));
  return `structures/supply_${kind}_${ns && !ew ? 'ns' : ew && !ns ? 'ew' : 'x'}`;
}

/**
 * A dragged bridge as a line: each tile's platform before the rail on it. The rail takes the line
 * of the track it meets at either end, else Branch. The Bridge tool places exactly this, and its
 * ghost is described from it (`bridgeGhostTiles`), so the two cannot disagree on the rail.
 */
export function bridgeLinePieces(
  builder: Builder,
  line: readonly { x: number; y: number; rot: number }[],
  defId: string,
): LinePiece[] {
  // over another network's line the rail goes in as the crossing piece, as a rail drag lays it
  return crossLine(builder.track, bridgeRailPieces(builder, line, defId)).pieces;
}

/** A Bridge tool drag before its crossings are put in: a platform and a straight on each tile. */
export function bridgeRailPieces(
  builder: Builder,
  line: readonly { x: number; y: number; rot: number }[],
  defId: string,
): LinePiece[] {
  const [a, b] = [line[0], line[line.length - 1]],
    step = line[0].rot === 1 ? { x: 1, y: 0 } : { x: 0, y: 1 },
    way = Math.sign(b.x - a.x + b.y - a.y),
    before = builder.track.get(a.x - step.x * way, a.y - step.y * way),
    after = builder.track.get(b.x + step.x * way, b.y + step.y * way),
    item: TrackItem = { kind: 'straight', cls: before?.cls ?? after?.cls ?? 'branch' };
  return line.flatMap((l): LinePiece[] => [
    { kind: 'platform', x: l.x, y: l.y, defId },
    { kind: 'track', x: l.x, y: l.y, item, rot: l.rot },
  ]);
}

/**
 * The rail the Bridge tool lays on each tile of a drag, as the ghost draws it: the class and
 * rotation of the track pieces `bridgeLinePieces` hands the release (so it is that rail, not a
 * second guess). Null for a click, which lays no rail.
 */
export function bridgeGhostRails(
  builder: Builder,
  tiles: readonly { x: number; y: number; rot: number }[],
  defId: string,
  laying: boolean,
): ({ cls: TrackClass; rot: number } | null)[] {
  if (!laying) return tiles.map(() => null);
  return bridgeRailPieces(builder, tiles, defId)
    .filter((p): p is Extract<LinePiece, { kind: 'track' }> => p.kind === 'track')
    .map((p) => ({ cls: p.item.cls, rot: p.rot }));
}

/**
 * The bridge the Bridge tool's ghost stands for, one `TexturedBridge` per tile of `tiles`, as
 * `texturedBridge` will describe each placed platform once the tool lays it. `laying` is a drag
 * (`bridgeLinePieces`: each tile with the straight track the drag lays on it, along its `rot`);
 * otherwise a click, which stands a bare platform on the tile as it is.
 */
export function bridgeGhostTiles(
  builder: Builder,
  tiles: readonly { x: number; y: number; rot: number }[],
  defId: string,
  laying: boolean,
): TexturedBridge[] {
  const rails = bridgeGhostRails(builder, tiles, defId, laying);
  // where the drag crosses a line, the deck is told by the world as the release will leave it
  const pieces = laying ? bridgeLinePieces(builder, tiles, defId) : [];
  if (pieces.some((p) => p.kind === 'track' && p.over)) {
    const after = builder.previewLine(pieces);
    return tiles.map((l) => texturedBridge(after, after.buildingAt(l.x, l.y)!));
  }
  return tiles.map((l, i) =>
    texturedBridge(
      builder,
      { id: defId, x: l.x, y: l.y, level: 1, deck: undefined },
      rails[i]
        ? { links: rails[i]!.rot === 1 ? [[1, 3]] : [[0, 2]], cls: rails[i]!.cls }
        : undefined,
    ),
  );
}

/**
 * The bridge tile a platform of `b` is drawn as, in the mesh style bridges have: its material, the
 * axis of its span, which edges its track crosses, whether it stands over water, its level and
 * raised height. `Game.refreshBridges` hands every placed platform to the renderer as this, and
 * the Bridge tool's ghost is drawn from it too. `track` stands in for the piece the tile has no
 * track for yet (a drag lays its straight with its platform): its links and line.
 */
export function texturedBridge(
  builder: Builder,
  b: Pick<Building, 'id' | 'x' | 'y' | 'level' | 'deck'>,
  track?: { links: [number, number][]; cls: TrackClass },
): TexturedBridge {
  const s = bridgeSpan(builder, b as Building),
    real = onDeck(builder, b.x, b.y),
    piece = real ?? track,
    water = terrainAt(builder.map, b.x, b.y) === Terrain.Water,
    raised = b.deck !== undefined && b.deck > levelAt(builder.map, b.x, b.y),
    // a bridge is as wide as its track: narrow gauge alone pulls it in, a crossing of two lines
    // stays wide
    narrow = piece?.cls === 'narrow' && (real ? (real.cls2 ?? 'narrow') === 'narrow' : true),
    // a member of a wide curve or switch, or a crossing, stands on a square pad
    span = !piece || (!real?.unit && climbAxes(piece.links).length === 1),
    axis = piece && !real ? (piece.links.some((l) => l.includes(Dir.E)) ? 1 : 0) : s.axis;
  return {
    x: b.x,
    y: b.y,
    material: s.material,
    carries: !piece && builder.roads.has(b.x, b.y) ? 'road' : 'rail',
    axis: span ? (axis as 0 | 1) : null,
    open: DIRS.map((d) => !!piece?.links.some((l) => l.includes(d))),
    water,
    level: b.level ?? 1,
    height: b.deck,
    raised,
    narrow,
  };
}
