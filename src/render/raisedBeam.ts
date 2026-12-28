import { Container, Sprite, Texture } from 'pixi.js';
import { MAGLEV_BEAM, paintRaisedBeam } from '../art/trackIllustrated';
import { tubePainter, UP, type TubeDir } from '../art/tubeArt';
import { depthKey, HALF_H, HALF_W, type Vec2 } from '../engine/iso';
import { UPPER } from '../world/clearance';
import { setOwnTint } from './atmosphere';
import { cutSprite } from './cutPicture';
import { snowTint } from './guidewayExtras';
import { bothBelow, CAR_OVER, RIDE_OVER, RIDE_REACH, type Below } from './rideDepth';
import { FAR_LAYER, heightAt, OVER_FAR, OVER_RAISED } from './hyperTube';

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
  /** a line crosses below: the beam is over its trains and wires; `raised`: that one is up too */
  over: boolean | 'raised';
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
export const BEAM_UNDER =
  MAGLEV_BEAM.top - MAGLEV_BEAM.flange - MAGLEV_BEAM.web - MAGLEV_BEAM.ledge;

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
  const lift = (t: number) => heightAt(lifts, t);
  if (foot !== undefined && !snow)
    for (const t of piers(site).filter((t) => BEAM_UNDER + (lift(t) - foot) / UP > 0.04))
      tubePainter(
        c,
        site.dir,
        W / 2 + t * (site.dir ? HALF_W : -HALF_W),
        oy - foot + t * HALF_H,
      ).post(!!site.wet, BEAM_UNDER + (lift(t) - foot) / UP, [0.085, 0.17]);
  paintRaisedBeam(c, site.dir, W / 2, oy, lift, snow ? 'snow' : site.ends?.down ? 'end' : 'whole');
  made = { texture: Texture.from({ resource: cv, autoGenerateMipmaps: true }), oy, h };
  textures.set(key, made);
  return made;
}

