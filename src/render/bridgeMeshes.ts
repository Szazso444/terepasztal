import { Container, Graphics, MeshSimple, type Texture, type TextureSource } from 'pixi.js';
import {
  RAIL_OFFSET,
  railLines,
  railSleepers,
  railStrokes,
  tilePaths,
} from '../art/trackIllustrated';
import { CLASS_N, type TrackClass } from '../world/track';
import { unitDef, unitRailPaths, type UnitKind } from '../world/trackGeom';
import { TILE_H, tileToWorld, type Vec2 } from '../engine/iso';
import {
  ACROSS,
  archRow,
  deckAtOffset,
  NARROW,
  pierSpans,
  SILL,
  spanPoint,
  STOREY,
  trestleStoreys,
  type BridgePiece,
  type BridgePlan,
  type BridgeSite,
  type FaceRun,
  type Rect,
} from './bridgeLayout';
import { ROAD_HALF } from './roadShape';

/**
 * Procedural bridges wearing the illustrated kit's surfaces (tools/bridge-surfaces.mjs): every
 * part is a box or wall built from flat faces, each face a small mesh whose texture repeats at a
 * fixed world scale and is addressed in map coordinates, so courses, flags and planks run on
 * across tile seams and piers of any length keep their courses instead of stretching. Faces are
 * lit by orientation like the kit (top light, +y face mid, +x face dark). Which parts a tile has
 * comes from bridgeLayout.ts; every face below the deck is cut to the ground under it, and to
 * ground in front of it that hides it (Painter.horizon). The ground is the waterline only where the
 * landscape paints water (worldRenderer.ts, bridgeGround), so nothing under a deck shows over a
 * bank painted in front of it.
 */
export interface BridgeSurfaces {
  stoneTop: Texture;
  stoneWall: Texture;
  woodTop: Texture;
  woodGrain: Texture;
  /** Dressed light stones in a row: voussoirs, the string course, copings and caps. */
  stoneTrim: Texture;
  /** Grey ballast that fills a stone deck from parapet to parapet, tinted to the line on it. */
  ballast: Texture;
}
export interface BridgeTile extends BridgeSite {
  water: boolean;
  /** World px up of the water's surface where it stands above level 0; else `WATERLINE`. */
  waterline?: number;
  /** Upgrade level: each level above the first adds a pilaster or post to every parapet. */
  level: number;
  /** Ground height under a map point, world px up; where water is painted, the waterline. */
  ground: (tx: number, ty: number) => number;
  /**
   * A height (world px up) `ground` never exceeds within GROUND_BOX of the tile, where its faces
   * are cut: looking ahead stops where nothing higher can come. Without it, the whole sight is
   * looked along.
   */
  top?: number;
  /** Height of the line's rail at a map point on or past the tile, world px up; none: level. */
  rail?: (tx: number, ty: number) => number;
}

/** World px the waterline sits under a deck at level 0; supports in water reach down to it. */
export const WATERLINE = -26;
/** Deck slab thickness, world px. */
export const DECK = 5;
/** World px one repeat of each surface covers (u, v); of the top surfaces, tiles along and across. */
const SCALE = {
  stoneTop: [1, 1],
  woodTop: [1, 1],
  stoneWall: [24, 18],
  woodGrain: [4, 24],
  stoneTrim: [20, 4],
  ballast: [1, 0.5],
} as const;
/** World px along a tile edge. */
const EDGE = Math.hypot(32, 16);
const LIGHT = {
  top: 0xffffff,
  left: 0xe6e2da,
  right: 0xaaa49a,
  // a darker plank among the boards
  board: 0xcfc6b8,
  // behind the near supports
  shade: 0x8e887f,
  // a sloped top of a cutwater
  ledge: 0xdcd8d0,
  // a face turned half away from the light, on a round prow
  turned: 0xc9c4bb,
  // the inside of an arch
  vault: 0x7b756d,
  // the damp foot of a pier, its lit and its shaded face
  damp: 0xb7b2a6,
  dampTurned: 0x9f9a90,
  dampDark: 0x86817a,
  // the ballast of each line, in the colour its own painted bed is laid in (loadTrackMaterials)
  bed_narrow: 0xffdcaf,
  bed_branch: 0xeedac0,
  bed_main: 0xdbd9c0,
  bed_trunk: 0xb1aea3,
  bed_maglev: 0xa8acad,
  bed_hyperloop: 0xa8acad,
  // a road's gravel and the soil at its rim, as they are painted on land (roadPaint.ts)
  bed_road: 0xeed4a6,
  bed_soil: 0xc7af7c,
  // a drain between two lines
  drain: 0x6b6964,
} as const satisfies Record<string, number> & Record<`bed_${TrackClass}`, number>;
/**
 * Faces are split (tile units) every GRADE, so they follow the deck's grade; every STEP where the
 * ground in front comes within NEAR_PX of their foot and may cut them (Painter.horizon); and where
 * the height they are cut to bends or jumps by more than CUT_PX between two splits, again and
 * again down to CUT_STEP, so a face ends in a straight drop at a bank's rim, not a slant over it.
 */
const GRADE = 0.25,
  STEP = 1 / 32,
  NEAR_PX = 16,
  CUT_PX = 0.5,
  CUT_STEP = 1 / 512;
/**
 * How far ahead (tile units along both axes) and how finely ground in front is looked for
 * (Painter.horizon): far enough for a bank to hide a support reaching 48 px below it. Where the
 * ground steps up by more than RISE_PX between two looks (a bank at the water's edge), the step
 * is found by halving the gap BISECT times, to within SIGHT_STEP / 2 ** BISECT (1/2048 tile).
 */
const SIGHT = 1.5,
  SIGHT_STEP = 1 / 32,
  RISE_PX = 2,
  BISECT = 6;
/**
 * Tile offsets from a bridge tile's centre, along both axes, of the box where its faces read the
 * ground: its parts, the walls that take it on to dry land (`approach`) among them, stand within REACH
 * of the centre, and the sight looks SIGHT ahead of them.
 */
const REACH = 1.52;
export const GROUND_BOX = [-REACH, REACH + SIGHT] as const;
/**
 * Tile offsets from a bridge tile, along both axes, of the tiles whose terrain and paving make the
 * water painted in its GROUND_BOX: the shore line at a point is blurred from the tiles within two of
 * those beside it, and a river's tile among them is a mouth by the tile next to it
 * (water/shore.ts). A test holds this to what the painter reads.
 */
export const WATER_TILES = [-4, 6] as const;
/** World px of wall an arch leaves under the deck, and how high it rises from its spring. */
const ARCH_HEAD = 4;
const ARCH_RISE = 14.8;
/** World px across the ring of voussoirs round an arch. */
const RING = 3;
/**
 * A cutwater from the water up: a damp footing, the round prow the stream runs against under its
 * sloped cap, and the pilaster that goes on to the deck. Half the width along the span and how far
 * each stands out, in tiles; the cap's height in world px.
 */
const CUTWATER = {
  footing: { half: 0.145, out: 0.115 },
  prow: { half: 0.12, out: 0.09, cap: 5 },
  pilaster: { half: 0.075, out: 0.035 },
} as const;
/** Half a timber post. */
const POST = 0.055;
/** Where a timber bent's posts stand along the span: half a tile apart, across tile seams too. */
const POSTS = [-0.25, 0.25] as const;
/** About half a world pixel on screen, in tile units along an axis. */
const ABUTMENT_INSET = 1 / 64;

type Surface = keyof BridgeSurfaces;
type Light = keyof typeof LIGHT;
type P = { x: number; y: number };
/** Height in world px up at a map point. */
type Z = (x: number, y: number) => number;
/**
 * A support's square foot: the middle of its +y face (`x`, `y`), its half side, and the highest
 * the two faces the camera sees end (`cut`, world px up) as drawn, cut to the ground and to the
 * bank in front (waterFade). `depth` is its length along y where that is not its width; 0 has no
 * +x face.
 */
type Foot = { x: number; y: number; half: number; cut: number; depth?: number };

/** Map point (tx, ty) at height z (world px up) to world px. */
function screen(tx: number, ty: number, z: number): P {
  const p = tileToWorld(tx, ty);
  return { x: p.x, y: p.y - z };
}

/**
 * Faces collected per surface and light, one small mesh each. `flush` ends a solid: solids are
 * flushed far to near, so a nearer one always paints over a farther one.
 */
