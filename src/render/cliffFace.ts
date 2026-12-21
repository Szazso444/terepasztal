import { reliefHeight, surfaceAlongRay, type TerrainRelief } from './terrainRelief';
import type { LandscapeMap } from './landscapeModel';
import { surfaceNoise } from './terrainMaterials';
import { Terrain } from '../world/tiles';

/** Tiles each side of a point over which `ledgeAt` looks for a bank that goes on past it. */
const LEDGE_REACH = 0.55;
/** Levels a bank must keep climbing (or falling) on both sides of a point for it to be a ledge. */
const LEDGE_FROM = 0.35;
const LEDGE_SPAN = 0.5;
/** Levels per tile above which a tuft would stand on a wall rather than on ground. */
const TUFT_SLOPE = 0.7;
/** World pixels the ground under a tuft may lie below the surface the camera sees there. */
const TUFT_HIDDEN = 1.5;

const unit = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

/**
 * How much of a rock wall a point on the surface belongs to, though the surface is level there:
 * the tread at the centre of a tile in the middle of a stair of banks, where the bank before it
 * goes on in the same direction after it. A terrace is flat across the middle of its tile, so each
 * tile of a tall wall carries a small level tread that, painted as ground, floats on the rock like
 * a tile that is not part of it. The top of a cliff (ground levels out beyond the bank) and its
 * foot (ground levels out before it) are not ledges: one side of them is flat. 0 at a point with
 * no wall through it, 1 on a tread between two banks that keep climbing.
 */
export function ledgeAt(map: LandscapeMap, relief: TerrainRelief, x: number, y: number): number {
  const step = relief.style.step,
    z = reliefHeight(map, relief, x, y),
    d = LEDGE_REACH;
  let best = 0;
  for (let axis = 0; axis < 2; axis++) {
    const ahead = reliefHeight(map, relief, axis ? x : x + d, axis ? y + d : y) - z,
      behind = z - reliefHeight(map, relief, axis ? x : x - d, axis ? y - d : y),
      // both banks rise the same way: the smaller of the two is how far the wall goes on past here
      along = Math.min(Math.abs(ahead), Math.abs(behind)) * (ahead * behind > 0 ? 1 : 0);
    best = Math.max(best, along / step);
  }
  return unit((best - LEDGE_FROM) / LEDGE_SPAN);
}

/**
 * Does a grass tuft at tile coordinates (x, y) belong on the picture? Only where the ground it
 * stands on is gentle, is no ledge in a wall, and is the surface the camera sees there: ground
 * behind a taller bank is hidden by it, and a tuft drawn at the hidden ground's own screen spot
 * would stand on the bank's face.
 */
export function tuftShows(map: LandscapeMap, relief: TerrainRelief, x: number, y: number) {
  const step = relief.style.step,
    z = reliefHeight(map, relief, x, y),
    d = 0.3,
    gx = (reliefHeight(map, relief, x + d, y) - reliefHeight(map, relief, x - d, y)) / (2 * d),
    gy = (reliefHeight(map, relief, x, y + d) - reliefHeight(map, relief, x, y - d)) / (2 * d);
  if (Math.hypot(gx, gy) / step > TUFT_SLOPE) return false;
  if (ledgeAt(map, relief, x, y) > 0.25) return false;
  // the ground point this surface point projects to, and the highest surface over it
  const seen = surfaceAlongRay(map, relief, x - z / 32, y - z / 32, 10);
  return seen - z <= TUFT_HIDDEN;
}

/** World pixels a bank may stand in front of a thing's base before the base counts as hidden. */
export const BASE_HIDDEN = 6;

/**
 * How many world pixels the surface the camera sees over the ground point under tile coordinates
 * (x, y) stands above that point: 0 where it is in view, more where a nearer, taller bank covers it.
 * A tree drawn on such a point would stand its trunk on the bank's face, not on ground.
 */
export function hiddenBy(map: LandscapeMap, relief: TerrainRelief, x: number, y: number) {
  const z = reliefHeight(map, relief, x, y);
  return Math.max(0, surfaceAlongRay(map, relief, x - z / 32, y - z / 32, 10) - z);
}

