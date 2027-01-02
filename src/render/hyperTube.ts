import { Texture, type MeshGeometry, Container, type Mesh } from 'pixi.js';
import { depthKey, tileToWorld, type Vec2 } from '../engine/iso';
import { bothBelow, CAR_OVER, RIDE_OVER, RIDE_REACH, type Below } from './rideDepth';
import { cutAgain, cutGeometry, cutMesh, hullOf } from './cutPicture';
import { UPPER } from '../world/clearance';
import { setOwnTint, steelNight, steelShare } from './atmosphere';
import { TUBE_AXIS, TUBE_HEAD, TUBE_TOP_PX, tubePainter, UP, type TubeDir } from '../art/tubeArt';

export type { TubeDir } from '../art/tubeArt';

/*
 * The Hyperloop Tube standing in the objects layer, high over the ground on its pylons
 * (`art/tubeArt.ts`). Each tile of the line has its far half under the pods and its near half over
 * them, so a pod runs inside the tube. The near half fades out round the selected pod.
 *
 * What passes below, a train and its wire, is lower than the tube at every point, so the tube is
 * drawn over all of it, however far in front of the tube a long car's middle lies; what stands
 * beside the line, a house or a tree, sorts by its own tile as before.
 */

/** The far half lies over what stands on the tile behind it (layers to 20), the near half under
 * what stands on the tile in front. */
export const FAR_LAYER = -72;
const NEAR_LAYER = 112;
/** Over a line that crosses below: both halves over its trains and wires, up to what stands on the
 * tile diagonally in front. */
export const OVER_FAR = 196;
const OVER_NEAR = 212;
/**
 * How much further over what crosses below while that stands off the ground itself, a raised
 * guideway or another tube: what rides those lies over as many of their pieces as it reaches into.
 */
export const OVER_RAISED = 300;
/** Within this many tiles of the selected pod the near half is gone; it is whole again by FADE_TO. */
export const OPEN_FROM = 1.6,
  FADE_TO = 2.6;

/** How much of the near half shows `d` tiles from the selected pod. */
export function nearAlpha(d: number) {
  return Math.min(1, Math.max(0, (d - OPEN_FROM) / (FADE_TO - OPEN_FROM)));
}

/** The direction of a tube tile from its track frame, undefined for every other frame. */
export function tubeDir(frame: string | null | undefined): TubeDir | undefined {
  const m = frame && /^track\/(?:straight|crossing)_hyperloop_(?:[a-z]+_)?(\d)/.exec(frame);
  return m ? ((Number(m[1]) % 2) as TubeDir) : undefined;
}
/** Does the tube on this frame pass over another line? */
export const tubeCrosses = (frame: string) => frame.startsWith('track/crossing_hyperloop_');

/** What the tile a piece stands on asks of it. */
export interface TubeSite {
  dir: TubeDir;
  /**
   * a line or a road crosses below: no pylon; a line also lifts the piece over its trains, and
   * `raised` over those of a line that stands off the ground
   */
  below?: 'line' | 'raised' | 'road';
  /**
   * how high the bed the tube stands over is at even steps along the tile, world px over sea level;
   * level at 0 without
   */
  heights?: readonly number[];
  /** the height of the ground the pylon stands on, world px over sea level; the bed's without */
  foot?: number;
  /** the pylon stands in water */
  wet?: boolean;
  /** inside a terminal: no pylon, and not under this depth, that of the hall's picture */
  hall?: number;
}
/** Does the piece stand on a pylon: every other tile along the line, where nothing runs below. */
export function onPylon(x: number, y: number, site: TubeSite) {
  return site.below === undefined && site.hall === undefined && (site.dir ? x : y) % 2 === 0;
}

/**
 * How far a terminal's picture lies over the depth of its first track tile. It stands over what grows
 * behind it and under what grows in front, and its pods and tube over it (`TubeSite.hall`): higher
 * where the track runs through the row away from the camera (`far`), which starts a row further back.
 */
