/**
 * What moves in the sand desert: sand smoking off the crests of the dunes when it blows, a dust
 * devil that wanders over the open ground now and then, and a lizard that darts from one rest to the
 * next. Few sprites, picture only; none of it moves for a player who asked for less motion.
 */
import { ImageSource, Sprite, Texture, type Container } from 'pixi.js';
import { depthKey, tileToWorld, worldToTile } from '../../engine/iso';
import type { WindLevel, WindState } from '../../sim/wind';
import { setOwnTint } from '../atmosphere';
import { lot } from '../lifeMotion';
import { bendAt, desertAt, newSpot } from './desertLand';
import { alongWind, crestAt, fromWind, GREAT, newCrest } from './dunes';

/** Stretches of crest that smoke at once, and the veils on each. */
const SMOKES: Record<WindLevel, number> = { calm: 0, breeze: 5, windy: 12, storm: 18 };
const VEILS = 4;
/** Tiles between two veils along a crest, and the least height of a crest that smokes. */
const VEIL_GAP = 0.3,
  HIGH = 0.42;
/** A dust devil comes every so many seconds, for so long. */
const DEVIL_EVERY = 46,
  DEVIL_LASTS = 19;
const PUFFS = 11;
/** World px a dust devil stands high. */
const TALL = 58;
const LIZARDS = 2;
/** Seconds a lizard rests, about, and is on its way, and the tiles it covers. */
const REST = 4.2,
  DART = 0.42,
  WAY = 0.55;

