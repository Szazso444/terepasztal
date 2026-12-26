import { Container, Sprite, Texture } from 'pixi.js';
import { MAGLEV_BEAM, paintRaisedBeam } from '../art/trackIllustrated';
import { tubePainter, UP, type TubeDir } from '../art/tubeArt';
import { depthKey, HALF_H, HALF_W } from '../engine/iso';
import { UPPER } from '../world/clearance';
import { setOwnTint } from './atmosphere';
import { snowTint } from './guidewayExtras';
import { FAR_LAYER, OVER_FAR } from './hyperTube';

/*
 * The Maglev Guideway where it stands off the ground: on its ramps and over the railway it crosses.
 * There the beam is in the objects layer, not with the tracks: what runs below is lower than the beam
 * at every point, so the beam is drawn over it, and what rides on it is drawn over the beam (`ride`).
 * What stands beside the line sorts by its own tile, as beside the tube (`hyperTube.ts`).
 */

/** What one tile of raised guideway is drawn from. Heights are world px over sea level. */
export interface BeamSite {
  dir: TubeDir;
  /** the bed's height at even steps along the tile, from its one end to the other */
  heights: readonly number[];
  /** the ground its post stands on; undefined where none can, on a road */
  foot?: number;
  /** the post stands in water */
  wet?: boolean;
  /** the height of what lies under it: the ground, or the railway's bed */
  ground: number;
  /** a railway crosses below: the beam is over its trains and wires */
  over: boolean;
  /** the guideway stops at the tile's edge down the line, towards the camera, or up it */
  ends?: { down?: boolean; up?: boolean };
}
/** How far from the middle of its tile the pier under an end stands, and beside a line below. */
const END_PIER = 0.36,
  END_BESIDE = 0.45;
/** Where along the tile its piers stand. */
function piers({ foot, over, ends }: BeamSite): number[] {
  if (foot === undefined) return [];
  const at = over ? END_BESIDE : END_PIER,
    out = [...(ends?.up ? [-at] : []), ...(ends?.down ? [at] : [])];
  return out.length || over ? out : [0];
}

const W = 72,
  DOWN = 26,
  SS = 4;
/** How far under its running surface the beam's underside is, tiles. */
const UNDER = MAGLEV_BEAM.top - MAGLEV_BEAM.flange - MAGLEV_BEAM.web - MAGLEV_BEAM.ledge;

const textures = new Map<string, { texture: Texture; oy: number; h: number }>();
/** The picture of a site, whose lowest point is at `base`; the shapes repeat along every overpass. */
function picture(site: BeamSite, base: number, snow = false) {
  if (typeof document === 'undefined') return null;
  const lifts = site.heights.map((h) => h - base),
    foot = site.foot === undefined ? undefined : site.foot - base,
    key = [
      snow,
      site.dir,
      site.wet,
      ...piers(site),
      site.ends?.down,
      foot?.toFixed(1),
      ...lifts.map((l) => l.toFixed(1)),
    ].join();
  let made = textures.get(key);
  if (made) return made;
  const top = Math.max(...lifts) + (MAGLEV_BEAM.top + MAGLEV_BEAM.kerbUp) * UP,
    oy = Math.ceil(top) + 20,
    h = oy + DOWN;
  const cv = document.createElement('canvas');
  cv.width = W * SS;
  cv.height = h * SS;
  const c = cv.getContext('2d')!;
  c.scale(SS, SS);
  const n = lifts.length - 1,
    lift = (t: number) => {
      const u = Math.min(n, Math.max(0, (t + 0.5) * n)),
        i = Math.min(n - 1, Math.floor(u));
      return lifts[i] + (lifts[i + 1] - lifts[i]) * (u - i);
    };
  if (foot !== undefined && !snow)
    for (const t of piers(site))
      tubePainter(
        c,
        site.dir,
        W / 2 + t * (site.dir ? HALF_W : -HALF_W),
        oy - foot + t * HALF_H,
      ).post(!!site.wet, UNDER + (lift(t) - foot) / UP, [0.085, 0.17]);
  paintRaisedBeam(c, site.dir, W / 2, oy, lift, snow ? 'snow' : site.ends?.down ? 'end' : 'whole');
  made = { texture: Texture.from({ resource: cv, autoGenerateMipmaps: true }), oy, h };
  textures.set(key, made);
  return made;
}

interface Piece {
  site: BeamSite;
  sprite: Sprite;
  /** the snow on it, once any lay */
  snow: Sprite | null;
  at: { x: number; y: number };
  tint: number;
  z: number;
}
const tileKey = (x: number, y: number) => y * 65536 + x;

/** The raised guideways in each objects layer, for the trains that ride them. */
export const layerBeams = new WeakMap<Container, RaisedBeams>();

/** The beam of a site as a sprite, the tile's middle at world px `p` at sea level. */
export function beamSprite(
  site: BeamSite,
  p: { x: number; y: number },
  snow = false,
): Sprite | null {
  const base = Math.min(...site.heights, site.foot ?? Infinity),
    art = picture(site, base, snow);
  if (!art) return null;
  const s = new Sprite({ texture: art.texture, cullable: true });
  s.anchor.set(0.5, art.oy / art.h);
  s.scale.set(1 / SS);
  s.position.set(p.x, p.y - base);
  return s;
}

