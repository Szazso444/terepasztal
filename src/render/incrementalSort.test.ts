import { Container, Sprite } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { keepOrderIncrementally, markAll, sortMarked, sortQueued } from './incrementalSort';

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
    else if (r < 0.14 && pa.length > 5) {
      // one leaves with its depth just changed, and another that left earlier comes back
      const i = Math.floor(rand() * pa.length);
      const z = zOf();
      pa[i].zIndex = z;
      pb[i].zIndex = z;
      a.removeChild(pa[i]);
      b.removeChild(pb[i]);
      if (rand() < 0.5) {
        a.sortChildren();
        b.sortChildren();
      }
      const j = Math.floor(rand() * pa.length);
      a.addChild(pa[j]);
      b.addChild(pb[j]);
    } else if (r < 0.2 && pa.length > 5) {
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

  it('gives the same order on the fallback path (no moved child allowed)', () => {
    for (let seed = 20; seed <= 24; seed++)
      mirrored((l) => keepOrderIncrementally(l, 0), seed, 100);
  });

  it('keeps the order of a child that leaves before a sort and comes back after it', () => {
    const a = new Container(),
      b = new Container();
    a.sortableChildren = b.sortableChildren = true;
    keepOrderIncrementally(a, 1);
    const lists = [a, b].map((layer) =>
      Array.from({ length: 20 }, (_, i) => {
        const s = new Sprite();
        s.zIndex = i;
        return layer.addChild(s);
      }),
    );
    const both = (f: (layer: Container, list: Sprite[]) => void) => {
      f(a, lists[0]);
      f(b, lists[1]);
    };
    const same = () => {
      both((layer) => {
        layer.sortDirty = true;
        layer.sortChildren();
      });
      expect(a.children.map((c) => lists[0].indexOf(c as Sprite))).toEqual(
        b.children.map((c) => lists[1].indexOf(c as Sprite)),
      );
    };
    same();
    both((layer, list) => {
      list[3].zIndex = 12.5;
      layer.removeChild(list[3]);
    });
    same();
    both((layer, list) => layer.addChild(list[3]));
    same();
  });

  it('keeps the order when a child already in the layer is moved, with no event to tell of it', () => {
    const rand = rng(11);
    const a = new Container(),
      b = new Container();
    a.sortableChildren = b.sortableChildren = true;
    keepOrderIncrementally(a);
    const pa: Sprite[] = [],
      pb: Sprite[] = [];
    for (let i = 0; i < 60; i++) {
      const z = Math.floor(rand() * 8);
      for (const [layer, list] of [
        [a, pa],
        [b, pb],
      ] as const) {
        const s = new Sprite();
        s.zIndex = z;
        layer.addChild(s);
        list.push(s);
      }
    }
    for (let step = 0; step < 200; step++) {
      const i = Math.floor(rand() * 60),
        j = Math.floor(rand() * 60),
        kind = Math.floor(rand() * 4);
      for (const [layer, list] of [
        [a, pa],
        [b, pb],
      ] as const) {
        if (kind === 0) layer.addChild(list[i]);
        else if (kind === 1) layer.addChildAt(list[i], j);
        else if (kind === 2) layer.setChildIndex(list[i], j);
        else if (i !== j) layer.swapChildren(list[i], list[j]);
      }
      // another child's depth change makes both layers sort
      const k = Math.floor(rand() * 60),
        z = Math.floor(rand() * 8);
      pa[k].zIndex = z;
      pb[k].zIndex = z;
      a.sortDirty = b.sortDirty = true;
      a.sortChildren();
      b.sortChildren();
      expect(a.children.map((c) => pa.indexOf(c as Sprite))).toEqual(
        b.children.map((c) => pb.indexOf(c as Sprite)),
      );
    }
  });

  it('keeps the order of a layer that already had children, and of one reordered by hand', () => {
    const rand = rng(3);
    const a = new Container(),
      b = new Container();
    b.sortableChildren = true;
    const pa: Sprite[] = [],
      pb: Sprite[] = [];
    for (let i = 0; i < 80; i++) {
      const z = Math.floor(rand() * 9);
      for (const [layer, list] of [
        [a, pa],
        [b, pb],
      ] as const) {
        const s = new Sprite();
        s.zIndex = z;
        layer.addChild(s);
        list.push(s);
      }
    }
    a.sortableChildren = true;
    keepOrderIncrementally(a);
    const same = () => {
      a.sortChildren();
      b.sortChildren();
      expect(a.children.map((c) => pa.indexOf(c as Sprite))).toEqual(
        b.children.map((c) => pb.indexOf(c as Sprite)),
      );
    };
    same();
    a.children.reverse();
    b.children.reverse();
    a.sortDirty = b.sortDirty = true;
    markAll(a);
    same();
  });
});

type Item = { _zIndex: number; _moved?: number; id: number };
const ids = (items: Item[]) => items.map((x) => x.id);
const sortedIds = (items: Item[]) => ids([...items].sort((a, b) => a._zIndex - b._zIndex));
const set = (item: Item, z: number) => {
  item._zIndex = z;
  item._moved = 1;
};