/** Half the width (tiles) of the rock a one-level face carries; a taller face carries more. */
const FACE_HALF = 0.3;
const TALL_HALF = 0.37;
/** Tiles over which rock gives way to ground: about four world pixels, so a face has an edge. */
const ROCK_EDGE = 0.07;
/** How much lighter the top edge of a face is, and how much darker the ground at its foot. */
const LIP = 0.1;
const LIP_WIDTH = 0.09;
const FOOT = 0.24;
const FOOT_WIDTH = 0.2;
/** The light on a face the camera sees: the one falling to +x is turned from the upper-left sun. */
const EAST_FACE = 0.86;
const SOUTH_FACE = 1.07;
/**
 * How much darker the edge of a face turned from the camera is. Only that edge of it shows, and lit
 * like the ground it draws a bright wire along the rim.
 */
const BACK_SHADE = 0.34;
/** Tiles over which a face's side light comes in past its outline, and goes out where it ends. */
const FACE_EDGE = 0.12;
const END_FADE = 0.2;
/** Past this far inside (tiles) rock is whole, whatever the noise on its outline says. */
const NOISE_REACH = 0.19 + ROCK_EDGE / 2;

// what a tile holds: a face on its side towards +x (EAST) and towards +y (SOUTH), whether each
// falls that way and whether it is two levels or more, and whether the whole tile is rock
const EAST = 1,
  SOUTH = 2,
  FILL = 4,
  EAST_DOWN = 8,
  SOUTH_DOWN = 16,
  EAST_TALL = 32,
  SOUTH_TALL = 64,
  KNOWN = 128,
  EAST_LOW = 256,
  SOUTH_LOW = 512;

/** The rock at a point: how much of it shows (0..1), and the light of the face's edges (1 none). */
export interface RockSample {
  rock: number;
  light: number;
  /**
   * How far inside the rock's outline the point lies, in tiles (negative outside it): the distance
   * the outline's noise has already been added to. Well outside the reach of any rock it is -1,
   * well inside it is 1.
   */
  edge: number;
}

/**
 * Where a terraced relief shows rock, read from the tile levels. A step of two levels or more is a
 * face, and so is any step of a mountain or rock tile; a one-level bank of a hill stays grass. A
 * face is rock over its whole bank, and a tile inside a wall (a ledge between two faces, or the
 * mid-slope of a mountain) is rock all over, so no green patch floats in a wall. The outline is
 * broken by noise and kept crisp: rock is either there or not, never a half-clear wash over grass.
 * Tiles are worked out once each; make a new one when the relief changes.
 */
export class RockFaces {
  private readonly tiles: Uint16Array;

  constructor(
    private readonly map: LandscapeMap,
    private readonly relief: TerrainRelief,
  ) {
    this.tiles = new Uint16Array(map.w * map.h);
  }

  private level(x: number, y: number, or: number) {
    const { w, h } = this.map;
    return x < 0 || y < 0 || x >= w || y >= h ? or : this.relief.tiles![y * w + x];
  }

  private rocky(x: number, y: number) {
    const { w, h } = this.map;
    if (x < 0 || y < 0 || x >= w || y >= h) return false;
    const t = this.map.terrain[y * w + x];
    return t === Terrain.Mountain || t === Terrain.Rock;
  }

  /** The level tile (x, y) rises over its neighbour (nx, ny), 0 where the step is no rock face. */
  private face(x: number, y: number, nx: number, ny: number) {
    const here = this.level(x, y, 0),
      drop = here - this.level(nx, ny, here);
    return Math.abs(drop) >= 2 || (drop && (this.rocky(x, y) || this.rocky(nx, ny))) ? drop : 0;
  }

  /** Is the face between two tiles a low one: a single level, and no mountain on either side of it? */
  private low(x: number, y: number, nx: number, ny: number) {
    return (
      Math.abs(this.level(x, y, 0) - this.level(nx, ny, 0)) === 1 &&
      !this.mountain(x, y) &&
      !this.mountain(nx, ny)
    );
  }

  private mountain(x: number, y: number) {
    const { w, h } = this.map;
    return x >= 0 && y >= 0 && x < w && y < h && this.map.terrain[y * w + x] === Terrain.Mountain;
  }

  /** Is the whole of tile (x, y) rock: a ledge of a wall, or the mid-slope of a mountain? */
  private inWall(x: number, y: number) {
    const here = this.level(x, y, 0),
      reach = this.rocky(x, y) ? 2 : 1;
    let up = false,
      down = false;
    for (const [dx, dy] of SIDES)
      for (let d = 1; d <= reach; d++) {
        const nx = x + dx * d,
          ny = y + dy * d;
        const there = this.level(nx, ny, here);
        if (there === here) continue;
        // on other ground a ledge lies between two faces; a mountain slope needs only the steps
        if (reach === 1 && !this.face(x, y, nx, ny)) continue;
        if (there > here) up = true;
        else down = true;
      }
    return up && down;
  }