export const hallLayer = (far: boolean) => (far ? 200 : 100);
/** Of a terminal's picture, by its frame: turns 0 and 3 have the track in the far row. */
export function terminalLayer(frame: string): number | undefined {
  const m = /^structures\/tube_terminal_r([01])(?:_r([23]))?$/.exec(frame);
  if (!m) return undefined;
  const turn = Number(m[2] ?? m[1]);
  return hallLayer(turn === 0 || turn === 3);
}

const W = 72,
  FOOT = 24,
  ROOF = Math.ceil(TUBE_TOP_PX) + 20,
  SS = 4;
export type TubePart =
  'pylon' | 'wet' | 'far' | 'farCollar' | 'near' | 'nearCollar' | 'snow' | 'glow';
interface Picture {
  texture: Texture;
  /** the part of it that anything is painted in, from the lowest of the bed */
  geometry: MeshGeometry;
}
const pictures = new Map<string, Picture>();
/** `part` over a bed `lifts` high at even steps, world px over the lowest of them. */
function picture(part: TubePart, dir: TubeDir, lifts: readonly number[], more = 0): Picture | null {
  if (typeof document === 'undefined') return null;
  const post = part === 'pylon' || part === 'wet',
    level = post || lifts.every((l) => l < 0.05),
    key = [part, dir, ...(post ? [more.toFixed(1)] : level ? [] : lifts.map((l) => l.toFixed(1)))];
  let made = pictures.get(key.join());
  if (made) return made;
  const oy = ROOF + Math.ceil(Math.max(0, ...(post ? [more] : lifts))),
    h = oy + FOOT,
    cv = document.createElement('canvas');
  cv.width = W * SS;
  cv.height = h * SS;
  const c = cv.getContext('2d')!;
  c.scale(SS, SS);
  const paint = tubePainter(c, dir, W / 2, oy, level ? undefined : (t) => heightAt(lifts, t));
  if (post) paint.pylon(part === 'wet', more / UP);
  else if (part === 'far' || part === 'farCollar') paint.far(part === 'farCollar');
  else if (part === 'near' || part === 'nearCollar') paint.near(part === 'nearCollar');
  else paint[part]();
  made = {
    texture: Texture.from({ resource: cv, autoGenerateMipmaps: true }),
    geometry: cutGeometry(
      { x: -W / 2, y: -oy, w: W, h },
      hullOf(post ? postOutline(dir, more) : tubeOutline(dir, level ? LEVEL : lifts)),
    )!,
  };
  pictures.set(key.join(), made);
  return made;
}
/** `t` tiles along the line, `v` beside it and `z` up, on the screen from its tile's middle. */
const spot = (dir: TubeDir, t: number, v: number, z: number): Vec2 => {
  const p = dir ? tileToWorld(t, v) : tileToWorld(v, t);
  return { x: p.x, y: p.y - z * UP };
};
/** What the glass over a tile, its hoops and its snow lie in, over a bed `lifts` high. */
const tubeOutline = (dir: TubeDir, lifts: readonly number[]) =>
  [-0.53, -0.25, 0, 0.25, 0.53].flatMap((t) =>
    [-TUBE_REACH, TUBE_REACH].flatMap((v) =>
      [-TUBE_REACH, TUBE_REACH].map((z) =>
        spot(dir, t, v, TUBE_AXIS + z + heightAt(lifts, t) / UP),
      ),
    ),
  );
