/**
 * The bursts of spray where a wave meets a rock of the sea on the side the wind blows at. A few
 * sprites, used again and again, each playing the four painted stages of a burst (`searocks/spray_*`):
 * it shoots up, hangs, and falls away downwind.
 */
import { Sprite, type Container } from 'pixi.js';
import type { AtlasRegistry } from '../engine/atlas';
import { depthKey } from '../engine/iso';
import { surge } from './water/surge';
import { setOwnTint } from './atmosphere';

export interface SprayRock {
  x: number;
  y: number;
  /** how high it throws the water, 1 the highest */
  high: number;
}
interface Burst {
  s: Sprite;
  /** seconds since it began; it is over at LASTS */
  age: number;
  x: number;
  y: number;
  /** the same on the screen's plane, world px */
  px: number;
  py: number;
  size: number;
  turned: boolean;
}
/** Bursts at once, at most. */
const MOST = 24;
/** Seconds a burst takes, and where in it each stage gives way to the next. */
const LASTS = 1.05,
  STAGES = [0.13, 0.46, 0.76, 1];
/** Below this wind no wave breaks high enough. */
const FROM = 0.12;
/** Tiles from the middle of a rock to the side the wave strikes. */
const OUT = 0.24;

export class Spray {
  private rocks: readonly SprayRock[] = [];
  /** where in its round the wave was at each rock when it was last looked at */
  private was = new Float32Array(0);
  private readonly bursts: Burst[] = [];
  private tint = 0xffffff;
  private count = 0;

  constructor(
    private readonly atlas: AtlasRegistry,
    private readonly parent: Container,
    private readonly surface: (x: number, y: number) => { x: number; y: number },
  ) {}

  setRocks(rocks: readonly SprayRock[]) {
    this.rocks = rocks;
    this.was = new Float32Array(rocks.length).fill(-1);
  }
  /** The light on what stands, less the season's colour: spray is white in every one. */
  setTint(tint: number) {
    const c = [tint >> 16, (tint >> 8) & 255, tint & 255],
      grey = (c[0] + c[1] + c[2]) / 3;
    const [r, g, b] = c.map((v) => Math.min(255, Math.round((grey * 0.75 + v * 0.25) * 1.28)));
    this.tint = (r << 16) | (g << 8) | b;
    for (const burst of this.bursts) setOwnTint(burst.s, this.tint);
  }

  /** `view` null hides it all. */
  update(dt: number, view: { x: number; y: number; w: number; h: number } | null) {
    if (!view || !this.atlas.has('searocks/spray_0')) {
      for (const b of this.bursts) {
        b.age = LASTS;
        b.s.visible = false;
      }
      return;
    }
    const { strength } = surge;
    for (let k = 0; k < this.rocks.length; k++) {
      const r = this.rocks[k],
        sx = (r.x - r.y) * 32,
        sy = (r.x + r.y) * 16;
      if (sx < view.x - 40 || sx > view.x + view.w + 40) continue;
      if (sy < view.y - 40 || sy > view.y + view.h + 60) continue;
      const t = surge.at(r.x, r.y),
        was = this.was[k];
      this.was[k] = t;
      // a wave has just come: its round began again
      if (was < 0.6 || t > 0.4 || strength < FROM) continue;
      // not every wave breaks alike
      this.count = (this.count * 16807 + 11) % 2147483647;
      const luck = (this.count % 1000) / 1000;
      if (luck > 0.35 + strength) continue;
      this.burst(r, (0.6 + 0.55 * Math.min(1, strength * 1.3) + 0.35 * luck) * r.high, luck);
    }
    for (const b of this.bursts) this.move(b, dt);
  }

  private burst(r: SprayRock, size: number, luck: number) {
    let b = this.bursts.find((x) => x.age >= LASTS);
    if (!b) {
      if (this.bursts.length >= MOST) return;
      b = { s: new Sprite(), age: 0, x: 0, y: 0, px: 0, py: 0, size: 1, turned: false };
      setOwnTint(b.s, this.tint);
      this.parent.addChild(b.s);
      this.bursts.push(b);
    }
    b.age = 0;
    b.x = r.x - surge.wx * OUT;
    b.y = r.y - surge.wy * OUT;
    const at = this.surface(b.x, b.y);
    b.px = at.x;
    b.py = at.y;
    b.size = size;
    b.turned = surge.wx - surge.wy < 0 !== luck > 0.8;
  }

  private move(b: Burst, dt: number) {
    if (b.age >= LASTS) return;
    b.age += dt;
    const { s } = b,
      t = b.age / LASTS;
    s.visible = t < 1;
    if (t >= 1) return;
    let stage = 0;
    while (t > STAGES[stage]) stage++;
    const f = this.atlas.get(`searocks/spray_${stage}`),
      // it rises fast and sinks back slowly, carried on by the wind
      rise = t < 0.3 ? 0.55 + 0.45 * Math.sin((t / 0.3) * (Math.PI / 2)) : 1 - 0.28 * (t - 0.3),
      blown = Math.max(0, t - 0.2) * 0.32 * (0.5 + surge.strength),
      size = b.size;
    s.texture = f.texture;
    s.anchor.set(f.anchorX, f.anchorY);
    s.scale.set(size * (0.85 + 0.25 * t) * (b.turned ? -1 : 1), size * rise);
    s.position.set(
      b.px + (surge.wx - surge.wy) * blown * 32,
      b.py + (surge.wx + surge.wy) * blown * 16,
    );
    s.zIndex = depthKey(b.x, b.y, 11);
    s.alpha = t < 0.7 ? 0.95 : 0.95 * (1 - (t - 0.7) / 0.3);
  }
}