  private tile(x: number, y: number) {
    const { w, h } = this.map;
    if (x < 0 || y < 0 || x >= w || y >= h) return 0;
    const k = y * w + x;
    let bits = this.tiles[k];
    if (bits) return bits;
    bits = KNOWN;
    const east = this.face(x, y, x + 1, y),
      south = this.face(x, y, x, y + 1);
    if (east)
      bits |=
        EAST |
        (east > 0 ? EAST_DOWN : 0) |
        (Math.abs(east) > 1 ? EAST_TALL : 0) |
        (this.low(x, y, x + 1, y) ? EAST_LOW : 0);
    if (south)
      bits |=
        SOUTH |
        (south > 0 ? SOUTH_DOWN : 0) |
        (Math.abs(south) > 1 ? SOUTH_TALL : 0) |
        (this.low(x, y, x, y + 1) ? SOUTH_LOW : 0);
    if (this.inWall(x, y)) bits |= FILL;
    return (this.tiles[k] = bits);
  }

  /** The reach past the corner of tiles (x, y)..(x + 1, y + 1) of the faces meeting there. */
  private corner(x: number, y: number) {
    const own = this.tile(x, y),
      right = this.tile(x + 1, y),
      below = this.tile(x, y + 1);
    const any = own & (EAST | SOUTH) || below & EAST || right & SOUTH;
    if (!any) return 0;
    return own & (EAST_TALL | SOUTH_TALL) || below & EAST_TALL || right & SOUTH_TALL
      ? TALL_HALF
      : FACE_HALF;
  }

  /**
   * The share of the light of the face of tile `own` on side `has` left `across` its tile's middle,
   * toward tile (nx, ny): all of it while a face falling the same way (`falls`) goes on there,
   * fading out to the tile's side where it ends.
   */
  private ends(nx: number, ny: number, own: number, has: number, falls: number, across: number) {
    const next = this.tile(nx, ny);
    return next & has && (next & falls) === (own & falls)
      ? 1
      : unit((0.5 - Math.abs(across)) / END_FADE);
  }