interface Piece {
  site: BeamSite;
  sprite: Container;
  /** the snow on it, once any lay */
  snow: Container | null;
  at: { x: number; y: number };
  tint: number;
  z: number;
  /** what it shows in on a ramp that goes below, a place in the layer */
  shape: readonly Vec2[] | null;
}
/** Two guideways may cross on a tile, one over the other: a piece is known by its direction too. */
const pieceKey = (x: number, y: number, dir: TubeDir) => (y * 65536 + x) * 2 + dir;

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
  /**
   * Stand the beam of `site` on tile (x, y), whose middle is at world px `p` at sea level, in place
   * of the one that ran the same way.
   */
  set(x: number, y: number, p: { x: number; y: number }, site: BeamSite, tint = 0xffffff) {
    this.remove(x, y, site.dir);
    const s = beamSprite(site, p);
    if (!s) return;
    this.layer.addChild(s);
    setOwnTint(s, tint);
    const piece: Piece = { site, sprite: s, snow: null, at: p, tint, z: NaN, shape: null };
    this.pieces.set(pieceKey(x, y, site.dir), piece);
    this.sort(x, y, site.dir);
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
      const s = beamSprite(p.site, p.at, true);
      p.snow = s && this.layer.addChild(s);
      if (s && p.shape) p.snow = cutSprite(s, p.shape);
      if (p.snow) {
        p.snow.zIndex = p.z + 0.4;
        setOwnTint(p.snow, snowTint(p.tint));
      }
    }
    if (p.snow) {
      p.snow.alpha = this.snowed;
      p.snow.visible = this.snowed > 0;
    }
  }
  /**
   * Over a railway the beam lies over trains that reach far in front of it, and each tile of it lies
   * over the one before it down the line, whose end it covers.
   */
  private sort(x: number, y: number, dir: TubeDir) {
    for (;;) {
      const p = this.pieces.get(pieceKey(x, y, dir));
      if (!p) return;
      const { over } = p.site,
        before = this.pieces.get(dir ? pieceKey(x - 1, y, dir) : pieceKey(x, y - 1, dir)),
        layer = !over ? FAR_LAYER : OVER_FAR + (over === 'raised' ? OVER_RAISED : 0),
        z = Math.max(depthKey(x, y) + layer, before ? before.z + 1 : -Infinity);
      if (z === p.z) return;
      p.z = p.sprite.zIndex = z;
      if (p.snow) p.snow.zIndex = z + 0.4;
      if (dir) x++;
      else y++;
    }
  }
  /** Show the beam along `dir` on tile (x, y) as far as it lies in `shape`, on a ramp that goes below. */
  window(x: number, y: number, dir: TubeDir, shape: readonly Vec2[]) {
    const p = this.pieces.get(pieceKey(x, y, dir));
    if (!p || p.shape) return;
    p.shape = shape;
    p.sprite = cutSprite(p.sprite as Sprite, shape) ?? this.layer.addChild(new Container());
    p.snow = p.snow && cutSprite(p.snow as Sprite, shape);
    setOwnTint(p.sprite, p.tint);
    if (p.snow) setOwnTint(p.snow, snowTint(p.tint));
  }
  /** Take off the beams on tile (x, y), or the one that runs along `dir`. */
  remove(x: number, y: number, dir?: TubeDir) {
    for (const d of dir === undefined ? ([0, 1] as const) : [dir]) {
      const key = pieceKey(x, y, d),
        p = this.pieces.get(key);
      if (!p) continue;
      p.sprite.destroy();
      p.snow?.destroy();
      this.pieces.delete(key);
      if (d) this.sort(x + 1, y, d);
      else this.sort(x, y + 1, d);
    }
  }
  private on(x: number, y: number): Piece[] {
    return ([0, 1] as const).flatMap((d) => this.pieces.get(pieceKey(x, y, d)) ?? []);
  }
  has(x: number, y: number) {
    return this.on(x, y).length > 0;
  }
  /** How high over the ground the roof of a maglev on the beam of tile (x, y) is, tiles; 0: none. */
  roof(x: number, y: number) {
    return Math.max(
      0,
      ...this.on(x, y).map(
        ({ site }) => (Math.max(...site.heights) - site.ground) / UP + UPPER.maglev.top,
      ),
    );
  }
  /**
   * How high over the sea the roof of a maglev passing (x, y) is, world px: on its place on the
   * beam and on the middle of the tile, whichever is higher; undefined off the beam.
   */
  roofAt(x: number, y: number): number | undefined {
    const tx = Math.round(x),
      ty = Math.round(y),
      roofs = this.on(tx, ty).map(
        ({ site }) =>
          Math.max(heightAt(site.heights, site.dir ? x - tx : y - ty), heightAt(site.heights, 0)) +
          UPPER.maglev.top * UP,
      );
    return roofs.length ? Math.max(...roofs) : undefined;
  }
  /** The greatest depth the beams over tile (x, y), and cars on them, are drawn at, and their bed. */
  below(x: number, y: number): Below | undefined {
    return this.on(x, y)
      .map(({ site }) => {
        let z = depthKey(x, y) + CAR_OVER;
        for (let d = -Math.ceil(RIDE_REACH); d <= RIDE_REACH; d++) {
          const p = this.pieces.get(site.dir ? pieceKey(x + d, y, 1) : pieceKey(x, y + d, 0));
          if (p) z = Math.max(z, p.z + RIDE_OVER);
        }
        return { z, bed: Math.min(...site.heights) };
      })
      .reduce<Below | undefined>(bothBelow, undefined);
  }
  /** The colour of the guideway's concrete on each tile, as the night has it. */
  tint(of: (x: number, y: number) => number) {
    for (const [k, p] of this.pieces) {
      p.tint = of((k >> 1) % 65536, Math.floor((k >> 1) / 65536));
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
      dir = Math.abs(cos) > 0.7 ? 1 : 0,
      steps = Math.ceil(half * 2 + 1);
    let z = own;
    for (let i = -steps; i <= steps; i++) {
      const d = (i / steps) * (half + 0.45),
        p = this.pieces.get(pieceKey(Math.round(x + cos * d), Math.round(y + sin * d), dir));
      if (p) z = Math.max(z, p.z + 1);
    }
    return z;
  }
}
