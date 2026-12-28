import { Container, Sprite, Texture } from 'pixi.js';
import { depthKey, HALF_W } from '../engine/iso';
import { setOwnTint, steelNight, steelShare } from './atmosphere';
import { TUBE_TOP_PX, tubePainter, type TubeDir } from '../art/tubeArt';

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
const FAR_LAYER = -72,
  NEAR_LAYER = 112;
/** Over a line that crosses below: both halves over its trains and wires, up to what stands on the
 * tile diagonally in front. */
const OVER_FAR = 196,
  OVER_NEAR = 212;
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
  /** a line or a road crosses below: no pylon; a line also lifts the piece over its trains */
  below?: 'line' | 'road';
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
  OY = Math.ceil(TUBE_TOP_PX) + 20,
  H = OY + FOOT,
  SS = 4;
type Part = 'pylon' | 'wet' | 'far' | 'farCollar' | 'near' | 'nearCollar' | 'snow' | 'glow';
const textures = new Map<string, Texture>();
function texture(part: Part, dir: TubeDir): Texture | null {
  if (typeof document === 'undefined') return null;
  const key = `${part}${dir}`;
  let t = textures.get(key);
  if (t) return t;
  const cv = document.createElement('canvas');
  cv.width = W * SS;
  cv.height = H * SS;
  const c = cv.getContext('2d')!;
  c.scale(SS, SS);
  const paint = tubePainter(c, dir, W / 2, OY);
  if (part === 'pylon' || part === 'wet') paint.pylon(part === 'wet');
  else if (part === 'far' || part === 'farCollar') paint.far(part === 'farCollar');
  else if (part === 'near' || part === 'nearCollar') paint.near(part === 'nearCollar');
  else paint[part]();
  t = Texture.from({ resource: cv, autoGenerateMipmaps: true });
  textures.set(key, t);
  return t;
}

interface Piece {
  x: number;
  y: number;
  site: TubeSite;
  pylon: Sprite | null;
  far: Sprite;
  near: Sprite;
  snow: Sprite;
  glow: Sprite;
  /** the halves' own depths; `nearNow` is where the near half is while a pod is in it */
  farZ: number;
  nearZ: number;
  nearNow: number;
}
const parts = (p: Piece) => [p.pylon, p.far, p.near, p.snow, p.glow].filter((s) => s !== null);
const tileKey = (x: number, y: number) => y * 65536 + x;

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

  /** Stand a piece on tile (x, y), its foot at world px `p`; `site` undefined: none. */
  set(x: number, y: number, p: { x: number; y: number }, site: TubeSite | undefined) {
    const key = tileKey(x, y);
    this.remove(x, y);
    if (!site || !texture('far', site.dir)) return;
    const footed = onPylon(x, y, site);
    const { farZ, nearZ } = this.depths(x, y, site);
    const sprite = (part: Part, z: number) => {
      const s = new Sprite({ texture: texture(part, site.dir)!, cullable: true });
      s.anchor.set(0.5, OY / H);
      s.scale.set(1 / SS);
      s.position.set(p.x, p.y);
      s.zIndex = z;
      this.layer.addChild(s);
      return s;
    };
    const piece: Piece = {
      x,
      y,
      site,
      pylon: footed ? sprite(site.wet ? 'wet' : 'pylon', farZ - 0.5) : null,
      far: sprite(footed ? 'farCollar' : 'far', farZ),
      near: sprite(footed ? 'nearCollar' : 'near', nearZ),
      snow: sprite('snow', nearZ + 0.2),
      glow: sprite('glow', nearZ + 0.1),
      farZ,
      nearZ,
      nearNow: nearZ,
    };
    piece.glow.label = 'emissive';
    piece.glow.blendMode = 'add';
    this.pieces.set(key, piece);
    this.fade(piece);
    this.dim(piece);
    // the tile down the line towards the camera shares the crossing's room in front
    if (site.below === 'line') this.resort(x, y, site.dir);
  }
  /** Whether a line crosses under the tile next to (x, y) up the screen. */
  private depths(x: number, y: number, site: TubeSite) {
    const { dir, below, hall } = site,
      before = this.pieces.get(dir ? tileKey(x - 1, y) : tileKey(x, y - 1))?.site,
      base = depthKey(x, y);
    let far = base + FAR_LAYER,
      near = base + NEAR_LAYER;
    if (below === 'line') {
      far = base + OVER_FAR;
      near = base + OVER_NEAR;
    } else if (before?.below === 'line' && before.dir === dir) far = base - 100 + OVER_FAR;
    if (hall !== undefined) {
      far = Math.max(far, hall + 1);
      near = Math.max(near, hall + 2);
    }
    return { farZ: far, nearZ: near };
  }
  /** Sort the piece after (x, y) along the line anew: a crossing came or went here. */
  private resort(x: number, y: number, dir: TubeDir) {
    const p = this.pieces.get(dir ? tileKey(x + 1, y) : tileKey(x, y + 1));
    if (!p || p.site.dir !== dir) return;
    ({ farZ: p.farZ, nearZ: p.nearZ } = this.depths(p.x, p.y, p.site));
    p.far.zIndex = p.farZ;
    if (p.pylon) p.pylon.zIndex = p.farZ - 0.5;
    this.raise(p, p.nearZ);
  }
  private raise(p: Piece, z: number) {
    p.nearNow = z;
    p.near.zIndex = z;
    p.glow.zIndex = z + 0.1;
    p.snow.zIndex = z + 0.2;
  }
  /**
   * Seat the piece on ground that climbs: `from` and `to` are the ground's height, world px down,
   * at the two ends of its tile along the line. The pylon stays upright.
   */
  seat(x: number, y: number, foot: number, from: number, to: number) {
    const p = this.pieces.get(tileKey(x, y));
    if (!p) return;
    const skew = Math.atan(((to - from) / HALF_W) * (p.site.dir ? 1 : -1)),
      mid = foot + (from + to) / 2;
    for (const s of parts(p)) {
      s.position.y = mid;
      if (s === p.pylon) continue;
      s.skew.y = skew;
      s.scale.x = 1 / SS / Math.cos(skew);
    }
  }
  remove(x: number, y: number) {
    const key = tileKey(x, y),
      p = this.pieces.get(key);
    if (!p) return;
    for (const s of parts(p)) s.destroy();
    this.pieces.delete(key);
    this.moved.delete(p);
    this.wanted.delete(p);
    if (p.site.below === 'line') this.resort(x, y, p.site.dir);
  }
  has(x: number, y: number) {
    return this.pieces.has(tileKey(x, y));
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
      const p = this.pieces.get(dx ? tileKey(k, Math.round(y)) : tileKey(Math.round(x), k));
      if (p && p.site.dir === dx) touched.push(p);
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
