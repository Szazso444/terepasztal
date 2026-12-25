/**
 * What the wind takes off the trees: gold and russet leaves in autumn, blossom in spring, a green
 * leaf now and then in a summer storm, and in winter the snow off the boughs. Each leaves the crown
 * of a tree in view, tumbles downwind and lies where it lands for a while. In a calm only autumn's
 * leaves come down, one by one.
 */
import { BufferImageSource, Container, Sprite, Texture } from 'pixi.js';
import type { Season } from '../sim/weather';
import type { WindState } from '../sim/wind';
import { gustAt } from './lifeMotion';
import { coatOf, hueOf } from './seasonCoat';

/** The colours leaves have come to, by `hueOf` their tree, each in a light and a dark tone. */
const AUTUMN = [
  [0xf0b43c, 0xc98b24],
  [0xe58a2e, 0xb8621c],
  [0xc9562a, 0x96381c],
  [0xc9ab38, 0x9a7f24],
  [0xb9b04a, 0x87862f],
] as const;
const SUMMER = [0x8aa03c, 0x5f7a2c] as const,
  PETALS = [0xfff0f4, 0xf6d3dc] as const,
  POWDER = 0xf4f8ff;

export type Drift = 'leaf' | 'petal' | 'powder';
/**
 * What a tree with the picture `key` loses in `season` at wind strength `s`, and how many a second
 * in a mean gust; null: nothing.
 */
export function shed(
  key: string,
  season: Season,
  s: number,
): { kind: Drift; rate: number; colours: readonly number[] } | null {
  const coat = coatOf(key),
    leafy = coat === 'leaf' || coat === 'bloom';
  if (season === 'autumn' && leafy)
    return { kind: 'leaf', rate: 0.09 + 1.5 * s * s, colours: AUTUMN[hueOf(key)] };
  if (season === 'spring' && coat === 'bloom' && s > 0.1)
    return { kind: 'petal', rate: 0.2 + 2.2 * s, colours: PETALS };
  if (season === 'summer' && leafy && s > 0.6)
    return { kind: 'leaf', rate: 0.6 * (s - 0.6), colours: SUMMER };
  if (season === 'winter' && (leafy || coat === 'evergreen') && s > 0.3)
    return { kind: 'powder', rate: 1.2 * (s - 0.3), colours: [POWDER] };
  return null;
}

/** One thing in the air: where it is over the ground (world px), how high, and how it goes. */
export interface Flake {
  kind: Drift;
  x: number;
  y: number;
  /** px over the ground at (x, y) */
  z: number;
  /** seconds since it came loose, and since it landed (-1 in the air) */
  age: number;
  lain: number;
  /** its own number, 0..1: how fast it turns, how far it swings */
  own: number;
}
/** How fast each falls, px a second, and how much of the wind it takes. */
const FALL: Record<Drift, number> = { leaf: 15, petal: 10, powder: 9 },
  CARRIED: Record<Drift, number> = { leaf: 1, petal: 0.9, powder: 1.15 };
/** Seconds a leaf lies before it is gone, and the powder's whole life. */
const LIES = 4,
  POWDER_LIFE = 1.6;

/** `dt` seconds on for one of them, in a wind of strength `s` with `gust` at it; false: it is gone. */
export function drift(
  p: Flake,
  dt: number,
  s: number,
  gust: number,
  dir: { x: number; y: number },
): boolean {
  p.age += dt;
  if (p.kind === 'powder' && p.age > POWDER_LIFE) return false;
  if (p.z <= 0) {
    p.lain += dt;
    // a gale rolls what lies there on
    const roll = Math.max(0, s * gust - 0.45) * 90 * dt;
    p.x += dir.x * roll;
    p.y += dir.y * roll;
    return p.lain < LIES * (0.6 + 0.8 * p.own);
  }
  const go = (6 + 150 * s * (0.35 + 0.9 * gust)) * CARRIED[p.kind] * (0.7 + 0.6 * p.own),
    swing = Math.cos(p.age * (2.2 + 1.6 * p.own) + p.own * 40) * 9 * (1 - 0.6 * s);
  p.x += (dir.x * go + swing) * dt;
  p.y += dir.y * go * dt;
  // it falls in swoops, and a gust holds it up
  p.z -=
    FALL[p.kind] *
    (0.75 + 0.5 * p.own) *
    (1 - 0.55 * s * gust + 0.35 * Math.sin(p.age * (4.4 + 3.2 * p.own))) *
    dt;
  if (p.z <= 0) {
    p.z = 0;
    p.lain = 0;
  }
  return true;
}

/** The most in the air and on the ground at once. */
const MOST = 420;
/** World px a leaf measures. */
const LEAF = 5,
  PETAL = 3,
  PUFF = 13;

/** A white picture of 16 x 16 from its opacity over (x, y), -1..1 each. */
function white(alpha: (x: number, y: number) => number) {
  const n = 16,
    data = new Uint8Array(n * n * 4);
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, Math.min(1, alpha(((i + 0.5) / n) * 2 - 1, ((j + 0.5) / n) * 2 - 1)));
      data.fill(Math.round(255 * a), (j * n + i) * 4, (j * n + i) * 4 + 4);
    }
  return new Texture({
    source: new BufferImageSource({
      resource: data,
      width: n,
      height: n,
      alphaMode: 'premultiplied-alpha',
      scaleMode: 'linear',
      autoGenerateMipmaps: true,
    }),
  });
}