class Painter {
  private groups = new Map<string, { verts: number[]; uvs: number[]; idx: number[] }>();
  /** Where flushed solids go. */
  target = new Container();
  /** The outlines of all solids flushed so far, while they are wanted (BridgeParts.cover). */
  cover: { verts: number[]; idx: number[] } | null = { verts: [], idx: [] };
  /** Snow on the parapets, one drawing in each target that has some; hidden until it is winter. */
  readonly snow = new Map<Container, Container>();
  /** The part being drawn; meshes are labelled `<part>:<surface>:<light>`. */
  part: 'support' | 'deck' | 'parapet' | 'abutment' | 'approach' | 'planking' = 'support';
  constructor(
    readonly t: BridgeTile,
    private surfaces: BridgeSurfaces,
  ) {}
  quad(surface: Surface, light: Light, p: P[], uv: (readonly [number, number])[]) {
    const key = `${surface}:${light}`;
    let g = this.groups.get(key);
    if (!g) this.groups.set(key, (g = { verts: [], uvs: [], idx: [] }));
    const base = g.verts.length / 2;
    for (let i = 0; i < 4; i++) {
      g.verts.push(p[i].x, p[i].y);
      g.uvs.push(uv[i][0], uv[i][1]);
    }
    g.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  flush() {
    for (const [key, g] of this.groups) {
      const [surface, light] = key.split(':') as [Surface, Light];
      const mesh = new MeshSimple({
        texture: this.surfaces[surface],
        vertices: new Float32Array(g.verts),
        uvs: new Float32Array(g.uvs),
        indices: new Uint32Array(g.idx),
      });
      mesh.tint = LIGHT[light];
      mesh.label = `${this.part}:${key}`;
      this.target.addChild(mesh);
      if (this.cover) {
        const base = this.cover.verts.length / 2;
        for (const v of g.verts) this.cover.verts.push(v);
        for (const i of g.idx) this.cover.idx.push(base + i);
      }
    }
    this.groups.clear();
  }
  /** The ground under a map point, read just inside this tile when the point is on its edge. */
  ground(x: number, y: number) {
    const t = this.t,
      e = 1e-3;
    return t.ground(x - Math.sign(x - t.x) * e, y - Math.sign(y - t.y) * e);
  }
  /**
   * The height below which a point of this tile is hidden: the ground under it, or ground in
   * front of it. The camera looks from +x +y, and a line of sight climbs TILE_H world px for
   * each tile it comes forward along both axes, so ground `d` tiles ahead that stands more than
   * `d * TILE_H` px above the point covers it. Faces are cut here: piers end on the ground, a
   * deck's end is buried in the bank it meets, and a support at a span's near end goes into the
   * bank in front of it instead of hanging over it.
   */
  horizon(x: number, y: number) {
    // the ground of a tile does not change while it is built, and its walls, rings, shadow and
    // ripples ask for many of the same points
    const key = `${x},${y}`;
    let h = this.sights.get(key);
    if (h === undefined) this.sights.set(key, (h = this.lookAhead(x, y)));
    return h;
  }
  private sights = new Map<string, number>();
  private lookAhead(x: number, y: number) {
    const t = this.t,
      e = 1e-3,
      top = t.top ?? Infinity,
      at = (d: number) => t.ground(x + d, y + d),
      // Nothing `d` or more ahead can rise above h: the ground there stands at most at `top`.
      past = (d: number) => top - d * TILE_H <= h,
      look = (d: number) => {
        if (d <= SIGHT && !past(d)) h = Math.max(h, at(d) - d * TILE_H);
      };
    let h = this.ground(x, y),
      before = h;
    for (let i = 1; i <= SIGHT / SIGHT_STEP; i++) {
      const d = i * SIGHT_STEP;
      // The step up just before d would hide no more than ground at d - SIGHT_STEP could.
      if (past(d - SIGHT_STEP)) break;
      const g = at(d);
      if (g - before > RISE_PX) {
        // The ground steps up between this look and the last: the nearest point of the step
        // hides the most, so find it.
        let lo = d - SIGHT_STEP,
          hi = d,
          low = before,
          high = g;
        for (let k = 0; k < BISECT; k++) {
          const mid = (lo + hi) / 2,
            z = at(mid);
          if (z - low > (high - low) / 2) [hi, high] = [mid, z];
          else [lo, low] = [mid, z];
        }
        h = Math.max(h, high - hi * TILE_H);
      }
      h = Math.max(h, g - d * TILE_H);
      before = g;
    }
    // Just past every tile edge the sight crosses too, where water may give way to a bank: a
    // face on a near edge meets the ground beyond it exactly.
    for (const c of [x, y])
      for (let d = Math.ceil(c - 0.5 - 1e-6) + 0.5 - c; d <= SIGHT; d++) look(Math.max(0, d) + e);
    return h;
  }
}

/**
 * An upright edge of a wall: map point, distance along the wall (px), top and bottom. `near`: the
 * ground in front comes within NEAR_PX of its foot, so it may cut the wall nearby.
 */
type Upright = { x: number; y: number; s: number; top: number; bottom: number; near?: boolean };
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
/** The upright at `x, y` between `top` and `foot`, cut to the ground in front (Painter.horizon). */
function upright(
  p: Painter,
  x: number,
  y: number,
  s: number,
  top: number,
  foot: number,
  always = false,
): Upright {
  // A foot no ground nearby reaches up to is never cut (but a brace's foot, which stands on
  // nothing that was cut for it, is always asked: it must split as it would with no bound).
  if (!always && foot >= (p.t.top ?? Infinity)) return { x, y, s, top, bottom: foot };
  const h = p.horizon(x, y);
  return { x, y, s, top, bottom: Math.max(foot, h), near: h > foot - NEAR_PX };
}

/**
 * The strips of a wall `length` tiles long, with `at(k)` its upright at `k` from 0 to 1: one at
 * least every `step`, and one every STEP where the ground in front may cut it. Where the foot
 * changes by more than CUT_PX between two, the upright halfway is asked for: if the foot runs
 * straight through it the two strips stand, otherwise each half is split again, down to CUT_STEP.
 * So the foot follows the ground in front to within a fraction of a pixel and drops straight at
 * a rim. Returns the highest the wall's foot stands at any of its uprights: the foot drawn runs
 * straight between them, so nowhere along the wall does it end higher.
 */
function wall(
  p: Painter,
  surface: Surface,
  light: Light,
  length: number,
  step: number,
  at: (k: number) => Upright,
  uv: (s: number, z: number) => [number, number],
): number {
  let highest = -Infinity;
  const buried = (u: Upright) => u.top - u.bottom < 0.05,
    draw = (a: Upright, b: Upright) => {
      highest = Math.max(highest, a.bottom, b.bottom);
      strip(p, surface, light, a, b, uv);
    },
    split = (ka: number, a: Upright, kb: number, b: Upright): void => {
      const span = (kb - ka) * length,
        coarse = span > STEP * 1.5 && (a.near || b.near),
        jumps =
          span > CUT_STEP * 1.5 &&
          Math.abs(a.bottom - b.bottom) > CUT_PX &&
          !(buried(a) && buried(b));
      if (!coarse && !jumps) return draw(a, b);
      const km = (ka + kb) / 2,
        m = at(km);
      if (!coarse && Math.abs(m.bottom - (a.bottom + b.bottom) / 2) <= CUT_PX / 2) {
        draw(a, m);
        draw(m, b);
        return;
      }
      split(ka, a, km, m);
      split(km, m, kb, b);
    };
  const n = Math.max(1, Math.ceil(length / step - 1e-6));
  let a = at(0);
  for (let i = 1; i <= n; i++) {
    const b = at(i / n);
    split((i - 1) / n, a, i / n, b);
    a = b;
  }
  return highest;
}

/**
 * The quad of a wall between two uprights. An upright whose bottom is not below its top is
 * buried there (in the ground or the bank in front): the quad then ends where the wall's height
 * runs out between them, so nothing of it shows over the ground that hides it.
 */
function strip(
  p: Painter,
  surface: Surface,
  light: Light,
  a: Upright,
  b: Upright,
  uv: (s: number, z: number) => [number, number],
) {
  const ha = a.top - a.bottom,
    hb = b.top - b.bottom;
  if (ha < 0.05 && hb < 0.05) return;
  if (ha <= 0 || hb <= 0) {
    const k = ha / (ha - hb),
      top = lerp(a.top, b.top, k),
      cut = { x: lerp(a.x, b.x, k), y: lerp(a.y, b.y, k), s: lerp(a.s, b.s, k), top, bottom: top };
    if (ha <= 0) a = cut;
    else b = cut;
  }
  p.quad(
    surface,
    light,
    [
      screen(a.x, a.y, a.top),
      screen(b.x, b.y, b.top),
      screen(b.x, b.y, b.bottom),
      screen(a.x, a.y, a.bottom),
    ],
    [uv(a.s, a.top), uv(b.s, b.top), uv(b.s, b.bottom), uv(a.s, a.bottom)],
  );
}

/**
 * A vertical face from map point a to b, between `top` and `bottom` (cut to the ground and to
 * the ground in front, Painter.horizon), split so both edges follow their heights. `along` turns
 * timber grain to run along the face. Returns the highest its foot ends (wall).
 */
function face(
  p: Painter,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  top: Z,
  bottom: Z,
  surface: Surface,
  light: Light,
  along = false,
) {
  const [su, sv] = SCALE[surface],
    alongX = ay === by,
    at = (k: number) => {
      const x = ax + (bx - ax) * k,
        y = ay + (by - ay) * k;
      return upright(p, x, y, (alongX ? x : y) * EDGE, top(x, y), bottom(x, y));
    },
    uv = (s: number, z: number) =>
      (along ? [-z / su, s / sv] : [s / su, -z / sv]) as [number, number];
  return wall(p, surface, light, Math.hypot(bx - ax, by - ay), GRADE, at, uv);
}

/**
 * A flat-sided box over `r` (tile offsets) from `bottom` to `top`: its top and the two faces the
 * camera sees. Returns the highest the foot of those faces ends (wall).
 */
function prism(
  p: Painter,
  r: Rect,
  top: Z,
  bottom: Z,
  side: Surface,
  cap: Surface | null,
  along = false,
  tints: readonly [Light, Light] = ['left', 'right'],
  lid: Light = 'top',
) {
  const t = p.t,
    x0 = t.x + r.x0,
    x1 = t.x + r.x1,
    y0 = t.y + r.y0,
    y1 = t.y + r.y1;
  const cut = Math.max(
    face(p, x0, y1, x1, y1, top, bottom, side, tints[0], along),
    face(p, x1, y1, x1, y0, top, bottom, side, tints[1], along),
  );
  if (!cap) return cut;
  // The top, split along the span so it follows the deck's grade; planks run along the span.
  const nx = t.axis === 1 ? Math.max(1, Math.ceil((r.x1 - r.x0) / GRADE - 1e-6)) : 1,
    ny = t.axis === 0 ? Math.max(1, Math.ceil((r.y1 - r.y0) / GRADE - 1e-6)) : 1,
    swap = cap === 'stoneTrim' ? r.y1 - r.y0 > r.x1 - r.x0 : cap !== 'stoneTop' && t.axis === 0,
    [su, sv] = SCALE[cap],
    // trims are one course of stones however small they are: as before, a repeat a tile
    [ku, kv] = cap === 'stoneTrim' ? [1, 1] : [su, sv],
    uv = (x: number, y: number) => (swap ? [y / ku, x / kv] : [x / ku, y / kv]) as [number, number];
  for (let i = 0; i < nx; i++)
    for (let j = 0; j < ny; j++) {
      const xa = x0 + ((x1 - x0) * i) / nx,
        xb = x0 + ((x1 - x0) * (i + 1)) / nx,
        ya = y0 + ((y1 - y0) * j) / ny,
        yb = y0 + ((y1 - y0) * (j + 1)) / ny;
      p.quad(
        cap,
        lid,
        [
          screen(xa, ya, top(xa, ya)),
          screen(xb, ya, top(xb, ya)),
          screen(xb, yb, top(xb, yb)),
          screen(xa, yb, top(xa, yb)),
        ],
        [uv(xa, ya), uv(xb, ya), uv(xb, yb), uv(xa, yb)],
      );
    }
  return cut;
}

/** What `bridgeTileMeshes` makes of a bridge tile, each part for its own layer. */
export interface BridgeParts {
  under: Container;
  near: Container;
  planking: Container | null;
  shadow: Container | null;
  /**
   * What takes the line on from the bridge over each edge it leaves by, below the track there; it
   * lies over the next tile, a step nearer to the camera than `under` (`ahead` 1) or further (-1).
   */
  approaches: { part: Container; ahead: 1 | -1 }[];
  /** The bare shape of all that is in `under`: what light on the water does not reach. */
  cover: Container | null;
  /** Snow on what is in `under` and in `near`; shown in winter. */
  snow: Container[];
}
/**
 * Everything of one bridge tile below the trains (`under`: supports, deck, far parapets) and in
 * front of them (`near`: the parapets on its +x and +y edges), what lies on a timber deck over the
 * track piece (`planking`), and the `shadow` on the water, which belongs under every tile's parts.
 */
export function bridgeTileMeshes(
  tile: BridgeTile,
  plan: BridgePlan,
  surfaces: BridgeSurfaces,
): BridgeParts {
  const t = onAbutments(tile, plan),
    under = new Container(),
    near = new Container(),
    p = new Painter(t, surfaces),
    stone = t.material === 'stone',
    top: Surface = stone ? 'stoneTop' : 'woodTop',
    side: Surface = stone ? 'stoneWall' : 'woodGrain',
    deck: Z = (x, y) => deckAtOffset(t, x - t.x, y - t.y),
    underside: Z = (x, y) => deck(x, y) - DECK,
    floor: Z = () => -Infinity,
    feet: Foot[] = [];
  // Supports, far ones first. Their tops are under the deck, which always covers them.
  const supports: { depth: number; draw: () => void }[] = [];
  for (const r of plan.piers)
    supports.push({
      depth: t.x + t.y + (r.x0 + r.x1 + r.y0 + r.y1) / 2,
      draw: () => {
        const cut = prism(p, r, underside, floor, side, null);
        feet.push({ x: t.x + (r.x0 + r.x1) / 2, y: t.y + r.y1, half: (r.x1 - r.x0) / 2, cut });
      },
    });
  for (const r of plan.blocks)
    supports.push({
      // by its place across the span alone: the wall on the camera's side stands before every
      // block of its tile, also before one at the tile's end
      depth: t.x + t.y + (t.axis === 1 ? r.y0 + r.y1 : r.x0 + r.x1) / 2,
      draw: () => void prism(p, r, underside, floor, side, null, false, ['vault', 'vault']),
    });
  // The span's near side is the outer one where nothing of the bridge stands before it: its arches
  // and posts show their faces, their ring and cutwaters; what stands behind is in the shade.
  const axis = t.axis,
    open = plan.parapets.some((r) => r.near) && axis !== null,
    nearest = Math.max(...plan.arches, ...plan.trestles),
    outer = (w: number) => open && w === nearest && w < 0.5,
    walls: Wall[] = [
      ...[...plan.arches, ...plan.trestles].map((w) => ({
        axis: axis!,
        w,
        run: plan.run,
        outer: outer(w),
      })),
      ...plan.skirts.map((k) => ({ ...k, outer: true })),
    ],
    fronts = walls.filter((l) => l.outer);
  for (const l of walls)
    supports.push({
      depth: t.x + t.y + l.w,
      draw: () => {
        if (!stone) return trestle(p, l, underside, feet, axis === null ? null : plan.ends);
        // a pad's wall is as deep as its tile, a span's reaches the wall behind it
        const back = axis === null ? -0.5 : plan.arches[0] < l.w ? plan.arches[0] : -0.5;
        if (axis === null)
          for (const [from, to] of pierSpans(l.run))
            prism(p, box(l.axis, from, to, back, l.w), underside, floor, side, null, false, [
              'vault',
              'vault',
            ]);
        p.flush();
        if (l.w === nearest || axis === null) vault(p, l, back, underside);
        archWall(p, l, underside, l.outer ? feet : null);
      },
    });
  // a timber bridge ends on masonry in the bank
  if (plan.trestles.length && axis !== null && !(plan.ends.lo && plan.ends.hi))
    for (const e of [-1, 1]) {
      if (!(e < 0 ? plan.ends.lo : plan.ends.hi)) continue;
      const [w0, w1] = [Math.min(...plan.trestles), Math.max(...plan.trestles)],
        far = plan.parapets.some((r) => !r.near) ? w0 - 0.03 : -0.5,
        near = plan.parapets.some((r) => r.near) ? w1 + 0.03 : 0.5,
        block = box(axis, e * 0.36, e * 0.5, far, near);
      supports.push({
        depth: t.x + t.y + (block.x0 + block.x1 + block.y0 + block.y1) / 2 + (e > 0 ? 1 : 0),
        draw: () => {
          prism(p, block, (x, y) => underside(x, y) - 1.5, floor, 'stoneWall', null);
          p.flush();
          const cap = box(axis, e * 0.345, e * 0.5, far - 0.012, near + 0.012);
          prism(p, cap, underside, (x, y) => underside(x, y) - 2.2, 'stoneTrim', null);
        },
      });
    }
  if (plan.trestles.length > 1) {
    const [a, b] = [Math.min(...plan.trestles), Math.max(...plan.trestles)];
    supports.push({ depth: t.x + t.y + (a + b) / 2, draw: () => crossBraces(p, a, b, underside) });
  }
  supports.sort((a, b) => a.depth - b.depth);
  p.target = under;
  const surface = t.waterline ?? WATERLINE,
    // the shadow it lays on the water: under it and before its near sides, beneath everything
    shadow = waterShadow(p, plan, fronts, surface);
  for (const s of supports) {
    s.draw();
    p.flush();
  }
  // a foot over painted water fades into it whether or not the tile itself is water: a tile at a
  // bridge's end is land, and the river painted over its edge still stands round the post there
  if (feet.length) under.addChild(waterFade(feet, surface));
  // Cutwaters stand in front of the near arches, one before each pier between two of them. The
  // ripples round their feet lie on the water behind them.
  const waters = stone ? fronts.flatMap((l) => cutwaters(p, l, underside)) : [],
    footings = stone && open && plan.arches.length ? endFootings(p, plan, underside, surface) : [],
    rings: Ring[] = [
      ...feet.map((f) => ({ ...f, depth: f.depth || 2 * f.half })),
      ...[...waters, ...footings].map((c) => c.ring),
    ],
    ripples = waterRings(p, rings, surface);
  if (ripples) under.addChild(ripples);
  for (const c of waters) c.draw();
  // The deck slab, its string course, then the far parapets on it.
  p.part = 'deck';
  const line = stone && t.carries !== 'road' ? t.line : undefined;
  if (line)
    prism(p, plan.deck, deck, underside, side, 'ballast', false, ['left', 'right'], `bed_${line}`);
  else prism(p, plan.deck, deck, underside, side, top, !stone);
  p.flush();
  if (stone) drains(p, plan, deck);
  for (const l of fronts) stringCourse(p, l.axis, plan.deck, underside);
  p.part = 'support';
  for (const f of footings) f.draw();
  p.part = 'deck';
  if (stone) under.addChild(gutters(p, plan, deck));
  if (stone && line) {
    // from wall to wall, or on to the seam where there is none; the line's own snow lies over it
    const d = plan.deck,
      wall = (near: boolean) => plan.parapets.some((r) => r.near === near),
      inner = t.narrow ? NARROW.parapet : ACROSS.parapet;
    if (axis === 1)
      snowField(p, 1, d.x0, d.x1, wall(false) ? -inner : d.y0, wall(true) ? inner : d.y1, deck);
    else if (axis === 0)
      snowField(p, 0, d.y0, d.y1, wall(false) ? -inner : d.x0, wall(true) ? inner : d.x1, deck);
    else snowField(p, 1, d.x0, d.x1, d.y0, d.y1, deck);
  }
  // a platform with no line on it is under snow all over; a road is driven clear of it
  const { x0, x1, y0, y1 } = plan.deck;
  if (axis === null && !t.piece && !(stone && line)) snowField(p, 1, x0, x1, y0, y1, deck);
  if (axis !== null && t.carries === 'road') snowOnRoad(p, plan, deck);
  p.part = 'parapet';
  for (const r of plan.parapets.filter((r) => !r.near)) parapet(p, r, deck);
  if (axis !== null) endPillars(p, plan, deck, false, surface);
  const approaches: BridgeParts['approaches'] = [],
    land = new Painter(tile, surfaces);
  land.cover = p.cover;
  land.part = 'approach';
  plan.past.forEach((what, k) => {
    if (!what || (t.carries === 'road' && what !== 'end')) return;
    land.target = new Container();
    land.target.cullable = true;
    approach(tile, plan, land, k, deck);
    approaches.push({ part: land.target, ahead: k === 1 || k === 2 ? 1 : -1 });
  });
  const shape = p.cover!,
    cover = new MeshSimple({
      texture: surfaces[side],
      vertices: new Float32Array(shape.verts),
      uvs: new Float32Array(shape.verts.length),
      indices: new Uint32Array(shape.idx),
    });
  cover.label = 'cover';
  p.cover = null;
  p.target = near;
  for (const r of plan.parapets.filter((r) => r.near)) parapet(p, r, deck);
  if (axis !== null) endPillars(p, plan, deck, true, surface);
  // on timber the line lies on the planks: over the track's ballast, under the trains
  const planking =
    stone || t.carries === 'road'
      ? null
      : axis !== null
        ? plankedTrack(p, plan, deck)
        : t.piece
          ? plankedPiece(p, plan, deck, t.piece)
          : null;
  under.cullable = near.cullable = true;
  const snow = [...p.snow.values(), ...land.snow.values()];
  return { under, near, planking, shadow, cover, approaches, snow };
}

/**
 * The tile as its faces are cut: past an edge where its deck rests on an abutment
 * (`plan.abutments`), over the next tile, the ground stands at least at the deck's end, the
 * line's bed carrying on whatever water is painted under it. So the deck's end face is buried,
 * and nothing under the deck shows below its end, behind the track that carries on. The abutment
 * starts ABUTMENT_INSET inside the deck's end, so the deck's edge covers where the cut meets it.
 */
function onAbutments(t: BridgeTile, plan: BridgePlan): BridgeTile {
  const { e, s } = plan.abutments;
  if (!e && !s) return t;
  const ground = t.ground,
    endE = e ? deckAtOffset(t, 0.5, 0) : -Infinity,
    endS = s ? deckAtOffset(t, 0, 0.5) : -Infinity,
    past = (along: number, across: number) =>
      along > 0.5 - ABUTMENT_INSET && along <= 1.5 && Math.abs(across) <= 0.5;
  return {
    ...t,
    ground: (x, y) => {
      const dx = x - t.x,
        dy = y - t.y,
        g = ground(x, y);
      return past(dx, dy) ? Math.max(g, endE) : past(dy, dx) ? Math.max(g, endS) : g;
    },
    top: t.top === undefined ? undefined : Math.max(t.top, endE, endS),
  };
}

/** A span's rect from along `l0` to `l1` and across `w0` to `w1`, in either order. */
function box(axis: 0 | 1, l0: number, l1: number, w0: number, w1: number): Rect {
  const a = spanPoint(axis, l0, w0),
    b = spanPoint(axis, l1, w1);
  return {
    x0: Math.min(a.x, b.x),
    x1: Math.max(a.x, b.x),
    y0: Math.min(a.y, b.y),
    y1: Math.max(a.y, b.y),
  };
}
/** The map point at along `l`, across `w` of the tile's span, or of a wall along `axis`. */
function mapPoint(t: BridgeTile, l: number, w: number, axis: 0 | 1 = t.axis!) {
  const o = spanPoint(axis, l, w);
  return { x: t.x + o.x, y: t.y + o.y };
}

/** A wall of supports in this tile: along `axis` at across `w`, at its place in the whole face. */
type Wall = {
  axis: 0 | 1;
  w: number;
  run: FaceRun;
  /** nothing of the bridge stands before it */ outer: boolean;
};

/** The arches of a wall as this tile sees them: their curves and where they open in it. */
function arches(p: Painter, { axis, w, run }: Wall, underside: Z) {
  const t = p.t,
    { count, pitch, open } = archRow(run.length),
    // round where the bridge stands high enough for it, else as flat as the water under it asks
    rise = run.tall ? open * EDGE : Math.min(ARCH_RISE, open * EDGE * 1.15),
    curve = (d: number, half: number, up: number) =>
      up * Math.sqrt(Math.max(0, 1 - (d / half) ** 2)),
    /** Along offsets of the arches' middles that open in this tile. */
    middles: number[] = [];
  for (let j = 0; j < count; j++) {
    const c = (j + 0.5) * pitch - run.at - 0.5;
    if (c + open > -0.5 && c - open < 0.5) middles.push(c);
  }
  /** The wall at along `l`: its map point, the ground, its top, where its arches spring. */
  const at = (l: number) => {
    const { x, y } = mapPoint(t, l, w, axis),
      z1 = underside(x, y);
    return { x, y, z0: p.ground(x, y), z1, spring: z1 - ARCH_HEAD - rise };
  };
  return { open, rise, curve, middles, at };
}

/**
 * The inside of the arches of a wall, as deep as the bridge (`back`): the curved part over each
 * pier's side that faces the camera, up to where the curve turns away from it.
 */
function vault(p: Painter, wall: Wall, back: number, underside: Z) {
  const { open, rise, curve, middles, at } = arches(p, wall, underside),
    [su, sv] = SCALE.stoneWall,
    depth = wall.w - back,
    n = 6;
  for (const c of middles)
    for (let i = 0; i < n; i++) {
      // finer toward the springing, where the curve is steep
      const d0 = -open * Math.cos(((i / n) * Math.PI) / 2),
        d1 = -open * Math.cos((((i + 1) / n) * Math.PI) / 2);
      if (c + d0 < -0.5 || c + d1 > 0.5) continue;
      const a = at(c + d0),
        b = at(c + d1),
        za = a.spring + curve(d0, open, rise),
        zb = b.spring + curve(d1, open, rise);
      if (zb - za <= TILE_H * (d1 - d0)) break;
      if (za < p.horizon(a.x, a.y) || zb < p.horizon(b.x, b.y)) continue;
      const behind = (l: number) => mapPoint(p.t, l, back, wall.axis),
        a2 = behind(c + d0),
        b2 = behind(c + d1);
      p.quad(
        'stoneWall',
        'vault',
        [
          screen(b.x, b.y, zb),
          screen(b2.x, b2.y, zb),
          screen(a2.x, a2.y, za),
          screen(a.x, a.y, za),
        ],
        [
          [0, -zb / sv],
          [(depth * EDGE) / su, -zb / sv],
          [(depth * EDGE) / su, -za / sv],
          [0, -za / sv],
        ],
      );
    }
  p.flush();
}

/** How far the parts of a wall lie over each other at their joints, tiles. */
const LAP = 0.004;
/**
 * A wall in a vertical plane from the ground (the waterline) up to the deck's underside, with the
 * arches of its face sprung so that their crowns stand ARCH_HEAD under the deck. Only its lit face
 * is drawn. The outer wall on the camera's side has a ring of voussoirs round each arch and reports
 * its piers' `feet`, which fade into the water; a wall behind it stands in the shade.
 */
function archWall(p: Painter, line: Wall, underside: Z, feet: Foot[] | null) {
  const t = p.t,
    { axis, w, outer } = line,
    { open, rise, curve, middles, at } = arches(p, line, underside),
    [su, sv] = SCALE.stoneWall,
    light: Light = outer ? (axis === 1 ? 'left' : 'right') : 'shade',
    // s along the wall in map coordinates, so neighbours continue the courses.
    along = (x: number, y: number) => (axis === 1 ? x : y) * EDGE,
    uv = (s: number, z: number) => [s / su, -z / sv] as [number, number],
    // Split every STEP, so the arches are round. Each pier is a wall of its own, so it knows where
    // it was cut and its foot can fade into the water. Each reaches a hair under the next, or the
    // water behind would shine through the joint.
    part = (a: number, b: number, foot: (l: number, h: ReturnType<typeof at>) => number) => {
      const [from, to] = [Math.max(-0.5, a - LAP), Math.min(0.5, b + LAP)];
      return wall(
        p,
        'stoneWall',
        light,
        to - from,
        STEP,
        (k) => {
          const l = from + (to - from) * k,
            h = at(l);
          return upright(p, h.x, h.y, along(h.x, h.y), h.z1, foot(l, h));
        },
        uv,
      );
    };
  for (const [from, to] of pierSpans(line.run)) {
    const cut = part(from, to, (_, h) => h.z0);
    if (!feet) continue;
    const a = spanPoint(axis, from, w),
      b = spanPoint(axis, to, w),
      x0 = Math.min(a.x, b.x),
      x1 = Math.max(a.x, b.x),
      y1 = Math.max(a.y, b.y);
    feet.push({
      x: t.x + (x0 + x1) / 2,
      y: t.y + y1,
      half: (x1 - x0) / 2,
      depth: axis === 1 ? 0 : y1 - Math.min(a.y, b.y),
      cut,
    });
  }
  for (const c of middles)
    part(Math.max(-0.5, c - open), Math.min(0.5, c + open), (l, h) =>
      Math.max(h.z0, h.spring + curve(l - c, open, rise)),
    );
  if (!outer) return;
  p.flush();
  // The voussoirs: from the arch out to a wider curve, their joints turning round with it.
  const half = open + RING / EDGE,
    centre = axis === 1 ? t.x : t.y,
    stones = Math.max(2, Math.round(open * 5.5));
  for (const c of middles) {
    const from = Math.max(-0.5, c - half),
      to = Math.min(0.5, c + half),
      ring = (l: number) => {
        const h = at(l),
          d = l - c,
          low = h.spring + (Math.abs(d) < open ? curve(d, open, rise) : 0),
          high = Math.min(h.z1 - 0.5, h.spring + curve(d, half, rise + RING));
        return { ...h, low: Math.max(h.z0, low), high };
      };
    if (to - from < 1e-6) continue;
    wall(
      p,
      'stoneTrim',
      light,
      to - from,
      STEP,
      (k) => {
        const h = ring(from + (to - from) * k);
        // asked of the ground in front whatever its bound, so it splits the same with or without one
        return upright(p, h.x, h.y, along(h.x, h.y), Math.max(h.high, h.low), h.low, true);
      },
      (s, z) => {
        const l = Math.max(from, Math.min(to, s / EDGE - centre)),
          h = ring(l),
          d = Math.max(-1, Math.min(1, (l - c) / half));
        return [
          (Math.acos(-d) / Math.PI) * stones,
          h.high - z > (h.high - h.low) / 2 ? 0.95 : 0.05,
        ];
      },
    );
  }
}

/** A foot in the water: the middle of its +y side, half that side, and how deep it is along y. */
type Ring = { x: number; y: number; half: number; depth: number };

/**
 * The cutwater before each pier between two arches of a face whose middle lies in this tile
 * (CUTWATER). Its prow is half an octagon in plan, which reads as round at this size.
 */
function cutwaters(p: Painter, { axis, w, run }: Wall, underside: Z) {
  const out: { ring: Ring; draw: () => void }[] = [],
    t = p.t,
    { count, pitch } = archRow(run.length),
    { footing, prow, pilaster } = CUTWATER;
  for (let j = 1; j < count; j++) {
    const l = j * pitch - run.at - 0.5;
    if (l < -0.5 - 1e-6 || l >= 0.5 - 1e-6) continue;
    const c = mapPoint(t, l, w, axis),
      base = p.ground(c.x, c.y),
      top = underside(c.x, c.y);
    if (top - base < 10) continue;
    const foot = box(axis, l - footing.half, l + footing.half, w, w + footing.out);
    // Its tops are not cut to a bank in front, so it stands only where no bank reaches its foot.
    if (
      [foot.x0, foot.x1].some((x) =>
        [foot.y0, foot.y1].some((y) => p.horizon(t.x + x, t.y + y) > base + 0.5),
      )
    )
      continue;
    // the corners of a stage from the screen's left to its right
    const side = axis === 1 ? 1 : -1,
      corners = ({ half, out }: { half: number; out: number }) =>
        [
          [-half, 0],
          [-half * 0.42, out],
          [half * 0.42, out],
          [half, 0],
        ].map(([dl, dw]) => mapPoint(t, l + side * dl, w + dw, axis)),
      lights: readonly Light[] =
        axis === 1 ? ['left', 'left', 'turned'] : ['turned', 'right', 'right'],
      damp: readonly Light[] =
        axis === 1 ? ['damp', 'damp', 'dampTurned'] : ['dampTurned', 'dampDark', 'dampDark'],
      [su, sv] = SCALE.stoneWall,
      /** The faces of a stage that show, from `low` up to `high`. */
      faces = (at: P[], low: number, high: number, tints: readonly Light[]) => {
        let s = 0;
        for (let i = 0; i < 3; i++) {
          const [a, b] = [at[i], at[i + 1]],
            from = s,
            len = Math.hypot(b.x - a.x, b.y - a.y);
          s += len * EDGE;
          if (screen(b.x, b.y, 0).x <= screen(a.x, a.y, 0).x) continue;
          p.quad(
            'stoneWall',
            tints[i],
            [
              screen(a.x, a.y, high),
              screen(b.x, b.y, high),
              screen(b.x, b.y, low),
              screen(a.x, a.y, low),
            ],
            [
              [from / su, -high / sv],
              [s / su, -high / sv],
              [s / su, -low / sv],
              [from / su, -low / sv],
            ],
          );
        }
      },
      wet = base + 3,
      crown = base + Math.min(15, (top - base) * 0.62);
    const draw = () => {
      const column = box(axis, l - pilaster.half, l + pilaster.half, w - 0.02, w + pilaster.out);
      prism(
        p,
        column,
        () => top + 0.5,
        () => crown - 1,
        'stoneWall',
        null,
      );
      p.flush();
      const low = corners(footing),
        up = corners(prow),
        apex = screen(c.x, c.y, crown + prow.cap);
      faces(low, base, wet, damp);
      p.quad(
        'stoneTrim',
        'dampTurned',
        low.map((q) => screen(q.x, q.y, wet)),
        [
          [0, 0.5],
          [0.1, 0.9],
          [0.4, 0.9],
          [0.5, 0.5],
        ],
      );
      p.flush();
      faces(up, wet, crown, lights);
      p.flush();
      const rim = up.map((q) => screen(q.x, q.y, crown));
      for (let i = 0; i < 3; i++)
        p.quad(
          'stoneTrim',
          axis === 1 ? (i === 2 ? 'turned' : 'ledge') : i === 0 ? 'ledge' : 'turned',
          [rim[i], rim[i + 1], apex, apex],
          [
            [0.02, 0.9],
            [0.23, 0.9],
            [0.12, 0.1],
            [0.12, 0.1],
          ],
        );
      p.flush();
      const snow = snowIn(p);
      for (let i = 0; i < 3; i++)
        snow
          .poly([rim[i], rim[i + 1], apex].map((q) => ({ x: q.x, y: q.y - 0.5 })))
          .fill(i === (axis === 1 ? 2 : 1) ? 0xd3deeb : 0xf3f7fb);
    };
    out.push({
      draw,
      ring: {
        x: t.x + (foot.x0 + foot.x1) / 2,
        y: t.y + foot.y1,
        half: (foot.x1 - foot.x0) / 2,
        depth: foot.y1 - foot.y0,
      },
    });
  }
  return out;
}

/** A timber deck's sleepers a tile, and the boards across it: one for each sleeper. */
const SLEEPERS = 7;
/** Half a sleeper across the line and along it, in tiles; the first by gauge. */
const SLEEPER = { wide: 0.235, narrow: 0.14, along: 0.03 } as const;
/**
 * A timber deck's running surface, drawn over the track piece so no ground ballast shows on the
 * bridge: boards across it under the line, a walk of planks along each side of it (between two
 * lines side by side too), and the line's sleepers and rails on them.
 */
function plankedTrack(p: Painter, plan: BridgePlan, deck: Z) {
  const t = p.t,
    axis = t.axis!,
    c = new Container(),
    across = t.narrow ? NARROW : ACROSS,
    // to the parapet, or to the seam where there is none
    lo = plan.parapets.some((r) => !r.near) ? -across.parapet + 0.005 : -0.5,
    hi = plan.parapets.some((r) => r.near) ? across.parapet - 0.005 : 0.5,
    sleeper = t.narrow ? SLEEPER.narrow : SLEEPER.wide,
    walk = Math.min(hi, -lo, sleeper + 0.045),
    [su, sv] = SCALE.woodGrain,
    cls = t.line ?? (t.narrow ? 'narrow' : 'branch'),
    rail = RAIL_OFFSET[cls],
    at = (l: number, w: number, lift = 0) => {
      const m = mapPoint(t, l, w);
      return screen(m.x, m.y, deck(m.x, m.y) + lift);
    },
    quad = (l0: number, l1: number, w0: number, w1: number, lift = 0) => [
      at(l0, w0, lift),
      at(l1, w0, lift),
      at(l1, w1, lift),
      at(l0, w1, lift),
    ];
  p.target = c;
  p.part = 'planking';
  const pitch = 1 / SLEEPERS,
    centre = axis === 1 ? t.x : t.y,
    tone = (k: number) => (((k * 7) % 3) + 3) % 3,
    tones = ['top', 'left', 'board'] as const;
  for (let i = 0; i < SLEEPERS; i++) {
    const l = -0.5 + i * pitch,
      // one tone of three for each board, by where it lies on the map
      k = tone(Math.round((centre + l) * SLEEPERS)),
      u = ((k * 7) % su) / su;
    p.quad('woodGrain', tones[k], quad(l, l + pitch, -walk, walk), [
      [u, 0],
      [u + 0.6, 0],
      [u + 0.6, (2 * walk * EDGE) / sv],
      [u, (2 * walk * EDGE) / sv],
    ]);
  }
  // the walks: planks along the line, in quarters to follow the deck's grade
  const plank = 0.1,
    // a pale and a dark plank of the painted deck, across the texture
    painted = [
      [0.34, 0.64],
      [0.04, 0.26],
    ] as const;
  for (const [from, to] of [
    [lo, -walk],
    [walk, hi],
  ] as const) {
    const n = Math.max(1, Math.round((to - from) / plank));
    if (to - from < 0.02) continue;
    for (let k = 0; k < n; k++)
      for (let i = 0; i < 4; i++) {
        const l = -0.5 + i / 4,
          u = centre + l + k * 0.37,
          [v0, v1] = painted[(k + (from < 0 ? 0 : 1)) % 2];
        p.quad(
          'woodTop',
          'top',
          quad(l, l + 0.25, lerp(from, to, k / n), lerp(from, to, (k + 1) / n)),
          [
            [u, v0],
            [u + 0.25, v0],
            [u + 0.25, v1],
            [u, v1],
          ],
        );
      }
  }
  p.flush();
  const g = new Graphics(),
    seam = { color: 0x3a2718, alpha: 0.6 };
  for (let i = 0; i < SLEEPERS; i++) {
    const l = -0.5 + i * pitch;
    g.poly(quad(l, l + 0.018, -walk, walk)).fill(seam);
  }
  for (const [from, to] of [
    [lo, -walk],
    [walk, hi],
  ] as const) {
    const n = Math.max(1, Math.round((to - from) / plank));
    if (to - from < 0.02) continue;
    for (let k = 0; k <= n; k++) {
      const w = lerp(from, to, k / n);
      for (let i = 0; i < 4; i++)
        g.poly(
          quad(-0.5 + i / 4, -0.25 + i / 4, Math.max(from, w - 0.01), Math.min(to, w + 0.01)),
        ).fill(seam);
    }
  }
  // sleepers let into the boards, each with its near side in the shade
  for (let i = 0; i < SLEEPERS; i++) {
    const l = -0.5 + (i + 0.5) * pitch,
      [l0, l1] = [l - SLEEPER.along, l + SLEEPER.along];
    g.poly([at(l0, sleeper), at(l1, sleeper), at(l1, sleeper, -1), at(l0, sleeper, -1)]).fill({
      color: axis === 1 ? 0x3f2c1f : 0x35251a,
    });
    g.poly([at(l1, -sleeper), at(l1, sleeper), at(l1, sleeper, -1), at(l1, -sleeper, -1)]).fill({
      color: axis === 1 ? 0x35251a : 0x3f2c1f,
    });
    g.poly(quad(l0, l1, -sleeper, sleeper)).fill({ color: i % 3 ? 0x5e4431 : 0x68503b });
  }
  c.addChild(g);
  // snow fills the gaps between the sleepers and dusts them; the walks are deep in it
  for (const [from, to] of [
    [lo, -sleeper - 0.02],
    [sleeper + 0.02, hi],
  ] as const)
    snowField(p, axis, -0.5, 0.5, from, to, deck);
  const s = snowIn(p);
  for (let i = 0; i < SLEEPERS; i++) {
    const l = -0.5 + i * pitch,
      edge = pitch / 2 - SLEEPER.along,
      k = Math.round((centre + l) * SLEEPERS),
      deep = 0.72 + 0.22 * speck(k, 3);
    // one half gap at each side of the sleeper
    for (const [a, b] of [
      [l, l + edge],
      [l + pitch - edge, l + pitch],
    ])
      s.poly(quad(a, b, -sleeper - 0.02, sleeper + 0.02, 0.2)).fill({
        color: SNOW.lies,
        alpha: deep,
      });
    s.poly(quad(l + edge, l + pitch - edge, -sleeper - 0.02, sleeper + 0.02, 0.2)).fill({
      color: SNOW.lies,
      alpha: 0.38,
    });
  }
  // the rails as the line's own track has them, so they run on over the end of the deck
  const rails = new Graphics();
  for (const side of [-rail, rail])
    for (const { width, color, dy } of railStrokes(cls)) {
      for (let i = 0; i <= 4; i++) {
        const q = at((-0.5 + i / 4) * (1 + 2 * RAIL_LAP), side, -dy);
        if (i) rails.lineTo(q.x, q.y);
        else rails.moveTo(q.x, q.y);
      }
      rails.stroke({ width, color });
    }
  c.addChild(rails);
  c.cullable = true;
  return c;
}

/** The roads of a piece as they cross its tile, or this tile of it, in offsets from the tile's middle. */
function piecePaths({ member, ...piece }: BridgePiece) {
  if (member === undefined) return tilePaths(piece, piece.rot);
  const kind = piece.kind as UnitKind,
    n = CLASS_N[piece.cls],
    own = unitDef(kind, n, piece.rot, piece.form).members[member];
  return unitRailPaths(kind, n, piece.rot, piece.form).map((points) => ({
    points: points.map((q) => ({ x: q.x - own.dx, y: q.y - own.dy })),
    cls: piece.cls,
  }));
}
/** What of a convex shape, in offsets from the tile's middle, lies on the tile or SLEEPER_LAP past it. */
function onTile(shape: Vec2[]): Vec2[] {
  for (const k of ['x', 'y'] as const)
    for (const side of [-1, 1]) {
      const depth = (q: Vec2) => 0.5 + SLEEPER_LAP - side * q[k];
      shape = shape.flatMap((q, i) => {
        const from = shape[(i || shape.length) - 1],
          [a, b] = [depth(from), depth(q)],
          cross = { x: lerp(from.x, q.x, a / (a - b)), y: lerp(from.y, q.y, a / (a - b)) };
        return a < 0 === b < 0 ? (b < 0 ? [] : [q]) : b < 0 ? [cross] : [cross, q];
      });
    }
  return shape;
}
/**
 * How far a timber deck's rails and a pad's sleepers reach over its edges, in tiles: the snow of the
 * tile beside it does so too (`snowField`), and would cut them there. A rail's stroke ends square
 * to it, not along the edge, so it needs the more.
 */
const RAIL_LAP = 0.05,
  SLEEPER_LAP = 0.014;
/** A line that starts and ends `by` further out. */
function lapped(line: Vec2[], by: number): Vec2[] {
  const out = (end: Vec2, before: Vec2) => {
    const l = Math.hypot(end.x - before.x, end.y - before.y) || 1;
    return { x: end.x + ((end.x - before.x) / l) * by, y: end.y + ((end.y - before.y) / l) * by };
  };
  return [out(line[0], line[1]), ...line, out(line.at(-1)!, line.at(-2)!)];
}
/** What of the stretch from `a` to `b` lies on the tile, or RAIL_LAP past it; or null. */
function stretchOnTile(a: Vec2, b: Vec2): [Vec2, Vec2] | null {
  let [from, to] = [0, 1];
  for (const k of ['x', 'y'] as const)
    for (const side of [-1, 1]) {
      const [p, q] = [a, b].map((e) => 0.5 + RAIL_LAP - side * e[k]);
      if (p < 0 && q < 0) return null;
      if (p < 0) from = Math.max(from, p / (p - q));
      else if (q < 0) to = Math.min(to, p / (p - q));
    }
  const on = (f: number) => ({ x: lerp(a.x, b.x, f), y: lerp(a.y, b.y, f) });
  return from < to ? [on(from), on(to)] : null;
}
/**
 * A timber pad's running surface, over the track piece as a straight's is (`plankedTrack`): the
 * boards, and on them the sleepers and rails of the curve, switch or crossing the pad carries.
 */
function plankedPiece(p: Painter, plan: BridgePlan, deck: Z, piece: BridgePiece) {
  const t = p.t,
    d = plan.deck,
    c = new Container(),
    at = (q: Vec2, lift = 0) => screen(t.x + q.x, t.y + q.y, deck(t.x + q.x, t.y + q.y) + lift),
    map = (x: number, y: number) => [t.x + x, t.y + y] as [number, number],
    paths = piecePaths(piece);
  p.target = c;
  p.part = 'planking';
  p.quad(
    'woodTop',
    'top',
    [
      at({ x: d.x0, y: d.y0 }),
      at({ x: d.x1, y: d.y0 }),
      at({ x: d.x1, y: d.y1 }),
      at({ x: d.x0, y: d.y1 }),
    ],
    [map(d.x0, d.y0), map(d.x1, d.y0), map(d.x1, d.y1), map(d.x0, d.y1)],
  );
  p.flush();
  const g = new Graphics();
  snowField(p, 1, d.x0, d.x1, d.y0, d.y1, deck);
  const s = snowIn(p);
  for (const path of paths) {
    const { points, cls } = path,
      half = cls === 'narrow' ? SLEEPER.narrow : SLEEPER.wide,
      sleepers = railSleepers(path);
    let gone = 0,
      k = 0;
    for (let i = 1; i < points.length; i++) {
      const [a, b] = [points[i - 1], points[i]],
        len = Math.hypot(b.x - a.x, b.y - a.y);
      for (; k < sleepers.length && sleepers[k] <= gone + len + 1e-9; k++) {
        const f = (sleepers[k] - gone) / (len || 1),
          [u, v] = [(b.x - a.x) / (len || 1), (b.y - a.y) / (len || 1)],
          corner = (along: number, across: number) => ({
            x: lerp(a.x, b.x, f) + u * along * SLEEPER.along - v * across * half,
            y: lerp(a.y, b.y, f) + v * along * SLEEPER.along + u * across * half,
          }),
          top = onTile([corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)]);
        if (top.length < 3) continue;
        // under the snow; a tile of a wide piece may have none
        if (!g.parent) c.addChildAt(g, c.getChildIndex(s.parent!));
        // let into the boards: a dark rim shows under its near sides
        g.poly(top.map((q) => at(q, -0.9))).fill({ color: 0x35251a });
        g.poly(top.map((q) => at(q))).fill({ color: k % 3 ? 0x5e4431 : 0x68503b });
        s.poly(top.map((q) => at(q))).fill(0x978f8b);
      }
      gone += len;
    }
  }
  const rails = new Graphics();
  for (const path of paths) {
    const { left, right } = railLines(path);
    for (const rail of [left, right].map((r) => lapped(r, RAIL_LAP)))
      for (const { width, color, dy } of railStrokes(path.cls)) {
        let drawn = false;
        for (let i = 1; i < rail.length; i++) {
          const part = stretchOnTile(rail[i - 1], rail[i])?.map((q) => at(q, -dy));
          if (part && !drawn) rails.moveTo(part[0].x, part[0].y);
          if (part) rails.lineTo(part[1].x, part[1].y);
          drawn = !!part;
          if (part && !rails.parent) c.addChild(rails);
        }
        rails.stroke({ width, color });
      }
  }
  c.cullable = true;
  return c;
}