/** What a pylon and the water or the shade round its foot lie in. */
const postOutline = (dir: TubeDir, more: number) => [
  ...[-0.4, 0.4].flatMap((t) => [-0.4, 0.4].map((v) => spot(dir, t, v, -0.04))),
  ...[-0.14, 0.14].flatMap((t) =>
    [-0.26, 0.26].map((v) => spot(dir, t, v, TUBE_HEAD + more / UP + 0.04)),
  ),
];
/** How far from its axis the tube's picture reaches, tiles. */
const TUBE_REACH = 0.25;
/** The height at `t`, -0.5 to 0.5 along a tile, of what is `heights` high at even steps along it. */
export function heightAt(heights: readonly number[], t: number): number {
  const n = heights.length - 1;
  if (n < 1) return heights[0] ?? 0;
  const u = Math.min(n, Math.max(0, (t + 0.5) * n)),
    i = Math.min(n - 1, Math.floor(u));
  return heights[i] + (heights[i + 1] - heights[i]) * (u - i);
}
const LEVEL = [0],
  TOP_PX = UPPER.hyperloop.top * UP;
/** A part of the tube of `site` as a sprite, the tile's middle at world px `p` at sea level. */
export function tubePart(site: TubeSite, part: TubePart, p: { x: number; y: number }): Mesh | null {
  const heights = site.heights ?? LEVEL,
    post = part === 'pylon' || part === 'wet',
    middle = heightAt(heights, 0),
    foot = site.foot ?? middle;
  // a tube that comes down to the ground needs no pylon
  if (post && TUBE_HEAD + (middle - foot) / UP < 0.3) return null;
  const base = post ? foot : Math.min(...heights),
    art = picture(
      part,
      site.dir,
      post ? LEVEL : heights.map((h) => h - base),
      post ? middle - foot : 0,
    );
  if (!art) return null;
  const s = cutMesh(art.texture, art.geometry);
  s.position.set(p.x, p.y - base);
  return s;
}
/** The whole tube of a site, back to front: its ghost. */
export function tubeSprites(site: TubeSite, footed: boolean, p: { x: number; y: number }): Mesh[] {
  return (
    footed
      ? ([site.wet ? 'wet' : 'pylon', 'farCollar', 'nearCollar'] as const)
      : (['far', 'near'] as const)
  )
    .map((part) => tubePart(site, part, p))
    .filter((s) => s !== null);
}

interface Piece {
  x: number;
  y: number;
  site: TubeSite;
  /** what it was made from */
  made: string;
  pylon: Container | null;
  far: Container;
  near: Container;
  snow: Container;
  glow: Container;
  /** it is cut to a ramp's window */
  shaped?: boolean;
  /** the halves' own depths; `nearNow` is where the near half is while a pod is in it */
  farZ: number;
  nearZ: number;
  nearNow: number;
}
const parts = (p: Piece) => [p.pylon, p.far, p.near, p.snow, p.glow].filter((s) => s !== null);
/** Two tubes may cross on a tile, one over the other: a piece is known by its direction too. */
const pieceKey = (x: number, y: number, dir: TubeDir) => (y * 65536 + x) * 2 + dir;

/** The tubes in each objects layer, for the trains that ride in them. */
export const layerTubes = new WeakMap<Container, HyperTubes>();

/** The tubes standing in `layer`, one piece per tile of the line. */
export class HyperTubes {
  private pieces = new Map<number, Piece>();
  private opened: { x: number; y: number } | null = null;
  private night = 0;
  private snowed = 0;
  /** The near halves over a pod this frame that would lie under it, and those moved so far. */
  private wanted = new Map<Piece, number>();
  private readonly moved = new Set<Piece>();
  constructor(private readonly layer: Container) {
    layerTubes.set(layer, this);
  }

