import { Container, Sprite, Texture } from 'pixi.js';
import { MAGLEV_BEAM, paintRaisedBeam } from '../art/trackIllustrated';
import { tubePainter, UP, type TubeDir } from '../art/tubeArt';
import { depthKey } from '../engine/iso';
import { UPPER } from '../world/clearance';
import { setOwnTint } from './atmosphere';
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
  /** the ground its post stands on; undefined where none stands: a line or a road runs below */
  foot?: number;
  /** the post stands in water */
  wet?: boolean;
  /** the height of what lies under it: the ground, or the railway's bed */
  ground: number;
  /** a railway crosses below: the beam is over its trains and wires */
  over: boolean;
}

const W = 72,
  DOWN = 26,
  SS = 4;
/** How far under its running surface the beam's underside is, tiles. */
const UNDER = MAGLEV_BEAM.top - MAGLEV_BEAM.flange - MAGLEV_BEAM.web - MAGLEV_BEAM.ledge;

const textures = new Map<string, { texture: Texture; oy: number; h: number }>();
/** The picture of a site, whose lowest point is at `base`; the shapes repeat along every overpass. */
function picture(site: BeamSite, base: number) {
  if (typeof document === 'undefined') return null;
  const lifts = site.heights.map((h) => h - base),
    foot = site.foot === undefined ? undefined : site.foot - base,
    key = [site.dir, site.wet, foot?.toFixed(1), ...lifts.map((l) => l.toFixed(1))].join();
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
  if (foot !== undefined)
    tubePainter(c, site.dir, W / 2, oy - foot).post(
      !!site.wet,
      UNDER + (lift(0) - foot) / UP,
      [0.085, 0.17],
    );
  paintRaisedBeam(c, site.dir, W / 2, oy, lift);
  made = { texture: Texture.from({ resource: cv, autoGenerateMipmaps: true }), oy, h };
  textures.set(key, made);
  return made;
}

interface Piece {
  site: BeamSite;
  sprite: Sprite;
  z: number;
}
const tileKey = (x: number, y: number) => y * 65536 + x;

/** The raised guideways in each objects layer, for the trains that ride them. */
export const layerBeams = new WeakMap<Container, RaisedBeams>();

/** The beam of a site as a sprite, the tile's middle at world px `p` at sea level. */
export function beamSprite(site: BeamSite, p: { x: number; y: number }): Sprite | null {
  const base = Math.min(...site.heights, site.foot ?? Infinity),
    art = picture(site, base);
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
    const piece: Piece = { site, sprite: s, z: NaN };
    this.pieces.set(tileKey(x, y), piece);
    this.sort(x, y);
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
      [x, y] = this.next(x, y, dir);
    }
  }
  remove(x: number, y: number) {
    const key = tileKey(x, y),
      p = this.pieces.get(key);
    if (!p) return;
    p.sprite.destroy();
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
  /** The colour of the guideway's concrete on each tile, as the night has it. */
  tint(of: (x: number, y: number) => number) {
    for (const [k, p] of this.pieces) setOwnTint(p.sprite, of(k % 65536, Math.floor(k / 65536)));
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