/** How far past the end of a bridge the wall that takes its line on to dry land may reach, tiles. */
const APPROACH = 1;
/** How far past the end of its bridge a road is as narrow as on land, tiles. */
const ROAD_RAMP = 0.42;
/** World px its kerb stands over the ballast. */
const KERB = 0.9;
/** How far from the tile's middle, up to APPROACH past its edge, a line of these heights runs on. */
function lineEnd(height: (l: number) => number) {
  let l = 0.5;
  // a drop no rail makes: past the line's end it is the ground that is read
  while (l < 0.5 + APPROACH && Math.abs(height(l + 1 / 16) - height(l)) < 5) l += 1 / 16;
  return l;
}
/**
 * Where a line leaves the bridge over edge `k` for the bank. The painter's shore is rounder than
 * the tiles, so the water may reach in under the line there: a masonry wall on each free side then
 * takes it on to dry land, its kerb running out of the bridge's own wall, with ballast from kerb to
 * kerb. On dry ground the ballast only runs out behind the deck, thinning stone by stone. Beside a
 * line on the ground the ballast fills the strip between the two. A road comes off the deck as wide
 * as that and narrows to its width on land, trodden soil on both sides of the gravel.
 */
function approach(tile: BridgeTile, plan: BridgePlan, p: Painter, k: number, deck: Z) {
  const t = tile,
    // cut to the ground as it is painted, not as the abutment stands
    road = t.carries === 'road',
    line = t.line ?? (t.narrow ? 'narrow' : 'branch'),
    bed: Light = road ? 'bed_road' : `bed_${line}`,
    lane = t.lane?.[k] ?? 0,
    surface = t.waterline ?? WATERLINE,
    out: 0 | 1 = k % 2 ? 1 : 0,
    sign = k === 1 || k === 2 ? 1 : -1,
    { deck: d } = plan,
    [w0, w1] = out ? [d.y0, d.y1] : [d.x0, d.x1],
    rim = mapPoint(t, sign * 0.5, 0, out),
    // the deck's end is level with the line that runs on
    z = deck(rim.x, rim.y),
    at = (l: number, w: number) => mapPoint(t, sign * l, w, out),
    /** The line's height at a map point past the end: it may come down from a raised deck. */
    run: Z = (x, y) => {
      if (!t.rail) return z;
      const l = sign * (out ? x - t.x : y - t.y);
      if (l <= 0.5) return z;
      const q = at(l, 0);
      return t.rail(q.x, q.y);
    },
    // as far as there is a line: one that ends on the ramp breaks off
    limit = lineEnd((l) => run(at(l, 0).x, at(l, 0).y)),
    /**
     * How far from the tile's middle the line needs a bank of its own beside across `w`: over the
     * painted water, and where a line coming down from a deck still stands above the ground.
     */
    shore = (w: number) => {
      let last = 0;
      for (let l = 0.53; l <= limit; l += 1 / 16) {
        const q = at(l, w),
          o = at(l, w + Math.sign(w) * 0.08);
        if (p.ground(q.x, q.y) <= surface + 2 || run(q.x, q.y) - p.ground(o.x, o.y) > 4) last = l;
      }
      return last;
    },
    seed = t.x * 13 + t.y * 29 + k * 7;
  if (plan.past[k] === 'beside') {
    // a strip of ballast between the deck and the line on the ground beside it
    lay(w0, w1, (_, i) => 0.62 + 0.08 * speck(seed, i + 70));
    return;
  }
  /** Ballast from the deck's end to `end` tiles from the middle, across `from` to `to`. */
  function lay(from: number, to: number, end: (w: number, i: number) => number) {
    const n = Math.max(4, Math.round((to - from) * (road ? 32 : 16))),
      ends = Array.from({ length: n + 1 }, (_, i) =>
        Math.min(limit, end(lerp(from, to, i / n), i)),
      ),
      snow = snowIn(p),
      [su, sv] = SCALE.ballast,
      uv = (q: P) => (out ? [q.x / su, q.y / sv] : [q.y / su, q.x / sv]) as [number, number];
    for (let i = 0; i < n; i++) {
      const [a, b] = [lerp(from, to, i / n), lerp(from, to, (i + 1) / n)],
        soil = road && Math.abs((a + b) / 2 - lane) > ROAD_HALF - 0.05,
        // in steps along the line, which may climb
        steps = Math.max(1, Math.ceil((Math.max(ends[i], ends[i + 1]) - 0.5) / 0.125));
      for (let k = 0; k < steps; k++) {
        const l = (e: number, k: number) => lerp(0.5, e, k / steps),
          q = [
            at(l(ends[i], k), a),
            at(l(ends[i], k + 1), a),
            at(l(ends[i + 1], k + 1), b),
            at(l(ends[i + 1], k), b),
          ];
        p.quad(
          'ballast',
          soil ? 'bed_soil' : bed,
          q.map((c) => screen(c.x, c.y, run(c.x, c.y))),
          q.map(uv),
        );
        // a road is driven clear of it
        if (soil || !road)
          snow
            .poly(q.map((c) => screen(c.x, c.y, run(c.x, c.y) + 0.3)))
            .fill({ color: SNOW.lies, alpha: 0.9 });
      }
    }
    p.flush();
    p.target.addChild(snow.parent!);
    return { n, ends, snow };
  }
  // the walls: one on each side where no other line of the bridge runs on beside this one
  const across = t.narrow ? NARROW : ACROSS,
    walled = (near: boolean) => t.axis === null || plan.parapets.some((r) => r.near === near);
  let [from, to] = [w0, w1];
  for (const near of [false, true]) {
    if (!walled(near)) continue;
    const side = near ? 1 : -1,
      reach = shore(side * (across.deck - 0.02));
    if (reach < 0.6) continue;
    const inner = side * across.parapet,
      end = Math.min(limit, reach + 0.12),
      wall = box(out, sign * 0.5, sign * end, inner, side * across.deck),
      tip = at(end, side * (across.deck + 0.06)),
      // where it stops short of level ground it falls to it, as a wing does
      fall = Math.max(0, run(tip.x, tip.y) - p.ground(tip.x, tip.y) - 2),
      top: Z = (x, y) => {
        const l = sign * (out ? x - t.x : y - t.y);
        return run(x, y) + KERB - fall * Math.min(1, Math.max(0, (l - end) / 0.4 + 1)) ** 1.4;
      };
    prism(p, wall, top, near ? () => -Infinity : run, 'stoneWall', 'stoneTrim');
    if (near) {
      const damp: Z = () => surface + 3;
      prism(p, wall, damp, () => -Infinity, 'stoneWall', null, false, ['damp', 'dampDark']);
    }
    p.flush();
    snowOn(p, wall, top);
    if (near) to = inner;
    else from = inner;
  }
  /** How far out a road's ramp reaches at `w` across, narrowing in a soft curve. */
  const ramp = (w: number) => {
    const off = (Math.abs(w - lane) - ROAD_HALF) / (across.parapet - ROAD_HALF);
    return 0.5 + (off <= 0 ? ROAD_RAMP + 0.1 : ROAD_RAMP * (1 - Math.min(1, off)) ** 1.6);
  };
  // the ballast, its end as ragged as the strips it is laid in
  const { n, ends, snow } = lay(from, to, (w, i) => {
    const far = shore(w);
    return (
      Math.max(far ? far + 0.12 : 0.53, road ? Math.max(ramp(w), 0.62) : 0) +
      0.07 * speck(seed, i + 70)
    );
  });
  // loose stones past it
  const g = new Graphics(),
    tint = LIGHT[bed];
  for (let i = 0; i < 80 * (to - from); i++) {
    const u = speck(seed, i + 200),
      // most of them near the ballast, a few further out
      l = ends[Math.round(u * n)] - 0.02 + speck(seed, i) ** 2 * 0.22;
    if (l > limit) continue;
    const m = at(l, lerp(from, to, u));
    if (p.ground(m.x, m.y) <= surface + 2) continue;
    const q = screen(m.x, m.y, run(m.x, m.y)),
      size = 0.35 + 0.5 * speck(seed, i + 400);
    g.ellipse(q.x, q.y + 0.3, size, size * 0.6).fill({ color: 0x3a342b, alpha: 0.3 });
    g.ellipse(q.x, q.y, size, size * 0.6).fill(dimmed(tint, 0.58 + 0.24 * speck(seed, i + 600)));
    snow.ellipse(q.x, q.y - 0.1, size * 1.05, size * 0.62).fill(SNOW.lies);
  }
  g.label = 'pebbles';
  p.target.addChild(g, snow.parent!);
  // a timber deck ends on a heavy beam across it, the sill it rests on; not where the line comes
  // down from a raised one, away under it
  if (t.material === 'wood' && t.axis !== null && !t.raised) {
    const lift: Z = () => z + 0.6,
      sill = box(out, sign * 0.5, sign * (0.5 + SILL), w0, w1);
    prism(p, sill, lift, () => z - DECK, 'woodGrain', 'woodTop', true, ['left', 'right'], 'board');
    p.flush();
    snowOn(p, sill, lift);
  }
}
const dimmed = (color: number, k: number) =>
  (Math.round(((color >> 16) & 255) * k) << 16) |
  (Math.round(((color >> 8) & 255) * k) << 8) |
  Math.round((color & 255) * k);