  /**
   * Stand the piece of `site` on tile (x, y), whose middle is at world px `p` at sea level, in place
   * of the one that ran the same way.
   */
  set(x: number, y: number, p: { x: number; y: number }, site: TubeSite) {
    const key = pieceKey(x, y, site.dir),
      made = JSON.stringify([site, p]);
    if (this.pieces.get(key)?.made === made) return;
    this.remove(x, y, site.dir);
    const footed = onPylon(x, y, site),
      sprite = (part: TubePart) => {
        const s = tubePart(site, part, p);
        return s && this.layer.addChild(s);
      };
    const pylon = footed ? sprite(site.wet ? 'wet' : 'pylon') : null,
      far = sprite(footed ? 'farCollar' : 'far');
    if (!far) return;
    const piece: Piece = {
      x,
      y,
      site,
      made,
      pylon,
      far,
      near: sprite(footed ? 'nearCollar' : 'near')!,
      snow: sprite('snow')!,
      glow: sprite('glow')!,
      farZ: NaN,
      nearZ: NaN,
      nearNow: NaN,
    };
    piece.glow.label = 'emissive';
    piece.glow.blendMode = 'add';
    this.pieces.set(key, piece);
    this.sort(x, y, site.dir);
    this.fade(piece);
    this.dim(piece);
  }
  /**
   * The depths of the piece on (x, y) and, as far as they follow from it, of those after it down the
   * line: over what crosses below, each over the far half of the one before it.
   */
  private sort(x: number, y: number, dir: TubeDir) {
    for (;;) {
      const p = this.pieces.get(pieceKey(x, y, dir));
      if (!p) return;
      const { below, hall } = p.site,
        before = this.pieces.get(dir ? pieceKey(x - 1, y, dir) : pieceKey(x, y - 1, dir)),
        crosses = below === 'line' || below === 'raised',
        lifted = below === 'raised' ? OVER_RAISED : 0,
        base = depthKey(x, y);
      let far = base + (crosses ? OVER_FAR + lifted : FAR_LAYER);
      if (before && before.site.hall === undefined) far = Math.max(far, before.farZ + 1);
      let near = Math.max(base + (crosses ? OVER_NEAR + lifted : NEAR_LAYER), far + 1);
      if (hall !== undefined) {
        far = Math.max(far, hall + 1);
        near = Math.max(near, hall + 2, far + 1);
      }
      if (far === p.farZ && near === p.nearZ) return;
      p.farZ = p.far.zIndex = far;
      p.nearZ = near;
      if (p.pylon) p.pylon.zIndex = far - 0.5;
      this.raise(p, near);
      if (dir) x++;
      else y++;
    }
  }
  private raise(p: Piece, z: number) {
    p.nearNow = z;
    p.near.zIndex = z;
    p.glow.zIndex = z + 0.1;
    p.snow.zIndex = z + 0.2;
  }
  /** Take off the pieces on tile (x, y), or the one that runs along `dir`. */
  remove(x: number, y: number, dir?: TubeDir) {
    for (const d of dir === undefined ? ([0, 1] as const) : [dir]) {
      const key = pieceKey(x, y, d),
        p = this.pieces.get(key);
      if (!p) continue;
      for (const s of parts(p)) s.destroy();
      this.pieces.delete(key);
      this.moved.delete(p);
      this.wanted.delete(p);
      if (d) this.sort(x + 1, y, d);
      else this.sort(x, y + 1, d);
    }
  }
  /** Show the tube along `dir` on tile (x, y) as far as it lies in `shape`, on a ramp that goes below. */
  window(x: number, y: number, dir: TubeDir, shape: readonly Vec2[]) {
    const p = this.pieces.get(pieceKey(x, y, dir));
    if (!p || p.shaped) return;
    p.shaped = true;
    for (const part of ['pylon', 'far', 'near', 'snow', 'glow'] as const) {
      const s = p[part];
      if (s) p[part] = cutAgain(s as Mesh, shape) ?? this.layer.addChild(new Container());
    }
    this.fade(p);
    this.dim(p);
  }
  private on(x: number, y: number): Piece[] {
    return ([0, 1] as const).flatMap((d) => this.pieces.get(pieceKey(x, y, d)) ?? []);
  }
  has(x: number, y: number) {
    return this.on(x, y).length > 0;
  }
  /** The top of the tube over the tile position (x, y), world px over the sea; undefined: none. */
  topAt(x: number, y: number): number | undefined {
    const tx = Math.round(x),
      ty = Math.round(y),
      tops = this.on(tx, ty).map(
        ({ site }) => heightAt(site.heights ?? LEVEL, site.dir ? x - tx : y - ty) + TOP_PX,
      );
    return tops.length ? Math.max(...tops) : undefined;
  }

