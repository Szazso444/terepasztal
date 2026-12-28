import { Container, Graphics, MeshSimple, type Texture, type TextureSource } from 'pixi.js';
import { RAIL_OFFSET } from '../art/trackIllustrated';
import { TILE_H, tileToWorld } from '../engine/iso';
import {
  ACROSS,
  ARCH_OPEN,
  deckAtOffset,
  NARROW,
  spanPoint,
  STOREY,
  trestleStoreys,
  type BridgePlan,
  type BridgeSite,
  type Rect,
} from './bridgeLayout';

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
}
/** The file of each surface, `public/assets/bridge-surface-<name>` (tools/bridge-surfaces.mjs). */
export const BRIDGE_SURFACE_FILES: Readonly<Record<keyof BridgeSurfaces, string>> = {
  stoneTop: 'stone-top',
  stoneWall: 'stone-wall',
  woodTop: 'wood-top',
  woodGrain: 'wood-grain',
  stoneTrim: 'stone-trim',
};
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
}

/** World px the waterline sits under a deck at level 0; supports in water reach down to it. */
export const WATERLINE = -26;
/** Deck slab thickness, world px. */
export const DECK = 5;
/** World px one repeat of each surface covers (u, v); the top surfaces repeat once per tile. */
const SCALE = {
  stoneTop: [1, 1],
  woodTop: [1, 1],
  stoneWall: [24, 18],
  woodGrain: [4, 24],
  stoneTrim: [20, 4],
} as const;
/** World px along a tile edge. */
const EDGE = Math.hypot(32, 16);
const LIGHT = {
  top: 0xffffff,
  left: 0xe6e2da,
  right: 0xaaa49a,
  // a darker plank among the boards
  board: 0xcfc6b8,
  // inside an arch and behind the near supports
  shade: 0x8e887f,
  // the damp foot of a pier, its lit and its shaded face
  damp: 0xb4b49a,
  dampDark: 0x87866f,
} as const;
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
 * ground: its parts stand within 0.6 tile of the centre, and the sight looks SIGHT ahead of them.
 */
export const GROUND_BOX = [-0.6, 0.6 + SIGHT] as const;
/**
 * Tile offsets from a bridge tile, along both axes, of the tiles whose terrain and paving make the
 * water painted in its GROUND_BOX: the shore line at a point is blurred from the tiles within two of
 * those beside it, and a river's tile among them is a mouth by the tile next to it
 * (water/shore.ts). A test holds this to what the painter reads.
 */