  /** The rock at tile coordinates (x, y), whose outline noise is read at world tiles (wx, wy). */
  sample(x: number, y: number, wx: number, wy: number, out: RockSample) {
    out.rock = 0;
    out.light = 1;
    out.edge = -1;
    const tx = Math.round(x),
      ty = Math.round(y),
      u = x - tx,
      v = y - ty;
    const own = this.tile(tx, ty),
      left = this.tile(tx - 1, ty),
      above = this.tile(tx, ty - 1),
      // the nearest corner of the tile, for the faces that end or turn there
      cx = u < 0 ? tx - 1 : tx,
      cy = v < 0 ? ty - 1 : ty,
      reach = this.corner(cx, cy);
    // ledges and mountain slopes: whole tiles, blended between tile centres
    const fx = Math.floor(x),
      fy = Math.floor(y),
      a = x - fx,
      b = y - fy;
    const fill =
      (this.tile(fx, fy) & FILL ? (1 - a) * (1 - b) : 0) +
      (this.tile(fx + 1, fy) & FILL ? a * (1 - b) : 0) +
      (this.tile(fx, fy + 1) & FILL ? (1 - a) * b : 0) +
      (this.tile(fx + 1, fy + 1) & FILL ? a * b : 0) -
      0.5;
    const faces = (own & (EAST | SOUTH)) | (left & EAST) | (above & SOUTH);
    if (!faces && !reach) {
      if (fill <= -0.5) return;
      // the middle of a wall, no face near: the noise cannot eat into it
      if (fill >= NOISE_REACH) {
        out.rock = 1;
        out.edge = 1;
        return;
      }
    }
    const jitter = Math.max(
      MOST_IN,
      (surfaceNoise(wx * 2.1, wy * 2.1, 791) - 0.5) * 0.26 +
        (surfaceNoise(wx * 6.5, wy * 6.5, 793) - 0.5) * 0.12,
    );
    wide = NARROW + (WIDE - NARROW) * unit((surfaceNoise(wx * 0.5, wy * 0.5, 795) - 0.2) / 0.6);
    // a low face thins out here and there, into outcrops with grass banks between them
    thin = LOW_FACE * unit((surfaceNoise(wx * 0.7, wy * 0.7, 797) - 0.5) / 0.2);
    // how far inside a face the point lies, and the light of the faces about it
    inside = -1;
    east = south = lip = foot = back = 0;
    rough = jitter;
    // the row or column beside the point's own: where a face does not go on into it, its light ends
    const su = u < 0 ? -1 : 1,
      sv = v < 0 ? -1 : 1;
    const eastEnd = (bits: number, x: number) => this.ends(x, ty + sv, bits, EAST, EAST_DOWN, v),
      southEnd = (bits: number, y: number) => this.ends(tx + su, y, bits, SOUTH, SOUTH_DOWN, u);
    if (own & EAST) side(false, own, EAST_TALL, EAST_LOW, 0.5 - u, u - 0.5, eastEnd(own, tx));
    if (left & EAST)
      side(false, left, EAST_TALL, EAST_LOW, u + 0.5, u + 0.5, eastEnd(left, tx - 1));
    if (own & SOUTH) side(true, own, SOUTH_TALL, SOUTH_LOW, 0.5 - v, v - 0.5, southEnd(own, ty));
    if (above & SOUTH)
      side(true, above, SOUTH_TALL, SOUTH_LOW, v + 0.5, v + 0.5, southEnd(above, ty - 1));
    if (reach)
      inside = Math.max(inside, reach * wide - Math.hypot(0.5 - Math.abs(u), 0.5 - Math.abs(v)));
    out.edge = Math.max(inside, fill) + jitter;
    out.rock = unit(out.edge / ROCK_EDGE + 0.5);
    // a face the camera sees takes its side's light; the edge at its top and the shadow at its foot.
    // A lone rim turned from the camera is shaded; inside a wall the slope's own light is enough.
    const wall = Math.min(1, Math.max(0, fill + 0.5)),
      rim = back * (1 - Math.max(east, south)) * (1 - wall);
    out.light =
      (1 + (EAST_FACE - 1) * east * (1 - south / 2) + (SOUTH_FACE - 1) * south * (1 - east / 2)) *
      (1 + LIP * lip) *
      (1 - FOOT * foot) *
      (1 - BACK_SHADE * rim);
  }
}

const SIDES = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;
// The faces about the point being sampled, kept here so a sample allocates nothing.
/**
 * A face is wide and narrow by turns along its length, over a tile or two, between these shares of
 * its width: its outline bends, so a long face is no ruler line. The centre of a bank stays rock.
 */
const NARROW = 0.55;
const WIDE = 1.45;
/** The outline's noise cannot pull it in past this (tiles), so the middle of a face is always whole. */
const MOST_IN = -0.14;
/** How much of the width a low face (one level, between ground that is not mountain) may lose. */
const LOW_FACE = 0.45;
let inside = -1,
  rough = 0,
  thin = 0,
  wide = 1,
  east = 0,
  south = 0,
  lip = 0,
  foot = 0,
  back = 0;
/**
 * The face on one side of a tile, `from` tiles from the point, which lies `along` past its edge
 * toward +x or +y; `tile` is the bits of the tile it belongs to, `light` how much of its light is
 * left here (`ends`). A face falling toward the camera (to +x or +y) takes a side light, a lip and a
 * foot; one falling away only shows its edge, shaded.
 */
function side(
  southern: boolean,
  tile: number,
  tall: number,
  low: number,
  from: number,
  along: number,
  light: number,
) {
  const at = (tile & tall ? TALL_HALF : FACE_HALF) * wide - (tile & low ? thin : 0) - from;
  if (at > inside) inside = at;
  const on = at + rough;
  const lit = unit(on / FACE_EDGE) * light;
  if (!(tile & (southern ? SOUTH_DOWN : EAST_DOWN))) {
    back = Math.max(back, lit);
    return;
  }
  if (southern) south = Math.max(south, lit);
  else east = Math.max(east, lit);
  if (along < 0) {
    if (on > 0 && on < LIP_WIDTH)
      lip = Math.max(lip, (1 - on / LIP_WIDTH) * unit(on / ROCK_EDGE) * light);
  } else if (on < 0.04 && on > -FOOT_WIDTH)
    foot = Math.max(foot, (on > 0 ? 1 - unit(on / 0.04) : 1 + on / FOOT_WIDTH) * light);
}