/** A moulded band along the deck's near edge on a wall along `axis`, a little proud of it. */
function stringCourse(p: Painter, axis: 0 | 1, deck: Rect, underside: Z) {
  const t = p.t,
    stone = t.material === 'stone',
    out = 0.018,
    low: Z = (x, y) => underside(x, y) - 0.6,
    high: Z = (x, y) => underside(x, y) + 1.4,
    surface: Surface = stone ? 'stoneTrim' : 'woodGrain',
    light: Light = stone ? 'left' : 'shade';
  if (axis === 1) {
    const y = t.y + deck.y1 + out;
    face(p, t.x + deck.x0, y, t.x + deck.x1, y, high, low, surface, light, !stone);
  } else {
    const x = t.x + deck.x1 + out;
    face(
      p,
      x,
      t.y + deck.y1,
      x,
      t.y + deck.y0,
      high,
      low,
      surface,
      stone ? 'right' : light,
      !stone,
    );
  }
  p.flush();
}

/** How far a stone bridge's walls run on into the bank past its end, falling to the ground, tiles. */
const WING = 0.34;
/**
 * Where the bridge meets a bank, on one side: a square pillar from the ground up past the
 * parapet, with a cap, and in stone a wing wall running down into the bank beside the track.
 */
function endPillars(p: Painter, plan: BridgePlan, deck: Z, nearSide: boolean, surface: number) {
  const t = p.t,
    axis = t.axis!,
    stone = t.material === 'stone',
    across = t.narrow ? NARROW : ACROSS,
    sign = nearSide ? 1 : -1;
  if (!plan.parapets.some((r) => r.near === nearSide)) return;
  // a bridge of one tile is a culvert: a low stone closes its parapet, no gatepost
  const culvert = plan.ends.lo && plan.ends.hi && stone;
  const lift =
    (h: number): Z =>
    (x, y) =>
      deck(x, y) + h;
  for (const e of [-1, 1]) {
    if (!(e < 0 ? plan.ends.lo : plan.ends.hi)) continue;
    const inner = sign * (across.parapet - 0.012),
      outer = sign * (across.deck + (nearSide ? 0.06 : 0.012)),
      shaft = box(axis, e * 0.37, e * 0.5, inner, outer),
      // it stands on the bank; over water its foot is a pier under the deck (`footings`)
      stand = mapPoint(t, e * 0.43, outer),
      bottom: Z =
        nearSide && p.ground(stand.x, stand.y) > surface + 2 ? () => -Infinity : lift(-DECK),
      material: Surface = stone ? 'stoneWall' : 'woodGrain',
      height = culvert ? 3.6 : stone ? 6 : 9;
    if (stone) {
      // the wing: it falls from the pillar into the bank, along the line where that comes down
      const foot: Z = (x, y) =>
        t.rail ? t.rail(axis === 1 ? x : t.x, axis === 1 ? t.y : y) : deck(end.x, end.y);
      const top: Z = (x, y) => {
        const l = (axis === 1 ? x - t.x : y - t.y) * e,
          end = mapPoint(t, e * 0.5, 0);
        return (
          Math.min(deck(end.x, end.y), foot(x, y)) +
          5.5 -
          Math.min(1, Math.max(0, (l - 0.5) / WING)) ** 1.4 * 4.8
        );
      };
      const wing = box(axis, e * 0.5, e * (0.5 + WING), inner, sign * across.deck),
        end = mapPoint(t, e * 0.5, 0);
      p.part = 'abutment';
      prism(p, wing, top, foot, 'stoneWall', 'stoneTrim');
      p.flush();
      snowOn(p, wing, top);
      p.part = 'parapet';
    }
    prism(p, shaft, lift(height), bottom, material, stone ? null : 'woodTop');
    p.flush();
    if (!stone) snowOn(p, shaft, lift(height));
    if (stone) {
      // a little wider than the shaft, but never past the tile's end
      const cap = box(axis, e * 0.358, e * 0.5, inner - sign * 0.012, outer + sign * 0.012);
      prism(p, cap, lift(height + 2), lift(height), 'stoneTrim', 'stoneTrim');
      p.flush();
      snowOn(p, cap, lift(height + 2));
    }
  }
}

