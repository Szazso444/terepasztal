/**
 * Dust in the red country: low soft clouds that a gust lifts off the open ground and carries a few
 * tiles before they thin out. None in a calm, on built ground, or for a player who asked for less
 * motion.
 */
import { ImageSource, Sprite, Texture, type Container } from 'pixi.js';
import { depthKey, tileToWorld, worldToTile } from '../../engine/iso';
import type { WindLevel, WindState } from '../../sim/wind';
import { lot } from '../lifeMotion';

const CLOUDS: Record<WindLevel, number> = { calm: 0, breeze: 5, windy: 12, storm: 20 };
const DUST = 0xf2c39c;
/** A cloud's picture, canvas px. */
const W = 128,
  H = 64;

interface View {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** How a cloud stands at `k`, 0 where it rises to 1 where it is gone: its cover and its size. */
export function cloudAt(k: number) {
  const rise = Math.min(1, k / 0.25),
    fall = 1 - Math.max(0, (k - 0.35) / 0.65);
  return { cover: rise * rise * (3 - 2 * rise) * fall * fall, size: 0.45 + 0.75 * Math.sqrt(k) };
}

/** Billows with a dense foot that trails off behind. */
function cloudCanvas() {
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  for (let q = 0; q < 26; q++) {
    const u = lot(q, 1, 611),
      r = 7 + 13 * lot(q, 2, 611) * (0.5 + 0.5 * u),
      x = 22 + u * (W - 46),
      y = H - r - 3 - (0.2 + 0.8 * u) * 16 * lot(q, 3, 611),
      soft = g.createRadialGradient(x, y, 0, x, y, r);
    soft.addColorStop(0, 'rgba(255,255,255,0.3)');
    soft.addColorStop(0.55, 'rgba(255,255,255,0.16)');
    soft.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = soft;
    g.fillRect(x - r, y - r, 2 * r, 2 * r);
  }
  return c;
}

interface Cloud {
  s: Sprite;
  /** which of its runs this is, and the tile point it rose from */
  run: number;
  x: number;
  y: number;
}

export class DustDrift {
  private readonly still =
    globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
  private readonly clouds: Cloud[] = [];
  /** 0 by day to 1 at deep night: dust that no light falls on is hardly seen */
  night = 0;
  private picture: Texture | null = null;
  private t = 0;

  constructor(
    private readonly layer: Container,
    /** a point in tiles is open red ground with nothing built on it */
    private readonly open: (x: number, y: number) => boolean,
    private readonly surface: (x: number, y: number) => { x: number; y: number },
  ) {}

  /** `dt` seconds on (0 while the game is paused), `view` in world px. */
  update(dt: number, wind: WindState, view: View) {
    this.t += dt;
    const { strength: s, level, dir, tile } = wind,
      n = this.still || view.w > 4000 ? 0 : CLOUDS[level];
    for (let j = n; j < this.clouds.length; j++) this.clouds[j].s.visible = false;
    for (let j = 0; j < n; j++) {
      const c = (this.clouds[j] ??= this.cloud()),
        life = 2.6 + 1.8 * lot(j, 1, 613),
        time = this.t + life * lot(j, 2, 613),
        run = Math.floor(time / life),
        k = time / life - run,
        way = k * life * (0.5 + 1.5 * s),
        { cover, size } = cloudAt(k);
      if (c.run !== run) {
        // it rises somewhere in the view and keeps to its spot while the camera moves on
        const at = worldToTile(
          view.x + view.w * lot(j, run, 617),
          view.y + view.h * lot(j, run, 619),
        );
        c.run = run;
        c.x = at.x;
        c.y = at.y;
      }
      const x = c.x + tile.x * way,
        y = c.y + tile.y * way;
      c.s.visible = this.open(x, y) && this.open(c.x, c.y);
      if (!c.s.visible) continue;
      const tx = Math.round(x),
        ty = Math.round(y),
        ground = this.surface(tx, ty),
        middle = tileToWorld(tx, ty),
        p = tileToWorld(x, y),
        wide = (0.3 + 0.32 * s) * size * (0.75 + 0.5 * lot(j, run, 627));
      c.s.position.set(p.x + ground.x - middle.x, p.y + ground.y - middle.y);
      c.s.scale.set(dir.x < 0 ? -wide : wide, wide * 0.9);
      c.s.alpha = cover * (0.55 + 0.6 * s) * (1 - 0.65 * this.night);
      c.s.zIndex = depthKey(x, y, 12);
    }
  }

  /** None is seen, from far off. */
  hide() {
    for (const c of this.clouds) c.s.visible = false;
  }

  private cloud(): Cloud {
    this.picture ??= new Texture({
      source: new ImageSource({
        resource: cloudCanvas(),
        scaleMode: 'linear',
        autoGenerateMipmaps: true,
      }),
    });
    const s = new Sprite(this.picture);
    s.anchor.set(0.5, 0.94);
    s.tint = DUST;
    s.eventMode = 'none';
    this.layer.addChild(s);
    return { s, run: -1, x: 0, y: 0 };
  }
}