interface View {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface DuneGround {
  /** open sand of the desert with nothing built on it and no other level beside it */
  level(x: number, y: number): boolean;
  /** open sand of the desert with nothing on it */
  open(x: number, y: number): boolean;
  /** where a tile's ground is, world px */
  surface(x: number, y: number): { x: number; y: number };
  /** the world point of the map's first tile */
  origin(): { x: number; y: number };
  lizard(): Texture | null;
}

const spot = newSpot(),
  crest = newCrest();

/**
 * The point (map tiles) of a high crest near map point (x, y), at `shift` tiles along it, or null
 * where the dunes are low. `origin` is the world point of the map's first tile.
 */
export function crestNear(
  origin: { x: number; y: number },
  x: number,
  y: number,
  shift = 0,
): { x: number; y: number; height: number } | null {
  const wx = x + origin.x,
    wy = y + origin.y,
    [a, b] = alongWind(wx, wy),
    across = b + shift,
    n = Math.round((a + bendAt(wx, wy)) / GREAT.gap);
  let at = a,
    height = 0,
    off = 0;
  // the rows are bent, so the crest is closed in on
  for (let k = 0; k < 4; k++) {
    const [cx, cy] = fromWind(at, across),
      power = desertAt(cx, cy, 9, spot).dunes;
    crestAt(GREAT, n, across, power, crest);
    height = crest.height;
    off = Math.abs(crest.at - bendAt(cx, cy) - at);
    at = crest.at - bendAt(cx, cy);
  }
  if (height < HIGH || off > 0.05) return null;
  const [cx, cy] = fromWind(at, across);
  return { x: cx - origin.x, y: cy - origin.y, height };
}

/** How a veil of sand stands at `k`, 0 to 1 of its life: it is torn off, drawn out, and gone. */
export function veilAt(k: number) {
  const rise = Math.min(1, k / 0.2),
    fall = Math.max(0, 1 - Math.max(0, k - 0.3) / 0.7);
  return { cover: rise * fall * fall, long: 0.4 + 0.8 * Math.sqrt(k) };
}

const textureOf = (c: HTMLCanvasElement) =>
  new Texture({
    source: new ImageSource({ resource: c, scaleMode: 'linear', autoGenerateMipmaps: true }),
  });
const ease = (t: number) => Math.sin(Math.max(0, Math.min(1, t)) * 1.571) ** 2;
/** A veil: threads of sand that leave a crest at the left and thin out to the right. */
function veilCanvas(variant: number) {
  const w = 112,
    h = 40,
    c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!,
    image = g.createImageData(w, h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const u = x / w;
      let a = 0;
      for (let q = 0; q < 9; q++) {
        const from = 10 + 20 * lot(q, variant, 701),
          mid = from - u * (3 + 9 * lot(q, variant, 702)) + 1.6 * Math.sin(u * 9 + q * 2.1),
          wide = 3 + u * 9 * (0.5 + lot(q, variant, 703)),
          far = 0.45 + 0.55 * lot(q, variant, 704),
          d = (y - mid) / wide;
        if (u < far) a += Math.exp(-d * d) * (1 - u / far) ** 1.2 * 0.2;
      }
      const k = (y * w + x) * 4;
      image.data.set(
        [
          255,
          255,
          255,
          // (gone before the edge of the picture on every side)
          205 *
            Math.min(1, a) *
            ease(x / 30) *
            ease((w - x) / 30) *
            ease(y / 12) *
            ease((h - y) / 12),
        ],
        k,
      );
    }
  g.putImageData(image, 0, 0);
  return c;
}
/** A puff of dust with a torn rim, denser below. */
function puffCanvas() {
  const w = 96,
    h = 48,
    c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  for (let q = 0; q < 34; q++) {
    const a = lot(q, 1, 711) * 6.283,
      d = Math.sqrt(lot(q, 2, 711)),
      x = w / 2 + Math.cos(a) * d * w * 0.34,
      y = h / 2 + Math.sin(a) * d * h * 0.28,
      r = 5 + 8 * lot(q, 3, 711),
      soft = g.createRadialGradient(x, y, 0, x, y, r);
    soft.addColorStop(0, 'rgba(255,255,255,0.44)');
    soft.addColorStop(0.6, 'rgba(255,255,255,0.2)');
    soft.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = soft;
    g.fillRect(x - r, y - r, 2 * r, 2 * r);
  }
  return c;
}

interface Smoke {
  veils: Sprite[];
  run: number;
  /** where its veils leave the crest, map tiles; null in a run that found none */
  from: ({ x: number; y: number; height: number } | null)[];
}
interface Lizard {
  s: Sprite;
  x: number;
  y: number;
  /** the way of its next dart, map tiles, and the seconds since it came to rest */
  dx: number;
  dy: number;
  t: number;
  darts: number;
  on: boolean;
}

export class DuneLife {
  private readonly still =
    globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
  private readonly smokes: Smoke[] = [];
  private readonly puffs: Sprite[] = [];
  private readonly lizards: Lizard[] = [];
  private pictures: { veils: Texture[]; puff: Texture } | null = null;
  private devil = { run: -1, x: 0, y: 0 };
  private t = 0;
  /** winter: the sand that flies is as pale as the sand it comes from */
  private cold = false;

  constructor(
    private readonly layer: Container,
    private readonly ground: DuneGround,
  ) {}

  private art() {
    return (this.pictures ??= {
      veils: [0, 1, 2].map((v) => textureOf(veilCanvas(v))),
      puff: textureOf(puffCanvas()),
    });
  }
  private sprite(texture: Texture, ax: number, ay: number, tint = 0xffffff) {
    const s = new Sprite(texture);
    s.anchor.set(ax, ay);
    s.eventMode = 'none';
    s.visible = false;
    this.layer.addChild(s);
    // under the light of the hour
    setOwnTint(s, tint);
    return s;
  }
  /** Where map point (x, y) lies, world px. */
  private point(x: number, y: number) {
    const tx = Math.round(x),
      ty = Math.round(y),
      ground = this.ground.surface(tx, ty),
      middle = tileToWorld(tx, ty),
      p = tileToWorld(x, y);
    return { x: p.x + ground.x - middle.x, y: p.y + ground.y - middle.y };
  }

  /** `dt` seconds on (0 while the game is paused), `view` in world px. */
  update(dt: number, wind: WindState, view: View, cold = false) {
    if (cold !== this.cold) {
      this.cold = cold;
      for (const s of this.smokes) for (const v of s.veils) setOwnTint(v, SMOKE[+cold]);
      this.puffs.forEach((p, k) => setOwnTint(p, dust(k, cold)));
    }
    if (this.still || view.w > 3200) return this.hide();
    this.t += dt;
    this.smoke(wind, view);
    this.whirl(wind, view);
    this.dart(dt, view);
  }