export const WATER_TILES = [-4, 6] as const;
/** World px of wall an arch leaves under the deck, and how high it rises from its spring. */
const ARCH_HEAD = 4;
const ARCH_RISE = 1.15 * ARCH_OPEN * Math.hypot(32, 16);
/** World px across the ring of voussoirs round an arch. */
const RING = 3;
/** Half the width along the span of a cutwater's foot, its shaft and its cap, tiles. */
const CUTWATER = { foot: 0.1, shaft: 0.075, cap: 0.055 } as const;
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
  /** The part being drawn; meshes are labelled `<part>:<surface>:<light>`. */
  part: 'support' | 'deck' | 'parapet' | 'abutment' | 'planking' = 'support';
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
    swap = cap === 'woodTop' && t.axis === 0,
    uv = (x: number, y: number) => (swap ? [y, x] : [x, y]) as [number, number];
  for (let i = 0; i < nx; i++)
    for (let j = 0; j < ny; j++) {
      const xa = x0 + ((x1 - x0) * i) / nx,
        xb = x0 + ((x1 - x0) * (i + 1)) / nx,
        ya = y0 + ((y1 - y0) * j) / ny,
        yb = y0 + ((y1 - y0) * (j + 1)) / ny;
      p.quad(
        cap,
        'top',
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

/**
 * Everything of one bridge tile below the trains (`under`: supports, deck, far parapets) and in
 * front of them (`near`: the parapets on its +x and +y edges).
 */
export function bridgeTileMeshes(tile: BridgeTile, plan: BridgePlan, surfaces: BridgeSurfaces) {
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
      depth: t.x + t.y + (r.x0 + r.x1 + r.y0 + r.y1) / 2,
      draw: () => void prism(p, r, underside, floor, side, null, false, ['shade', 'shade']),
    });
  // The span's near side is the outer one where it has a parapet there: its arches and posts
  // show their faces, their ring and cutwaters; what stands behind is in the shade.
  const axis = t.axis,
    open = plan.parapets.some((r) => r.near) && axis !== null,
    nearest = Math.max(...plan.arches, ...plan.trestles),
    outer = (w: number) => open && w === nearest && w < 0.5;
  for (const w of plan.arches) {
    supports.push({
      depth: t.x + t.y + w,
      draw: () => archWall(p, w, underside, outer(w) ? feet : null, outer(w)),
    });
    // the same wall a little way in: the depth of the vault, seen through the arch
    if (outer(w))
      supports.push({
        depth: t.x + t.y + w - 0.16,
        draw: () => archWall(p, w - 0.16, underside, null, false),
      });
  }
  for (const w of plan.trestles)
    supports.push({
      depth: t.x + t.y + w,
      draw: () => trestle(p, w, underside, feet, outer(w), plan.ends),
    });
  if (plan.trestles.length > 1) {
    const [a, b] = [Math.min(...plan.trestles), Math.max(...plan.trestles)];
    supports.push({ depth: t.x + t.y + (a + b) / 2, draw: () => crossBraces(p, a, b, underside) });
  }
  supports.sort((a, b) => a.depth - b.depth);
  p.target = under;
  const surface = t.waterline ?? WATERLINE,
    line = axis === null || !open || !(nearest > -Infinity && nearest < 0.5) ? null : nearest;
  // the bridge's soft shadow on the water, under everything that stands in it
  if (line !== null) {
    const shadow = waterShadow(p, line, surface);
    if (shadow) under.addChild(shadow);
  }
  for (const s of supports) {
    s.draw();
    p.flush();
  }
  // a foot over painted water fades into it whether or not the tile itself is water: a tile at a
  // bridge's end is land, and the river painted over its edge still stands round the post there
  if (feet.length) under.addChild(waterFade(feet, surface));
  // Cutwaters stand in front of the near arches, one where this tile's arch meets the one before.
  const rings: Ring[] = feet.map((f) => ({ x: f.x, y: f.y, half: f.half, out: 0.02 }));
  if (plan.arches.length && line !== null) {
    if (!plan.ends.lo) cutwater(p, line, underside, rings);
    p.flush();
  }
  const ripples = waterRings(p, rings, surface);
  if (ripples) under.addChild(ripples);
  // The deck slab, its string course, then the far parapets on it.
  p.part = 'deck';
  prism(p, plan.deck, deck, underside, side, top, !stone);
  p.flush();
  if (line !== null) stringCourse(p, plan.deck, underside);
  p.part = 'parapet';
  for (const r of plan.parapets.filter((r) => !r.near)) parapet(p, r, deck);
  if (axis !== null) endPillars(p, plan, deck, false, surface);
  p.target = near;
  for (const r of plan.parapets.filter((r) => r.near)) parapet(p, r, deck);
  if (axis !== null) endPillars(p, plan, deck, true, surface);
  // on timber the line lies on the planks: over the track's ballast, under the trains
  const planking = !stone && axis !== null && t.carries !== 'road' ? plankedTrack(p, deck) : null;
  under.cullable = near.cullable = true;
  return { under, near, planking };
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
/** The map point at along `l`, across `w` of the tile's span. */
function mapPoint(t: BridgeTile, l: number, w: number) {
  const o = spanPoint(t.axis!, l, w);
  return { x: t.x + o.x, y: t.y + o.y };
}

/**
 * A wall in the vertical plane `w` across a span, from the ground (the waterline) up to the
 * deck's underside, with one round arch per tile, sprung so that its crown stands ARCH_HEAD under
 * the deck. Only its lit face is drawn. The outer wall on the camera's side (`outer`) has a ring
 * of voussoirs round its arch and reports its legs' `feet`, which fade into the water; a wall
 * behind it stands in the shade.
 */
function archWall(p: Painter, w: number, underside: Z, feet: Foot[] | null, outer: boolean) {
  const t = p.t,
    axis = t.axis!,
    [su, sv] = SCALE.stoneWall,
    open = ARCH_OPEN,
    curve = (l: number, half: number, rise: number, spring: number) =>
      spring + rise * Math.sqrt(Math.max(0, 1 - (l / half) ** 2)),
    heights = (k: number) => {
      const l = k - 0.5,
        { x, y } = mapPoint(t, l, w),
        z1 = underside(x, y),
        z0 = p.ground(x, y),
        spring = z1 - ARCH_HEAD - ARCH_RISE,
        arch = Math.abs(l) < open ? Math.max(z0, curve(l, open, ARCH_RISE, spring)) : z0;
      return { l, x, y, z0, z1, spring, arch };
    },
    // s along the wall in map coordinates, so neighbours continue the courses.
    along = (x: number, y: number) => (axis === 1 ? x : y) * EDGE,
    at = (k: number): Upright => {
      const h = heights(k);
      return upright(p, h.x, h.y, along(h.x, h.y), h.z1, h.arch);
    },
    uv = (s: number, z: number) => [s / su, -z / sv] as [number, number];
  // Split every STEP, so the arch is round. Each pier's leg is a wall of its own, so it knows
  // where it was cut and its foot can fade into the water.
  const light: Light = outer ? (axis === 1 ? 'left' : 'right') : 'shade',
    leg = (0.5 - open) as number,
    part = (from: number, to: number) =>
      wall(p, 'stoneWall', light, to - from, STEP, (k) => at(from + (to - from) * k), uv);
  for (const [from, to] of [
    [0, leg],
    [leg, 1 - leg],
    [1 - leg, 1],
  ] as const) {
    const cut = part(from, to);
    if (!feet || from === leg) continue;
    const a = spanPoint(axis, from - 0.5, w),
      b = spanPoint(axis, to - 0.5, w),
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
  if (!outer) return;
  p.flush();
  // The voussoirs: from the arch out to a wider curve, their joints turning round with it.
  const half = open + RING / EDGE,
    centre = axis === 1 ? t.x : t.y,
    ring = (l: number) => {
      const h = heights(l + 0.5),
        low = Math.abs(l) < open ? curve(l, open, ARCH_RISE, h.spring) : h.spring,
        high = Math.min(h.z1 - 0.5, curve(l, half, ARCH_RISE + RING, h.spring));
      return { ...h, low: Math.max(h.z0, low), high };
    };
  wall(
    p,
    'stoneTrim',
    light,
    2 * half,
    STEP,
    (k) => {
      const h = ring((2 * k - 1) * half);
      // asked of the ground in front whatever its bound, so it splits the same with or without one
      return upright(p, h.x, h.y, along(h.x, h.y), Math.max(h.high, h.low), h.low, true);
    },
    (s, z) => {
      const l = Math.max(-half, Math.min(half, s / EDGE - centre)),
        h = ring(l);
      return [
        (Math.acos(-l / half) / Math.PI) * 2,
        h.high - z > (h.high - h.low) / 2 ? 0.95 : 0.05,
      ];
    },
  );
}

/** A round foot in the water: the middle of its front, its half side and how far out its ring runs. */
type Ring = { x: number; y: number; half: number; out: number };

/**
 * The cutwater where this tile's arch meets the one before it: a wide damp foot standing in the
 * water (or on the ground), a shaft, and a cap under the string course.
 */
function cutwater(p: Painter, w: number, underside: Z, rings: Ring[]) {
  const t = p.t,
    axis = t.axis!,
    l = -0.5,
    c = mapPoint(t, l, w),
    base = p.ground(c.x, c.y),
    top = underside(c.x, c.y);
  if (top - base < 10) return;
  const level =
      (z: number): Z =>
      () =>
        z,
    floor = level(-Infinity),
    step = (half: number, out: number) => box(axis, l - half, l + half, w - 0.02, w + out),
    foot = step(CUTWATER.foot, 0.1);
  // Its flat top is not cut to a bank in front, so it stands only where no bank reaches its foot.
  for (const x of [foot.x0, foot.x1])
    for (const y of [foot.y0, foot.y1]) if (p.horizon(t.x + x, t.y + y) > base + 0.5) return;
  prism(p, step(CUTWATER.shaft, 0.065), level(top - 5), floor, 'stoneWall', null);
  p.flush();
  prism(p, foot, level(base + 4.5), floor, 'stoneWall', 'stoneTrim', false, ['damp', 'dampDark']);
  p.flush();
  prism(p, step(CUTWATER.cap, 0.045), level(top - 2.5), level(top - 5), 'stoneTrim', 'stoneTrim');
  p.flush();
  rings.push({
    x: t.x + (foot.x0 + foot.x1) / 2,
    y: t.y + foot.y1,
    half: (foot.x1 - foot.x0) / 2,
    out: 0.03,
  });
}

/**
 * A timber deck's running surface: boards across it from parapet to parapet, and the two rails on
 * them. It is drawn over the track piece, so no ground ballast shows on the bridge.
 */
function plankedTrack(p: Painter, deck: Z) {
  const t = p.t,
    axis = t.axis!,
    c = new Container(),
    across = t.narrow ? NARROW : ACROSS,
    half = across.parapet - 0.005,
    [su, sv] = SCALE.woodGrain,
    rail = t.narrow ? RAIL_OFFSET.narrow : RAIL_OFFSET.branch,
    at = (l: number, w: number, lift = 0) => {
      const m = mapPoint(t, l, w);
      return screen(m.x, m.y, deck(m.x, m.y) + lift);
    },
    quad = (l0: number, l1: number, w0: number, w1: number) => [
      at(l0, w0),
      at(l1, w0),
      at(l1, w1),
      at(l0, w1),
    ];
  p.target = c;
  p.part = 'planking';
  const boards = 7,
    pitch = 1 / boards;
  for (let i = 0; i < boards; i++) {
    const l = -0.5 + i * pitch,
      map = mapPoint(t, l, 0),
      // one tone of three for each board, by where it lies on the map
      tone = Math.round((axis === 1 ? map.x : map.y) * boards) % 3,
      u = ((tone * 7) % su) / su;
    p.quad(
      'woodGrain',
      (['top', 'left', 'board'] as const)[tone],
      quad(l, l + pitch, -half, half),
      [
        [u, 0],
        [u + 0.6, 0],
        [u + 0.6, (2 * half * EDGE) / sv],
        [u, (2 * half * EDGE) / sv],
      ],
    );
  }
  p.flush();
  const g = new Graphics();
  for (let i = 0; i < boards; i++) {
    const l = -0.5 + i * pitch;
    g.poly(quad(l, l + 0.014, -half, half)).fill({ color: 0x4a2f1c, alpha: 0.7 });
  }
  for (const side of [-rail, rail])
    for (let i = 0; i < 4; i++) {
      // in quarters, to follow the deck's grade
      const l = -0.5 + i * 0.25;
      g.poly(quad(l, l + 0.25, side - 0.025, side + 0.03)).fill({ color: 0x3b3a37 });
      g.poly([
        at(l, side - 0.012, 1),
        at(l + 0.25, side - 0.012, 1),
        at(l + 0.25, side + 0.012, 1),
        at(l, side + 0.012, 1),
      ]).fill({ color: 0xb9bab4 });
    }
  c.addChild(g);
  c.cullable = true;
  return c;
}

/** A moulded band along the deck's near edge, a little proud of it. */
function stringCourse(p: Painter, deck: Rect, underside: Z) {
  const t = p.t,
    stone = t.material === 'stone',
    out = 0.018,
    low: Z = (x, y) => underside(x, y) - 0.6,
    high: Z = (x, y) => underside(x, y) + 1.4,
    surface: Surface = stone ? 'stoneTrim' : 'woodGrain',
    light: Light = stone ? 'left' : 'shade';
  if (t.axis === 1) {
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

/**
 * Where the bridge meets a bank, on one side: a square pillar from the ground up past the
 * parapet, with a cap, and in stone a short wing wall running down into the bank beside the
 * track. Grass grows at its foot.
 */
function endPillars(p: Painter, plan: BridgePlan, deck: Z, nearSide: boolean, surface: number) {
  const t = p.t,
    axis = t.axis!,
    stone = t.material === 'stone',
    across = t.narrow ? NARROW : ACROSS,
    sign = nearSide ? 1 : -1;
  if (!plan.parapets.some((r) => r.near === nearSide)) return;
  const lift =
    (h: number): Z =>
    (x, y) =>
      deck(x, y) + h;
  for (const e of [-1, 1]) {
    if (!(e < 0 ? plan.ends.lo : plan.ends.hi)) continue;
    const inner = sign * (across.parapet - 0.012),
      outer = sign * (across.deck + (nearSide ? 0.06 : 0.012)),
      shaft = box(axis, e * 0.37, e * 0.5, inner, outer),
      // it stands on the bank; over water it stops at the deck's underside, or it would hang
      // beside the arches as a lone stick
      foot = mapPoint(t, e * 0.43, outer),
      bottom: Z =
        nearSide && p.ground(foot.x, foot.y) > surface + 2 ? () => -Infinity : lift(-DECK),
      material: Surface = stone ? 'stoneWall' : 'woodGrain',
      height = stone ? 6 : 9;
    if (stone) {
      // the wing: it falls from the pillar into the bank
      const top: Z = (x, y) => {
        const l = (axis === 1 ? x - t.x : y - t.y) * e,
          end = mapPoint(t, e * 0.5, 0);
        return deck(end.x, end.y) + 5.5 - Math.min(1, Math.max(0, (l - 0.5) / 0.09)) * 4;
      };
      const wing = box(axis, e * 0.5, e * 0.59, inner, sign * across.deck),
        end = mapPoint(t, e * 0.5, 0),
        level = deck(end.x, end.y);
      p.part = 'abutment';
      prism(p, wing, top, () => level, 'stoneWall', 'stoneTrim');
      p.flush();
      p.part = 'parapet';
    }
    prism(p, shaft, lift(height), bottom, material, stone ? null : 'woodTop');
    p.flush();
    if (stone) {
      // a little wider than the shaft, but never past the tile's end
      const cap = box(axis, e * 0.358, e * 0.5, inner - sign * 0.012, outer + sign * 0.012);
      prism(p, cap, lift(height + 2), lift(height), 'stoneTrim', 'stoneTrim');
      p.flush();
    }
    const at = mapPoint(t, e * 0.56, sign * (across.deck + 0.05)),
      z = p.ground(at.x, at.y);
    if (z > surface + 2 && z > deck(at.x, at.y) - 6 && nearSide) {
      const tuft = tufts(screen(at.x, at.y, z), t.x * 7 + t.y * 13 + e);
      p.target.addChild(tuft);
    }
  }
}

/** A few blades of grass at `at`, in its own container. */
function tufts(at: P, seed: number) {
  const c = new Container(),
    g = new Graphics();
  c.label = 'tufts';
  for (let i = 0; i < 9; i++) {
    const n = Math.abs(Math.sin(seed * 12.9898 + i * 78.233) * 43758.5453) % 1,
      x = at.x + (i - 4) * 0.9 + n,
      y = at.y + (i % 3) - 1,
      h = 1 + n * 2.2;
    g.ellipse(x, y, 1.3, 1).fill({ color: 0x4f6d2a });
    g.poly([x - 0.8, y, x + (n - 0.5) * 2.5, y - h - 1, x + 0.8, y]).fill({
      color: i % 3 ? 0x6b8c31 : 0x93ae45,
    });
  }
  c.addChild(g);
  return c;
}

/** Whether a point of this tile at the water's surface is open water to the camera. */
const wet = (p: Painter, x: number, y: number, surface: number) => p.horizon(x, y) <= surface + 0.5;

/** The soft shadow the bridge lays on the water before its near side, only on open water. */
function waterShadow(p: Painter, w: number, surface: number) {
  const g = new Graphics(),
    bands = [
      [-0.3, 0.06, 0.3],
      [0.06, 0.11, 0.18],
      [0.11, 0.155, 0.08],
    ] as const;
  let drawn = false;
  for (const [from, to, alpha] of bands)
    for (let l = -0.5; l < 0.5 - 1e-6; l += 0.125) {
      const q = [
        mapPoint(p.t, l, w + from),
        mapPoint(p.t, l + 0.125, w + from),
        mapPoint(p.t, l + 0.125, w + to),
        mapPoint(p.t, l, w + to),
      ];
      if (!q.every((c) => wet(p, c.x, c.y, surface))) continue;
      g.poly(q.map((c) => screen(c.x, c.y, surface))).fill({ color: 0x0a2733, alpha });
      drawn = true;
    }
  if (!drawn) return null;
  const c = new Container();
  c.label = 'water';
  c.addChild(g);
  return c;
}

/** A light ring of broken water round each foot that stands in it. */
function waterRings(p: Painter, rings: Ring[], surface: number) {
  const g = new Graphics();
  let drawn = false;
  for (const r of rings) {
    const a = r.half + r.out,
      corners = [
        [r.x - a, r.y - r.half],
        [r.x - a, r.y + r.out],
        [r.x + a, r.y + r.out],
        [r.x + a, r.y - r.half],
      ];
    for (let i = 0; i + 1 < corners.length; i++) {
      const [x0, y0] = corners[i],
        [x1, y1] = corners[i + 1],
        n = 3;
      for (let k = 0; k < n; k++) {
        const x = x0 + ((x1 - x0) * k) / n,
          y = y0 + ((y1 - y0) * k) / n,
          xb = x0 + ((x1 - x0) * (k + 1)) / n,
          yb = y0 + ((y1 - y0) * (k + 1)) / n;
        // the ground is read only inside GROUND_BOX
        const low = GROUND_BOX[0] + 1e-3,
          high = 0.6 - 1e-3;
        if ([x - p.t.x, y - p.t.y, xb - p.t.x, yb - p.t.y].some((v) => v < low || v > high))
          continue;
        if (!wet(p, x, y, surface) || !wet(p, xb, yb, surface)) continue;
        const s = screen(x, y, surface),
          e = screen(xb, yb, surface);
        g.moveTo(s.x, s.y).lineTo(e.x, e.y).stroke({ width: 0.8, color: 0xd4ecea, alpha: 0.6 });
        drawn = true;
      }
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
) {
  const a = mapPoint(p.t, l0, w0),
    c = mapPoint(p.t, l1, w1),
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
  w: number,
  underside: Z,
  feet: Foot[],
  outer: boolean,
  run: BridgePlan['ends'],
) {
  const t = p.t,
    axis = t.axis!,
    post = POST;
  const ends = POSTS.map((l) => {
    const c = mapPoint(t, l, w);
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
      brace(p, POSTS[0], across, bottom, POSTS[1], across, top, light);
      brace(p, POSTS[0], across, top, POSTS[1], across, bottom, light);
      // the bay across a seam: each tile draws its half, and the two halves cross at the seam
      for (const [post, e, open] of [
        [POSTS[0], -0.5, run.lo],
        [POSTS[1], 0.5, run.hi],
      ] as const)
        if (!open) {
          brace(p, post, across, bottom, e, across, mid, light);
          brace(p, post, across, top, e, across, mid, light);
        }
      const girt = s < storeys - 1 ? high : low + tall * 0.42;
      // in a mesh of its own: 2 px tall, it may split otherwise where a ground bound spares a look
      p.flush();
      prism(
        p,
        box(axis, -0.5, 0.5, w - 0.02, w + post + 0.012),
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
  } else {
    // The rails first: the thicker post stands in front of them where they meet.
    const inset: Rect = longX
      ? { ...r, y0: r.y0 + 0.01, y1: r.y1 - 0.01 }
      : { ...r, x0: r.x0 + 0.01, x1: r.x1 - 0.01 };
    for (const z of [3, 7]) {
      prism(p, inset, lift(z), lift(z - 1.2), 'woodGrain', 'woodTop', true);
      p.flush();
    }
    prism(p, sub(s0, Math.min(s1, s0 + 0.07)), lift(8), deck, 'woodGrain', 'woodTop');
    p.flush();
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
        color: 0x2d6f80,
        alpha: 0.12 + k * 0.14,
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
