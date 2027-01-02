import { Container, Graphics, MeshSimple, type Texture, type TextureSource } from 'pixi.js';
import { RAIL_OFFSET, railLines, railSleepers, railStrokes } from '../art/trackIllustrated';
import type { TrackClass } from '../world/track';
import { TILE_H, tileToWorld, type Vec2 } from '../engine/iso';
import {
  ACROSS,
  archRow,
  BALLAST_FALL,
  CORNERS,
  deckAtOffset,
  NARROW,
  pierSpans,
  piecePaths,
  slantLine,
  spanPoint,
  STOREY,
  trestleStoreys,
  type BridgePiece,
  type BridgePlan,
  type BridgeSite,
  type FaceRun,
  type Parapet,
  type Post,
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
  /** What grows on masonry over the water, clear at its top; none: clean stone. */
  moss?: Texture;
}
/** The file of each surface, `public/assets/bridge-surface-<name>` (tools/bridge-surfaces.mjs). */
export const BRIDGE_SURFACE_FILES: Readonly<Record<keyof BridgeSurfaces, string>> = {
  stoneTop: 'stone-top',
  stoneWall: 'stone-wall',
  woodTop: 'wood-top',
  woodGrain: 'wood-grain',
  stoneTrim: 'stone-trim',
  ballast: 'ballast',
  moss: 'moss',
};
export interface BridgeTile extends BridgeSite {
  water: boolean;
  /** World px up of the water's surface where it stands above level 0; else `WATERLINE`. */
  waterline?: number;
  /** Upgrade level: the second and the third show on every parapet (`strengthened`). */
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
  moss: [128, 16],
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
  turnedLeft: 0xd8d3cb,
  turnedRight: 0xbab4ab,
  // the inside of an arch
  vault: 0x7b756d,
  // the damp foot of a pier, its lit and its shaded face
  damp: 0xb7b2a6,
  dampTurned: 0x9f9a90,
  dampDark: 0x86817a,
  // the top of a footing just over the water
  ledgeWet: 0x7f8062,
  // the ballast of each line, in the colour its own painted bed is laid in (loadTrackMaterials)
  bed_narrow: 0xffdcaf,
  bed_branch: 0xeedac0,
  bed_main: 0xdbd9c0,
  bed_trunk: 0xb1aea3,
  bed_maglev: 0xa8acad,
  bed_hyperloop: 0xa8acad,
  // a road's gravel, as it is painted on land (roadPaint.ts)
  bed_road: 0xeed4a6,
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
  prow: { half: 0.12, out: 0.09, cap: 4 },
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
/** The ballast of one line with so many eighths of another's in it. */
type Blend = `${Light}>${Light}>${number}`;
function tintOf(light: Light | Blend) {
  const [own, other, eighths] = light.split('>') as [Light, Light | undefined, string];
  if (!other) return LIGHT[own];
  return [16, 8, 0].reduce((sum, shift) => {
    const [a, b] = [LIGHT[own], LIGHT[other]].map((c) => (c >> shift) & 255);
    return sum | (Math.round(lerp(a, b, +eighths / 8)) << shift);
  }, 0);
}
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
  /** The seams of the boards it laid (BridgeParts.seams). */
  readonly seams: Container[] = [];
  /** What shows from further off instead (BridgeParts.afar). */
  readonly afar: Container[] = [];
  /** The part being drawn; meshes are labelled `<part>:<surface>:<light>`. */
  part: 'support' | 'deck' | 'parapet' | 'abutment' | 'approach' | 'planking' = 'support';
  constructor(
    readonly t: BridgeTile,
    private surfaces: BridgeSurfaces,
  ) {
    this.water = t.waterline ?? WATERLINE;
  }
  quad(surface: Surface, light: Light | Blend, p: P[], uv: (readonly [number, number])[]) {
    const key = `${surface}:${light}`;
    let g = this.groups.get(key);
    if (!g) this.groups.set(key, (g = { verts: [], uvs: [], idx: [] }));
    const base = g.verts.length / 2;
    for (let i = 0; i < 4; i++) {
      g.verts.push(p[i].x, p[i].y);
      g.uvs.push(uv[i][0], uv[i][1]);
    }
    g.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    if (surface === 'stoneWall') this.grow(light, p, uv);
  }
  /** A flat shape of map points (offsets from the tile's middle) with as many corners as it has. */
  flat(
    surface: Surface,
    light: Light,
    shape: readonly Vec2[],
    z: Z,
    uv: (q: P) => [number, number],
  ) {
    const { x, y } = this.t,
      q = shape.map((c) => ({ x: x + c.x, y: y + c.y })),
      at = q.map((c) => screen(c.x, c.y, z(c.x, c.y)));
    for (let i = 1; i + 1 < q.length; i += 2) {
      const own = [0, i, i + 1, Math.min(i + 2, q.length - 1)];
      this.quad(
        surface,
        light,
        own.map((k) => at[k]),
        own.map((k) => uv(q[k])),
      );
    }
  }
  flush() {
    for (const [key, g] of this.groups) {
      const [surface, light] = key.split(':') as [Surface, Light | Blend];
      const mesh = new MeshSimple({
        texture: this.surfaces[surface]!,
        vertices: new Float32Array(g.verts),
        uvs: new Float32Array(g.uvs),
        indices: new Uint32Array(g.idx),
      });
      mesh.tint = tintOf(light);
      mesh.label = `${this.part}:${key}`;
      this.target.addChild(mesh);
      if (this.cover && surface !== 'moss') {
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
    if (this.uncut) return -Infinity;
    // the ground of a tile does not change while it is built, and its walls, rings, shadow and
    // ripples ask for many of the same points
    const key = `${x},${y}`;
    let h = this.sights.get(key);
    if (h === undefined) this.sights.set(key, (h = this.lookAhead(x, y)));
    return h;
  }
  private sights = new Map<string, number>();
  /** Faces keep the foot they are given: whoever draws them has cut it to the bank. */
  uncut = false;
  /** The height the water stands at round this tile's masonry, world px up. */
  private readonly water: number;
  /** How far along the moss is on the wall being drawn: else each pier of a row had the same. */
  growth = 0;
  /** Whether its masonry is overgrown at the water. */
  get mossy() {
    return !!this.surfaces.moss;
  }
  /**
   * The moss on an upright quad of masonry (its corners as `strip` gives them: the top edge, then the
   * bottom one back) with the uv it has as a part of a wall, which say its height.
   */
  grow(light: Light | Blend, p: P[], uv: (readonly [number, number])[]) {
    if (!this.mossy) return;
    const [su, sv] = SCALE.stoneWall,
      [mu, high] = SCALE.moss,
      z = uv.map((q) => -q[1] * sv),
      // it stands a little lower in places, half a course at most
      tops = uv.map(([u]) => {
        const s = u * su;
        return this.water + high - 1.1 - 0.7 * Math.sin(s * 0.13) - 0.4 * Math.sin(s * 0.37 + 1);
      });
    if (Math.min(z[2], z[3]) >= this.water + high) return;
    const cut = (up: number, low: number): [P, readonly [number, number]] => {
        const top = tops[up],
          k = z[up] > top ? Math.min(1, (z[up] - top) / Math.max(1e-6, z[up] - z[low])) : 0,
          h = lerp(z[up], z[low], k);
        return [
          { x: lerp(p[up].x, p[low].x, k), y: lerp(p[up].y, p[low].y, k) },
          // (turned round on half of the walls)
          [
            ((this.growth > 0.5 ? -1 : 1) * uv[up][0] * su) / mu + this.growth,
            Math.max(0, top - h) / high,
          ],
        ];
      },
      own = [cut(0, 3), cut(1, 2), cut(2, 2), cut(3, 3)];
    this.quad(
      'moss',
      light,
      own.map((q) => q[0]),
      own.map((q) => q[1]),
    );
  }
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
  const corners = [
    screen(a.x, a.y, a.top),
    screen(b.x, b.y, b.top),
    screen(b.x, b.y, b.bottom),
    screen(a.x, a.y, a.bottom),
  ];
  p.quad(surface, light, corners, [
    uv(a.s, a.top),
    uv(b.s, b.top),
    uv(b.s, b.bottom),
    uv(a.s, a.bottom),
  ]);
  // the feet of an arch's ring as the wall beside them
  if (surface === 'stoneTrim') {
    const [su, sv] = SCALE.stoneWall;
    p.grow(light, corners, [
      [a.s / su, -a.top / sv],
      [b.s / su, -b.top / sv],
      [b.s / su, -b.bottom / sv],
      [a.s / su, -a.bottom / sv],
    ]);
  }
}

/**
 * A vertical face from map point a to b, between `top` and `bottom` (cut to the ground and to
 * the ground in front, Painter.horizon), split so both edges follow their heights. `along` turns
 * timber grain to run along the face; `from` is where along its wall it starts, in tiles, else its
 * place on the map. Returns the highest its foot ends (wall).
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
  from?: number,
) {
  const [su, sv] = SCALE[surface],
    alongX = ay === by,
    length = Math.hypot(bx - ax, by - ay),
    at = (k: number) => {
      const x = ax + (bx - ax) * k,
        y = ay + (by - ay) * k,
        s = from === undefined ? (alongX ? x : y) : from + k * length;
      return upright(p, x, y, s * EDGE, top(x, y), bottom(x, y));
    },
    uv = (s: number, z: number) =>
      (along ? [-z / su, s / sv] : [s / su, -z / sv]) as [number, number];
  p.growth = from === undefined ? speck(Math.round((alongX ? ay : ax) * 16), 23) : 0;
  const highest = wall(p, surface, light, length, GRADE, at, uv);
  p.growth = 0;
  return highest;
}

/** How a wall is lit that looks toward (nx, ny) on the map; null: away from the camera. */
function lightOf(nx: number, ny: number): Light | null {
  if (nx + ny < 1e-6) return null;
  const a = Math.atan2(nx, ny);
  return a < 0.2
    ? 'left'
    : a < 0.6
      ? 'turnedLeft'
      : a < 1
        ? 'turned'
        : a < 1.4
          ? 'turnedRight'
          : 'right';
}

/**
 * A wall along a bent line of map points, between `out`, its outer edge, and `inn`, its inner one,
 * as many points: the faces of it the camera sees down to `foot` (on the outer side) and to `ledge`
 * (on the inner one), and its `cap`. Its masonry runs on from `from` tiles along it.
 */
function bentWall(
  p: Painter,
  out: P[],
  inn: P[],
  { top, foot, ledge, side, cap, from = 0, along = false, ends = true, tint = (l) => l }: BentWall,
) {
  let s = from;
  const parts = out.slice(1).map((b, i) => {
    const a = out[i],
      [c, d] = [inn[i], inn[i + 1]],
      part = { a, b, c, d, s, depth: a.x + a.y + b.x + b.y };
    s += Math.hypot(b.x - a.x, b.y - a.y);
    return part;
  });
  parts.sort((q, r) => q.depth - r.depth);
  const show = (a: P, b: P, n: P, bottom: Z, s: number) => {
    const light = lightOf(n.x, n.y);
    // (a hair into the next stretch, or the two leave a row of pinholes between them)
    const e = 0.03,
      [u, v] = [(b.x - a.x) * e, (b.y - a.y) * e];
    if (light)
      face(p, a.x - u, a.y - v, b.x + u, b.y + v, top, bottom, side, tint(light), along, s);
  };
  for (const { a, b, c, d, s } of parts) {
    // square to the wall, away from its inner edge
    const [u, v] = [b.x - a.x, b.y - a.y],
      turn = Math.sign(v * (a.x - c.x) - u * (a.y - c.y)) || 1,
      n = { x: v * turn, y: -u * turn };
    show(a, b, n, foot, s);
    if (ledge) show(c, d, { x: -n.x, y: -n.y }, ledge, s);
  }
  // its open ends
  const end = (o: P, i: P, before: P) =>
    show(o, i, { x: o.x - before.x, y: o.y - before.y }, foot, 0);
  if (ends) {
    end(out[0], inn[0], out[1]);
    end(out.at(-1)!, inn.at(-1)!, out.at(-2)!);
  }
  p.flush();
  if (!cap) return;
  const [su, sv] = cap === 'stoneTrim' ? [1, 1] : SCALE[cap];
  for (const { a, b, c, d, s } of parts) {
    const e = s + Math.hypot(b.x - a.x, b.y - a.y);
    p.quad(
      cap,
      'top',
      [a, b, d, c].map((q) => screen(q.x, q.y, top(q.x, q.y))),
      [
        [s / su, 0.9 / sv],
        [e / su, 0.9 / sv],
        [e / su, 0.1 / sv],
        [s / su, 0.1 / sv],
      ],
    );
  }
  p.flush();
}
interface BentWall {
  top: Z;
  foot: Z;
  ledge: Z | null;
  side: Surface;
  cap: Surface | null;
  from?: number;
  along?: boolean;
  /** Whether its two ends are open, and show. */
  ends?: boolean;
  tint?: (l: Light) => Light;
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
    // (and the paving is as small as a road's carts want it)
    [ku, kv] = cap === 'stoneTrim' ? [1, 1] : cap === 'stoneTop' ? [0.5, 0.5] : [su, sv],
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
   * lies over the next tile, so many steps nearer to the camera than `under` (`ahead`), or further.
   * The parapet along a slant (`BridgePlan.cut`) is one too, as it meets those of the next tiles.
   * One that is `over` stands on boards, and lies over those of its tile (`planking`).
   */
  approaches: { part: Container; ahead: number; over?: boolean }[];
  /** The bare shape of all that is in `under`: what light on the water does not reach. */
  cover: Container | null;
  /** Snow on what is in `under` and in `near`; shown in winter. */
  snow: Container[];
  /** The seams between the boards: thinner than a pixel from further off, where they would turn to dots. */
  seams: Container[];
  /** Shown where the seams are not: a rail's lit edge, thinner than a pixel, is there on some rows only. */
  afar: Container[];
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
      // (at the near corner of a stone pad each ends on the face of the other)
      ...plan.skirts.map((k) => ({
        ...k,
        outer: true,
        ...(stone && plan.skirts.length > 1 ? { stop: k.w } : {}),
      })),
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
          for (const [from, to] of pierSpans(l.run)) {
            // at the near corner two walls meet: a pier as thick each way, or it would fill the
            // other one's arch
            const end = Math.min(to, l.stop ?? 0.5),
              deep = end < to ? Math.max(back, l.w - (end - from)) : back;
            prism(
              p,
              box(l.axis, from, end, deep, l.w),
              underside,
              floor,
              side,
              null,
              false,
              end < to ? ['left', 'right'] : ['vault', 'vault'],
            );
          }
        p.flush();
        if (l.w === nearest || axis === null) vault(p, l, back, underside);
        archWall(p, l, underside, l.outer ? feet : null);
      },
    });
  // a timber bridge ends on masonry in the bank
  if (!stone && !(plan.ends.lo && plan.ends.hi) && (plan.trestles.length || axis === null))
    for (const { axis, e } of bridgeEnds(t, plan)) {
      const post = (t.narrow ? NARROW : ACROSS).support.trestle,
        rows = plan.trestles.length ? plan.trestles : [-post, post],
        far = parapetOn(plan, axis, -1) ? Math.min(...rows) - 0.03 : -0.5,
        near = parapetOn(plan, axis, 1) ? Math.max(...rows) + 0.03 : 0.5,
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
  if (plan.cut === 1)
    supports.push({
      depth: t.x + t.y + 0.9,
      draw: () => slantSupport(p, underside, feet, t.waterline ?? WATERLINE),
    });
  // of a slant seen from its end the round of the wall shows
  if (plan.bow && stone)
    supports.push({
      depth: t.x + t.y,
      draw: () =>
        bentWall(p, slant(t, plan, 0), slant(t, plan, 0.03), {
          top: underside,
          foot: floor,
          ledge: null,
          side,
          cap: null,
        }),
    });
  if (plan.trestles.length > 1) {
    const [a, b] = [Math.min(...plan.trestles), Math.max(...plan.trestles)];
    supports.push({ depth: t.x + t.y + (a + b) / 2, draw: () => crossBraces(p, a, b, underside) });
  }
  supports.sort((a, b) => a.depth - b.depth);
  p.target = under;
  const surface = t.waterline ?? WATERLINE,
    // the shadow it lays on the water: under it and before its near sides, beneath everything
    shadow = waterShadow(p, plan, surface);
  for (const s of supports) {
    const before = feet.length;
    s.draw();
    p.flush();
    // A foot over painted water fades into it whether or not the tile itself is water: a tile at a
    // bridge's end is land, and the river painted over its edge still stands round the post there.
    // Each row's before the next row is drawn over it.
    const own = feet.slice(before);
    if (!own.length) continue;
    // (masonry is wet and green there instead)
    if (t.material !== 'stone' || !p.mossy) under.addChild(waterFade(own, surface));
    const ripples = waterRings(
      p,
      own.map((f) => ({ ...f, depth: f.depth || 2 * f.half })),
      surface,
    );
    if (ripples) under.addChild(ripples);
  }
  // Cutwaters stand in front of the near arches, one before each pier between two of them. The
  // ripples round their feet lie on the water behind them.
  const waters = stone ? fronts.flatMap((l) => cutwaters(p, l, underside)) : [],
    land = new Painter(tile, surfaces),
    banks = plan.past.map((what, k) => (what === 'end' ? landfall(tile, plan, land, k) : null)),
    footings = !stone
      ? endPiers(land, plan, deck, surface)
      : (axis === null ? plan.skirts.length : open && plan.arches.length)
        ? endFootings(p, plan, underside, surface)
        : [],
    ripples = waterRings(
      p,
      [...waters, ...footings].map((c) => c.ring),
      surface,
    );
  if (ripples) under.addChild(ripples);
  land.cover = p.cover;
  land.target = under;
  for (const c of waters) c.draw();
  // The deck slab, its string course, then the far parapets on it.
  p.part = 'deck';
  const line = stone && t.carries !== 'road' ? t.line : undefined;
  if (plan.cut !== undefined) {
    // (the edge that shows past a timber deck's planks is plain)
    const cap: Surface = line ? 'ballast' : stone ? top : 'woodGrain',
      [ku, kv] = SCALE[cap];
    p.flat(cap, line ? `bed_${line}` : 'top', slantDeck(plan), deck, (q) => [q.x / ku, q.y / kv]);
    if (plan.cut === 1 || plan.bow)
      bentWall(p, slant(t, plan, 0), slant(t, plan, 0.02), {
        top: deck,
        foot: (x, y) => underside(x, y) - 0.5,
        ledge: null,
        side,
        cap: null,
        along: !stone,
      });
  } else if (line)
    prism(p, plan.deck, deck, underside, side, 'ballast', false, ['left', 'right'], `bed_${line}`);
  else prism(p, plan.deck, deck, underside, side, top, !stone);
  p.flush();
  const held = plan.parapets.find((r) => r.near && r.kerb === 'wall');
  if (held) retaining(p, held, deck);
  else for (const l of fronts) stringCourse(p, l.axis, plan.deck, underside);
  p.part = 'support';
  land.part = 'abutment';
  for (const f of footings) f.draw();
  p.part = 'deck';
  if (stone) under.addChild(gutters(p, plan, deck));
  if (stone && line && axis === null) strewn(p, plan, deck);
  if (stone && line) {
    // from wall to wall, or on to the seam where there is none; the line's own snow lies over it
    const d = plan.deck,
      wall = (near: boolean) => plan.parapets.some((r) => r.near === near && r.kerb !== 'slope'),
      inner = t.narrow ? NARROW.parapet : ACROSS.parapet;
    if (axis !== null) {
      const [l0, l1, w0, w1] = axis === 1 ? [d.x0, d.x1, d.y0, d.y1] : [d.y0, d.y1, d.x0, d.x1],
        sides = [-1, 1].filter((s) => wall(s > 0));
      snowField(p, axis, l0, l1, wall(false) ? -inner : w0, wall(true) ? inner : w1, deck, sides);
    } else snowField(p, 1, d.x0, d.x1, d.y0, d.y1, deck, [], plan);
  }
  // a stone platform with no line on it is under snow all over, as is one a road crosses; a road's
  // span is driven clear of it
  const { x0, x1, y0, y1 } = plan.deck;
  if (axis === null && !t.piece && !line && (stone || t.carries === 'road'))
    snowField(p, 1, x0, x1, y0, y1, deck, [], plan);
  if (axis !== null && t.carries === 'road') snowOnRoad(p, plan, deck);
  p.part = 'parapet';
  for (const r of plan.parapets.filter((r) => !r.near))
    parapet(p, r, deck, deck, pillarsOn(plan, r));
  const approaches: BridgeParts['approaches'] = [];
  if (plan.cut !== undefined && plan.cut !== 1) {
    // it runs into the tiles on both sides of it, over their decks
    p.target = new Container();
    p.target.cullable = true;
    slantParapet(p, plan, deck);
    approaches.push({ part: p.target, ahead: 1.5, over: !stone });
    p.target = under;
  }
  for (const r of plan.parapets)
    if (r.near && r.kerb !== 'beam' && r.fall && Math.min(...r.fall) < BALLAST_FALL + DIES) {
      // over the lower deck beside it
      p.target = new Container();
      p.target.cullable = true;
      ballastSlope(p, r, deck);
      approaches.push({ part: p.target, ahead: 1.5 });
      p.target = under;
    }
  if (t.room && stone) {
    // it reaches a little over the tiles beside it
    p.target = new Container();
    p.target.cullable = true;
    stores(p, t.room, deck);
    approaches.push({ part: p.target, ahead: 1.4 });
    p.target = under;
  }
  if (plan.cut === 1 && stone) {
    p.target = new Container();
    p.target.cullable = true;
    p.part = 'support';
    slantPiers(p, underside, surface);
    approaches.push({ part: p.target, ahead: 0.5 });
    p.target = under;
    p.part = 'parapet';
  }
  const far = plan.posts.filter((q) => !q.near);
  if (far.length) {
    p.target = new Container();
    p.target.cullable = true;
    for (const q of far) cornerPost(p, q, deck);
    approaches.push({ part: p.target, ahead: 1.6, over: !stone });
    p.target = under;
  }
  endPillars(p, land, plan, deck, false, surface, banks);
  land.part = 'approach';
  plan.past.forEach((what, k) => {
    if (!what || (t.carries === 'road' && what !== 'end')) return;
    land.target = new Container();
    land.target.cullable = true;
    approach(tile, plan, land, k, deck, banks[k]);
    approaches.push({ part: land.target, ahead: k === 1 || k === 2 ? 1 : -1 });
  });
  const shape = p.cover!;
  p.cover = land.cover = null;
  p.target = near;
  for (const r of plan.parapets.filter((r) => r.near))
    parapet(p, r, deck, deck, pillarsOn(plan, r));
  if (plan.cut === 1) slantParapet(p, plan, deck);
  for (const q of plan.posts) if (q.near) cornerPost(p, q, deck);
  endPillars(p, land, plan, deck, true, surface, banks, under, shape);
  const cover = new MeshSimple({
    texture: surfaces[side],
    vertices: new Float32Array(shape.verts),
    uvs: new Float32Array(shape.verts.length),
    indices: new Uint32Array(shape.idx),
  });
  cover.label = 'cover';
  // on timber the line lies on the planks: over the track's ballast, under the trains
  const planking =
    stone || t.carries === 'road'
      ? null
      : axis !== null
        ? plankedTrack(p, plan, deck)
        : plankedPiece(p, plan, deck, t.piece);
  under.cullable = near.cullable = true;
  const snow = [...p.snow.values(), ...land.snow.values()];
  return { under, near, planking, shadow, cover, approaches, snow, seams: p.seams, afar: p.afar };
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
/** What is left of a deck that ends on the slant before corner `cut` (CORNERS), offsets. */
const slantDeck = ({ cut, bow }: Slanted) => [
  CORNERS[(cut! + 2) % 4],
  ...slantLine(cut!, bow).reverse(),
];
/** A pad that goes without a corner, and how it ends there (`BridgePlan`). */
type Slanted = Pick<BridgePlan, 'cut' | 'bow'>;
/** The part of a shape (offsets from the tile's middle) on such a deck, `inset` in from its slant. */
function clipped(shape: readonly Vec2[], { cut, bow }: Slanted, inset = 0): Vec2[] {
  const line = slantLine(cut!, bow, inset),
    keep = CORNERS[(cut! + 2) % 4];
  let left = [...shape];
  // the deck is round at that corner: what lies inside every stretch of its rim
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1], line[i]],
      side = (q: Vec2) => (b.x - a.x) * (q.y - a.y) - (b.y - a.y) * (q.x - a.x),
      sign = Math.sign(side(keep)),
      over = (q: Vec2) => -sign * side(q),
      before = left;
    left = before.flatMap((q, i) => {
      const from = before[(i || before.length) - 1],
        [c, d] = [over(from), over(q)];
      if (c <= 0 === d <= 0) return d <= 0 ? [q] : [];
      const k = c / (c - d),
        cross = { x: lerp(from.x, q.x, k), y: lerp(from.y, q.y, k) };
      return d <= 0 ? [cross, q] : [cross];
    });
  }
  return left;
}
/** The slant of a pad, `inset` tiles in from the deck's edge: points of the map. */
function slant(t: BridgeTile, { cut, bow }: Slanted, inset: number): P[] {
  return slantLine(cut!, bow, inset).map((q) => ({ x: t.x + q.x, y: t.y + q.y }));
}
/** The parapet along a slant: stone with its coping, or the rails of a timber one between posts. */
function slantParapet(p: Painter, cut: Slanted, deck: Z) {
  const t = p.t,
    lift =
      (h: number): Z =>
      (x, y) =>
        deck(x, y) + h,
    thick = ACROSS.deck - ACROSS.parapet,
    snow = (from: number, to: number, h: number) => {
      const top = [...slant(t, cut, from), ...slant(t, cut, to).reverse()].map((q) =>
        screen(q.x, q.y, lift(h + 0.4)(q.x, q.y)),
      );
      // its rim away from the light, or it runs together with the drift at its foot
      snowIn(p)
        .poly(top.map((q) => ({ x: q.x + 0.8, y: q.y + 1.3 })))
        .fill(0xb9c8dc)
        .poly(top)
        .fill(0xf3f7fb)
        .poly(
          [...slant(t, cut, to - 0.022), ...slant(t, cut, to).reverse()].map((q) =>
            screen(q.x, q.y, lift(h + 0.4)(q.x, q.y)),
          ),
        )
        .fill(0xc3d0e2);
    };
  if (t.material === 'stone') {
    // (a little over the deck below it and under the coping, or the water shows in the joints)
    const wall = { foot: lift(-0.5), ledge: deck, side: 'stoneWall' as const, cap: null };
    bentWall(p, slant(t, cut, 0), slant(t, cut, thick), { ...wall, top: lift(4) });
    bentWall(p, slant(t, cut, -0.012), slant(t, cut, thick + 0.012), {
      top: lift(5.4),
      foot: lift(3.5),
      ledge: lift(3.5),
      side: 'stoneTrim',
      cap: 'stoneTrim',
    });
    snow(-0.012, thick + 0.012, 5.4);
    return;
  }
  for (const z of [3, 7])
    bentWall(p, slant(t, cut, 0.01), slant(t, cut, thick - 0.01), {
      top: lift(z),
      foot: lift(z - 1.2),
      ledge: lift(z - 1.2),
      side: 'woodGrain',
      cap: 'woodTop',
      along: true,
    });
  snow(0.01, thick - 0.01, 7);
  // its ends stand at corners of the railing, which have posts of their own
  {
    const line = slant(t, cut, thick / 2),
      [a, b] = [line[(line.length - 1) >> 1], line[line.length >> 1]],
      [x, y] = [(a.x + b.x) / 2 - t.x, (a.y + b.y) / 2 - t.y],
      post = { x0: x - 0.035, x1: x + 0.035, y0: y - 0.035, y1: y + 0.035 };
    prism(p, post, lift(8), deck, 'woodGrain', 'woodTop');
    p.flush();
    snowOn(p, post, lift(8));
  }
}
/** What stands under the slant that faces the camera: a wall, or a row of braced posts. */
function slantSupport(p: Painter, underside: Z, feet: Foot[], surface: number) {
  const t = p.t;
  if (t.material === 'stone') {
    // one arch from edge to edge, as those of the walls beside it
    const [b, a] = slant(t, { cut: 1 }, 0.05),
      wide = screen(b.x, b.y, 0).x - screen(a.x, a.y, 0).x,
      open = 0.34,
      rise = Math.min(ARCH_RISE, open * wide * 1.15),
      [su, sv] = SCALE.stoneWall,
      curve = (d: number, half: number, up: number) =>
        up * Math.sqrt(Math.max(0, 1 - (d / half) ** 2)),
      at = (k: number) => {
        const [x, y] = [lerp(a.x, b.x, k), lerp(a.y, b.y, k)],
          top = underside(x, y);
        return { x, y, top, spring: top - ARCH_HEAD - rise };
      },
      pier = (k: number) => Math.abs(k - 0.5) >= open,
      uv = (s: number, z: number) => [s / su, -z / sv] as [number, number],
      length = wide / EDGE;
    wall(
      p,
      'stoneWall',
      'turned',
      length,
      STEP,
      (k) => {
        const h = at(k),
          foot = pier(k) ? p.ground(h.x, h.y) : h.spring + curve(k - 0.5, open, rise);
        return upright(p, h.x, h.y, k * wide, h.top, foot);
      },
      uv,
    );
    p.flush();
    // its ring of voussoirs, and the damp foot of its piers
    const half = open + RING / wide,
      stones = Math.round(open * length * 5.5);
    wall(
      p,
      'stoneTrim',
      'turned',
      2 * half * length,
      STEP,
      (i) => {
        const k = 0.5 + (2 * i - 1) * half,
          h = at(k),
          low = h.spring + (pier(k) ? 0 : curve(k - 0.5, open, rise)),
          high = Math.min(h.top - 0.5, h.spring + curve(k - 0.5, half, rise + RING));
        return upright(p, h.x, h.y, i, Math.max(high, low), low, true);
      },
      (i, z) => {
        const k = 0.5 + (2 * i - 1) * half,
          h = at(k),
          low = h.spring + (pier(k) ? 0 : curve(k - 0.5, open, rise)),
          high = Math.min(h.top - 0.5, h.spring + curve(k - 0.5, half, rise + RING));
        return [
          (Math.acos(1 - 2 * i) / Math.PI) * stones,
          high - z > (high - low) / 2 ? 0.95 : 0.05,
        ];
      },
    );
    for (const from of [0, 0.5 + open])
      wall(
        p,
        'stoneWall',
        'dampTurned',
        (0.5 - open) * length,
        STEP,
        (i) => {
          const k = from + i * (0.5 - open),
            h = at(k);
          return upright(p, h.x, h.y, k * wide, surface + 3, surface);
        },
        uv,
      );
    p.flush();
    const g = new Graphics();
    for (const [n, { out, alpha }] of RIPPLES.entries())
      for (const [from, to] of [
        [0.02, 0.5 - open + 0.02 * n],
        [0.5 + open - 0.02 * n, 0.98],
      ]) {
        const [q, r] = [from, to].map((k) => {
          const h = at(k);
          return { x: h.x + out, y: h.y + out };
        });
        if (!wet(p, q.x, q.y, surface) || !wet(p, r.x, r.y, surface)) continue;
        const [c, d] = [q, r].map((h) => screen(h.x, h.y, surface));
        g.moveTo(c.x, c.y).lineTo(d.x, d.y).stroke({ width: 0.6, color: 0xd4ecea, alpha });
      }
    g.label = 'water';
    p.target.addChild(g);
    return;
  }
  const [a, b] = slant(t, { cut: 1 }, 0.08),
    ends = [0.12, 0.5, 0.88].map((k) => ({ x: lerp(a.x, b.x, k), y: lerp(a.y, b.y, k) }));
  for (const q of ends) {
    const r = {
        x0: q.x - t.x - POST,
        x1: q.x - t.x + POST,
        y0: q.y - t.y - POST,
        y1: q.y - t.y + POST,
      },
      foot = p.horizon(q.x, q.y),
      cut = prism(p, r, underside, () => foot - RISE_PX, 'woodGrain', null);
    p.flush();
    feet.push({ x: q.x, y: q.y + POST, half: POST, cut });
  }
  for (const [q, r] of [
    [ends[0], ends[1]],
    [ends[1], ends[2]],
  ]) {
    const lo = Math.max(p.horizon(q.x, q.y), p.horizon(r.x, r.y)) + 1.7,
      hi = Math.min(underside(q.x, q.y), underside(r.x, r.y)) - 1,
      at = ({ x, y }: P) => [y - t.y + POST, x - t.x + POST] as const;
    if (hi - lo <= 5) continue;
    const [l0, w0] = at(q),
      [l1, w1] = at(r);
    brace(p, l0, w0, lo, l1, w1, hi, 'turned', 0);
    brace(p, l0, w0, hi, l1, w1, lo, 'turned', 0);
  }
  p.flush();
  bentWall(p, slant(t, { cut: 1 }, 0.03), slant(t, { cut: 1 }, 0.08), {
    top: underside,
    foot: (x, y) => underside(x, y) - 2.5,
    ledge: null,
    side: 'woodGrain',
    cap: null,
    along: true,
  });
}