/**
 * The piers under the end pillars on the camera's side: from the deck down to the bank, or to a
 * damp foot in the water, in front of the arches beside them.
 */
function endFootings(p: Painter, plan: BridgePlan, underside: Z, surface: number) {
  const t = p.t,
    axis = t.axis!,
    { parapet, deck } = t.narrow ? NARROW : ACROSS;
  return [-1, 1]
    .filter((e) => (e < 0 ? plan.ends.lo : plan.ends.hi))
    .map((e) => {
      const r = box(axis, e * 0.36, e * 0.5, parapet - 0.012, deck + 0.06),
        ring: Ring = {
          x: t.x + (r.x0 + r.x1) / 2,
          y: t.y + r.y1,
          half: (r.x1 - r.x0) / 2,
          depth: r.y1 - r.y0,
        };
      return {
        ring,
        draw: () => {
          const damp = surface + 3;
          prism(p, r, underside, () => -Infinity, 'stoneWall', null);
          prism(
            p,
            r,
            () => damp,
            () => -Infinity,
            'stoneWall',
            null,
            false,
            ['damp', 'dampDark'],
          );
          p.flush();
        },
      };
    });
}

/** Whether a point of this tile at the water's surface is open water to the camera. */
const wet = (p: Painter, x: number, y: number, surface: number) => p.horizon(x, y) <= surface + 0.5;