/** A tree the wind can take something from. */
export interface Shedding {
  key: string;
  /** its foot in world px, and its height */
  x: number;
  y: number;
  height: number;
}

export class LeafFall {
  readonly root = new Container({ label: 'leaf-fall' });
  /** whether world point (x, y) is bare sand: a green leaf there is a speck and no leaf */
  barren: (x: number, y: number) => boolean = () => false;
  private readonly items: { p: Flake; s: Sprite; size: number }[] = [];
  private readonly spare: Sprite[] = [];
  private art: Record<Drift, Texture> | null = null;
  private t = 0;
  /** what of a leaf is still to come loose: a frame may bring less than one */
  private due = 0;
  private readonly still =
    globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;

  /** How many are out now. */
  get count() {
    return this.items.length;
  }

  private pictures() {
    return (this.art ??= {
      // a pointed oval, a rounder petal, a soft puff
      leaf: white((x, y) => (0.62 * (1 - x * x) - Math.abs(y)) * 7),
      petal: white((x, y) => (0.85 - Math.hypot(x, y * 1.35)) * 6),
      powder: white((x, y) => (1 - Math.hypot(x, y)) * 0.75),
    });
  }

  /**
   * `dt` seconds later (0 while the game is paused). `trees` says how many trees stand in view and
   * gives one of them at random.
   */
  update(
    dt: number,
    wind: WindState,
    season: Season,
    trees: { count: number; pick(): Shedding | null },
  ) {
    if (this.still) return;
    this.t += dt;
    const { strength: s, dir } = wind;
    // as many tries as trees, each worth the rate of the tree it finds
    this.due = Math.min(12, this.due + trees.count * dt);
    for (; this.due >= 1; this.due--) {
      if (this.items.length >= MOST) continue;
      const tree = trees.pick(),
        loss = tree && shed(tree.key, season, s);
      if (!tree || !loss) continue;
      const gust = gustAt(s, dir, tree.x, tree.y - tree.height * 0.7, this.t);
      if (Math.random() < loss.rate * (0.3 + 1.4 * gust))
        this.loosen(tree, loss.kind, loss.colours);
    }
    for (let i = this.items.length - 1; i >= 0; i--) {
      const { p, s: sprite, size } = this.items[i];
      if (
        !drift(p, dt, s, gustAt(s, dir, p.x, p.y - p.z, this.t), dir) ||
        (p.kind === 'leaf' && this.barren(p.x, p.y))
      ) {
        sprite.visible = false;
        this.spare.push(sprite);
        this.items[i] = this.items[this.items.length - 1];
        this.items.pop();
        continue;
      }
      sprite.position.set(p.x, p.y - p.z);
      if (p.kind === 'powder') {
        const k = p.age / POWDER_LIFE;
        sprite.setSize(size * (1 + 2.2 * k), size * (0.8 + 1.3 * k));
        sprite.alpha = 0.7 * Math.min(1, k * 6) * (1 - k);
      } else {
        // it turns over as it falls, and lies flat on the ground
        const flip = p.lain >= 0 ? 0.55 : Math.cos(p.age * (5 + 5 * p.own) + p.own * 30);
        if (p.lain < 0) sprite.rotation = p.own * 6.28 + p.age * (p.own - 0.5) * 5;
        sprite.setSize(size, size * Math.max(0.22, Math.abs(flip)));
        sprite.alpha =
          Math.min(1, p.age * 4) *
          (p.lain < 0 ? 1 : Math.min(1, (LIES * (0.6 + 0.8 * p.own) - p.lain) * 1.2) * 0.85);
      }
    }
  }

  private loosen(tree: Shedding, kind: Drift, colours: readonly number[]) {
    const s = this.spare.pop() ?? this.root.addChild(new Sprite());
    s.texture = this.pictures()[kind];
    s.anchor.set(0.5);
    s.visible = true;
    s.alpha = 0;
    s.tint = colours[Math.floor(Math.random() * colours.length)];
    // from somewhere in the crown, whose foot the leaf falls to
    const spread = tree.height * 0.3;
    this.items.push({
      s,
      size:
        (kind === 'leaf' ? LEAF : kind === 'petal' ? PETAL : PUFF) * (0.8 + 0.5 * Math.random()),
      p: {
        kind,
        x: tree.x + (Math.random() * 2 - 1) * spread,
        y: tree.y + (Math.random() * 2 - 1) * spread * 0.4,
        z: tree.height * (0.4 + 0.5 * Math.random()),
        age: 0,
        lain: -1,
        own: Math.random(),
      },
    });
  }

  /** All gone: the far view, or a new season. */
  clear() {
    for (const { s } of this.items) {
      s.visible = false;
      this.spare.push(s);
    }
    this.items.length = 0;
  }
}
