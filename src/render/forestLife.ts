/** What moves in the woods besides leaves and game: the smoke of the charcoal burners' kilns. Picture only. */
import { BufferImageSource, Container, Sprite, Texture } from 'pixi.js';
import { worldToTile } from '../engine/iso';
import type { WindState } from '../sim/wind';
import { gustAt } from './lifeMotion';

/** Puffs of one kiln, and seconds each lives. */
const PUFFS = 9,
  LIFE = 6.5;
/** The hole of a kiln over its foot, world px. */
const HOLE = -25;
/** Seconds between two looks at which kilns stand, and tiles the view moves before they are asked again. */
const LOOK = 1.5,
  MOVED = 3;

/** Where puff `n` of a kiln is `t` seconds on: how far up and along, how large, and how thick. */
export function puffAt(n: number, t: number, wind: number, gust: number) {
  const age = (((t + (n * LIFE) / PUFFS) % LIFE) + LIFE) % LIFE,
    f = age / LIFE;
  return {
    up: 30 * f * (1 - 0.45 * wind) + 4 * f * (1 - f),
    along: (4 + 60 * wind) * Math.pow(f, 1.5) * (0.6 + 0.7 * gust),
    size: 4 + 15 * f,
    alpha: 0.5 * Math.min(1, f * 7) * Math.pow(1 - f, 1.2),
  };
}

function white(w: number, h: number, alpha: (x: number, y: number) => number) {
  const data = new Uint8Array(w * h * 4);
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      const a = Math.max(0, Math.min(1, alpha(((i + 0.5) / w) * 2 - 1, (j + 0.5) / h)));
      data.fill(Math.round(255 * a), (j * w + i) * 4, (j * w + i) * 4 + 4);
    }
  return new Texture({
    source: new BufferImageSource({
      resource: data,
      width: w,
      height: h,
      alphaMode: 'premultiplied-alpha',
      scaleMode: 'linear',
    }),
  });
}

interface View {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface ForestHost {
  /** where the kilns stand now, world px */
  kilns(): { x: number; y: number }[];
}

export class ForestLife {
  readonly root = new Container({ label: 'forest-life' });
  /** it takes the hour's colour */
  readonly smoke = new Container();
  private readonly still =
    globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
  private readonly puffs: Sprite[] = [];
  private kilns: { x: number; y: number }[] = [];
  private found: { x: number; y: number; w: number } | null = null;
  private art: Texture | null = null;
  private since = LOOK;
  private t = 0;

  constructor(private readonly host: ForestHost) {
    this.root.addChild(this.smoke);
  }

  private picture() {
    return (this.art ??= white(32, 32, (x, y) => (1 - Math.hypot(x, y * 2 - 1)) * 1.3));
  }

  /** `dt` seconds on (0 while paused). */
  update(dt: number, wind: WindState, view: View) {
    this.root.visible = true;
    if (!this.still) this.t += dt;
    this.since += dt;
    const middle = worldToTile(view.x + view.w / 2, view.y + view.h / 2),
      { found } = this,
      moved =
        !found || Math.hypot(found.x - middle.x, found.y - middle.y) > MOVED || found.w !== view.w;
    if (moved || this.since >= LOOK) {
      this.since = 0;
      this.found = { ...middle, w: view.w };
      this.kilns = this.host
        .kilns()
        .filter(
          (k) =>
            k.x > view.x - 80 &&
            k.x < view.x + view.w + 80 &&
            k.y > view.y - 20 &&
            k.y < view.y + view.h + 80,
        );
    }
    this.drawSmoke(wind);
  }

  private drawSmoke(wind: WindState) {
    let n = 0;
    for (const k of this.kilns) {
      const gust = gustAt(wind.strength, wind.dir, k.x, k.y, this.t);
      for (let i = 0; i < PUFFS; i++, n++) {
        const s = (this.puffs[n] ??= this.smoke.addChild(new Sprite(this.picture()))),
          p = puffAt(i, this.t, wind.strength, gust);
        s.visible = true;
        s.anchor.set(0.5);
        s.tint = i % 3 ? 0xd9d8d2 : 0xb9bbb8;
        s.alpha = p.alpha;
        s.setSize(p.size, p.size * 0.8);
        s.position.set(
          k.x + wind.dir.x * p.along + Math.sin(this.t * 0.8 + i * 1.7) * p.up * 0.06,
          k.y + HOLE - p.up + wind.dir.y * p.along * 0.4,
        );
      }
    }
    for (; n < this.puffs.length; n++) this.puffs[n].visible = false;
  }

  /** Seen from far off there is none of it. */
  rest() {
    this.root.visible = false;
  }
}