describe('sortMarked', () => {
  it('is stable: a moved item stays behind its equals that stood before it, ahead of the rest', () => {
    const items: Item[] = [1, 1, 3, 3, 3, 5].map((z, i) => ({ _zIndex: z, id: i }));
    set(items[3], 3); // set to the depth it had: it must not leave its place among its equals
    set(items[0], 3); // comes up from below: it stood before every 3
    set(items[5], 1); // comes down from above: it stood after every 1
    const want = sortedIds(items);
    expect(sortMarked(items, 6)).toBe('merged');
    expect(ids(items)).toEqual(want);
    expect(want).toEqual([1, 5, 0, 2, 3, 4]);
  });

  it('merges items added at the end of a long array without a full sort', () => {
    const items: Item[] = Array.from({ length: 5000 }, (_, i) => ({ _zIndex: i >> 1, id: i }));
    for (let k = 0; k < 6; k++) items.push({ _zIndex: k * 400, _moved: 1, id: 5000 + k });
    const want = sortedIds(items);
    expect(sortMarked(items, 500)).toBe('merged');
    expect(ids(items)).toEqual(want);
    expect(sortMarked(items, 500)).toBe('inOrder');
  });

  it('hands a bulk change to Array.sort, leaving the same order', () => {
    const rand = rng(5);
    const items: Item[] = Array.from({ length: 400 }, (_, i) => ({ _zIndex: i >> 3, id: i }));
    for (const item of items) if (rand() < 0.5) set(item, Math.floor(rand() * 50));
    const want = sortedIds(items);
    expect(sortMarked(items, 20)).toBe('full');
    expect(ids(items)).toEqual(want);
    expect(sortMarked(items, 20)).toBe('inOrder');
  });

  it('gives the stable order whatever moved: a few, many, up or down, among equals', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const rand = rng(seed * 7919);
      const n = 50 + Math.floor(rand() * 600);
      const items: Item[] = Array.from({ length: n }, (_, i) => ({
        _zIndex: Math.floor(rand() * 25),
        id: i,
      }));
      items.sort((a, b) => a._zIndex - b._zIndex);
      for (let round = 0; round < 12; round++) {
        const k = 1 + Math.floor(rand() * rand() * (n / 3));
        for (let m = 0; m < k; m++)
          set(items[Math.floor(rand() * n)], Math.floor(rand() * 25) / (rand() < 0.2 ? 2 : 1));
        const want = sortedIds(items);
        // every third round on the full-sort path
        sortMarked(items, round % 3 === 2 ? 0 : n);
        expect(ids(items)).toEqual(want);
      }
    }
  });
});

describe('sortQueued', () => {
  type Queued = Item & { _at?: number };
  const make = (n: number, z: (i: number) => number): Queued[] =>
    Array.from({ length: n }, (_, i) => ({ _zIndex: z(i), id: i, _at: i }));

  it('gives the stable order whatever moved, with places that drifted or are unknown', () => {
    const paths = new Set<string>();
    for (let seed = 1; seed <= 200; seed++) {
      const rand = rng(seed * 104729);
      let next = 1000;
      const items = make(2 + Math.floor(rand() * 300), () => Math.floor(rand() * 30));
      items.sort((a, b) => a._zIndex - b._zIndex);
      for (let round = 0; round < 20; round++) {
        const queued: Queued[] = [];
        // some leave: the places the others were noted at drift
        while (items.length > 2 && rand() < 0.4) items.splice(Math.floor(rand() * items.length), 1);
        const k = Math.floor(rand() * rand() * 30);
        for (let m = 0; m < k; m++) {
          let item: Queued;
          if (rand() < 0.25) {
            // one joins, at the end or anywhere, with or without a noted place
            item = { _zIndex: 0, id: next++, _at: rand() < 0.5 ? undefined : items.length + 5 };
            items.splice(rand() < 0.7 ? items.length : Math.floor(rand() * items.length), 0, item);
          } else item = items[Math.floor(rand() * items.length)];
          set(item, Math.floor(rand() * 30) / (rand() < 0.2 ? 2 : 1));
          queued.push(item);
          if (rand() < 0.1) queued.push(item);
        }
        const want = sortedIds(items);
        paths.add(sortQueued(items, queued, round % 7 === 6 ? 0 : items.length));
        expect(ids(items)).toEqual(want);
      }
    }
    expect([...paths].sort()).toEqual(['full', 'inOrder', 'merged']);
  });

  it('visits only what moved: one child in a layer of 100 000', () => {
    let reads = 0,
      writes = 0;
    const items = Array.from({ length: 100_000 }, (_, i) => {
      let z = i,
        flag = 0;
      return {
        id: i,
        _at: i,
        get _zIndex() {
          reads++;
          return z;
        },
        set _zIndex(v) {
          z = v;
        },
        get _moved() {
          reads++;
          return flag;
        },
        set _moved(v) {
          flag = v;
        },
      };
    });
    const counted = new Proxy(items, {
      set(target, key, value) {
        writes++;
        return Reflect.set(target, key, value);
      },
    });
    const one = items[500];
    set(one, 530.5);
    expect(sortQueued(counted, [one], 10_000)).toBe('merged');
    expect(items[530]).toBe(one);
    // two binary searches, and the thirty it passed shifted by one
    expect(reads).toBeLessThan(50);
    expect(writes).toBe(31);
  });
});