/**
 * The shadow the bridge lays on open water: dark under its deck, soft before each wall it shows
 * the camera (`fronts`). In a container of its own, as the tile behind it may show its piers there.
 */
function waterShadow(p: Painter, { deck }: BridgePlan, fronts: Wall[], surface: number) {
  const g = new Graphics(),
    n = 8;
  let drawn = false;
  const patch = (q: P[], alpha: number, deep = 2) => {
    const open = q.filter((c) => wet(p, c.x, c.y, surface)).length;
    if (!open) return;
    if (open < 4) {
      // the shore runs through it: its parts, down to a 32nd of a tile
      if (!deep) return;
      const mid = (a: P, b: P) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }),
        [a, b, c, d] = q,
        [ab, bc, cd, da, m] = [mid(a, b), mid(b, c), mid(c, d), mid(d, a), mid(a, c)];
      for (const part of [
        [a, ab, m, da],
        [ab, b, bc, m],
        [m, bc, c, cd],
        [da, m, cd, d],
      ])
        patch(part, alpha, deep - 1);
      return;
    }
    g.poly(q.map((c) => screen(c.x, c.y, surface))).fill({ color: 0x0a2733, alpha });
    drawn = true;
  };
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) {
      const x = (k: number) => p.t.x + lerp(deck.x0, deck.x1, k / n),
        y = (k: number) => p.t.y + lerp(deck.y0, deck.y1, k / n);
      patch(
        [
          { x: x(i), y: y(j) },
          { x: x(i + 1), y: y(j) },
          { x: x(i + 1), y: y(j + 1) },
          { x: x(i), y: y(j + 1) },
        ],
        0.34,
      );
    }
  for (const { axis } of fronts) {
    const edge = axis === 1 ? deck.y1 : deck.x1;
    for (const [from, to, alpha] of [
      [0, 0.06, 0.24],
      [0.06, 0.12, 0.13],
      [0.12, 0.18, 0.06],
    ] as const)
      for (let i = 0; i < n; i++) {
        const at = (k: number, w: number) => mapPoint(p.t, -0.5 + k / n, edge + w, axis);
        patch([at(i, from), at(i + 1, from), at(i + 1, to), at(i, to)], alpha);
      }
  }
  if (!drawn) return null;
  const c = new Container();
  c.label = 'water';
  c.addChild(g);
  c.cullable = true;
  return c;
}