  private smoke(wind: WindState, view: View) {
    const { level, dir, strength } = wind,
      n = SMOKES[level],
      turn = Math.atan2(dir.y * 0.8, dir.x);
    for (let j = n; j < this.smokes.length; j++)
      for (const v of this.smokes[j].veils) v.visible = false;
    for (let j = 0; j < n; j++) {
      const s = (this.smokes[j] ??= { veils: [], run: -1, from: [] }),
        life = 2.4 + 1.5 * lot(j, 1, 721),
        time = this.t + life * lot(j, 2, 721),
        run = Math.floor(time / life);
      if (s.run !== run) {
        s.run = run;
        // some places in the view are tried for a crest
        for (let k = 0; k < 6; k++) {
          const at = worldToTile(
            view.x + view.w * lot(j * 7 + k, run, 723),
            view.y + view.h * lot(j * 7 + k, run, 725),
          );
          for (let q = 0; q < VEILS; q++) {
            const p = crestNear(this.ground.origin(), at.x, at.y, (q - VEILS / 2) * VEIL_GAP);
            s.from[q] = p && this.ground.level(p.x, p.y) ? p : null;
          }
          if (s.from.some(Boolean)) break;
        }
      }
      for (let q = 0; q < VEILS; q++) {
        const from = s.from[q],
          veil = (s.veils[q] ??= this.sprite(
            this.art().veils[(j + q) % 3],
            0.03,
            0.55,
            SMOKE[+this.cold],
          ));
        veil.visible = !!from;
        if (!from) continue;
        const k = (time / life - run + lot(j, q, 727) * 0.25) % 1,
          { cover, long } = veilAt(k),
          p = this.point(from.x, from.y),
          size = (0.26 + 0.3 * strength) * long * (0.8 + 0.4 * lot(q, run + j, 729));
        veil.position.set(p.x, p.y - 1.5);
        veil.rotation = turn;
        veil.scale.set(size, size * 0.8 * (dir.x < 0 ? -1 : 1));
        veil.alpha = cover * Math.min(1, 0.5 + 0.7 * strength) * Math.min(1, from.height * 1.6);
        veil.zIndex = depthKey(from.x, from.y, 14);
      }
    }
  }

  private whirl(wind: WindState, view: View) {
    const run = Math.floor(this.t / DEVIL_EVERY),
      time = this.t - run * DEVIL_EVERY,
      up = wind.level === 'calm' ? 0 : Math.min(1, time / 2.5, (DEVIL_LASTS - time) / 3.5);
    if (up <= 0) {
      for (const p of this.puffs) p.visible = false;
      return;
    }
    const d = this.devil;
    if (d.run !== run) {
      d.run = run;
      d.x = NaN;
      for (let k = 0; k < 14; k++) {
        const at = worldToTile(
          view.x + view.w * (0.15 + 0.7 * lot(k, run, 731)),
          view.y + view.h * (0.2 + 0.65 * lot(k, run, 733)),
        );
        if (!this.ground.open(at.x, at.y)) continue;
        d.x = at.x;
        d.y = at.y;
        break;
      }
    }
    if (Number.isNaN(d.x)) return;
    // it goes with the wind, swaying across its way
    const gone = time * (0.12 + 0.3 * wind.strength),
      sway = 0.35 * Math.sin(time * 0.9) + 0.2 * Math.sin(time * 2.1 + 1),
      x = d.x + wind.tile.x * gone - wind.tile.y * sway,
      y = d.y + wind.tile.y * gone + wind.tile.x * sway,
      seen = this.ground.open(x, y),
      p = this.point(x, y);
    for (let k = 0; k < PUFFS; k++) {
      const s = (this.puffs[k] ??= this.sprite(this.art().puff, 0.5, 0.5, dust(k, this.cold))),
        f = k / (PUFFS - 1),
        turn = time * (7.5 - 3 * f) + k * 1.9,
        wide = (0.13 + 0.27 * f ** 1.4 + (k === 0 ? 0.2 : 0)) * (0.6 + 0.4 * up);
      s.visible = seen;
      if (!seen) continue;
      s.position.set(
        p.x +
          Math.cos(turn) * (1 + 4.5 * f) +
          wind.dir.x * f * f * 9 +
          3 * f * Math.sin(time * 1.3),
        p.y - 1 - f * TALL * up + Math.sin(turn) * (0.5 + 2 * f),
      );
      s.scale.set(wide, wide * (0.95 + 0.5 * f));
      s.rotation = 0.24 * Math.sin(turn);
      s.alpha = up * (1 - 0.5 * f);
      s.zIndex = depthKey(x, y, 13) + k * 0.001;
    }
  }

