/**
 * What flies where a wave strikes a rock of the sea. It starts at the edge the wave comes to, shoots
 * up, leans on with the wave, breaks into drops and mist, and leaves white water running down the
 * cracks of the stone. The painted stages are in the `searocks` atlas group (`burst_*`, `spray_1`,
 * `mist`, and `<rock>_run`); a few sprites play them again and again.
 */
import { Sprite, type Container } from 'pixi.js';
import type { AtlasRegistry } from '../engine/atlas';
import { depthKey } from '../engine/iso';
import { surge } from './water/surge';

export interface SprayRock {
  /** its picture in the group */
  id: string;
  x: number;
  y: number;
  /** where it meets the water, x and y by turns, in tiles from its place */
  foot: readonly number[];
  size: number;
  /** its picture is turned over left to right */
  flip: boolean;
  /** how high it throws the water, 1 the highest */
  high: number;
}
interface Burst {
  /** the water thrown up, the mist about it, and the water running off */
  up: Sprite;
  mist: Sprite;
  run: Sprite;
  /** seconds since it began; it is over at LASTS */
  age: number;
  /** where the wave strikes, on the page */
  px: number;
  py: number;
  size: number;
  /** how far it leans to the right, below 0 to the left */
  lean: number;
  /** the wind's way on the page */
  bx: number;
  by: number;
}
/** Bursts at once, at most. */
const MOST = 28;
/** Seconds from the strike to the last drop, and until the stone has run dry. */
const FLIES = 1.15,
  LASTS = 2.6;
const STAGES = [
  { key: 'searocks/burst_0', until: 0.17 },
  { key: 'searocks/spray_1', until: 0.42 },
  { key: 'searocks/burst_2', until: 0.72 },
  { key: 'searocks/burst_3', until: 1 },
] as const;
/** Below this wind no wave breaks high enough. */
const FROM = 0.12;
const ease = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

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
    for (const burst of this.bursts)
      for (const s of [burst.up, burst.mist, burst.run]) s.tint = this.tint;
  }

  /** `view` null hides it all. */
  update(dt: number, view: { x: number; y: number; w: number; h: number } | null) {
    if (!view || !this.atlas.has('searocks/burst_0')) {
      for (const b of this.bursts) {
        b.age = LASTS;
        b.up.visible = b.mist.visible = b.run.visible = false;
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
      const luck = this.luck();
      if (luck > 0.35 + strength) continue;
      this.burst(r, (0.5 + 0.45 * Math.min(1, strength * 1.3) + 0.3 * luck) * r.high);
    }
    for (const b of this.bursts) this.move(b, dt);
  }
  private luck() {
    this.count = (this.count * 16807 + 11) % 2147483647;
    return (this.count % 1000) / 1000;
  }
  private sprite() {
    const s = new Sprite();
    s.tint = this.tint;
    this.parent.addChild(s);
    return s;
  }

  private burst(r: SprayRock, size: number) {
    let b = this.bursts.find((x) => x.age >= LASTS);
    if (!b) {
      if (this.bursts.length >= MOST) return;
      const [run, mist, up] = [this.sprite(), this.sprite(), this.sprite()];
      b = { run, mist, up, age: 0, px: 0, py: 0, size: 1, lean: 0, bx: 0, by: 0 };
      this.bursts.push(b);
    }
    // the point of its foot the wave comes to first, or one near it
    let most = -Infinity,
      fx = 0,
      fy = 0;
    for (let n = 0; n < r.foot.length; n += 2) {
      const ahead = -(r.foot[n] * surge.wx + r.foot[n + 1] * surge.wy) + 0.16 * this.luck();
      if (ahead <= most) continue;
      most = ahead;
      fx = r.foot[n];
      fy = r.foot[n + 1];
    }
    const at = this.surface(r.x, r.y),
      across = surge.wx - surge.wy,
      { atlas } = this,
      run = atlas.get(`searocks/${r.id}_run`),
      mist = atlas.get('searocks/mist');
    b.age = 0;
    b.px = at.x + (fx - fy) * 32;
    b.py = at.y + (fx + fy) * 16;
    b.size = size;
    b.lean = Math.max(-0.6, Math.min(0.6, across * 0.5));
    b.bx = across * 32;
    b.by = (surge.wx + surge.wy) * 16;
    // struck from behind it rises behind the stone, struck from before it, in front
    const z = depthKey(r.x + fx, r.y + fy, 12);
    b.up.zIndex = z;
    b.mist.zIndex = z + 1;
    b.run.zIndex = depthKey(r.x, r.y, 10) + 0.5;
    b.mist.texture = mist.texture;
    b.mist.anchor.set(0.5, 0.6);
    b.run.texture = run.texture;
    b.run.anchor.set(run.anchorX, run.anchorY);
    b.run.scale.set(r.flip ? -r.size : r.size, r.size);
    b.run.position.set(Math.round(at.x), Math.round(at.y));
  }

  private move(b: Burst, dt: number) {
    if (b.age >= LASTS) return;
    b.age += dt;
    const { up, mist, run, size } = b,
      t = b.age / FLIES,
      // white in the cracks once the water has come down, thinning as they run dry
      wet = ease((b.age - 0.3) / 0.35) * (1 - ease((b.age - 1.0) / (LASTS - 1.0)));
    run.visible = wet > 0.01;
    run.alpha = 0.92 * wet;
    up.visible = t < 1;
    mist.visible = t > 0.12 && t < 1.5;
    if (mist.visible) {
      const m = (t - 0.12) / 1.38,
        far = m * (0.35 + 0.5 * surge.strength);
      mist.alpha = 0.75 * ease(m / 0.2) * (1 - ease((m - 0.2) / 0.8));
      mist.scale.set(size * (0.45 + 0.75 * m), size * (0.35 + 0.55 * m));
      mist.position.set(b.px + b.bx * far, b.py + b.by * far - size * (9 + 7 * m));
    }
    if (t >= 1) return;
    let stage = 0;
    while (t > STAGES[stage].until) stage++;
    const from = stage ? STAGES[stage - 1].until : 0,
      within = (t - from) / (STAGES[stage].until - from),
      f = this.atlas.get(STAGES[stage].key),
      far = ease(t) * 0.42 * (0.6 + 0.6 * surge.strength),
      // up fast, a moment at the top, and down
      tall = stage === 0 ? 0.55 + 0.55 * within : stage === 1 ? 0.8 + 0.3 * within : 1.05,
      drop = stage < 2 ? 0 : (t - STAGES[1].until) ** 2 * 26 * size;
    up.texture = f.texture;
    up.anchor.set(f.anchorX, f.anchorY);
    // the painted bursts lean to the right already; the middle one is bent over with the wave
    up.scale.set(size * (b.lean < 0 ? -1 : 1) * (stage === 1 ? 0.78 : 0.95), size * tall);
    up.skew.x = stage === 1 ? -b.lean : 0;
    up.position.set(b.px + b.bx * far, b.py + b.by * far * 0.5 + drop);
    up.alpha = stage === 3 ? 0.95 * (1 - 0.8 * within) : 0.96;
  }
}