/**
 * Between two lines of one stone bridge: this tile's half of the drain along the seam, a dark
 * channel with a low kerb beside it. It keeps the ballasts of two lines apart.
 */
function drains(p: Painter, plan: BridgePlan, deck: Z) {
  plan.seams.forEach((seam, k) => {
    if (!seam) return;
    const axis: 0 | 1 = k % 2 ? 0 : 1,
      side = k === 1 || k === 2 ? 1 : -1,
      kerb = box(axis, -0.5, 0.5, side * 0.445, side * 0.475),
      channel = box(axis, -0.5, 0.5, side * 0.475, side * 0.5),
      top: Z = (x, y) => deck(x, y) + KERB;
    prism(p, channel, deck, deck, 'stoneWall', 'stoneTrim', false, ['left', 'right'], 'drain');
    prism(p, kerb, top, deck, 'stoneTrim', 'stoneTrim', false, ['left', 'right'], 'ledge');
    p.flush();
  });
}

/** The dark corner where a stone deck meets each parapet on it. */
function gutters(p: Painter, plan: BridgePlan, deck: Z) {
  const g = new Graphics(),
    { x: tx, y: ty } = p.t;
  for (const r of plan.parapets) {
    const longX = r.x1 - r.x0 >= r.y1 - r.y0,
      side = longX ? Math.sign(r.y0 + r.y1) : Math.sign(r.x0 + r.x1),
      inner = longX ? (side > 0 ? r.y0 : r.y1) : side > 0 ? r.x0 : r.x1,
      [from, to] = longX ? [r.x0, r.x1] : [r.y0, r.y1];
    for (const [w, alpha] of [
      [0.03, 0.3],
      [0.065, 0.16],
    ] as const)
      for (let i = 0; i < 4; i++) {
        const at = (k: number, off: number) => {
          const l = lerp(from, to, k / 4),
            c = inner - side * off,
            [x, y] = longX ? [tx + l, ty + c] : [tx + c, ty + l];
          return screen(x, y, deck(x, y));
        };
        g.poly([at(i, 0), at(i + 1, 0), at(i + 1, w), at(i, w)]).fill({ color: 0x2b241d, alpha });
      }
  }
  const c = new Container();
  c.label = 'gutter';
  c.addChild(g);
  return c;
}

/** The ripples round a foot: how far out each runs, how strong, and how much of it is broken off. */
const RIPPLES = [
  { out: 0.03, alpha: 0.5, broken: 0.22 },
  { out: 0.085, alpha: 0.26, broken: 0.45 },
] as const;
/** Broken water round each foot that stands in it: thin arcs before its two sides that show. */
function waterRings(p: Painter, rings: Ring[], surface: number) {
  const g = new Graphics(),
    // the ground is read only inside GROUND_BOX
    reach = REACH - 1e-3,
    seen = (q: P) =>
      Math.abs(q.x - p.t.x) < reach && Math.abs(q.y - p.t.y) < reach && wet(p, q.x, q.y, surface);
  let drawn = false;
  for (const r of rings)
    for (const [k, { out, alpha, broken }] of RIPPLES.entries()) {
      const west = r.x - r.half,
        east = r.x + r.half,
        // from its far left corner round the front to its far right one, the corners round
        corner = (cx: number, from: number, to: number) =>
          [0, 1, 2, 3].map((i) => {
            const a = lerp(from, to, i / 3);
            return { x: cx + out * Math.cos(a), y: r.y + out * Math.sin(a) };
          }),
        line = [
          { x: west - out, y: r.y - r.depth * 0.8 },
          ...corner(west, Math.PI, Math.PI / 2),
          ...[1, 2].map((i) => ({ x: lerp(west, east, i / 3), y: r.y + out })),
          ...corner(east, Math.PI / 2, 0),
          { x: east + out, y: r.y - r.depth * 0.5 },
          { x: east + out, y: r.y - r.depth },
        ],
        seed = r.x * 31 + r.y * 57 + k * 5;
      for (let i = 0; i + 1 < line.length; i++) {
        if (speck(seed, i) < broken || !seen(line[i]) || !seen(line[i + 1])) continue;
        const a = screen(line[i].x, line[i].y, surface),
          b = screen(line[i + 1].x, line[i + 1].y, surface);
        g.moveTo(a.x, a.y)
          .lineTo(b.x, b.y)
          .stroke({
            width: 0.6,
            color: 0xd4ecea,
            alpha: alpha * (0.6 + 0.4 * speck(seed, i + 40)),
          });
        drawn = true;
      }
    }
  if (!drawn) return null;
  const c = new Container();
  c.label = 'water';
  c.addChild(g);
  return c;
}

/** A wall-like brace from (l0, w0) at height za to (l1, w1) at zb. */
function brace(
  p: Painter,
  l0: number,
  w0: number,
  za: number,
  l1: number,
  w1: number,
  zb: number,
  light: Light,
  axis: 0 | 1 = p.t.axis!,
) {
  const a = mapPoint(p.t, l0, w0, axis),
    c = mapPoint(p.t, l1, w1, axis),
    d = 1.7,
    len = Math.hypot(c.x - a.x, c.y - a.y),
    centre = (k: number) => lerp(za, zb, k);
  // A brace is a wall too: the bank in front may rise between its ends, so its lower edge is cut
  // to the ground in front all along it, not only at the posts.
  wall(
    p,
    'woodGrain',
    light,
    len,
    GRADE,
    (k) =>
      upright(
        p,
        lerp(a.x, c.x, k),
        lerp(a.y, c.y, k),
        k * len * EDGE,
        centre(k) + d,
        centre(k) - d,
        true,
      ),
    (sd, z) => {
      const k = sd / (len * EDGE);
      return [(0.4 * (centre(k) + d - z)) / (2 * d), (1.4 * Math.abs(zb - za) * k) / STOREY];
    },
  );
}

/** Between the two outer post lines of a timber span: crossed braces from the far post to the near. */
function crossBraces(p: Painter, w0: number, w1: number, underside: Z) {
  for (const l of POSTS) {
    const a = mapPoint(p.t, l, w0),
      c = mapPoint(p.t, l, w1),
      lo = Math.max(p.horizon(a.x, a.y), p.horizon(c.x, c.y)),
      hi = Math.min(underside(a.x, a.y), underside(c.x, c.y));
    if (hi - lo <= 8) continue;
    brace(p, l, w0, lo + 2, l, w1, hi - 2, 'shade');
    brace(p, l, w0, hi - 2, l, w1, lo + 2, 'shade');
  }
}

/** A timber bent along a span at across `w`: a post at each end, an X brace and a cap beam. */
function trestle(
  p: Painter,
  { axis, w, run: place, outer }: Wall,
  underside: Z,
  feet: Foot[],
  open: BridgePlan['ends'] | null,
) {
  const t = p.t,
    post = POST,
    run = open ?? { lo: place.at === 0, hi: place.at === place.length - 1 };
  const ends = POSTS.map((l) => {
    const c = mapPoint(t, l, w, axis);
    // Where the post comes out of the ground (or the bank in front): the braces start above it.
    return { l, ...c, foot: p.horizon(c.x, c.y), head: underside(c.x, c.y) };
  });
  const tints: [Light, Light] = outer ? ['left', 'right'] : ['shade', 'shade'];
  for (const e of ends) {
    // A post in a bank's rim shows no lower than its middle does: what is left of it past the rim
    // is a sliver of one face, which hangs in the water beside the bank like a loose stick. A
    // slope across the foot moves it by less than RISE_PX, and leaves each face its own foot.
    const r = box(axis, e.l - post, e.l + post, w - post, w + post),
      cut = prism(p, r, underside, () => e.foot - RISE_PX, 'woodGrain', null, false, tints);
    p.flush();
    feet.push({ x: e.x, y: e.y + post, half: post, cut });
  }
  const lo = Math.max(...ends.map((e) => e.foot)),
    hi = Math.min(...ends.map((e) => e.head));
  /** Whether the bent past a seam stands on the same ground, so that its braces meet these. */
  const meets = (side: -1 | 1) => {
    const foot = Math.max(
      ...POSTS.map((l) => {
        const c = mapPoint(t, l + side, w, axis);
        return p.horizon(c.x, c.y);
      }),
    );
    return Math.abs(foot - lo) <= 3 && hi - foot > 5;
  };
  if (hi - lo > 5) {
    // Braces on the near face of the post line, one rising each way, from the higher foot; a
    // raised trestle has a pair per storey, each as tall as a low one's. A girt ties each storey
    // across the whole tile, so bent runs into bent.
    const across = w + post + 0.005,
      storeys = t.raised ? trestleStoreys(hi - lo) : 1,
      tall = (hi - lo) / storeys,
      light: Light = outer ? (axis === 1 ? 'left' : 'right') : 'shade';
    for (let s = 0; s < storeys; s++) {
      const low = lo + s * tall,
        high = low + tall;
      const bottom = low + 1.7,
        top = high - 1,
        mid = (bottom + top) / 2;
      brace(p, POSTS[0], across, bottom, POSTS[1], across, top, light, axis);
      brace(p, POSTS[0], across, top, POSTS[1], across, bottom, light, axis);
      // the bay across a seam: each tile draws its half, and the two halves cross at the seam
      for (const [post, e, end] of [
        [POSTS[0], -0.5, run.lo || !meets(-1)],
        [POSTS[1], 0.5, run.hi || !meets(1)],
      ] as const)
        if (!end) {
          brace(p, post, across, bottom, e, across, mid, light, axis);
          brace(p, post, across, top, e, across, mid, light, axis);
        }
      const girt = s < storeys - 1 ? high : low + tall * 0.42;
      // in a mesh of its own: 2 px tall, it may split otherwise where a ground bound spares a look
      p.flush();
      prism(
        p,
        // it stops at the last post of the run
        box(
          axis,
          run.lo ? POSTS[0] - post : -0.5,
          run.hi ? POSTS[1] + post : 0.5,
          w - 0.02,
          w + post + 0.012,
        ),
        () => girt + 1,
        () => girt - 1,
        'woodGrain',
        null,
        true,
        tints,
      );
      p.flush();
    }
  }
  // A cap beam along the post tops carries the deck; the cross beams' ends show past it.
  const under: Z = (x, y) => underside(x, y) - 2.5;
  prism(
    p,
    box(axis, -0.5, 0.5, w - post, w + post),
    underside,
    under,
    'woodGrain',
    null,
    true,
    tints,
  );
  if (outer) {
    p.flush();
    for (const l of [...POSTS, 0])
      prism(
        p,
        box(axis, l - 0.04, l + 0.04, w, w + 0.1),
        underside,
        under,
        'woodGrain',
        null,
        false,
        ['top', 'right'],
      );
  }
}