export class RaisedBeams {
  private readonly pieces = new Map<number, Piece>();
  constructor(private readonly layer: Container) {
    layerBeams.set(layer, this);
  }
  /** Stand the beam of tile (x, y), whose middle is at world px `p` at sea level; undefined: none. */
  set(
    x: number,
    y: number,
    p: { x: number; y: number },
    site: BeamSite | undefined,
    tint = 0xffffff,
  ) {
    this.remove(x, y);
    if (!site) return;
    const s = beamSprite(site, p);
    if (!s) return;
    this.layer.addChild(s);
    setOwnTint(s, tint);
    const piece: Piece = { site, sprite: s, snow: null, at: p, tint, z: NaN };
    this.pieces.set(tileKey(x, y), piece);
    this.sort(x, y);
    this.whiten(piece);
  }
  private snowed = 0;
  /** How much snow lies, 0 to 1. */
  setSnow(snow: number) {
    if (snow === this.snowed) return;
    this.snowed = snow;
    for (const p of this.pieces.values()) this.whiten(p);
  }
  private whiten(p: Piece) {
    if (this.snowed > 0 && !p.snow) {
      p.snow = beamSprite(p.site, p.at, true);
      if (p.snow) {
        this.layer.addChild(p.snow);
        p.snow.zIndex = p.z + 0.4;
        setOwnTint(p.snow, snowTint(p.tint));
      }
    }
    if (p.snow) {
      p.snow.alpha = this.snowed;
      p.snow.visible = this.snowed > 0;
    }
  }
  private next(x: number, y: number, dir: TubeDir): [number, number] {
    return dir ? [x + 1, y] : [x, y + 1];
  }
  /**
   * Over a railway the beam lies over trains that reach far in front of it, and each tile of it lies
   * over the one before it down the line, whose end it covers.
   */
  private sort(x: number, y: number) {
    for (;;) {
      const p = this.pieces.get(tileKey(x, y));
      if (!p) return;
      const { dir, over } = p.site,
        before = this.pieces.get(dir ? tileKey(x - 1, y) : tileKey(x, y - 1)),
        z = Math.max(
          depthKey(x, y) + (over ? OVER_FAR : FAR_LAYER),
          before?.site.dir === dir ? before.z + 1 : -Infinity,
        );
      if (z === p.z) return;
      p.z = p.sprite.zIndex = z;
      if (p.snow) p.snow.zIndex = z + 0.4;
      [x, y] = this.next(x, y, dir);
    }
  }
  remove(x: number, y: number) {
    const key = tileKey(x, y),
      p = this.pieces.get(key);
    if (!p) return;
    p.sprite.destroy();
    p.snow?.destroy();
    this.pieces.delete(key);
    this.sort(...this.next(x, y, p.site.dir));
  }
  has(x: number, y: number) {
    return this.pieces.has(tileKey(x, y));
  }
  /** How high over the ground the roof of a maglev on the beam of tile (x, y) is, tiles; 0: none. */
  roof(x: number, y: number) {
    const site = this.pieces.get(tileKey(x, y))?.site;
    return site ? (Math.max(...site.heights) - site.ground) / UP + UPPER.maglev.top : 0;
  }
  /**
   * How high over the sea the roof of a maglev passing (x, y) is, world px: on its place on the
   * beam and on the middle of the tile, whichever is higher; undefined off the beam.
   */
  roofAt(x: number, y: number): number | undefined {
    const tx = Math.round(x),
      ty = Math.round(y),
      site = this.pieces.get(tileKey(tx, ty))?.site;
    if (!site) return undefined;
    const n = site.heights.length - 1,
      height = (t: number) => {
        const u = (t + 0.5) * n,
          i = Math.min(n - 1, Math.floor(u));
        return site.heights[i] + (site.heights[i + 1] - site.heights[i]) * (u - i);
      };
    return Math.max(height(site.dir ? x - tx : y - ty), height(0)) + UPPER.maglev.top * UP;
  }
  /** The colour of the guideway's concrete on each tile, as the night has it. */
  tint(of: (x: number, y: number) => number) {
    for (const [k, p] of this.pieces) {
      p.tint = of(k % 65536, Math.floor(k / 65536));
      setOwnTint(p.sprite, p.tint);
      if (p.snow) setOwnTint(p.snow, snowTint(p.tint));
    }
  }
  /**
   * The depth of a car whose middle is at (x, y), `half` long either way along `angle`, `own` its
   * depth by itself: over the beam of every raised tile it reaches into.
   */
  ride(x: number, y: number, angle: number, half: number, own: number) {
    if (!this.pieces.size) return own;
    const cos = Math.cos(angle),
      sin = Math.sin(angle),
      steps = Math.ceil(half * 2 + 1);
    let z = own;
    for (let i = -steps; i <= steps; i++) {
      const d = (i / steps) * (half + 0.45),
        p = this.pieces.get(tileKey(Math.round(x + cos * d), Math.round(y + sin * d)));
      if (p && (Math.abs(cos) > 0.7 ? 1 : 0) === p.site.dir) z = Math.max(z, p.z + 1);
    }
    return z;
  }
}