/** The two piers at the ends of a slant that faces the camera, one to each wall it meets there. */
function slantPiers(p: Painter, underside: Z, surface: number) {
  const t = p.t,
    half = 0.085,
    [a, b] = slantLine(1, false, 0.055),
    feet: Foot[] = [];
  for (const k of [0.07, 0.93]) {
    const [x, y] = [lerp(a.x, b.x, k), lerp(a.y, b.y, k)],
      r = { x0: x - half, x1: x + half, y0: y - half, y1: y + half },
      cut = prism(p, r, underside, () => -Infinity, 'stoneWall', null);
    prism(
      p,
      r,
      () => surface + 3,
      () => -Infinity,
      'stoneWall',
      null,
      false,
      ['damp', 'dampDark'],
    );
    p.flush();
    const cap = { x0: r.x0 - 0.012, x1: r.x1 + 0.012, y0: r.y0 - 0.012, y1: r.y1 + 0.012 };
    prism(p, cap, underside, (x, y) => underside(x, y) - 1.8, 'stoneTrim', null);
    p.flush();
    feet.push({ x: t.x + x, y: t.y + r.y1, half, cut });
  }
  p.target.addChild(waterFade(feet, surface));
  const ripples = waterRings(
    p,
    feet.map((f) => ({ ...f, depth: 2 * f.half })),
    surface,
  );
  if (ripples) p.target.addChild(ripples);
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
  /** Where along the tile it ends short of its edge, at the corner with the wall along the other side. */
  stop?: number;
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
        b2 = behind(c + d1),
        // each arch has its own stones, and its own green on them
        from = speck(Math.round((wall.axis === 1 ? p.t.x : p.t.y) * 8 + c * 8), 17) * 4;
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
          [from, -zb / sv],
          [from + (depth * EDGE) / su, -zb / sv],
          [from + (depth * EDGE) / su, -za / sv],
          [from, -za / sv],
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
    { axis, w, outer, stop = 0.5 } = line,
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
      const [from, to] = [Math.max(-0.5, a - LAP), Math.min(stop, b + LAP)];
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
  for (const [from, end] of pierSpans(line.run)) {
    const to = Math.min(end, stop);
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
        rim = up.map((q) => screen(q.x, q.y, crown)),
        // the cap leans into the pilaster and dies there
        ridge = [-pilaster.half, pilaster.half].map((dl) => {
          const q = mapPoint(t, l + side * dl, w + pilaster.out, axis);
          return screen(q.x, q.y, crown + prow.cap);
        }),
        cap = (i: number) => [rim[i], rim[i + 1], ridge[i ? 1 : 0], ridge[i > 1 ? 1 : 0]];
      faces(low, base, wet, damp);
      p.quad(
        'stoneTrim',
        p.mossy ? 'ledgeWet' : 'dampTurned',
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
      for (let i = 0; i < 3; i++)
        p.quad(
          'stoneTrim',
          axis === 1 ? (i === 2 ? 'turned' : 'ledge') : i === 0 ? 'ledge' : 'turned',
          cap(i),
          [
            [0.02, 0.9],
            [0.23, 0.9],
            [0.2, 0.1],
            [0.05, 0.1],
          ],
        );
      p.flush();
      const snow = snowIn(p);
      // it slides off the steep top of the cap and lies thick along its edge
      const seed = t.x * 7 + t.y * 13 + Math.round(l * 8),
        slid = [0, 1, 2, 3].map((i) => 0.42 + 0.26 * speck(seed, i));
      for (let i = 0; i < 3; i++) {
        const [a, b, c, d] = cap(i),
          on = (from: Vec2, to: Vec2, k: number) => ({
            x: lerp(from.x, to.x, k),
            y: lerp(from.y, to.y, k) - 0.7,
          }),
          hem = (q: Vec2, by: number) => ({ x: q.x, y: q.y + by }),
          shaded = i === (axis === 1 ? 2 : 1);
        snow
          .poly([on(a, d, 0), on(b, c, 0), on(b, c, slid[i + 1]), on(a, d, slid[i])])
          .fill(shaded ? 0xd3deeb : 0xf3f7fb)
          .poly([on(a, d, 0), on(b, c, 0), hem(b, 0.5), hem(on(a, b, 0.5), 1.6), hem(a, 0.4)])
          .fill(shaded ? 0xb9c8dc : 0xdbe5f0);
      }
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

/** Camera zoom from which the seams between boards are drawn: a pixel wide there. */
export const SEAMS_FROM = 3;
/** How wide a plank of a timber deck is, tiles; a pale and a dark one of the paint, across it. */
const PLANK = 0.1,
  PAINTED = [
    [0.34, 0.64],
    [0.04, 0.26],
  ] as const;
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
    cls = lineOf(t),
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
  for (const [from, to] of [
    [lo, -walk],
    [walk, hi],
  ] as const) {
    const n = Math.max(1, Math.round((to - from) / PLANK));
    if (to - from < 0.02) continue;
    for (let k = 0; k < n; k++)
      for (let i = 0; i < 4; i++) {
        const l = -0.5 + i / 4,
          u = centre + l + k * 0.37,
          [v0, v1] = PAINTED[(k + (from < 0 ? 0 : 1)) % 2];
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
    seams = new Graphics(),
    seam = { color: 0x3a2718, alpha: 0.6 };
  p.seams.push(seams);
  c.addChild(seams);
  for (let i = 0; i < SLEEPERS; i++) {
    const l = -0.5 + i * pitch;
    seams.poly(quad(l, l + 0.018, -walk, walk)).fill(seam);
  }
  for (const [from, to] of [
    [lo, -walk],
    [walk, hi],
  ] as const) {
    const n = Math.max(1, Math.round((to - from) / PLANK));
    if (to - from < 0.02) continue;
    for (let k = 0; k <= n; k++) {
      const w = lerp(from, to, k / n);
      for (let i = 0; i < 4; i++)
        seams
          .poly(quad(-0.5 + i / 4, -0.25 + i / 4, Math.max(from, w - 0.01), Math.min(to, w + 0.01)))
          .fill(seam);
    }
  }
  boardsEnds(p, plan, deck);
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
    snowField(
      p,
      axis,
      -0.5,
      0.5,
      from,
      to,
      deck,
      [Math.sign(from + to)].filter((s) => plan.parapets.some((r) => r.near === s > 0)),
    );
  const s = snowIn(p);
  // (on under the near railing, or it shows as a row of dots below the lower rail)
  if (plan.parapets.some((r) => r.near && !r.kerb))
    s.poly(quad(-0.5, 0.5, hi - 0.01, across.deck)).fill(SNOW.swept);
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
  const rails = new Graphics(),
    afar = new Graphics(),
    // (over the seam in the slope they have there, or they start with a step on a ramp)
    past = (end: Vec2, before: Vec2) => ({
      x: end.x + (end.x - before.x) * 4 * RAIL_LAP,
      y: end.y + (end.y - before.y) * 4 * RAIL_LAP,
    });
  for (const side of [-rail, rail])
    for (const { width, color, alpha, dy, on } of strokesOf(cls, rails, afar)) {
      const line = [-0.5, -0.25, 0, 0.25, 0.5].map((l) => at(l, side, -dy));
      const start = past(line[0], line[1]);
      on.moveTo(start.x, start.y);
      for (const q of [...line, past(line[4], line[3])]) on.lineTo(q.x, q.y);
      on.stroke({ width, color, alpha });
    }
  rails.label = 'rails';
  c.addChild(rails, afar);
  p.afar.push(afar);
  c.cullable = true;
  return c;
}

/** What of a convex shape, in offsets from the tile's middle, lies on the tile or SLEEPER_LAP past it. */
function onTile(shape: Vec2[]): Vec2[] {
  for (const k of ['x', 'y'] as const)
    for (const side of [-1, 1] as const)
      shape = beyond(shape, k, side * (0.5 + SLEEPER_LAP), side > 0 ? -1 : 1);
  return shape;
}
/**
 * How far a timber deck's rails and a pad's sleepers reach over its edges, in tiles: the snow of the
 * tile beside it does so too (`snowField`), and would cut them there. A rail's stroke ends square
 * to it, not along the edge, so it needs the more.
 */
const RAIL_LAP = 0.05,
  SLEEPER_LAP = 0.014;
/** The strokes of a line's rails, and a wider one in their light alone for the view from afar. */
function strokesOf(cls: TrackClass, rails: Graphics, afar: Graphics) {
  const near = railStrokes(cls),
    wide = near.reduce((a, b) => (b.width > a.width ? b : a)),
    lit = near.reduce((a, b) => (b.width < a.width ? b : a));
  return [
    ...near.map((s) => ({ ...s, on: rails, alpha: 1 })),
    { ...lit, width: lerp(lit.width, wide.width, 0.45), on: afar, alpha: 0.82 },
  ];
}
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
function plankedPiece(p: Painter, plan: BridgePlan, deck: Z, piece?: BridgePiece) {
  const t = p.t,
    d = plan.deck,
    c = new Container(),
    at = (q: Vec2, lift = 0) => screen(t.x + q.x, t.y + q.y, deck(t.x + q.x, t.y + q.y) + lift),
    paths = piece ? piecePaths(piece) : [];
  p.target = c;
  p.part = 'planking';
  // Planks along its through line, as the walks beside a straight's: a pale and a dark one in turn.
  const through = paths.find(({ points: q }) => {
      const [a, b] = [q[0], q.at(-1)!];
      return Math.min(Math.abs(a.x - b.x), Math.abs(a.y - b.y)) < 1e-6;
    })?.points,
    alongX = through
      ? Math.abs(through[0].x - through.at(-1)!.x) > 1e-6
      : (piece?.rot ?? 1) % 2 === 1,
    [lo, hi, from, to] = alongX ? [d.x0, d.x1, d.y0, d.y1] : [d.y0, d.y1, d.x0, d.x1],
    count = Math.round((to - from) / PLANK),
    inset = ACROSS.deck - ACROSS.parapet,
    /** A stretch of deck along the planks `l0` to `l1`, across `w0` to `w1`; none past a slant. */
    piece4 = (l0: number, l1: number, w0: number, w1: number) => {
      const shape = [
        [l0, w0],
        [l1, w0],
        [l1, w1],
        [l0, w1],
      ].map(([l, w]) => (alongX ? { x: l, y: w } : { x: w, y: l }));
      return plan.cut === undefined ? shape : clipped(shape, plan, inset);
    },
    seams = new Graphics();
  for (let i = 0; i < count; i++) {
    const [w0, w1] = [i, i + 1].map((k) => lerp(from, to, k / count)),
      row = Math.round((alongX ? t.y : t.x) * count + i),
      [v0, v1] = PAINTED[((row % 2) + 2) % 2],
      shape = piece4(lo, hi, w0, w1);
    if (shape.length < 3) continue;
    p.flat('woodTop', 'top', shape, deck, (q) => {
      const [l, w] = alongX ? [q.x, q.y - t.y] : [q.y, q.x - t.x];
      return [l + row * 0.37, lerp(v0, v1, (w - w0) / (w1 - w0))];
    });
    // the seam beside it, and where one plank ends and the next begins
    const joint = lo + (hi - lo) * speck(row * 3.7 + 5, Math.round(alongX ? t.x : t.y));
    for (const [seam, alpha] of [
      [piece4(lo, hi, w0, w0 + 0.012), 0.5],
      [row % 2 ? piece4(joint, joint + 0.014, w0, w1) : [], 0.6],
    ] as const)
      if (seam.length > 2) seams.poly(seam.map((q) => at(q))).fill({ color: 0x3a2718, alpha });
  }
  p.flush();
  c.addChild(seams);
  p.seams.push(seams);
  boardsEnds(p, plan, deck);
  const g = new Graphics();
  snowField(p, 1, d.x0, d.x1, d.y0, d.y1, deck, [], plan);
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
  const rails = new Graphics(),
    afar = new Graphics();
  for (const path of paths) {
    const { left, right } = railLines(path);
    for (const rail of [left, right].map((r) => lapped(r, RAIL_LAP)))
      for (const { width, color, alpha, dy, on } of strokesOf(path.cls, rails, afar)) {
        let drawn = false;
        for (let i = 1; i < rail.length; i++) {
          const part = stretchOnTile(rail[i - 1], rail[i])?.map((q) => at(q, -dy));
          if (part && !drawn) on.moveTo(part[0].x, part[0].y);
          if (part) on.lineTo(part[1].x, part[1].y);
          drawn = !!part;
          if (part && !rails.parent) c.addChild(rails, afar);
        }
        on.stroke({ width, color, alpha });
      }
  }
  if (rails.parent) p.afar.push(afar);
  if (t.room) {
    // over the snow on the boards
    c.addChild((p.target = new Container()));
    stores(p, t.room, deck);
  }
  c.cullable = true;
  return c;
}

/** How far past the end of a bridge the wall that takes its line on to dry land may reach, tiles. */
const APPROACH = 1;
/** How far past the end of its bridge a road is as narrow as on land, tiles. */
const ROAD_RAMP = 0.42;
/** World px its kerb stands over the ballast, and how thick its coping is. */
const KERB = 0.9,
  COPING = 2;
/** Over how much of its length such a wall turns in under the line, and how close to its middle, tiles. */
const RETURN = 0.3,
  RETURN_TO = { wide: 0.29, narrow: 0.2 } as const;
/** How far up the beach the waves wash, tiles: no loose ballast lies there. */
const SWASH = 0.42;
/** How far up it they run between two lines, where the ballast has to cover them. */
const RUN_UP = 0.65;
/** Tiles from the middle of its last deck to where the ramp of a raised bridge is down, at most. */
const RAMP = 5;
/** How far from a line's middle its own bed reaches, tiles: past that lies the strip between two. */
const BESIDE = 0.25;
/** How far from the tile's middle, up to APPROACH past its edge, a line of these heights runs on. */
function lineEnd(height: (l: number) => number) {
  let l = 0.5;
  // a drop no rail makes: past the line's end it is the ground that is read
  while (l < 0.5 + APPROACH && Math.abs(height(l + 1 / 16) - height(l)) < 5) l += 1 / 16;
  return l;
}

/** The bank where a line leaves the bridge over edge `k`. */
interface Landfall {
  /** The map point `l` along the line from the tile's middle, `w` across it. */
  at: (l: number, w: number) => P;
  /** The line's height at a map point past the end: it may come down from a raised deck. */
  run: Z;
  /** How far there is a line: one that ends on the ramp breaks off. */
  limit: number;
  /** How far from the tile's middle the waves reach across `w`; 0: the bank there is dry. */
  washed: (w: number) => number;
  /**
   * On each side (-1, 1) with no other line of the bridge beside it, how far a wall has to keep the
   * line's bed before it turns in to the bank; none where the bank is dry from the deck on.
   */
  walls: Map<number, number>;
  /**
   * On a side with no wall, where another line runs on beside this one: how far the ballast fills
   * the strip between the two, past the waves and down a ramp to the ground; 0 with a wall.
   */
  between: (side: number) => number;
  /**
   * Whether the other line there comes down first, so that the filled strip ends against a wall:
   * from where on, and how far that wall holds its bed, past which the strip draws in to the line's
   * own; else null.
   */
  parted: (side: number) => { from: number; to: number } | null;
  /** The height the ballast lies at `l` along the line and `w` across it, world px up. */
  bed: (l: number, w: number) => number;
  alone: (side: number) => boolean;
}
function landfall(t: BridgeTile, plan: BridgePlan, p: Painter, k: number): Landfall {
  const out: 0 | 1 = k % 2 ? 1 : 0,
    sign = k === 1 || k === 2 ? 1 : -1,
    surface = t.waterline ?? WATERLINE,
    across = t.narrow ? NARROW : ACROSS,
    at = (l: number, w: number) => mapPoint(t, sign * l, w, out),
    rim = at(0.5, 0),
    z = deckAtOffset(t, rim.x - t.x, rim.y - t.y),
    run: Z = (x, y) => {
      const l = sign * (out ? x - t.x : y - t.y);
      if (!t.rail || l <= 0.5) return z;
      const q = at(l, 0),
        own = t.rail(q.x, q.y);
      // a road has no bed of its own: it runs out on to the ground
      return t.carries === 'road' ? lerp(z, own, Math.min(1, (l - 0.5) / 0.3)) : own;
    },
    limit = lineEnd((l) => run(at(l, 0).x, at(l, 0).y)),
    /** Read inside GROUND_BOX. */
    ground = (l: number, w: number) => {
      const q = at(Math.min(l, 1.5), w);
      return p.ground(q.x, q.y);
    },
    last = (wetAt: (l: number) => boolean) => {
      let last = 0;
      for (let l = 0.53; l <= limit; l += 1 / 16) if (wetAt(l)) last = l;
      return last;
    },
    walls: Landfall['walls'] = new Map();
  /** Whether nothing but the end of a platform lies beside the line on that side. */
  const alone = (side: number) => t.flanks?.[k]?.[side < 0 ? 0 : 1] === false;
  for (const side of [-1, 1]) {
    if (t.onward?.[k]) break;
    const wall = parapetOn(plan, out, side);
    if (wall ? wall.kerb === 'slope' : !alone(side)) continue;
    const w = side * (across.deck - 0.1),
      reach = last((l) => {
        const q = at(l, 0);
        return (
          ground(l, w) <= surface + 2 ||
          // a line coming down from a deck, still well above the ground beside it
          run(q.x, q.y) - ground(l, side * (across.deck + 0.06)) > 4
        );
      });
    if (reach >= 0.6) walls.set(side, Math.max(0.5, Math.min(reach + 0.06, limit - RETURN)));
  }
  const free = (side: number) => {
      const wall = parapetOn(plan, out, side);
      return t.carries !== 'road' && !alone(side) && (!wall || wall.kerb === 'slope');
    },
    /** The height of the line beside this one there, or null: too far above or below it. */
    neighbour = (l: number, side: number) => {
      const q = at(l, side),
        own = run(at(l, 0).x, at(l, 0).y),
        other = t.rail?.(q.x, q.y) ?? own;
      return Math.abs(other - own) <= BALLAST_FALL ? other : null;
    },
    /** How far up to that height the ballast rises at the seam: less the further they part. */
    leans = (l: number, side: number) => {
      const own = run(at(l, 0).x, at(l, 0).y),
        by = (neighbour(l, side) ?? own) - own;
      return (by / 2) * Math.min(1, Math.max(0, (BALLAST_FALL - Math.abs(by)) / 2));
    };
  return {
    at,
    run,
    limit,
    walls,
    alone,
    bed: (l, w) => {
      const c = at(l, 0),
        own = run(c.x, c.y),
        off = Math.abs(w) - BESIDE;
      if (off <= 0 || l <= 0.5 || !free(Math.sign(w))) return own;
      return own + (leans(l, Math.sign(w)) * off) / (0.5 - BESIDE);
    },
    parted: (side) => {
      if (!free(side)) return null;
      const low = ground(1.5, side * 0.499);
      let from: number | null = null,
        held = 0;
      for (let l = 0.5; l < RAMP; l += 1 / 8) {
        if (neighbour(l, side) === null) from ??= l;
        const q = at(l, side);
        if (from !== null && t.rail!(q.x, q.y) - low > 4) held = l;
      }
      return from === null ? null : { from, to: Math.max(from, held + RETURN) };
    },
    between: (side) => {
      if (!free(side) || t.onward?.[k]) return 0;
      let shore = 1.45;
      for (let l = 0; l <= limit; l += 1 / 16)
        // (and over the middle of the next tile: a bridge that goes on past that is filled so far)
        if (ground(l, side * 0.499) <= surface + 2) shore = Math.max(1.2, l + RUN_UP);
      // between two ramps it lies as high as they do, down to where they reach the ground
      const low = ground(1.5, side * 0.499);
      let ramp = 0;
      if (low > surface + 2)
        for (let l = 0.5; l < RAMP; l += 1 / 8) {
          const c = at(l, 0);
          if (run(c.x, c.y) - low < 1.5) break;
          // (along the foot of the wall that holds a higher one)
          const q = at(l, side);
          if (neighbour(l, side) === null && t.rail!(q.x, q.y) < run(c.x, c.y)) break;
          ramp = l + 1 / 8;
        }
      return Math.max(Math.min(limit, shore), ramp);
    },
    washed: (w) =>
      last((l) =>
        [-SWASH, 0, SWASH].some((o) =>
          [0, SWASH].some(
            (on) => ground(l + on, Math.max(-0.5, Math.min(0.5, w + o))) <= surface + 2,
          ),
        ),
      ),
  };
}
/** The colour of a line's ballast at `w` across: it turns into that of another class beside it. */
function bedTint(t: BridgeTile, axis: 0 | 1, w: number): Light | Blend {
  const bed = `bed_${lineOf(t)}` as const,
    other = t.mixes?.[w < 0 ? (axis ? 0 : 3) : axis ? 2 : 1],
    part = Math.round(Math.min(1, Math.max(0, (Math.abs(w) - 0.22) / 0.28)) * 4);
  return other && part ? `${bed}>bed_${other}>${part}` : bed;
}
const lineOf = (t: BridgeTile): TrackClass => t.line ?? (t.narrow ? 'narrow' : 'branch');
/**
 * The bed of the line over the last boards of a timber deck where it leaves it over edge `k`: a
 * little way, in an uneven line, with loose stones before it.
 */
function boardsEnd(p: Painter, plan: BridgePlan, k: number, deck: Z) {
  const t = p.t,
    out: 0 | 1 = k % 2 ? 1 : 0,
    sign = k === 1 || k === 2 ? 1 : -1,
    across = t.narrow ? NARROW : ACROSS,
    seed = t.x * 13 + t.y * 29 + k * 7,
    [w0, w1] = [-1, 1].map((s) => s * (parapetOn(plan, out, s) ? across.parapet : 0.5)),
    n = Math.round((w1 - w0) * 20),
    ends = Array.from(
      { length: n + 1 },
      (_, i) => 0.47 - 0.09 * speck(seed, i + 800) - 0.06 * speck(seed, (i >> 2) + 850),
    ),
    at = (l: number, w: number) => mapPoint(t, sign * l, w, out),
    show = (q: P) => screen(q.x, q.y, deck(q.x, q.y)),
    [su, sv] = SCALE.ballast,
    stones = new Graphics(),
    stone = LIGHT[`bed_${lineOf(t)}`];
  for (let i = 0; i < n; i++) {
    const [a, b] = [
        lerp(w0, w1, i / n),
        Math.min(w1, lerp(w0, w1, i / n) + (w1 - w0) / n + BED_LAP),
      ],
      q = [at(ends[i], a), at(0.5, a), at(0.5, b), at(ends[i + 1], b)];
    p.quad(
      'ballast',
      bedTint(t, out, (a + b) / 2),
      q.map(show),
      q.map((c) => (out ? [c.x / su, c.y / sv] : [c.y / su, c.x / sv]) as [number, number]),
    );
  }
  p.flush();
  for (let i = 0; i < 80 * (w1 - w0); i++) {
    const u = speck(seed, i + 900),
      q = show(
        at(
          ends[Math.round(u * n)] + 0.02 - 0.12 * speck(seed, i + 960) ** 2,
          lerp(w0 + 0.03, w1 - 0.03, u),
        ),
      ),
      size = 0.4 + 0.55 * speck(seed, i + 1000);
    stones.ellipse(q.x, q.y + 0.3, size, size * 0.6).fill({ color: 0x3a342b, alpha: 0.35 });
    stones
      .ellipse(q.x, q.y, size, size * 0.6)
      .fill(dimmed(stone, 0.58 + 0.24 * speck(seed, i + 1100)));
  }
  stones.label = 'pebbles';
  p.target.addChild(stones);
}
function boardsEnds(p: Painter, plan: BridgePlan, deck: Z) {
  plan.past.forEach((what, k) => {
    if (what) boardsEnd(p, plan, k, deck);
  });
}
/** How far each strip of ballast lies under the next, tiles: no ground shows between the two. */
const BED_LAP = 0.012;
/** In how many stretches the wall past a deck's end follows the line before it turns in. */
const STRETCHES = 6;

/**
 * Where a line leaves the bridge over edge `k` for the bank. The painter's shore is rounder than
 * the tiles, so the water may reach in under the line there: a masonry wall on each free side then
 * takes it on to dry land and turns in under the ballast (`Landfall.walls`), its kerb running out of
 * the bridge's own wall. On dry ground the ballast only runs out behind the deck, thinning stone by
 * stone. Beside a line on the ground the ballast fills the strip between the two. A road comes off
 * the deck as wide as that and narrows to its width on land, trodden soil on both sides of the
 * gravel. Where the bridge goes on past a tile of land, so do its walls (`onward`).
 */
function approach(
  tile: BridgeTile,
  plan: BridgePlan,
  p: Painter,
  k: number,
  deck: Z,
  bank: Landfall | null,
) {
  const t = tile,
    // cut to the ground as it is painted, not as the abutment stands
    road = t.carries === 'road',
    bed: Light = road ? 'bed_road' : `bed_${lineOf(t)}`,
    lane = t.lane?.[k] ?? 0,
    surface = t.waterline ?? WATERLINE,
    out: 0 | 1 = k % 2 ? 1 : 0,
    sign = k === 1 || k === 2 ? 1 : -1,
    { deck: d } = plan,
    [w0, w1] = out ? [d.y0, d.y1] : [d.x0, d.x1],
    rim = mapPoint(t, sign * 0.5, 0, out),
    // the deck's end is level with the line that runs on
    z = deck(rim.x, rim.y),
    {
      at,
      run,
      limit,
      washed,
      walls,
      alone,
      bed: height,
      between,
      parted,
    } = bank ?? landfall(tile, plan, p, k),
    seed = t.x * 13 + t.y * 29 + k * 7;
  if (plan.past[k] === 'beside') {
    // a strip of ballast between the deck and the line on the ground beside it
    lay(w0, w1, (_, i) => Math.min(limit, 0.62 + 0.08 * speck(seed, i + 70)));
    return;
  }
  function tint(w: number) {
    return road ? bed : bedTint(t, out, w);
  }
  /**
   * Ballast from the deck's end to `end` tiles from the middle, across `from` to `to`; `loose`: from
   * how far out on that side (-1, 1) its edge lies free there, and is uneven.
   */
  function lay(
    from: number,
    to: number,
    end: (w: number, i: number) => number,
    loose: (side: number) => number = () => Infinity,
  ) {
    const n = Math.max(4, Math.round((to - from) * (road ? 32 : 16))),
      ends = Array.from({ length: n + 1 }, (_, i) => end(lerp(from, to, i / n), i)),
      snow = snowIn(p),
      [su, sv] = SCALE.ballast,
      // (as long down a slope as that is, or the stones are drawn out)
      uv = ({ x, y }: P, l: number, w: number) => {
        const v = (Math.sign(w) * (height(l, 0) - height(l, w))) / TILE_H;
        return (out ? [x / su, (y + v) / sv] : [y / su, (x + v) / sv]) as [number, number];
      };
    for (let i = 0; i < n; i++) {
      const [a, b] = [lerp(from, to, i / n), lerp(from, to, (i + 1) / n)],
        lap = i < n - 1 ? BED_LAP : 0,
        verge = road && Math.abs((a + b) / 2 - lane) > ROAD_HALF - 0.05,
        // in steps along the line, which may climb
        steps = Math.max(1, Math.ceil((Math.max(ends[i], ends[i + 1]) - 0.5) / 0.125));
      for (let k = 0; k < steps; k++) {
        const l = (e: number, k: number) => (k > 0 ? lerp(0.5, e, k / steps) : 0.5 - BED_LAP),
          strip = (from: number, to: number, lap: number) =>
            (
              [
                [l(ends[i], from), a, i === 0 ? -1 : 0],
                [l(ends[i], to), a, i === 0 ? -1 : 0],
                [l(ends[i + 1], to), b + lap, i === n - 1 ? 1 : 0],
                [l(ends[i + 1], from), b + lap, i === n - 1 ? 1 : 0],
              ] as const
            ).map(([l, own, rim]) => {
              const w =
                own +
                (rim && l > loose(rim)
                  ? rim * 0.035 * (speck(seed + rim, Math.round(l * 512)) - 0.6)
                  : 0);
              return { ...at(l, w), z: height(l, w), l, w };
            }),
          q = strip(k, k + 1, lap);
        p.quad(
          'ballast',
          tint((a + b) / 2),
          q.map((c) => screen(c.x, c.y, c.z)),
          q.map((c) => uv(c, c.l, c.w)),
        );
        // a road is driven clear of it, and beside its ramp it thins out toward the open ground
        if (!road) snow.poly(q.map((c) => screen(c.x, c.y, c.z + 0.3))).fill(SNOW.lies);
        else if (verge)
          for (const [j, from] of [k, k + 0.25, k + 0.5, k + 0.75].entries())
            snow
              .poly(strip(from, k + (j + 1) / 4, 0).map((c) => screen(c.x, c.y, c.z + 0.3)))
              .fill({ color: SNOW.lies, alpha: 1 - ((from + 0.25) / steps) ** 1.4 * 0.9 });
      }
    }
    p.flush();
    p.target.addChild(snow.parent!);
    return { n, ends, snow };
  }
  const across = t.narrow ? NARROW : ACROSS,
    bay = t.narrow ? RETURN_TO.narrow : RETURN_TO.wide,
    thick = across.deck - across.parapet;
  let [from, to] = [w0, w1];
  /** From where to where across the line the wall on this side stands: as the one it goes on from. */
  const stands = (side: number) => {
    const r = parapetOn(plan, out, side);
    if (!r) return { inner: across.parapet, edge: across.deck };
    const [a, b] = (out ? [r.y0, r.y1] : [r.x0, r.x1]).map(Math.abs);
    return { inner: Math.min(a, b), edge: Math.max(a, b) };
  };
  /** The wall on that side: its bed lies before the far one, and behind the near one. */
  const raise = (side: number, start: number) => {
    const { inner: rim, edge } = stands(side),
      // the deck's own wall is cut a little before the seam (`onAbutments`)
      from = parapetOn(plan, out, side)?.kerb === 'wall' ? 0.5 - 1.5 * ABUTMENT_INSET : 0.5;
    // along the deck's edge, then round to the line's bed
    const bent = (edge: number, by: number) => [
        ...Array.from({ length: STRETCHES }, (_, i) =>
          at(lerp(from, start, i / STRETCHES), side * edge),
        ),
        ...Array.from({ length: 7 }, (_, i) => {
          const a = (i / 6) * (Math.PI / 2);
          return at(start + by * Math.sin(a), side * lerp(bay, edge, Math.cos(a)));
        }),
      ],
      outer = bent(edge, RETURN),
      inner = bent(rim, RETURN - thick),
      end = start + RETURN,
      far = at(end, 0),
      zEnd = run(far.x, far.y),
      // It falls evenly where the line under it dips, and dies into the ballast at its end.
      top: Z = (x, y) => {
        const l = sign * (out ? x - t.x : y - t.y),
          own = run(x, y),
          even = lerp(z, zEnd, Math.min(1, Math.max(0, (l - 0.5) / (end - 0.5)))),
          dies = Math.max(0, (l - start) / RETURN) ** 2;
        return Math.min(own + 4, Math.max(own, even)) + KERB - dies * (KERB + 1);
      },
      from0 = (out ? t.x : t.y) + sign * from,
      // Its round end stands in the water before the bank, which hides only what it lies in front of.
      foot: Z = (x, y) => {
        let low = surface;
        for (let d = 0.12; d < (z - surface) / TILE_H + 0.12; d += 1 / 16) {
          // the ground is read only inside GROUND_BOX
          if (Math.max(x - t.x, y - t.y) + d > GROUND_BOX[1] - 1e-3) break;
          const g = p.ground(x + d, y + d);
          if (g > surface + 2) low = Math.max(low, g - d * TILE_H);
        }
        return low;
      };
    // broken water along it, behind it
    const g = new Graphics();
    for (const [k, { out: off, alpha, broken }] of RIPPLES.entries()) {
      const line = bent(edge + off, RETURN + off);
      for (let i = 0; i + 1 < line.length; i++) {
        const ends = [line[i], line[i + 1]];
        if (speck(seed + side * 3 + k, i) < broken) continue;
        if (!ends.every((q) => foot(q.x, q.y) <= surface + 0.5)) continue;
        const [c, d] = ends.map((q) => screen(q.x, q.y, surface));
        g.moveTo(c.x, c.y).lineTo(d.x, d.y).stroke({ width: 0.6, color: 0xd4ecea, alpha });
      }
    }
    g.label = 'water';
    p.target.addChild(g);
    p.uncut = true;
    bentWall(p, outer, inner, {
      top,
      foot,
      // (down behind the ballast that is laid against it)
      ledge: (x, y) => run(x, y) - 1,
      side: 'stoneWall',
      cap: null,
      from: from0,
    });
    bentWall(p, outer, inner, {
      top: (x, y) => foot(x, y) + 3,
      foot,
      ledge: null,
      side: 'stoneWall',
      cap: null,
      from: from0,
      tint: (l) => (l === 'left' ? 'damp' : l === 'right' ? 'dampDark' : 'dampTurned'),
    });
    bentWall(p, bent(edge + 0.012, RETURN + 0.012), inner, {
      top,
      foot: (x, y) => Math.max(foot(x, y), top(x, y) - COPING),
      ledge: run,
      side: 'stoneTrim',
      cap: 'stoneTrim',
      from: from0,
    });
    p.uncut = false;
    const snow = snowIn(p);
    snow
      .poly([...outer, ...[...inner].reverse()].map((q) => screen(q.x, q.y, top(q.x, q.y) + 0.4)))
      .fill(0xf3f7fb);
  };
  for (const [side, start] of walls) {
    if (side > 0) to = stands(side).inner;
    else {
      raise(side, start);
      from = -stands(side).inner;
    }
  }
  /** How far out a road's ramp reaches at `w` across, narrowing in a soft curve. */
  const ramp = (w: number) => {
      const off = (Math.abs(w - lane) - ROAD_HALF) / (across.parapet - ROAD_HALF);
      return 0.5 + (off <= 0 ? ROAD_RAMP + 0.1 : ROAD_RAMP * (1 - Math.min(1, off)) ** 1.6);
    },
    /** Where the wall on this side of `w` holds the ballast; none: it lies free. */
    held = (w: number) => {
      const start = walls.get(Math.sign(w) || 1);
      if (start === undefined) return null;
      const { inner } = stands(Math.sign(w) || 1),
        off = Math.min(1, Math.max(0, (Math.abs(w) - bay) / (inner - bay)));
      return start + (RETURN - thick / 2) * Math.sqrt(1 - off * off);
    };
  /** How far the strip toward the other line is filled at `w`: past its wall in a soft curve. */
  const filled = (w: number) => {
    const i = w < 0 ? 0 : 1,
      wall = toe[i]?.to ?? Infinity;
    if (wall >= fill[i]) return fill[i];
    const off = Math.min(1, Math.max(0, (Math.abs(w) - BESIDE) / (0.5 - BESIDE)));
    return wall + (fill[i] - wall) * (1 - off) ** 1.7;
  };
  const fill = [between(-1), between(1)],
    toe = [parted(-1), parted(1)];
  // on under the bed of a line beside it at its own height, which may be filled less far than this
  for (const side of [-1, 1]) {
    const i = side < 0 ? 0 : 1,
      open = Math.abs(i ? to : from) >= 0.5,
      onLand = !!t.onward?.[k] && plan.past[out ? 1 + side : 2 - side] === 'beside';
    if (!open || !(fill[i] || onLand)) continue;
    const level = [0.6, 1, 1.4].every((l) => Math.abs(height(l, side / 2) - height(l, 0)) < 0.5),
      edge = 0.5 + (level && toe[i] === null ? 0.16 : BED_LAP);
    if (i) to = edge;
    else from = -edge;
  }
  // the ballast, its end as ragged as the strips it is laid in; none lies where the waves reach
  const { n, ends, snow } = lay(
    from,
    to,
    (w, i) => {
      if (t.onward?.[k]) return 1.02;
      const wall = held(w),
        wash = washed(w),
        own =
          Math.max(wash ? wash + 0.1 : 0.53, road ? Math.max(ramp(w), 0.62) : 0) +
          0.07 * speck(seed, i + 70);
      // beside the end of a platform it draws in to the line's own bed
      const off = (Math.abs(w) - BESIDE) / (0.5 - BESIDE);
      if (wall === null && off > 0 && alone(Math.sign(w)))
        return lerp(0.52, Math.min(limit, own), Math.sqrt(1 - Math.min(1, off) ** 2));
      return (
        wall ??
        (Math.abs(w) > BESIDE - 0.03
          ? Math.max(
              Math.min(limit, own),
              // it runs out toward the seam where the other line lies on a wall by then
              filled(w) - 0.12 * speck(seed, i + 90),
            )
          : Math.min(limit, own))
      );
    },
    (side) => toe[side < 0 ? 0 : 1]?.from ?? Infinity,
  );
  if (walls.has(1)) raise(1, walls.get(1)!);
  // loose stones past it
  const g = new Graphics(),
    stone = LIGHT[bed],
    loose = (l: number, w: number, i: number) => {
      const m = at(l, w),
        q = screen(m.x, m.y, height(l, w)),
        size = 0.35 + 0.5 * speck(seed, i + 400);
      g.ellipse(q.x, q.y + 0.3, size, size * 0.6).fill({ color: 0x3a342b, alpha: 0.3 });
      g.ellipse(q.x, q.y, size, size * 0.6).fill(dimmed(stone, 0.58 + 0.24 * speck(seed, i + 600)));
      // a cap on each, or they lie like scraps of paper where the ground has no snow
      if (!road) snow.ellipse(q.x - 0.1, q.y - 0.22, size * 0.72, size * 0.36).fill(SNOW.lies);
    };
  for (let i = 0; i < 80 * (to - from); i++) {
    const u = speck(seed, i + 200),
      // most of them near the ballast, a few further out
      l = ends[Math.round(u * n)] - 0.02 + speck(seed, i) ** 2 * 0.22,
      w = lerp(from, to, u);
    if (l > Math.max(limit, ...fill) || (held(w) !== null && Math.abs(w) > bay)) continue;
    // (nor at the foot of a wall that rises beside it)
    if (l > 0.8 && Math.abs(w) > 0.42 && !toe[w < 0 ? 0 : 1]) continue;
    const m = at(l, w);
    // (past a tile and a half it lies on a ramp over dry land, where the ground is not read)
    if (l <= 1.5 && p.ground(m.x, m.y) <= surface + 2) continue;
    loose(l, w, i);
  }
  // and against the foot of the wall that holds the other line
  for (const [i, wall] of toe.entries()) {
    if (!wall) continue;
    const [side, last] = [i ? 1 : -1, Math.min(wall.to, fill[i])];
    for (let j = 0; j < 34 * (last - wall.from); j++)
      loose(
        lerp(wall.from, last, speck(seed + side, j + 1300)),
        side * (0.505 - 0.05 * speck(seed + side, j + 1400) ** 2),
        j + 1500,
      );
  }
  g.label = 'pebbles';
  p.target.addChild(g, snow.parent!);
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

/** The parapet that runs along `axis` on this side (-1, 1) of the tile, if it has one. */
const parapetOn = (plan: BridgePlan, axis: 0 | 1, side: number) =>
  plan.parapets.find((r) => (axis === 1 ? r.y0 + r.y1 : r.x0 + r.x1) * side > 0.5);

/**
 * Where the bridge ends in this tile: the axis of the line there and which end of the tile it is
 * (-1, 1). A tile of a switch or a curve ends where one of its legs runs out on to the bank.
 */
function bridgeEnds(t: BridgeTile, plan: BridgePlan): { axis: 0 | 1; e: -1 | 1 }[] {
  if (t.axis !== null) {
    const axis = t.axis;
    return ([-1, 1] as const)
      .filter((e) => (e < 0 ? plan.ends.lo : plan.ends.hi))
      .map((e) => ({ axis, e }));
  }
  return plan.past.flatMap((what, k) =>
    what === 'end' ? [{ axis: k % 2 ? 1 : 0, e: k === 1 || k === 2 ? 1 : -1 } as const] : [],
  );
}

/** How far a stone bridge's walls run on into the bank past its end, falling to the ground, tiles. */
const WING = 0.34;
/**
 * Where the bridge meets a bank, on one side: a square pillar from the ground up past the
 * parapet, with a cap, and in stone a wing wall running down into the bank beside the track.
 */
function endPillars(
  p: Painter,
  land: Painter,
  plan: BridgePlan,
  deck: Z,
  nearSide: boolean,
  surface: number,
  banks: readonly (Landfall | null)[],
  /** What stands below the deck goes here: a nearer deck covers it, where `near` lies over all. */
  low: Container = p.target,
  cover: Painter['cover'] = null,
) {
  const t = p.t,
    stone = t.material === 'stone',
    across = t.narrow ? NARROW : ACROSS,
    sign = nearSide ? 1 : -1;
  // a bridge of one tile is a culvert: a low stone closes its parapet, no gatepost
  const culvert = plan.ends.lo && plan.ends.hi && stone;
  const lift =
    (h: number): Z =>
    (x, y) =>
      deck(x, y) + h;
  for (const { axis, e } of bridgeEnds(t, plan)) {
    // beside a lower deck there is a kerb, and nothing to end
    const wall = parapetOn(plan, axis, sign);
    if (!wall || wall.kerb) continue;
    const inner = sign * (across.parapet - 0.012),
      outer = sign * (across.deck + (nearSide ? 0.06 : 0.012)),
      shaft = box(axis, e * 0.37, e * 0.5, inner, outer),
      // it stands on the bank; over water its foot is a pier under the deck (`footings`)
      stand = mapPoint(t, e * 0.43, outer, axis),
      grounded = nearSide && p.ground(stand.x, stand.y) > surface + 2,
      material: Surface = stone ? 'stoneWall' : 'woodGrain',
      height = culvert ? 3.6 : stone ? 6 : 9,
      edge = axis === 1 ? (e < 0 ? 3 : 1) : e < 0 ? 0 : 2,
      end = mapPoint(t, e * 0.5, 0, axis),
      z = deck(end.x, end.y),
      line: Z = (x, y) => (t.rail ? t.rail(axis === 1 ? x : t.x, axis === 1 ? t.y : y) : z);
    // On the ground as it is painted, not as the abutment stands.
    const target = p.target;
    /** Draws into `low`. */
    const beneath = (q: Painter, draw: () => void) => {
      const was = { part: q.part, cover: q.cover };
      Object.assign(q, { target: low, part: 'abutment', cover });
      draw();
      q.flush();
      Object.assign(q, { target, ...was });
    };
    if (grounded && stone)
      beneath(p, () => prism(p, shaft, lift(0.5 - DECK), () => -Infinity, material, null));
    /** The outer face of what runs on past the end, from the line down to the bank. */
    const skirt = (r: Rect) => {
      if (!nearSide) return;
      const top: Z = (x, y) => line(x, y) + 0.5,
        foot: Z = () => -Infinity,
        [x0, x1, y0, y1] = [t.x + r.x0, t.x + r.x1, t.y + r.y0, t.y + r.y1];
      beneath(land, () => {
        if (e > 0) prism(land, r, top, foot, 'stoneWall', null);
        // (its other end stands against the pillar, which is drawn already)
        else if (axis === 1) face(land, x0, y1, x1, y1, top, foot, 'stoneWall', 'left');
        else face(land, x1, y1, x1, y0, top, foot, 'stoneWall', 'right');
      });
    };
    land.target = target;
    if (t.onward?.[edge]) {
      // half way over the land to the bridge that goes on there
      const on = box(axis, e * 0.5, e * 1.004, sign * across.parapet, sign * across.deck);
      if (stone) skirt(on);
      // (the pillar closes it: it has no post of its own beside that)
      parapet(land, { ...on, bare: true }, () => z, line);
    } else if (stone && !banks[edge]?.walls.has(sign)) {
      // the wing: it falls from the pillar into the bank, along the line where that comes down
      const top: Z = (x, y) => {
          const l = (axis === 1 ? x - t.x : y - t.y) * e;
          return (
            Math.min(z, line(x, y)) + 5.5 - Math.min(1, Math.max(0, (l - 0.5) / WING)) ** 1.4 * 4.8
          );
        },
        wing = box(axis, e * 0.5, e * (0.5 + WING), inner, sign * across.deck);
      land.part = 'abutment';
      skirt(wing);
      prism(land, wing, top, line, 'stoneWall', 'stoneTrim');
      land.flush();
      snowOn(land, wing, top);
    }
    // (over the top of its foot, which is drawn apart)
    p.uncut = nearSide && afloat(p, shaft, surface);
    prism(p, shaft, lift(height), lift(-DECK - 0.8), material, stone ? null : 'woodTop');
    p.uncut = false;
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
 * Whether the camera's corner of `r` stands in open water: then all of it does. The bank is painted
 * rounder than its tiles, and a foot cut to those would end in the air beside that corner.
 */
const afloat = (p: Painter, r: Rect, surface: number) =>
  p.horizon(p.t.x + r.x1, p.t.y + r.y1) <= surface + 0.5;
/**
 * The piers under the end pillars on the camera's side: from the deck down to the bank, or to a
 * damp foot in the water, in front of the arches beside them.
 */
function endFootings(p: Painter, plan: BridgePlan, underside: Z, surface: number) {
  const t = p.t,
    { parapet, deck } = t.narrow ? NARROW : ACROSS;
  return bridgeEnds(t, plan)
    .filter(({ axis }) => {
      const wall = parapetOn(plan, axis, 1);
      return wall && !wall.kerb;
    })
    .map(({ axis, e }) => {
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
          const damp = surface + 3,
            open = afloat(p, r, surface),
            foot = () => (open ? surface : -Infinity);
          p.uncut = open;
          prism(p, r, underside, foot, 'stoneWall', null);
          prism(p, r, () => damp, foot, 'stoneWall', null, false, ['damp', 'dampDark']);
          p.uncut = false;
          p.flush();
        },
      };
    });
}

/**
 * The masonry under the end pillars of a timber bridge on the camera's side: as broad as the pillar,
 * from under it down to the bank or to a damp foot in the water. Cut to the ground as it is painted.
 */
function endPiers(p: Painter, plan: BridgePlan, deck: Z, surface: number) {
  const t = p.t,
    across = t.narrow ? NARROW : ACROSS;
  return bridgeEnds(t, plan)
    .filter(({ axis }) => {
      const wall = parapetOn(plan, axis, 1);
      return wall && !wall.kerb;
    })
    .map(({ axis, e }) => {
      const [inner, outer] = [across.parapet - 0.02, across.deck + 0.075],
        r = box(axis, e * 0.35, e * 0.5, inner, outer),
        top: Z = (x, y) => deck(x, y) - DECK - 0.8,
        ring: Ring = {
          x: t.x + (r.x0 + r.x1) / 2,
          y: t.y + r.y1,
          half: (r.x1 - r.x0) / 2,
          depth: r.y1 - r.y0,
        },
        lid = box(axis, e * 0.34, e * 0.505, inner, outer + 0.012);
      return {
        ring,
        draw: () => {
          // (none where the bank reaches up to the pillar)
          if (p.horizon(ring.x, ring.y) > top(ring.x, ring.y) - 1) return;
          const damp = () => surface + 3,
            open = afloat(p, r, surface),
            foot = () => (open ? surface : -Infinity);
          p.uncut = open;
          prism(p, r, top, foot, 'stoneWall', null);
          prism(p, r, damp, foot, 'stoneWall', null, false, ['damp', 'dampDark']);
          p.flush();
          prism(p, lid, top, (x, y) => top(x, y) - 2.2, 'stoneTrim', 'stoneTrim');
          p.uncut = false;
          p.flush();
        },
      };
    });
}

/** Whether a point of this tile at the water's surface is open water to the camera. */
const wet = (p: Painter, x: number, y: number, surface: number) => p.horizon(x, y) <= surface + 0.5;

/** How dark the shade under a bridge is, and how far past its edges it fades out, tiles. */
const SHADE = 0.34,
  PENUMBRA = 0.2;
/**
 * The shadow the bridge lays on open water: dark under its deck, fading out past every edge no
 * tile of it goes on over, its ends at the banks among them. In a container of its own, as the tile
 * behind it may show its piers there.
 */
function waterShadow(p: Painter, plan: BridgePlan, surface: number) {
  const { deck, cut, free } = plan,
    { x: tx, y: ty } = p.t,
    g = new Graphics(),
    n = 8;
  let drawn = false;
  /**
   * Whether water is painted where this point of its surface shows. The painting is flat, so that is
   * a little in front of it; a bank no higher than that hides nothing of it.
   */
  const lip = -WATERLINE / TILE_H,
    known = new Map<string, boolean>(),
    isWet = (q: P) => {
      const key = `${q.x},${q.y}`;
      let is = known.get(key);
      if (is === undefined)
        known.set(
          key,
          (is =
            p.ground(q.x + lip, q.y + lip) <= surface + 0.5 &&
            p.horizon(q.x, q.y) <= surface - WATERLINE + 0.5),
        );
      return is;
    },
    open = (c: Vec2) => isWet({ x: tx + c.x, y: ty + c.y }),
    /** A patch of it, in offsets from the tile's middle: what of it lies on the water. */
    patch = (shape: Vec2[], alpha: number, sure = false) => {
      if (shape.length < 3) return;
      const q = shape.map((c) => ({ x: tx + c.x, y: ty + c.y })),
        on = q.map((c) => sure || isWet(c));
      if (!on.includes(true)) return;
      // the shore runs through it
      const part = q.flatMap((c, i) => {
        const j = (i + 1) % q.length;
        if (on[i] === on[j]) return on[i] ? [c] : [];
        let [a, b] = on[i] ? [c, q[j]] : [q[j], c];
        for (let k = 0; k < 6; k++) {
          const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
          if (isWet(m)) a = m;
          else b = m;
        }
        return on[i] ? [c, a] : [a];
      });
      g.poly(part.map((c) => screen(c.x, c.y, surface))).fill({ color: 0x0a2733, alpha });
      drawn = true;
    };
  const x = (k: number) => lerp(deck.x0, deck.x1, k / n),
    y = (k: number) => lerp(deck.y0, deck.y1, k / n),
    every2nd = [0, 2, 4, 6, 8],
    // far from any shore the whole deck is one patch, and so is each stretch along its rim
    whole = every2nd.every((i) => every2nd.every((j) => open({ x: x(i), y: y(j) }))),
    size = whole ? n : 1,
    rings = whole ? 12 : 6,
    /** How dark the `i`th of the rings past an edge is. */
    fade = (i: number) => SHADE * (1 - (i + 0.5) / rings) ** 1.4;
  for (let i = 0; i < n; i += size)
    for (let j = 0; j < n; j += size) {
      const shape = [
        { x: x(i), y: y(j) },
        { x: x(i + size), y: y(j) },
        { x: x(i + size), y: y(j + size) },
        { x: x(i), y: y(j + size) },
      ];
      patch(cut === undefined ? shape : clipped(shape, plan), SHADE, whole);
    }
  /** Rings along a stretch of the rim from `a` to `b`, out along `u` at the one and `v` at the other. */
  const rim = (a: Vec2, b: Vec2, u: Vec2, v: Vec2, parts: number) => {
      const at = (k: number, i: number) => {
        const o = (i / rings) * PENUMBRA;
        return {
          x: lerp(a.x + u.x * o, b.x + v.x * o, k),
          y: lerp(a.y + u.y * o, b.y + v.y * o, k),
        };
      };
      for (let k = 0; k < parts; k++) {
        const sure = [0, rings / 2, rings].every((i) =>
          [k, k + 1].every((k) => open(at(k / parts, i))),
        );
        for (let i = 0; i < rings; i++)
          patch(
            [
              at(k / parts, i),
              at((k + 1) / parts, i),
              at((k + 1) / parts, i + 1),
              at(k / parts, i + 1),
            ],
            fade(i),
            sure,
          );
      }
    },
    round = (c: Vec2, u: Vec2, v: Vec2) => {
      // a quarter of a disc about a corner that stands free on both sides
      const [w, l] = [{ x: u.x + v.x, y: u.y + v.y }, Math.hypot(u.x + v.x, u.y + v.y) || 1],
        m = { x: w.x / l, y: w.y / l };
      rim(c, c, u, m, 1);
      rim(c, c, m, v, 1);
    },
    corners = [
      { x: deck.x1, y: deck.y0 },
      { x: deck.x1, y: deck.y1 },
      { x: deck.x0, y: deck.y1 },
      { x: deck.x0, y: deck.y0 },
    ],
    out: readonly Vec2[] = [
      { x: 0, y: -1 },
      { x: 1, y: 0 },
      { x: 0, y: 1 },
      { x: -1, y: 0 },
    ],
    gone = (d: number) => cut !== undefined && (d === cut || d === (cut + 1) % 4);
  for (let d = 0; d < 4; d++) {
    if (!free[d] || gone(d)) continue;
    rim(corners[(d + 3) % 4], corners[d], out[d], out[d], 4);
    if (free[(d + 1) % 4] && !gone((d + 1) % 4)) round(corners[d], out[d], out[(d + 1) % 4]);
  }
  if (cut !== undefined) {
    const line = slantLine(cut, plan.bow),
      u = { x: CORNERS[cut].x * Math.SQRT2, y: CORNERS[cut].y * Math.SQRT2 };
    for (let i = 1; i < line.length; i++) rim(line[i - 1], line[i], u, u, line.length > 2 ? 1 : 4);
  }
  if (!drawn) return null;
  const c = new Container();
  c.label = 'water';
  c.addChild(g);
  c.cullable = true;
  return c;
}

/** The dark corner where a stone deck meets each parapet on it. */
function gutters(p: Painter, plan: BridgePlan, deck: Z) {
  const g = new Graphics(),
    { x: tx, y: ty } = p.t;
  for (const r of plan.parapets) {
    if (r.kerb) continue;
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
      // before the two sides of its foot that show, a ring with full corners: what stands behind is dry
      const [cx, cy] = [r.x, r.y - r.depth / 2],
        n = 10,
        line = Array.from({ length: n + 1 }, (_, i) => {
          const a = lerp(Math.PI * 0.8, -Math.PI * 0.3, i / n),
            [u, v] = [Math.cos(a), Math.sin(a)],
            full = (Math.abs(u) ** 3 + Math.abs(v) ** 3) ** (-1 / 3);
          return {
            x: cx + u * full * (r.half + out),
            y: cy + v * full * (r.depth / 2 + out),
          };
        }),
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
    const ending = { lo: run.lo || !meets(-1), hi: run.hi || !meets(1) };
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
        [POSTS[0], -0.5, ending.lo],
        [POSTS[1], 0.5, ending.hi],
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
        // it stops at the last post of the run, or before a bent that stands on other ground
        box(
          axis,
          ending.lo ? POSTS[0] - post : -0.5,
          ending.hi ? POSTS[1] + post : 0.5,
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
/** Snow that lies on a deck, as the ground's own winter snow is lit; its hollows; its drifts. */
const SNOW = { lies: 0xdee3e6, hollow: 0xb9c3cd, swept: 0xf4f7f9 } as const;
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
  /** The sides (-1, 1) with a wall for it to lie against. */
  drifts: readonly number[] = [],
  /** The plan of a platform, whose whole deck it lies over. */
  pad?: BridgePlan,
) {
  if (right - left < 0.02) return;
  // a hair over its edges, or the boards show as a dotted line where two tiles meet; not over a wall's
  const [l0, l1] = [start - 0.01, end + 0.01],
    [w0, w1] = [left, right].map(
      (w, i) => w + (drifts.includes(i * 2 - 1) ? 0 : (i * 2 - 1) * 0.01),
    );
  const g = snowIn(p),
    t = p.t,
    at = (l: number, w: number) => {
      const m = mapPoint(t, l, w, axis);
      return screen(m.x, m.y, z(m.x, m.y));
    },
    n = 4,
    rim = (w: number) => Array.from({ length: n + 1 }, (_, i) => at(lerp(l0, l1, i / n), w));
  if (pad) {
    snowOnPlatform(g, p, pad, z);
    return;
  }
  g.poly([...rim(w0), ...rim(w1).reverse()]).fill(SNOW.lies);
  // each hollow is a few ellipses of the ground plane, one in the other, wholly inside the field
  const seed = t.x * 31 + t.y * 57 + Math.round(w0 * 100);
  for (let i = 0; i < 2; i++) {
    if (speck(seed, i) < 0.35) continue;
    const half = Math.min(0.07 + 0.08 * speck(seed, i + 9), (w1 - w0) / 2),
      long = Math.min(half * (1.7 + speck(seed, i + 3)), (l1 - l0) / 2),
      l = lerp(l0 + long, l1 - long, speck(seed, i + 21)),
      w = lerp(w0 + half, w1 - half, speck(seed, i + 33));
    for (const size of [1, 0.78, 0.55, 0.3])
      g.poly(
        Array.from({ length: 14 }, (_, k) => {
          const b = (k * Math.PI) / 7;
          return at(l + size * long * Math.cos(b), w + size * half * Math.sin(b));
        }),
      ).fill({ color: SNOW.hollow, alpha: 0.16 });
  }
  for (const side of drifts) snowDrift(g, p, axis, side, side < 0 ? w0 : w1, l0, l1, z, 0.085);
}
/** Of a drift from the outside in: how wide, in its own widths, and its colour. */
const DRIFT = [
  [1.53, SNOW.hollow, 0.22],
  [1.24, SNOW.hollow, 0.3],
  [1, SNOW.swept, 1],
] as const;
/** Snow swept up along a wall: a pale ridge `wide` tiles across with a soft shade at its foot. */
function snowDrift(
  g: Graphics,
  p: Painter,
  axis: 0 | 1,
  side: number,
  edge: number,
  l0: number,
  l1: number,
  z: Z,
  wide: number,
  /** Whether the wall ends at `l0` and at `l1`: the drift runs out there. */
  [starts, stops]: readonly [boolean, boolean] = [false, false],
) {
  const t = p.t,
    centre = axis === 1 ? t.x : t.y,
    /** 0 to 1 over a third of a tile from an end. */
    grown = (d: number) => Math.sin((Math.PI / 2) * Math.min(1, Math.max(0, d) / 0.36)) ** 0.8,
    line = (w: number, by: number) =>
      Array.from({ length: 25 }, (_, i) => {
        const l = lerp(l0, l1, i / 24),
          a = centre + l,
          k = (starts ? grown(l - l0) : 1) * (stops ? grown(l1 - l) : 1),
          m = mapPoint(
            t,
            l,
            edge -
              side * k * (w + by * (0.6 * Math.sin(a * 5.3) + 0.4 * Math.sin(a * 13.1 + side))),
            axis,
          );
        return screen(m.x, m.y, z(m.x, m.y));
      });
  for (const [w, color, alpha] of DRIFT)
    g.poly([...line(0, 0), ...line(w * wide, 0.24 * wide).reverse()]).fill({ color, alpha });
}
/**
 * What of the convex `whole` lies round the hole `rim` about `middle`, one piece to each stretch of
 * that: cut out of one shape, a hole leaves a row of pinholes where the triangles of the rest meet.
 */
export function around(whole: P[], middle: P, rim: P[]): P[][] {
  const cross = (a: P, b: P) =>
      (a.x - middle.x) * (b.y - middle.y) - (a.y - middle.y) * (b.x - middle.x),
    turn = Math.sign(cross(rim[0], rim[1])),
    /** Where the ray from the middle through `q` leaves the shape. */
    out = (q: P) => {
      for (const [i, a] of whole.entries()) {
        const b = whole[(i + 1) % whole.length],
          [ca, cb] = [cross(q, a), cross(q, b)];
        if (ca === cb || ca * cb > 0) continue;
        const m = { x: lerp(a.x, b.x, ca / (ca - cb)), y: lerp(a.y, b.y, ca / (ca - cb)) };
        if ((m.x - middle.x) * (q.x - middle.x) + (m.y - middle.y) * (q.y - middle.y) > 0) return m;
      }
      return q;
    };
  return rim.map((a, i) => {
    const b = rim[(i + 1) % rim.length],
      corners = whole
        .filter((q) => turn * cross(a, q) > 0 && turn * cross(q, b) > 0)
        .sort((q, r) => turn * cross(q, r));
    return [a, b, out(b), ...corners, out(a)];
  });
}
/** What of a convex shape lies on that `side` (1: more, -1: less) of where `k` is `edge`. */
function beyond(shape: readonly Vec2[], k: 'x' | 'y', edge: number, side: 1 | -1): Vec2[] {
  return shape.flatMap((q, i) => {
    const from = shape[(i || shape.length) - 1],
      [a, b] = [from, q].map((e) => side * (e[k] - edge)),
      cross = { x: lerp(from.x, q.x, a / (a - b)), y: lerp(from.y, q.y, a / (a - b)) };
    return a < 0 === b < 0 ? (b < 0 ? [] : [q]) : b < 0 ? [cross] : [cross, q];
  });
}
/**
 * Snow over a platform: the wind has blown it thin in places, down to what it lies on, left long
 * hollows in it, and swept it up along the walls.
 */
function snowOnPlatform(g: Graphics, p: Painter, plan: BridgePlan, z: Z) {
  const t = p.t,
    stone = t.material === 'stone',
    under = stone ? ACROSS.deck - ACROSS.parapet : 0,
    seed = t.x * 31 + t.y * 57,
    c = plan.cut === undefined ? null : CORNERS[plan.cut],
    { x0, x1, y0, y1 } = plan.deck,
    hair = 0.01,
    at = (q: Vec2) => screen(t.x + q.x, t.y + q.y, z(t.x + q.x, t.y + q.y)),
    // where the trains keep it even: points along every rail line near this tile
    track = (t.piece ? piecePaths(t.piece) : []).flatMap(({ points }) =>
      points.flatMap((q, i) =>
        [0, 0.2, 0.4, 0.6, 0.8].map((k) => {
          const b = points[i + 1] ?? q;
          return { x: lerp(q.x, b.x, k), y: lerp(q.y, b.y, k) };
        }),
      ),
    ),
    /** How far from a line's middle its sleepers and ballast reach, tiles. */
    clear = 0.3,
    /**
     * A blown shape about (x, y), `long` down the wind and `half` across it; none off the deck or
     * on a line. `part`: only on the half of the deck toward -x or +x.
     */
    blot = (i: number, long: number, half: number, part = 0) => {
      const turn = 0.5 + 0.9 * (speck(seed, i + 41) - 0.5),
        [x, y] = [
          lerp((part > 0 ? 0 : x0) + long, (part < 0 ? 0 : x1) - long, speck(seed, i + 13)),
          lerp(y0 + long, y1 - long, speck(seed, i + 29)),
        ];
      if (c && (x * c.x + y * c.y) * Math.SQRT2 + long > 0) return null;
      if (track.some((q) => Math.hypot(q.x - x, q.y - y) < long + clear)) return null;
      return (size: number) =>
        Array.from({ length: 20 }, (_, k) => {
          const a = (k * Math.PI) / 10,
            wave = 1 + 0.16 * Math.sin(3 * a + seed + i) + 0.09 * Math.sin(5 * a + seed * 2 + i),
            [u, v] = [size * wave * long * Math.cos(a), size * wave * half * Math.sin(a)];
          return at({
            x: x + u * Math.cos(turn) - v * Math.sin(turn),
            y: y + u * Math.sin(turn) + v * Math.cos(turn),
          });
        });
    },
    thin = 0.1 + 0.06 * speck(seed, 9),
    kind = speck(seed, 3),
    large =
      kind < 0.55
        ? null
        : blot(0, thin * (1.9 + speck(seed, 5)), thin) ||
          blot(1, thin * 1.6, thin * 0.8) ||
          blot(2, thin * 1.6, thin * 0.8),
    /** The bare places, each with the part of the deck (from, to along x) it lies in. */
    open = large
      ? [{ from: -1, to: 1, hole: large }]
      : [-1, 1].map((half) => ({
          from: half < 0 ? -1 : 0,
          to: half < 0 ? 0 : 1,
          hole: kind < 0.2 ? null : blot(4 + half, thin * 1.35, thin * 0.6, half),
        }));
  // a hair over its open edges, but not under a wall and out on its other side
  const to = { x0: x0 - hair, x1: x1 + hair, y0: y0 - hair, y1: y1 + hair };
  for (const w of plan.parapets) {
    if (w.kerb) continue;
    const longX = w.x1 - w.x0 >= w.y1 - w.y0;
    // (on under a railing, to the deck's edge)
    if (longX && w.y0 + w.y1 > 0) to.y1 = stone ? w.y0 : w.y1;
    else if (longX) to.y0 = stone ? w.y1 : w.y0;
    else if (w.x0 + w.x1 > 0) to.x1 = stone ? w.x0 : w.x1;
    else to.x0 = stone ? w.x1 : w.x0;
  }
  const square = [
      { x: to.x0, y: to.y0 },
      { x: to.x1, y: to.y0 },
      { x: to.x1, y: to.y1 },
      { x: to.x0, y: to.y1 },
    ],
    whole = c ? clipped(square, plan, under) : square;
  for (const { from, to, hole } of open) {
    // (the two halves a hair over each other)
    const part = beyond(beyond(whole, 'x', from - hair, 1), 'x', to + hair, -1).map(at);
    if (part.length < 3) continue;
    if (!hole) {
      g.poly(part).fill(SNOW.lies);
      continue;
    }
    const [middle] = hole(0),
      fill = (shapes: P[][], alpha: number) => {
        for (const q of shapes) g.poly(q);
        g.fill({ color: SNOW.lies, alpha });
      };
    fill(around(part, middle, hole(1)), 1);
    // thin at its rim
    const rings = 4;
    for (let i = 0; i < rings; i++) {
      const [from, to] = [i, i + 1].map((k) => hole(1 - ((large ? 0.14 : 0.32) * k) / rings));
      fill(
        from.map((q, k) => [q, from[(k + 1) % from.length], to[(k + 1) % to.length], to[k]]),
        0.8 * (1 - i / rings),
      );
    }
  }
  for (let i = 0; i < 4; i++) {
    if (speck(seed, i + 50) < 0.35) continue;
    const half = 0.035 + 0.09 * speck(seed, i + 60),
      shape = blot(i + 70, half * (1.8 + 1.4 * speck(seed, i + 80)), half);
    if (shape)
      for (const size of [1, 0.78, 0.55, 0.3])
        g.poly(shape(size)).fill({ color: SNOW.hollow, alpha: 0.13 });
  }
  // (a timber one's railing lets it blow through)
  if (c && stone) {
    const foot = slantLine(plan.cut!, plan.bow, under),
      out = slantLine(plan.cut!, plan.bow, ACROSS.deck - ACROSS.parapet + 0.07),
      on = (line: Vec2[], k: number) => {
        const f = k * (line.length - 1),
          n = Math.min(line.length - 2, Math.floor(f));
        return {
          x: lerp(line[n].x, line[n + 1].x, f - n),
          y: lerp(line[n].y, line[n + 1].y, f - n),
        };
      },
      steps = Array.from({ length: 17 }, (_, i) => i / 16);
    // it runs out toward the posts at both its ends
    for (const [wide, color, alpha] of DRIFT)
      g.poly(
        [
          ...steps.map((k) => on(foot, k)),
          ...steps
            .map((k) => {
              const [a, b] = [on(foot, k), on(out, k)],
                deep = wide * Math.sin(Math.PI * k) ** 0.8 * (0.9 + 0.2 * Math.sin(k * 9 + seed));
              return { x: lerp(a.x, b.x, deep), y: lerp(a.y, b.y, deep) };
            })
            .reverse(),
        ].map(at),
      ).fill({ color, alpha });
    // the wall's own shade parts them
    const line = steps.map((k) => at(on(foot, k)));
    g.moveTo(line[0].x, line[0].y);
    for (const q of line.slice(1)) g.lineTo(q.x, q.y);
    g.stroke({ width: 1.1, color: 0xa5b5c9, alpha: 0.9 });
  }
  for (const r of plan.parapets) {
    if (r.kerb) continue;
    const longX = r.x1 - r.x0 >= r.y1 - r.y0,
      side = Math.sign(longX ? r.y0 + r.y1 : r.x0 + r.x1),
      [inner, outer] = (longX ? [r.y0, r.y1] : [r.x0, r.x1]).sort((a, b) => side * (a - b)),
      // the edge it lies along, by where it is on the tile
      d = longX ? (side > 0 ? 2 : 0) : side > 0 ? 1 : 3;
    // over the seam, where the snow of the next tile would cut it
    const [l0, l1] = longX ? [r.x0, r.x1] : [r.y0, r.y1];
    snowDrift(
      g,
      p,
      longX ? 1 : 0,
      side,
      stone ? inner : outer,
      l0 - 1.2 * hair,
      l1 + 1.2 * hair,
      z,
      stone ? 0.15 : 0.19,
      t.turns?.[d] ?? undefined,
    );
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
 * edges the camera sees. Its rises lie on the map, so it runs on from tile to tile. A `thin` rail's
 * face is all under it: what a rise left bare of that looked like scratches.
 */
function snowOn(p: Painter, r: Rect, z: Z, thin = false) {
  const g = snowIn(p);
  const { x: tx, y: ty } = p.t,
    longX = r.x1 - r.x0 >= r.y1 - r.y0,
    [from, to] = longX ? [tx + r.x0, tx + r.x1] : [ty + r.y0, ty + r.y1],
    [far, near] = longX ? [ty + r.y0, ty + r.y1] : [tx + r.x0, tx + r.x1],
    n = Math.max(1, Math.round((to - from) * 18)),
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
    hem = ls.map((l) =>
      at(l, near, (thin ? -1.4 : -0.3) - (thin ? 0.6 : 1.5) * swell(l, near * 5 + 2)),
    );
  g.poly([...back, ...[...crest].reverse()]).fill(0xf3f7fb);
  g.poly([...crest, ...[...hem].reverse()]).fill(longX ? 0xdbe5f0 : 0xc3d0e2);
  // the end that shows, on a short piece such as a pillar's cap
  const end = longX ? tx + r.x1 : ty + r.y1;
  if (to - from < 0.3)
    g.poly([at(end, far, 0.4), at(end, near, 0.6), at(end, near, -0.9), at(end, far, -0.8)]).fill(
      longX ? 0xc3d0e2 : 0xdbe5f0,
    );
}
/** What a wide stone deck gathers: lighter and darker patches in its ballast, weeds along its walls. */
function strewn(p: Painter, plan: BridgePlan, deck: Z) {
  const t = p.t,
    g = new Graphics(),
    seed = t.x * 17 + t.y * 43,
    at = (x: number, y: number, up = 0) => screen(t.x + x, t.y + y, deck(t.x + x, t.y + y) + up),
    c = plan.cut === undefined ? null : CORNERS[plan.cut];
  for (let i = 0; i < 5; i++) {
    const half = 0.09 + 0.12 * speck(seed, i),
      long = half * (1 + 0.5 * speck(seed, i + 7)),
      [x, y] = [i + 13, i + 29].map((k) => (0.5 - long) * (2 * speck(seed, k) - 1));
    // clear of a corner that is not there
    if (c && (x * c.x + y * c.y) * Math.SQRT2 + long > 0) continue;
    const turn = speck(seed, i + 41) * Math.PI;
    for (const size of [1, 0.8, 0.6, 0.38])
      g.poly(
        Array.from({ length: 16 }, (_, k) => {
          const a = (k * Math.PI) / 8,
            wave = 1 + 0.14 * Math.sin(3 * a + seed + i),
            [u, v] = [size * wave * long * Math.cos(a), size * wave * half * Math.sin(a)];
          return at(
            x + u * Math.cos(turn) - v * Math.sin(turn),
            y + u * Math.sin(turn) + v * Math.cos(turn),
          );
        }),
      ).fill(i % 2 ? { color: 0xf1ead4, alpha: 0.055 } : { color: 0x3b372c, alpha: 0.05 });
  }
  for (const [n, r] of plan.parapets.entries()) {
    const longX = r.x1 - r.x0 >= r.y1 - r.y0,
      side = longX ? Math.sign(r.y0 + r.y1) : Math.sign(r.x0 + r.x1),
      foot = side * (ACROSS.parapet - 0.03);
    for (let i = 0; i < 4; i++) {
      if (speck(seed + n, i + 60) < 0.45) continue;
      const l = -0.42 + 0.84 * speck(seed + n, i + 70);
      for (let k = 0; k < 5; k++) {
        const [a, b] = [l + 0.012 * (k - 2), foot - side * 0.02 * speck(seed + n, i * 9 + k)],
          q = longX ? at(a, b) : at(b, a),
          tall = 1.6 + 1.8 * speck(seed + n, i * 11 + k);
        g.moveTo(q.x, q.y)
          .lineTo(q.x + (k - 2) * 0.55, q.y - tall)
          .stroke({ width: 0.55, color: k % 2 ? 0x7f8f3f : 0x5f7434 });
      }
    }
  }
  g.label = 'strewn';
  p.target.addChild(g);
}

/** Something put down where no train comes: spare sleepers on stone, a barrel against fire on timber. */
function stores(p: Painter, { x, y }: Vec2, deck: Z) {
  const t = p.t,
    lift =
      (h: number): Z =>
      (x, y) =>
        deck(x, y) + h,
    shade = new Graphics(),
    spot = (rx: number, ry: number, dx = 0, dy = 0) => {
      for (const [size, alpha] of [
        [1, 0.16],
        [0.75, 0.2],
      ])
        shade
          .poly(
            Array.from({ length: 16 }, (_, k) => {
              const a = (k * Math.PI) / 8,
                [mx, my] = [
                  t.x + x + dx + rx * size * Math.cos(a),
                  t.y + y + dy + ry * size * Math.sin(a),
                ];
              return screen(mx, my, deck(mx, my));
            }),
          )
          .fill({ color: 0x2b241d, alpha });
    };
  if (t.material === 'stone') {
    spot(0.24, 0.2, 0.05, 0.02);
    p.target.addChild(shade);
    const [long, wide, high] = [0.19, 0.045, 2.1];
    for (let row = 0; row < 3; row++)
      for (let i = 0; i < (row === 2 ? 2 : 3); i++) {
        const off = (i - 1) * 0.12 + (row === 2 ? 0.05 : 0),
          r =
            row % 2
              ? { x0: x + off - wide, x1: x + off + wide, y0: y - long, y1: y + long }
              : { x0: x - long, x1: x + long, y0: y + off - wide, y1: y + off + wide };
        prism(
          p,
          r,
          lift((row + 1) * high),
          lift(row * high),
          'woodGrain',
          'woodTop',
          true,
          ['left', 'right'],
          'board',
        );
        p.flush();
        if (row === 2) snowOn(p, r, lift((row + 1) * high));
      }
    return;
  }
  spot(0.13, 0.13, 0.04, 0.02);
  p.target.addChild(shade);
  const ring = (radius: number) =>
      Array.from({ length: 13 }, (_, k) => {
        const a = (k * Math.PI) / 6;
        return { x: t.x + x + radius * Math.cos(a), y: t.y + y + radius * Math.sin(a) };
      }),
    lid = (radius: number, h: number) =>
      ring(radius).map((q) => screen(q.x, q.y, deck(q.x, q.y) + h));
  bentWall(p, ring(0.085), ring(0.06), {
    top: lift(9),
    foot: deck,
    ledge: null,
    side: 'woodGrain',
    cap: null,
  });
  const g = new Graphics();
  // hoops, the rim and the water in it
  for (const h of [2, 6.6]) {
    const line = lid(0.088, h).slice(-3).concat(lid(0.088, h).slice(1, 6));
    line.forEach((q, i) => (i ? g.lineTo(q.x, q.y) : g.moveTo(q.x, q.y)));
    g.stroke({ width: 0.8, color: 0x3d3a38 });
  }
  g.poly(lid(0.085, 9)).fill(0x8a6747);
  g.poly(lid(0.066, 8.8)).fill(0x2f5f66);
  p.target.addChild(g);
  snowIn(p).poly(lid(0.08, 9.4)).fill(0xf3f7fb);
}

/** The post where two walls of a bridge meet at a corner, or where one ends in the open. */
function cornerPost(p: Painter, { x, y, near, brink }: Post, deck: Z) {
  const stone = p.t.material === 'stone',
    round = (half: number): Rect => ({ x0: x - half, x1: x + half, y0: y - half, y1: y + half }),
    lift =
      (h: number): Z =>
      (x, y) =>
        deck(x, y) + h,
    // toward the camera it stands out a little past the deck's edge
    foot = near && brink ? lift(0.8 - DECK) : deck;
  if (stone) {
    prism(p, round(0.046), lift(5.8), foot, 'stoneWall', null);
    p.flush();
    const cap = round(0.056);
    prism(p, cap, lift(7.4), lift(5.8), 'stoneTrim', 'stoneTrim');
    p.flush();
    snowOn(p, cap, lift(7.4));
    return;
  }
  const post = round(0.04);
  prism(p, post, lift(9), foot, 'woodGrain', 'woodTop');
  p.flush();
  snowOn(p, post, lift(9));
}

/** How far below the edge `r` keeps the deck beside it lies, `k` from 0 to 1 along it. */
function fallOf(r: Partial<Parapet>, k: number) {
  const [a, b, c] = r.fall!;
  return k < 0.5 ? lerp(a, b, k * 2) : lerp(b, c, k * 2 - 1);
}
/** Over how much of its length its coping rises from the ballast, tiles. */
const RISES = 0.4;
/** Over how many world px more it runs out against the wall that takes its place. */
const DIES = 3.5;
/** From where to where along the tile a wall holds that edge, as the ballast slope cannot. */
function wallOn(r: Partial<Parapet>): [number, number] {
  const n = 32,
    held = Array.from({ length: n + 1 }, (_, i) => fallOf(r, i / n) > BALLAST_FALL);
  return [held.indexOf(true) / n - 0.5, held.lastIndexOf(true) / n - 0.5];
}
/** The ballast that runs down from this deck to a lower one beside it. */
function ballastSlope(p: Painter, r: Parapet, deck: Z) {
  const t = p.t,
    axis: 0 | 1 = r.x1 - r.x0 >= r.y1 - r.y0 ? 1 : 0,
    n = 12,
    [su, sv] = SCALE.ballast,
    fall = (k: number) => fallOf(r, k),
    at = (k: number, down: number) => {
      // against the wall that takes its place it sinks from the edge to the foot of that
      const sunk = Math.min(1, Math.max(0, (fall(k) - BALLAST_FALL) / DIES)),
        part = lerp(sunk, 1, down),
        m = mapPoint(t, k - 0.5, 0.48 + part * Math.min(0.25, 0.05 + fall(k) * 0.03), axis),
        edge = mapPoint(t, k - 0.5, 0.5, axis);
      // (its stones as long down the slope as that is, or they are drawn out)
      return { ...m, z: deck(edge.x, edge.y) + 0.2 - part * fall(k), v: (part * fall(k)) / TILE_H };
    },
    shade = new Graphics(),
    snow = snowIn(p);
  for (let i = 0; i < n; i++) {
    const q = [at(i / n, 0), at((i + 1) / n, 0), at((i + 1) / n, 1), at(i / n, 1)];
    if (fall(i / n) > BALLAST_FALL + DIES && fall((i + 1) / n) > BALLAST_FALL + DIES) continue;
    const on = q.map((c) => screen(c.x, c.y, c.z));
    p.quad(
      'ballast',
      `bed_${lineOf(t)}`,
      on,
      q.map((c) => (axis ? [c.x / su, (c.y + c.v) / sv] : [c.y / su, (c.x + c.v) / sv])),
    );
    // it lies turned away from the light toward +x
    shade.poly(on).fill({ color: 0x2b241d, alpha: axis ? 0.07 : 0.17 });
    snow.poly(on).fill(axis ? 0xdae0e4 : 0xced6dd);
    // the deck's own ends at the wall's inner side
    if (r.kerb === 'wall' && fall(i / n) <= BALLAST_FALL)
      snow
        .poly(
          (
            [
              [i, 0.43],
              [i + 1, 0.43],
              [i + 1, 0.49],
              [i, 0.49],
            ] as const
          ).map(([k, w]) => {
            const m = mapPoint(t, k / n - 0.5, w, axis);
            return screen(m.x, m.y, deck(m.x, m.y) + 0.2);
          }),
        )
        .fill(SNOW.lies);
  }
  p.flush();
  p.target.addChild(shade, snow.parent!);
}

/**
 * The wall that holds this deck over a lower line beside it: plain masonry from the kerb down, with
 * no arch in it. It comes out of the ballast slope where the two lines have parted far enough.
 */
function retaining(p: Painter, r: Parapet, deck: Z) {
  const axis: 0 | 1 = r.x1 - r.x0 >= r.y1 - r.y0 ? 1 : 0;
  prism(
    p,
    box(axis, ...wallOn(r), 0.44, 0.5),
    (x, y) => deck(x, y) - 0.6,
    () => -Infinity,
    'stoneWall',
    null,
  );
  p.flush();
}

/**
 * Stone: a low coursed wall with a flagged coping. Timber: a post at the wall's start and two
 * rails. An upgraded bridge has more on them (`strengthened`).
 */
function parapet(
  p: Painter,
  r: Rect & Partial<Parapet>,
  deck: Z,
  foot: Z = deck,
  /** Where along the tile the pillars of a stronger stone bridge stand. */
  pillars: readonly number[] = [0],
) {
  const t = p.t,
    lift =
      (h: number): Z =>
      (x, y) =>
        deck(x, y) + h,
    longX = r.x1 - r.x0 >= r.y1 - r.y0,
    sub = (a: number, b: number): Rect => (longX ? { ...r, x0: a, x1: b } : { ...r, y0: a, y1: b }),
    [s0, s1] = longX ? [r.x0, r.x1] : [r.y0, r.y1];
  if (r.kerb) {
    // beside a lower deck a course of stones, or a beam, keeps its edge
    if (r.kerb === 'slope') return;
    const stone = t.material === 'stone';
    if (r.kerb === 'wall') {
      // The coping of the wall below it, down over the top of that. Where the wall starts within the
      // tile it comes up out of the ballast, from nothing to its full breadth.
      const [from, to] = wallOn(r),
        axis = longX ? 1 : 0,
        [inner, outer] = longX ? [r.y0, r.y1 + 0.012] : [r.x0, r.x1 + 0.012],
        grown = (l: number) => {
          const k = Math.min(
            1,
            (from > -0.5 ? l - from : 1) / RISES,
            (to < 0.5 ? to - l : 1) / RISES,
          );
          return Math.max(0, k * (2 - k));
        },
        along: Z = (x, y) => (longX ? x - t.x : y - t.y),
        up: Z = (x, y) => deck(x, y) + KERB * grown(along(x, y)) - 0.1,
        ls = Array.from({ length: 9 }, (_, i) => lerp(from, to, i / 8)),
        [out, inn] = [
          ls.map((l) => mapPoint(t, l, outer, axis)),
          ls.map((l) => mapPoint(t, l, lerp(outer, inner, grown(l)), axis)),
        ];
      bentWall(p, out, inn, {
        top: up,
        foot: (x, y) => up(x, y) - COPING * grown(along(x, y)),
        ledge: null,
        side: 'stoneTrim',
        cap: 'stoneTrim',
        from: from + (longX ? t.x : t.y),
        ends: false,
      });
      /** Where the side to the wall of the stone it begins (`side` 1) or ends with stands. */
      const stoneAt = (l: number, side: number) => side * Math.min(0.488, side * l + 0.07),
        // (what the stone would hide of it is left out: snow is drawn last)
        white = (across: (l: number) => number) =>
          ls.map((l) => {
            const w = across(l),
              low = from > -0.5 ? stoneAt(from, 1) + Math.max(0, w - 0.425) + 0.01 : from,
              high = to < 0.5 ? stoneAt(to, -1) - Math.max(0, 0.512 - w) - 0.01 : to;
            return mapPoint(t, Math.max(low, Math.min(high, l)), w, axis);
          });
      snowIn(p)
        .poly(
          [...white(() => outer), ...white((l) => lerp(outer, inner, grown(l))).reverse()].map(
            (q) => screen(q.x, q.y, up(q.x, q.y) + 0.4),
          ),
        )
        .fill(0xf3f7fb);
      // it begins with an upright stone, sunk in the ballast beside it
      for (const [l, side] of [
        [from, 1],
        [to, -1],
      ]) {
        if (Math.abs(l) >= 0.5) continue;
        // (on its own tile: the wall on the next one would lie over it)
        const face = stoneAt(l, side),
          stone = box(axis, face - side * 0.12, face, 0.425, 0.512),
          cap = box(axis, face - side * 0.132, face + side * 0.012, 0.413, 0.524),
          ground: Z = (x, y) => deck(x, y) - fallOf(r, along(x, y) + 0.5) - 0.2,
          shade = new Graphics();
        // its shadow on the ballast, away from the light
        for (const [out, alpha] of [
          [0.075, 0.12],
          [0.045, 0.16],
          [0.018, 0.22],
        ]) {
          const { x0, x1, y0, y1 } = stone,
            at = (x: number, y: number) => screen(t.x + x, t.y + y, ground(t.x + x, t.y + y));
          shade
            .poly([
              at(x0, y1),
              at(x0, y1 + out * 0.6),
              at(x1 + out, y1 + out * 0.6),
              at(x1 + out, y0),
              at(x1, y0),
              at(x1, y1),
            ])
            .fill({ color: 0x2b2a26, alpha });
        }
        p.target.addChild(shade);
        prism(p, stone, lift(1.7), ground, 'stoneWall', null);
        p.flush();
        prism(p, cap, lift(3), lift(1.7), 'stoneTrim', 'stoneTrim');
        p.flush();
        snowOn(p, cap, lift(3));
      }
      return;
    }
    prism(
      p,
      r,
      lift(0.3),
      foot,
      stone ? 'stoneTrim' : 'woodGrain',
      stone ? 'stoneTrim' : 'woodTop',
    );
    p.flush();
    snowOn(p, r, lift(0.3));
    return;
  }
  if (t.material === 'stone') {
    prism(p, r, lift(3.5), foot, 'stoneWall', null);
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
    snowOn(p, inset, lift(7), true);
    for (const post of [
      ...(r.bare ? [] : [sub(s0, Math.min(s1, s0 + 0.07))]),
      ...(r.stop ? [sub(s1 - 0.07, s1)] : []),
    ]) {
      prism(p, post, lift(8), deck, 'woodGrain', 'woodTop');
      p.flush();
      snowOn(p, post, lift(8));
    }
  }
  if (t.level > 1 && s1 - s0 > 0.6) strengthened(p, r, deck, pillars);
}
/**
 * Where the pillars of an upgraded stone bridge stand along a tile of it: one over each pier between
 * two arches, which goes on up in it, and none between. One near a seam belongs to the tile past it.
 */
function pillarsOn(plan: BridgePlan, r: Rect) {
  const axis = r.x1 - r.x0 >= r.y1 - r.y0 ? 1 : 0,
    run = plan.arches.length ? plan.run : plan.skirts.find((k) => k.axis === axis)?.run;
  if (!run) return undefined;
  const { count, pitch } = archRow(run.length);
  return Array.from({ length: count - 1 }, (_, i) => (i + 1) * pitch - run.at - 0.5).filter(
    (l) => l > -0.5 - PILLAR && l <= 0.5 - PILLAR,
  );
}
/** Half its breadth along the wall, as that of the pilaster under it. */
const PILLAR = CUTWATER.pilaster.half;

/** What an upgrade adds to the parapet along one tile, so that the stronger bridge shows. */
function strengthened(p: Painter, r: Rect & Partial<Parapet>, deck: Z, pillars: readonly number[]) {
  const t = p.t,
    lift =
      (h: number): Z =>
      (x, y) =>
        deck(x, y) + h,
    longX = r.x1 - r.x0 >= r.y1 - r.y0,
    [s0, s1] = longX ? [r.x0, r.x1] : [r.y0, r.y1],
    mid = (s0 + s1) / 2,
    /** A piece of the wall, `out` thicker than it on both sides. */
    piece = (a: number, b: number, out: number): Rect =>
      longX
        ? { x0: a, x1: b, y0: r.y0 - out, y1: r.y1 + out }
        : { x0: r.x0 - out, x1: r.x1 + out, y0: a, y1: b };
  if (t.material === 'stone') {
    // the strongest bridge has a stone ball on each
    for (const at of pillars) {
      const cap = piece(at - PILLAR - 0.012, at + PILLAR + 0.012, 0.034),
        // toward the camera it goes on down into the pilaster of the pier
        foot = r.near && pillars.length ? lift(-DECK) : deck;
      prism(p, piece(at - PILLAR, at + PILLAR, 0.024), lift(6), foot, 'stoneWall', null);
      p.flush();
      prism(p, cap, lift(7.8), lift(6), 'stoneTrim', 'stoneTrim');
      p.flush();
      snowOn(p, cap, lift(7.8));
      if (t.level < 3) continue;
      const g = new Graphics(),
        c = longX ? { x: at, y: (r.y0 + r.y1) / 2 } : { x: (r.x0 + r.x1) / 2, y: at },
        q = screen(t.x + c.x, t.y + c.y, deck(t.x + c.x, t.y + c.y) + 9.9);
      for (const [dx, dy, size, color] of [
        [0, 0, 2.3, 0x7d6a52],
        [-0.3, -0.3, 1.9, 0xb39c7c],
        [-0.7, -0.8, 1.1, 0xdcc7a2],
      ] as const)
        g.circle(q.x + dx, q.y + dy, size).fill(color);
      g.label = 'ball';
      p.target.addChild(g);
      snowIn(p)
        .poly(
          Array.from({ length: 9 }, (_, k) => {
            const a = Math.PI + (k * Math.PI) / 8;
            return { x: q.x + 2.3 * Math.cos(a), y: q.y + 0.2 + 2.5 * Math.sin(a) };
          }),
        )
        .fill(0xf3f7fb);
    }
    return;
  }
  // timber: pickets from rail to rail, and a post more in the middle (of two crossed braces the
  // camera would see one level and one on end)
  for (const [a, b] of [
    [s0 + 0.07, mid - 0.03],
    [mid + 0.03, s1],
  ])
    for (let k = 1; k <= 4; k++) {
      const l = lerp(a, b, k / 5);
      prism(p, piece(l - 0.011, l + 0.011, -0.018), lift(5.8), lift(0.2), 'woodGrain', null);
    }
  p.flush();
  const post = piece(mid - 0.03, mid + 0.03, 0);
  prism(p, post, lift(8), deck, 'woodGrain', 'woodTop');
  p.flush();
  snowOn(p, post, lift(8));
  if (t.level < 3) return;
  // iron: straps round the posts, a rod along the top rail
  const iron = new Graphics();
  for (const [a, b] of [
    [s0, s0 + 0.07],
    [mid - 0.03, mid + 0.03],
  ])
    for (const z of [2, 6.4]) {
      const y = longX ? r.y1 : r.x1,
        on = (l: number, w: number, up: number) => {
          const [x, v] = longX ? [t.x + l, t.y + w] : [t.x + w, t.y + l];
          return screen(x, v, deck(x, v) + up);
        };
      iron
        .poly([on(a, y, z), on(b, y, z), on(b, y, z + 1.1), on(a, y, z + 1.1)])
        .fill(longX ? 0x54565a : 0x3d3f43);
      const back = longX ? r.y0 : r.x0;
      iron
        .poly([on(b, y, z), on(b, back, z), on(b, back, z + 1.1), on(b, y, z + 1.1)])
        .fill(longX ? 0x3d3f43 : 0x54565a);
    }
  iron.label = 'iron';
  p.target.addChild(iron);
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
  g.label = 'fade';
  return g;
}

/** Destroys a tile's parts with their meshes' own geometry (the surfaces are shared and stay). */
export function destroyBridgeParts(c: Container) {
  for (const m of c.children) if (m instanceof MeshSimple) m.geometry.destroy();
  c.destroy({ children: true });
}

/** Repeat addressing and smooth minification for the surfaces. */
export function prepareSurface(source: TextureSource, once = false) {
  source.addressMode = 'repeat';
  // one that ends at its top and its foot
  if (once) source.style.addressModeV = 'clamp-to-edge';
  source.scaleMode = 'linear';
  source.autoGenerateMipmaps = true;
  source.updateMipmaps();
}