/**
 * Stone: a low coursed wall with a flagged coping. Timber: a post at the wall's start and two
 * rails. Upgraded bridges add a pilaster (stone) or post (timber) per level above the first.
 */
/** The drawing of the snow in the painter's target, on top of all that is in it so far. */
function snowIn(p: Painter) {
  let snow = p.snow.get(p.target);
  if (!snow) {
    p.snow.set(p.target, (snow = new Container()));
    snow.label = 'snow';
    snow.visible = false;
    snow.addChild(new Graphics());
  }
  p.target.addChild(snow);
  return snow.children[0] as Graphics;
}
/** Snow that lies on a deck, as the ground's own winter snow is lit; its hollows; its edge. */
const SNOW = { lies: 0xe3e9f0, hollow: 0xc6d1df } as const;
/**
 * Snow over a deck from across `w0` to `w1`, the tile from end to end (`l0` to `l1`): thick, with
 * soft hollows where the wind took some, placed by the map so that they run on over the seams.
 */
function snowField(
  p: Painter,
  axis: 0 | 1,
  start: number,
  end: number,
  left: number,
  right: number,
  z: Z,
) {
  if (right - left < 0.02) return;
  // a hair over its edges, or the boards show as a dotted line where two tiles meet
  const [l0, l1, w0, w1] = [start - 0.01, end + 0.01, left - 0.01, right + 0.01];
  const g = snowIn(p),
    t = p.t,
    at = (l: number, w: number) => {
      const m = mapPoint(t, l, w, axis);
      return screen(m.x, m.y, z(m.x, m.y));
    },
    n = 4,
    rim = (w: number) => Array.from({ length: n + 1 }, (_, i) => at(lerp(l0, l1, i / n), w));
  g.poly([...rim(w0), ...rim(w1).reverse()]).fill(SNOW.lies);
  // each hollow is one ellipse of the ground plane, wholly inside the field
  const seed = t.x * 31 + t.y * 57 + Math.round(w0 * 100);
  for (let i = 0; i < 4; i++) {
    const a = speck(seed, i),
      half = Math.min(0.05 + 0.05 * speck(seed, i + 9), (w1 - w0) / 2),
      long = half * (1.4 + a),
      l = lerp(l0 + long, l1 - long, speck(seed, i + 21)),
      w = lerp(w0 + half, w1 - half, speck(seed, i + 33)),
      ring = Array.from({ length: 12 }, (_, k) => {
        const b = (k * Math.PI) / 6;
        return at(l + long * Math.cos(b), w + half * Math.sin(b));
      });
    g.poly(ring).fill({ color: SNOW.hollow, alpha: 0.35 });
  }
}
/**
 * The snow on a road deck: swept up along its walls, on a dusting the wheels have cleared to both
 * sides of a low ridge down its middle.
 */
function snowOnRoad(p: Painter, plan: BridgePlan, z: Z) {
  const t = p.t,
    g = snowIn(p),
    axis = t.axis!,
    centre = axis === 1 ? t.x : t.y,
    n = 12,
    ls = Array.from({ length: n + 1 }, (_, i) => -0.5 + i / n),
    /** A ragged edge about `w` across, running on over the seams. */
    edge = (w: number, k: number, by: number) =>
      ls.map((l) => {
        const a = centre + l,
          m = mapPoint(
            t,
            l,
            w + by * (0.6 * Math.sin(a * 5.3 + k) + 0.4 * Math.sin(a * 12.9 + k * 2)),
          );
        return screen(m.x, m.y, z(m.x, m.y));
      }),
    band = (from: Vec2[], to: Vec2[], color: number, alpha: number) =>
      g.poly([...from, ...to.reverse()]).fill({ color, alpha });
  for (const side of [-1, 1]) {
    const wall = plan.parapets.some((r) => r.near === side > 0) ? ACROSS.parapet : 0.5,
      out = edge(side * wall, 0, 0);
    // beside a line on the same deck there is no wall for it to lie along
    if (wall === 0.5) continue;
    band([...out], edge(side * 0.2, side, 0.035), SNOW.lies, 0.45);
    band([...out], edge(side * 0.27, side + 1, 0.04), SNOW.lies, 1);
  }
  band(edge(-0.075, 2, 0.02), edge(0.075, 4, 0.02), SNOW.lies, 0.45);
  band(edge(-0.04, 5, 0.025), edge(0.04, 7, 0.025), SNOW.lies, 0.8);
}
/** A number from 0 to 1 for the `i`th of the small things of `seed`, always the same. */
const speck = (seed: number, i: number) =>
  Math.abs(Math.sin(seed * 12.9898 + i * 78.233) * 43758.5453) % 1;

/**
 * Snow along the top of `r` at height `z`: a low ridge with a soft rim that hangs a little over the
 * edges the camera sees. Its rises lie on the map, so it runs on from tile to tile.
 */
function snowOn(p: Painter, r: Rect, z: Z) {
  const g = snowIn(p);
  const { x: tx, y: ty } = p.t,
    longX = r.x1 - r.x0 >= r.y1 - r.y0,
    [from, to] = longX ? [tx + r.x0, tx + r.x1] : [ty + r.y0, ty + r.y1],
    [far, near] = longX ? [ty + r.y0, ty + r.y1] : [tx + r.x0, tx + r.x1],
    n = Math.max(1, Math.round((to - from) * 9)),
    /** 0 to 1, soft, by the place along the line. */
    swell = (l: number, k: number) =>
      0.5 + 0.28 * Math.sin(l * 9.7 + k) + 0.22 * Math.sin(l * 23 + k * 3),
    at = (l: number, w: number, up: number) => {
      const [x, y] = longX ? [l, w] : [w, l];
      return screen(x, y, z(x, y) + up);
    },
    ls = Array.from({ length: n + 1 }, (_, i) => lerp(from, to, i / n)),
    back = ls.map((l) => at(l, far, 0.3 + 0.5 * swell(l, far * 5))),
    crest = ls.map((l) => at(l, near, 0.5 + 0.4 * swell(l, near * 5))),
    hem = ls.map((l) => at(l, near, -0.3 - 1.5 * swell(l, near * 5 + 2)));
  g.poly([...back, ...[...crest].reverse()]).fill(0xf3f7fb);
  g.poly([...crest, ...[...hem].reverse()]).fill(longX ? 0xdbe5f0 : 0xc3d0e2);
  // the end that shows, on a short piece such as a pillar's cap
  const end = longX ? tx + r.x1 : ty + r.y1;
  if (to - from < 0.3)
    g.poly([at(end, far, 0.4), at(end, near, 0.6), at(end, near, -0.9), at(end, far, -0.8)]).fill(
      longX ? 0xc3d0e2 : 0xdbe5f0,
    );
}
function parapet(p: Painter, r: Rect, deck: Z) {
  const t = p.t,
    lift =
      (h: number): Z =>
      (x, y) =>
        deck(x, y) + h,
    longX = r.x1 - r.x0 >= r.y1 - r.y0,
    sub = (a: number, b: number): Rect => (longX ? { ...r, x0: a, x1: b } : { ...r, y0: a, y1: b }),
    [s0, s1] = longX ? [r.x0, r.x1] : [r.y0, r.y1],
    mid = (s0 + s1) / 2;
  if (t.material === 'stone') {
    prism(p, r, lift(3.5), deck, 'stoneWall', null);
    p.flush();
    // the coping: light stones, a little wider than the wall they cover
    const grow = 0.012,
      coping = longX
        ? { ...r, y0: r.y0 - grow, y1: r.y1 + grow }
        : { ...r, x0: r.x0 - grow, x1: r.x1 + grow };
    prism(p, coping, lift(5.4), lift(3.5), 'stoneTrim', 'stoneTrim');
    p.flush();
    snowOn(p, coping, lift(5.4));
  } else {
    // The rails first: the thicker post stands in front of them where they meet.
    const inset: Rect = longX
      ? { ...r, y0: r.y0 + 0.01, y1: r.y1 - 0.01 }
      : { ...r, x0: r.x0 + 0.01, x1: r.x1 - 0.01 };
    for (const z of [3, 7]) {
      prism(p, inset, lift(z), lift(z - 1.2), 'woodGrain', 'woodTop', true);
      p.flush();
    }
    snowOn(p, inset, lift(7));
    const post = sub(s0, Math.min(s1, s0 + 0.07));
    prism(p, post, lift(8), deck, 'woodGrain', 'woodTop');
    p.flush();
    snowOn(p, post, lift(8));
  }
  for (let k = 0; k < t.level - 1; k++) {
    const c = Math.max(s0 + 0.05, Math.min(s1 - 0.05, mid + (k - (t.level - 2) / 2) * 0.28)),
      q = sub(c - 0.05, c + 0.05),
      pilaster = longX
        ? { ...q, y0: q.y0 - 0.015, y1: q.y1 + 0.015 }
        : { ...q, x0: q.x0 - 0.015, x1: q.x1 + 0.015 },
      stone = t.material === 'stone';
    prism(
      p,
      pilaster,
      lift(stone ? 9 : 10),
      deck,
      stone ? 'stoneWall' : 'woodGrain',
      stone ? 'stoneTrim' : 'woodTop',
    );
    p.flush();
  }
}

/**
 * Water hides the feet of whatever stands in it: a fade to the water colour below the surface,
 * over the foot's two faces the camera sees. Only a foot whose faces, as drawn, end within half a
 * pixel of the waterline all along has one (`cut`, read from the very uprights they were cut at),
 * so the fade lies wholly on those faces and never strays past where they were cut: a foot on
 * land, or one a bank in front cuts anywhere along its faces, has none.
 */
function waterFade(feet: Foot[], surface: number) {
  const g = new Graphics();
  for (const f of feet) {
    const depth = f.depth ?? 2 * f.half;
    if (f.cut > surface + 0.5) continue;
    for (let k = 0; k < 6; k++) {
      const z = surface + 6 - k,
        a = screen(f.x - f.half, f.y, z),
        b = screen(f.x + f.half, f.y, z),
        c = screen(f.x + f.half, f.y - depth, z),
        a2 = screen(f.x - f.half, f.y, z - 1),
        b2 = screen(f.x + f.half, f.y, z - 1),
        c2 = screen(f.x + f.half, f.y - depth, z - 1);
      g.poly([a.x, a.y, b.x, b.y, c.x, c.y, c2.x, c2.y, b2.x, b2.y, a2.x, a2.y]).fill({
        color: 0x173f49,
        alpha: 0.05 + k * 0.09,
      });
    }
  }
  return g;
}

/** Destroys a tile's parts with their meshes' own geometry (the surfaces are shared and stay). */
export function destroyBridgeParts(c: Container) {
  for (const m of c.children) if (m instanceof MeshSimple) m.geometry.destroy();
  c.destroy({ children: true });
}

/** Repeat addressing and smooth minification for the surfaces. */
export function prepareSurface(source: TextureSource) {
  source.addressMode = 'repeat';
  source.scaleMode = 'linear';
  source.autoGenerateMipmaps = true;
  source.updateMipmaps();
}
