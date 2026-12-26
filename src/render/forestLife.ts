/**
 * What moves in the woods besides leaves and game: the smoke of the charcoal burners' kilns, and
 * the light that falls in long gold shafts past the crowns into a clearing when the sun stands low.
 * There is none at noon, when it would hardly be seen and be drawn all the same. Picture only.
 */
import { BufferImageSource, Container, Sprite, Texture } from 'pixi.js';
import { hash2 } from '../engine/rng';
import { worldToTile } from '../engine/iso';
import type { WindState } from '../sim/wind';
import { Biome, Terrain, climateAtIndex, type GameMap } from '../world/tiles';
import { opening } from './land/woods';
import { gustAt } from './lifeMotion';

/** The share of the clearings' tiles that light falls on, and the most shafts at once. */
const SHARE = 0.85,
  MOST = 42;
/** Puffs of one kiln, and seconds each lives. */
const PUFFS = 9,
  LIFE = 6.5;
/** The hole of a kiln over its foot, world px. */
const HOLE = -25;
/** Seconds between two looks at which kilns stand, and tiles the view moves before shafts are found again. */
const LOOK = 1.5,
  MOVED = 3;

/** How strong the shafts are at hour `h`, 0 to 1: strongest an hour or two before the sun is gone. */
export function shaftLight(h: number) {
  const bell = (at: number, wide: number) => Math.max(0, 1 - Math.abs(h - at) / wide);
  return Math.max(Math.min(1, 1.5 * bell(18.4, 2.6)), Math.min(0.85, 1.4 * bell(6.6, 1.9)));
}

/**
 * Whether light falls past trees onto tile (x, y) of `map`: through a gap in a wood's crowns, or on
 * open ground between two parts of a wood.
 */
export function clearing(map: GameMap, x: number, y: number) {
  if (x < 3 || y < 1 || x >= map.w - 1 || y >= map.h - 1) return false;
  const i = y * map.w + x;
  if (climateAtIndex(map, i) !== Biome.Forest) return false;
  if (map.terrain[i] === Terrain.Forest) return opening(map, x, y);
  if (map.terrain[i] !== Terrain.Grass) return false;
  if (hash2(x + map.originX, y + map.originY, map.seed + 3343) > SHARE) return false;
  const wood = (dx: number, dy: number) => map.terrain[i + dy * map.w + dx] === Terrain.Forest;
  return wood(-1, 0) && (wood(0, 1) || wood(1, 0) || wood(0, -1)) && !wood(1, 1);
}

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
  map: GameMap;
  /** nothing is built, laid or paved on the tile, and it is in sight */
  clear(x: number, y: number): boolean;
  surface(x: number, y: number): { x: number; y: number };
  /** where the kilns stand now, world px */
  kilns(): { x: number; y: number }[];
}

export class ForestLife {
  readonly root = new Container({ label: 'forest-life' });
  /** the smoke takes the hour's colour; the shafts are light */
  readonly smoke = new Container();
  private readonly shafts = new Container();
  private readonly still =
    globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
  private readonly puffs: Sprite[] = [];
  private readonly beams: Sprite[] = [];
  private places: { x: number; y: number; own: number }[] = [];
  private kilns: { x: number; y: number }[] = [];
  private found: { x: number; y: number; w: number } | null = null;
  private art: { puff: Texture; beam: Texture } | null = null;
  private since = LOOK;
  private t = 0;

  constructor(private readonly host: ForestHost) {
    this.root.addChild(this.smoke, this.shafts);
  }

  private pictures() {
    return (this.art ??= {
      puff: white(32, 32, (x, y) => (1 - Math.hypot(x, y * 2 - 1)) * 1.3),
      // soft at both sides, thin at the crown, gone where it meets the ground
      beam: white(24, 96, (x, y) => {
        const side = (1 - x * x) ** 2.5;
        return side * Math.min(1, y * 1.3) * Math.min(1, (1 - y) * 3.2);
      }),
    });
  }

  /** `dt` seconds on (0 while paused), at hour `hour` of the day, under `rain` 0 to 1. */
  update(dt: number, wind: WindState, view: View, hour: number, rain: number) {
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
      this.findClearings(view);
    }
    this.drawSmoke(wind);
    this.drawShafts(shaftLight(hour) * (1 - rain), hour);
  }

  private findClearings(view: View) {
    const { host } = this;
    this.places.length = 0;
    const x0 = view.x - 60,
      y0 = view.y - 20,
      x1 = view.x + view.w + 60,
      y1 = view.y + view.h + 60;
    // the view's diamond of tiles: x + y runs down the screen, x - y across it
    for (let s = Math.floor(y0 / 16); s <= Math.ceil(y1 / 16); s++)
      for (let d = Math.floor(x0 / 32); d <= Math.ceil(x1 / 32); d++) {
        if ((s + d) & 1) continue;
        const x = (s + d) / 2,
          y = (s - d) / 2;
        if (!clearing(host.map, x, y) || !host.clear(x, y)) continue;
        const own = hash2(x + host.map.originX, y + host.map.originY, 3347);
        this.places.push({ ...host.surface(x, y), own });
      }
    this.places.sort((a, b) => a.own - b.own);
    this.places.length = Math.min(this.places.length, MOST / 3);
  }

  private drawSmoke(wind: WindState) {
    let n = 0;
    for (const k of this.kilns) {
      const gust = gustAt(wind.strength, wind.dir, k.x, k.y, this.t);
      for (let i = 0; i < PUFFS; i++, n++) {
        const s = (this.puffs[n] ??= this.smoke.addChild(new Sprite(this.pictures().puff))),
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

  private drawShafts(light: number, hour: number) {
    let n = 0;
    const low = Math.min(1, Math.abs(hour - 12.5) / 6.5);
    if (light > 0.02)
      for (const p of this.places)
        for (let i = 0; i < 3; i++, n++) {
          const own = (p.own * 97 * (i + 1)) % 1,
            s = (this.beams[n] ??= this.shafts.addChild(new Sprite(this.pictures().beam)));
          s.visible = true;
          s.blendMode = 'add';
          s.anchor.set(0.5, 1);
          s.tint = low > 0.6 ? 0xffc978 : 0xfff0c0;
          s.position.set(p.x + (i - 1) * 15 + (own - 0.5) * 8, p.y + (i - 1) * 5 + own * 6);
          s.rotation = -0.38 - 0.34 * low;
          s.setSize(7 + own * 15, 96 + own * 44);
          s.alpha = light * 0.2 * (0.72 + 0.28 * Math.sin(this.t * 0.35 + own * 40));
        }
    for (; n < this.beams.length; n++) this.beams[n].visible = false;
  }

  /** Seen from far off there is none of it. */
  rest() {
    this.root.visible = false;
  }
}