  /** The greatest depth the tubes over tile (x, y), and pods in them, are drawn at, and their bed. */
  below(x: number, y: number): Below | undefined {
    return this.on(x, y)
      .map(({ site }) => {
        let z = depthKey(x, y) + CAR_OVER;
        for (let d = -Math.ceil(RIDE_REACH); d <= RIDE_REACH; d++) {
          const p = this.pieces.get(site.dir ? pieceKey(x + d, y, 1) : pieceKey(x, y + d, 0));
          if (p) z = Math.max(z, p.nearZ + 0.5, p.farZ + RIDE_OVER);
        }
        return { z, bed: Math.min(...(site.heights ?? LEVEL)) };
      })
      .reduce<Below | undefined>(bothBelow, undefined);
  }

  /** A frame's pods come next (`ride`), until `end`. */
  begin() {
    this.wanted.clear();
  }
  /**
   * The depth of a pod whose middle is at (x, y), `half` long either way along `angle`, `own` its
   * depth by itself: over the far half of every piece it reaches into. Their near halves go over it.
   */
  ride(x: number, y: number, angle: number, half: number, own: number) {
    const dx = Math.abs(Math.cos(angle)) > 0.7 ? 1 : 0,
      reach = half + 0.45,
      along = dx ? x : y;
    const touched: Piece[] = [];
    for (let k = Math.ceil(along - reach); k <= along + reach; k++) {
      const p = this.pieces.get(dx ? pieceKey(k, Math.round(y), 1) : pieceKey(Math.round(x), k, 0));
      if (p) touched.push(p);
    }
    let z = own;
    for (const p of touched) z = Math.max(z, p.farZ + 1);
    for (const p of touched)
      if (p.nearZ < z + 1) this.wanted.set(p, Math.max(z + 1, this.wanted.get(p) ?? 0));
    return z;
  }
  end() {
    for (const p of this.moved)
      if (!this.wanted.has(p)) {
        this.raise(p, p.nearZ);
        this.moved.delete(p);
      }
    for (const [p, z] of this.wanted) {
      if (p.nearNow !== z) this.raise(p, z);
      this.moved.add(p);
    }
  }

  /**
   * Open the near half round tile point `at` (the selected pod), or close it again with null. A
   * pod standing where it was changes nothing, so nothing is faded again.
   */
  open(at: { x: number; y: number } | null) {
    const o = this.opened;
    if (at ? o && o.x === at.x && o.y === at.y : !o) return;
    this.opened = at && { x: at.x, y: at.y };
    for (const p of this.pieces.values()) this.fade(p);
  }
  /** How dark the night is, 0 to 1: the light along the tube comes on. */
  setNight(night: number) {
    if (night === this.night) return;
    this.night = night;
    for (const p of this.pieces.values()) {
      this.fade(p);
      this.dim(p);
    }
  }
  /** The pale concrete and steel take the night as the pylons of the power line do: no violet. */
  private dim(p: Piece) {
    for (const s of [p.pylon, p.far, p.near, p.snow])
      if (s) setOwnTint(s, steelNight(this.night), steelShare(this.night));
  }
  /** How much snow lies, 0 to 1. */
  setSnow(snow: number) {
    if (snow === this.snowed) return;
    this.snowed = snow;
    for (const p of this.pieces.values()) this.fade(p);
  }
  private fade(p: Piece) {
    const o = this.opened,
      whole = o ? nearAlpha(Math.hypot(p.x - o.x, p.y - o.y)) : 1;
    p.near.alpha = whole;
    p.snow.alpha = whole * this.snowed;
    p.snow.visible = p.snow.alpha > 0 && p.site.hall === undefined;
    p.glow.alpha = this.night * 0.85;
    p.glow.visible = this.night > 0;
  }
  setVisible(on: boolean) {
    for (const p of this.pieces.values()) for (const s of parts(p)) s.renderable = on;
  }
}
