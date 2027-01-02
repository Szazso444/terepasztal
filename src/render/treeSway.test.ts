import { Sprite, Texture, TextureSource } from 'pixi.js';
import { describe, expect, it, vi } from 'vitest';
import type { WindState } from '../sim/wind';
import { TreeSway } from './treeSway';

const wind = (strength: number, x = 1, y = 0): WindState => ({
  level: 'windy',
  strength,
  gust: strength,
  fromRad: 0,
  dir: { x, y },
  tile: { x: 0.7, y: 0.7 },
});
const VIEW = { x: 0, y: 0, w: 800, h: 600 };
const FAR = { x: 50000, y: 50000, w: 800, h: 600 };

/** Two frames: a tree moves on every other one. */
function move(sway: TreeSway, dt: number, w: WindState, view: typeof VIEW) {
  sway.update(dt, w, view);
  sway.update(0, w, view);
}

function tree(x = 300, y = 200) {
  const s = new Sprite(Texture.EMPTY);
  s.anchor.set(0.5, 1);
  s.position.set(x, y);
  s.scale.set(1.5);
  return s;
}

describe('trees in the wind', () => {
  it('shear about the foot, which stays where it was', () => {
    const sway = new TreeSway();
    const s = tree();
    sway.add(s, 'oak');
    for (let i = 0; i < 30; i++) {
      move(sway, 0.1, wind(0.8), VIEW);
      expect(s.x).toBe(300);
      expect(s.y).toBe(200);
      // the matrix leaves the anchor where it is: only the top moves
      expect(s.scale.x).toBe(1.5);
    }
    expect(s.skew.x).not.toBe(0);
  });

  it('keep their height while their picture is read texel by texel', () => {
    const sway = new TreeSway(),
      s = tree(),
      smooth = tree(340);
    s.texture = new Texture({ source: new TextureSource({ scaleMode: 'nearest' }) });
    smooth.texture = new Texture({ source: new TextureSource({ scaleMode: 'linear' }) });
    for (const t of [s, smooth]) sway.add(t, 'oak');
    for (let i = 0; i < 30; i++) {
      move(sway, 0.1, wind(0.8, 0.3, 0.9), VIEW);
      expect(s.scale.y).toBe(1.5);
    }
    expect(s.skew.x).not.toBe(0);
    expect(smooth.scale.y).not.toBe(1.5);
  });

  it('lean downwind, the other way in the opposite wind', () => {
    const lean = (x: number) => {
      const sway = new TreeSway();
      const s = tree();
      sway.add(s, 'oak');
      let sum = 0;
      for (let i = 0; i < 400; i++) {
        move(sway, 0.05, wind(0.7, x), VIEW);
        sum += s.skew.x;
      }
      return sum;
    };
    // a negative skew takes the top toward +x, as y runs up the tree below the anchor
    expect(lean(1)).toBeLessThan(0);
    expect(lean(-1)).toBeGreaterThan(0);
  });

  it('are squashed a little by a push toward the camera, about the foot', () => {
    const sway = new TreeSway();
    const s = tree();
    sway.add(s, 'oak');
    let least = 2;
    for (let i = 0; i < 200; i++) {
      move(sway, 0.05, wind(1, 0, 1), VIEW);
      least = Math.min(least, s.scale.y);
    }
    expect(least).toBeLessThan(1.5);
    expect(least).toBeGreaterThan(1.3);
    expect(s.skew.x).toBeCloseTo(0, 9);
  });

  it('stand exactly as they were drawn in a calm', () => {
    const sway = new TreeSway();
    const s = tree();
    sway.add(s, 'pine');
    move(sway, 0.1, wind(1), VIEW);
    expect(s.skew.x).not.toBe(0);
    move(sway, 0.1, wind(0), VIEW);
    expect(s.skew.x).toBeCloseTo(0, 12);
    expect(s.scale.y).toBe(1.5);
  });

  it('do not move outside the view, or when hidden', () => {
    const sway = new TreeSway();
    const out = tree(),
      hidden = tree(320, 210);
    hidden.visible = false;
    sway.add(out, 'oak');
    sway.add(hidden, 'oak');
    move(sway, 0.1, wind(1), FAR);
    expect(out.skew.x).toBe(0);
    move(sway, 0.1, wind(1), VIEW);
    expect(hidden.skew.x).toBe(0);
  });

  it('leave what does not sway, and forget a tree that is gone', () => {
    const sway = new TreeSway();
    const rock = tree(),
      gone = tree(310, 205),
      kept = tree(330, 215);
    sway.add(rock, 'boulder');
    sway.add(gone, 'oak');
    sway.add(kept, 'oak');
    gone.destroy();
    move(sway, 0.1, wind(1), VIEW);
    expect(rock.skew.x).toBe(0);
    expect(kept.skew.x).not.toBe(0);
  });

  it('are found by the view they stand in, each with its picture’s name', () => {
    const sway = new TreeSway(),
      one = tree(300, 200),
      gone = tree(310, 210);
    sway.add(one, 'oak', null, 'props/oak_1');
    sway.add(gone, 'oak', null, 'props/oak_2');
    sway.add(tree(5000, 5000), 'oak', null, 'props/oak_3');
    gone.destroy();
    const { count, pick } = sway.inView(VIEW),
      picked = new Set(Array.from({ length: 60 }, () => pick()?.key));
    expect(count).toBe(2);
    expect(picked).toEqual(new Set(['props/oak_1', undefined]));
    expect(sway.inView(FAR).pick()).toBeNull();
  });

  it('stand still for a player who asked for less motion', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    try {
      const sway = new TreeSway();
      const s = tree();
      sway.add(s, 'oak');
      move(sway, 0.1, wind(1), VIEW);
      expect(s.skew.x).toBe(0);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('do not keep step: two trees sway apart', () => {
    const sway = new TreeSway();
    const a = tree(300, 200),
      b = tree(420, 260);
    sway.add(a, 'oak');
    sway.add(b, 'oak');
    for (let i = 0; i < 9; i++) move(sway, 1.3, wind(0.5), VIEW);
    expect(a.skew.x).not.toBeCloseTo(b.skew.x, 4);
  });
});

describe('trees in front of a train', () => {
  /** A tree whose see-through pictures are textures named by their level. */
  function fading(x = 300, y = 220) {
    const s = tree(x, y);
    const base = s.texture;
    const levels = new Map<number, Texture>();
    const faded = (level: number) => {
      let t = levels.get(level);
      if (!t) levels.set(level, (t = new Texture()));
      return t;
    };
    return { s, base, faded, levels };
  }

  it('turn see-through while a train stands behind them, and solid again once it has gone', () => {
    const sway = new TreeSway();
    const t = fading();
    sway.add(t.s, 'oak', t.faded);
    const car = [{ x: 300, y: 200 }];
    for (let i = 0; i < 20; i++) sway.fadeAround(car, 0.1);
    expect(t.s.texture).not.toBe(t.base);
    expect(t.levels.size).toBeGreaterThan(0);
    // the train leaves: the frames after must not still count it as near
    for (let i = 0; i < 20; i++) sway.fadeAround([], 0.1);
    expect(t.s.texture).toBe(t.base);
  });

  it('a tree near one frame and not the next eases back, though another stays faded', () => {
    const sway = new TreeSway();
    const a = fading(300, 220),
      b = fading(2000, 1220);
    sway.add(a.s, 'oak', a.faded);
    sway.add(b.s, 'oak', b.faded);
    for (let i = 0; i < 20; i++)
      sway.fadeAround(
        [
          { x: 300, y: 200 },
          { x: 2000, y: 1200 },
        ],
        0.1,
      );
    expect(a.s.texture).not.toBe(a.base);
    expect(b.s.texture).not.toBe(b.base);
    for (let i = 0; i < 20; i++) sway.fadeAround([{ x: 2000, y: 1200 }], 0.1);
    expect(a.s.texture).toBe(a.base);
    expect(b.s.texture).not.toBe(b.base);
  });

  it('a tree behind the train, higher on the screen, stays solid', () => {
    const sway = new TreeSway();
    const t = fading(300, 150);
    sway.add(t.s, 'oak', t.faded);
    for (let i = 0; i < 20; i++) sway.fadeAround([{ x: 300, y: 200 }], 0.1);
    expect(t.s.texture).toBe(t.base);
  });

  it('rest from far off where they are low, and take turns in fours, all of them moving', () => {
    const sway = new TreeSway(),
      trees = Array.from({ length: 12 }, (_, k) => tree(100 + (k % 4) * 256, 100 + (k >> 2) * 256)),
      herbs = trees.map((t) => tree(t.x + 20, t.y));
    // an empty texture is 1 px: these are 60 and 6 world px high
    for (const s of trees) s.scale.set(60);
    for (const s of herbs) s.scale.set(6);
    for (const s of [...trees, ...herbs]) sway.add(s, 'fern');
    const view = { x: 0, y: 0, w: 1024, h: 768 };
    let most = 0;
    for (let i = 0; i < 4; i++) {
      sway.update(0.1, wind(0.8), view, 0.75);
      most = Math.max(most, sway.moved);
    }
    expect(most).toBeLessThanOrEqual(4);
    for (const s of trees) expect(s.skew.x).not.toBe(0);
    for (const s of herbs) expect(s.skew.x).toBe(0);
    sway.update(0.1, wind(0.8), view, 1.5);
    sway.update(0.1, wind(0.8), view, 1.5);
    for (const s of herbs) expect(s.skew.x).not.toBe(0);
  });

  it('are left alone outside the view, though their cell reaches into it', () => {
    const sway = new TreeSway(),
      near = tree(250, 100),
      out = tree(20, 100);
    for (const s of [near, out]) sway.add(s, 'oak');
    const view = { x: 200, y: 0, w: 50, h: 200 };
    for (let i = 0; i < 2; i++) sway.update(0.1, wind(0.8), view, 1.5);
    expect(near.skew.x).not.toBe(0);
    expect(out.skew.x).toBe(0);
  });
});