  private dart(dt: number, view: View) {
    const texture = this.ground.lizard();
    if (!texture) return;
    // from further off it is too small to be seen
    const near = view.w < 1300;
    for (let j = 0; j < LIZARDS; j++) {
      const l = (this.lizards[j] ??= {
        ...{ s: this.sprite(texture, 0.5, 0.5), x: 0, y: 0, dx: 0, dy: 0 },
        ...{ t: 0, darts: 0, on: false },
      });
      l.s.visible = near && l.on;
      if (!near) continue;
      const at = tileToWorld(l.x, l.y),
        inside = at.x > view.x && at.x < view.x + view.w && at.y > view.y && at.y < view.y + view.h;
      if (!l.on || l.darts > 7 || !inside || !this.ground.open(l.x, l.y)) {
        // another one, somewhere in the view
        const n = Math.floor(this.t * 3) + j * 911,
          to = worldToTile(view.x + view.w * lot(n, 1, 741), view.y + view.h * lot(n, 2, 741));
        l.on = this.ground.open(to.x, to.y);
        l.x = to.x;
        l.y = to.y;
        l.darts = 0;
        l.t = 0;
        l.dx = NaN;
        l.s.visible = false;
        continue;
      }
      const seed = l.darts + Math.floor(l.x * 97) * 13;
      if (Number.isNaN(l.dx)) {
        // painted running down to the left; the mirror gives the other way
        const left = lot(seed, j, 743) < 0.5,
          way = WAY * (0.6 + 0.8 * lot(seed, j, 745));
        l.dx = (left ? 0.12 : 1) * way;
        l.dy = (left ? 1 : 0.12) * way;
      }
      l.t += dt;
      const rest = REST * (0.4 + 1.2 * lot(seed, j, 747)),
        k = Math.max(0, Math.min(1, (l.t - rest) / DART)),
        x = l.x + l.dx * k,
        y = l.y + l.dy * k,
        p = this.point(x, y),
        // the tail goes from side to side as it runs, and it bobs its head at rest
        run = k > 0 && k < 1;
      l.s.position.set(p.x, p.y);
      l.s.scale.x = l.dx > l.dy ? -1 : 1;
      l.s.rotation = run ? 0.16 * Math.sin(l.t * 52) : 0;
      l.s.alpha = Math.min(1, l.darts || l.t > 0.6 ? 1 : l.t / 0.6);
      l.s.zIndex = depthKey(x, y, 4);
      if (k < 1) continue;
      l.x = x;
      l.y = y;
      l.dx = NaN;
      l.t = 0;
      l.darts++;
    }
  }

  /** None is seen, from far off. */
  hide() {
    for (const s of this.smokes) for (const v of s.veils) v.visible = false;
    for (const p of this.puffs) p.visible = false;
    for (const l of this.lizards) l.s.visible = false;
  }
}
/** Sand in the air is paler than on the ground. */
/** Each in the warm seasons, and in winter. */
const SMOKE = [0xfff0c8, 0xf2e8d2],
  DUST = [0xe9c78c, 0xd8c8a8],
  DUST_DARK = [0xbd8e54, 0xa8957a];
const dust = (k: number, cold: boolean) => (k % 3 === 1 ? DUST_DARK : DUST)[+cold];
