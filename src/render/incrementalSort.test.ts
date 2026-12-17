import { Container, Sprite } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { keepOrderIncrementally, sortStable } from './incrementalSort';

/** a small deterministic generator, so a failure replays */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function mirrored(fast: (layer: Container) => void, seed: number, steps: number) {
  const rand = rng(seed);
  const a = new Container(),
    b = new Container();
  a.sortableChildren = b.sortableChildren = true;
  fast(a); // `b` keeps Pixi's own sort
  const pa: Sprite[] = [],
    pb: Sprite[] = [];
  // few distinct values so ties are common: ties are where a sort's stability shows
  const zOf = () => Math.floor(rand() * 40) / (rand() < 0.3 ? 4 : 1);
  const add = () => {
    const z = zOf();
    for (const [layer, list] of [
      [a, pa],
      [b, pb],
    ] as const) {
      const s = new Sprite();
      s.zIndex = z;
      layer.addChild(s);
      list.push(s);
    }
  };
  for (let i = 0; i < 60; i++) add();
  for (let step = 0; step < steps; step++) {
    const r = rand();
    if (r < 0.1) add();
    else if (r < 0.2 && pa.length > 5) {
      const i = Math.floor(rand() * pa.length);
      pa[i].destroy();
      pb[i].destroy();
      pa.splice(i, 1);
      pb.splice(i, 1);
    } else if (r < 0.28) {
      // a bulk change, the fallback path
      for (let i = 0; i < pa.length; i++) {
        const z = zOf();
        pa[i].zIndex = z;
        pb[i].zIndex = z;
      }
    } else {
      const k = 1 + Math.floor(rand() * 6);
      for (let m = 0; m < k; m++) {
        const i = Math.floor(rand() * pa.length);
        const z = zOf();
        pa[i].zIndex = z;
        pb[i].zIndex = z;
      }
    }
    a.sortChildren();
    b.sortChildren();
    const orderA = a.children.map((c) => pa.indexOf(c as Sprite));
    const orderB = b.children.map((c) => pb.indexOf(c as Sprite));
    expect(orderA).toEqual(orderB);
  }
}

describe('keepOrderIncrementally', () => {
  it('keeps exactly the order of Pixi sortChildren over random changes, adds and removals', () => {
    for (let seed = 1; seed <= 12; seed++) mirrored((l) => keepOrderIncrementally(l), seed, 150);
  });

  it('gives the same order on the fallback path (budget 0)', () => {
    for (let seed = 20; seed <= 24; seed++)
      mirrored((l) => keepOrderIncrementally(l, 0), seed, 100);
  });

  it('is stable: equal zIndex keep their earlier order', () => {
    const items = [3, 1, 3, 1, 2].map((z, i) => ({ _zIndex: z, id: i }));
    sortStable(items, 100);
    expect(items.map((x) => x.id)).toEqual([1, 3, 4, 0, 2]);
  });
});
