import { Sprite, Texture } from 'pixi.js';
import { describe, expect, it, vi } from 'vitest';
import type { WindState } from '../sim/wind';
import { TreeSway } from './treeSway';
import { WorldRenderer } from './worldRenderer';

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
});

describe('the trees found near a train', () => {
  it('are those a walk over every tree finds', () => {
    // FADE_TILES of 64 by 32 world px: the reach, as the class has it
    const rx = 1.3 * 64,
      ry = 1.3 * 32;
    let seed = 1;
    const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
    const at = () => ({ x: rand() * 1600 - 800, y: rand() * 1200 - 600 });
    const sway = new TreeSway(),
      trees = Array.from({ length: 4000 }, () => {
        const s = new Sprite(Texture.EMPTY);
        s.position.copyFrom(at());
        sway.add(s, 'oak');
        return s;
      });
    let found = 0;
    for (let step = 0; step < 100; step++) {
      for (let k = 0; k < 10; k++) {
        const s = trees[Math.floor(rand() * trees.length)];
        if (s.destroyed) continue;
        if (rand() < 0.1) s.destroy();
        else s.visible = !s.visible;
      }
      const cars = Array.from({ length: 12 }, at);
      sway.fadeAround(cars, 0.05);
      const near = (sway as unknown as { near: Set<{ s: Sprite }> }).near;
      const want = trees.filter(
        (s) =>
          !s.destroyed &&
          s.visible &&
          cars.some((p) => {
            const dx = (s.x - p.x) / rx,
              dy = (s.y - p.y) / ry;
            return dy > -0.15 && dx * dx + dy * dy < 1;
          }),
      );
      expect(new Set([...near].map((t) => t.s))).toEqual(new Set(want));
      found += want.length;
    }
    expect(found).toBeGreaterThan(1000);
  });
});

describe('the cells a train looks in', () => {
  /** How many trees the fine cells hold, destroyed ones too. */
  const held = (sway: TreeSway) => {
    const { reach } = sway as unknown as { reach: Map<number, Set<unknown>> };
    let n = 0;
    for (const trees of reach.values()) n += trees.size;
    return n;
  };
  const found = (sway: TreeSway) =>
    new Set([...(sway as unknown as { near: Set<{ s: Sprite }> }).near].map((t) => t.s));

  it('follow the props and the scatter the renderer moves with the ground', () => {
    const sway = new TreeSway(),
      prop = tree(10, 75),
      scatter = tree(12, 75);
    for (const s of [prop, scatter]) sway.add(s, 'oak');
    let lift = 0;
    const view = Object.assign(Object.create(WorldRenderer.prototype) as object, {
      treeSway: sway,
      map: { w: 4, h: 4, props: new Map([[0, [{ kind: 'oak', ox: 0, oy: 0 }]]]) },
      propSprites: new Map([[0, [prop]]]),
      scatterSprites: new Map([[0, [{ s: scatter, ox: 0, oy: 0 }]]]),
      trackSprites: new Map(),
      shedSprites: new Map(),
      structureAnchors: new Map(),
      landmarkItems: [],
      harvest: { refresh: () => {} },
      elevationOf: () => lift,
      showGround: () => {},
      showProps: () => {},
    }) as unknown as { followGround(tiles: ReadonlySet<number>): void };
    lift = 55;
    view.followGround(new Set([0]));
    expect([prop.y, scatter.y]).toEqual([55, 55]);
    sway.fadeAround([{ x: 0, y: 15 }], 0.1);
    expect(found(sway)).toEqual(new Set([prop, scatter]));
  });

  it('follow a tree whose ground moved', () => {
    const sway = new TreeSway(),
      t = tree(10, 75);
    sway.add(t, 'oak');
    t.y = 55;
    sway.moved(t);
    sway.fadeAround([{ x: 0, y: 15 }], 0.1);
    expect(found(sway)).toEqual(new Set([t]));
  });

  it('find what a walk over every tree finds, as the ground rises and falls', () => {
    const rx = 1.3 * 64,
      ry = 1.3 * 32;
    let seed = 5;
    const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
    const sway = new TreeSway(),
      trees = Array.from({ length: 2000 }, () => {
        const s = tree(rand() * 1200, rand() * 900);
        sway.add(s, 'oak');
        return s;
      });
    for (let step = 0; step < 100; step++) {
      for (let k = 0; k < 100; k++) {
        const s = trees[Math.floor(rand() * trees.length)];
        s.y += Math.round(rand() * 160 - 80);
        sway.moved(s);
      }
      const cars = Array.from({ length: 8 }, () => ({ x: rand() * 1200, y: rand() * 900 }));
      sway.fadeAround(cars, 0.05);
      const want = trees.filter((s) =>
        cars.some((p) => {
          const dx = (s.x - p.x) / rx,
            dy = (s.y - p.y) / ry;
          return dy > -0.15 && dx * dx + dy * dy < 1;
        }),
      );
      expect(found(sway)).toEqual(new Set(want));
    }
    expect(held(sway)).toBe(trees.length);
  });

  it('do not fill with the trees of rebuilt tiles, with no train near', () => {
    const sway = new TreeSway();
    let trees: Sprite[] = [];
    for (let round = 0; round < 200; round++) {
      for (const s of trees) s.destroy();
      trees = Array.from({ length: 20 }, (_, i) => {
        const s = tree(20 + i * 40, 200);
        sway.add(s, 'oak');
        return s;
      });
    }
    expect(held(sway)).toBe(20);
  });

  it('let go of a destroyed tree that the wind finds', () => {
    const sway = new TreeSway(),
      t = tree();
    sway.add(t, 'oak');
    t.destroy();
    for (let i = 0; i < 2; i++) sway.update(0.1, wind(1), VIEW);
    expect(held(sway)).toBe(0);
  });
});
