import { describe, expect, it } from 'vitest';
import { Container, Rectangle, Sprite, Texture, TextureSource } from 'pixi.js';
import { Rng } from '../engine/rng';
import { AtmosphereTint, keepTinted, multiplyTint, setOwnTint, shareOf } from './atmosphere';
import { ChunkCull } from './chunkCull';

const SOURCE = new TextureSource({ width: 256, height: 256 });
const texture = new Texture({ source: SOURCE, frame: new Rectangle(0, 0, 64, 32) });
const SCREEN = { width: 640, height: 360 };

/** The atmosphere as it was: a new colour writes every object of the layer. */
class FullRetint {
  private color = 0xffffff;
  private tints = new WeakMap<Container, { base: number; applied: number; share: number }>();
  private added = new Set<Container>();
  private cursor = 0;
  constructor(readonly layer: Container) {
    layer.on('childAdded', (child: Container) => {
      this.added.add(child);
      this.retint(child);
    });
  }
  tint(object: Container, base: number, share?: number) {
    if (object.label === 'emissive') {
      object.tint = base;
      return;
    }
    const part = share ?? this.tints.get(object)?.share ?? 1,
      applied = multiplyTint(base, shareOf(this.color, part));
    this.tints.set(object, { base, applied, share: part });
    object.tint = applied;
  }
  apply(color: number) {
    if (color !== this.color) {
      this.color = color;
      this.added.clear();
      for (const object of this.layer.children) this.retint(object);
      return;
    }
    for (const object of this.added)
      if (object.parent === this.layer && !object.destroyed) this.retint(object);
    this.added.clear();
    const children = this.layer.children,
      n = children.length;
    if (!n) return;
    if (this.cursor >= n) this.cursor = 0;
    const end = Math.min(n, this.cursor + 128);
    for (let i = this.cursor; i < end; i++) {
      const object = children[i];
      if (object.label === 'emissive') continue;
      const t = this.tints.get(object);
      if (!t || object.tint !== t.applied) this.retint(object);
    }
    this.cursor = end;
  }
  private retint(object: Container) {
    if (object.label === 'emissive') return;
    const t = this.tints.get(object);
    this.tint(object, t && object.tint === t.applied ? t.base : object.tint);
  }
}

/** A camera root with one culled layer and its atmosphere, and a layer without either. */
function world() {
  const root = new Container(),
    layer = root.addChild(new Container()),
    elsewhere = root.addChild(new Container()),
    atmosphere = new AtmosphereTint(layer),
    cull = new ChunkCull(layer);
  atmosphere.follow(cull);
  return { root, layer, elsewhere, atmosphere, cull };
}

const sprite = (x = 0, y = 0, label?: string) =>
  new Sprite({ texture, cullable: true, x, y, label });
/** A few values, so that a colour comes back and tints meet. */
const colour = (rng: Rng) =>
  rng.pick([0xffffff, 0x5c6bad, 0x808080, 0xffcc99, rng.int(0, 0xffffff)]);

describe('the atmosphere over a culled layer', () => {
  it('shows on every shown object the tint the full retint gives it', () => {
    let compared = 0,
      stale = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const rng = new Rng(seed),
        mine = world(),
        layer = new Container(),
        elsewhere = new Container(),
        full = new FullRetint(layer);
      const pairs: [Sprite, Sprite][] = [],
        lines: [Sprite, Sprite][] = [];
      let night = 0xffffff;
      const add = () => {
        const emissive = rng.chance(0.1) ? 'emissive' : undefined,
          a = sprite(rng.range(-2000, 2000), rng.range(-900, 900), emissive),
          b = sprite(a.x, a.y, emissive);
        if (rng.chance(0.5)) a.tint = b.tint = colour(rng);
        mine.layer.addChild(a);
        layer.addChild(b);
        const pair: [Sprite, Sprite] = [a, b];
        pairs.push(pair);
        return pair;
      };
      const own = ([a, b]: [Sprite, Sprite]) => {
        const base = colour(rng),
          share = rng.chance(0.3) ? rng.pick([0, 0.4, 0.7, 1]) : undefined;
        setOwnTint(a, base, share);
        if (b.parent === layer) full.tint(b, base, share);
        else b.tint = base;
      };
      // from all colours: one that meets what a culled object was left with is not told from it
      const straight = ([a, b]: [Sprite, Sprite]) => (a.tint = b.tint = rng.int(0, 0xffffff));
      for (let i = 0; i < 150; i++) add();
      for (let i = 0; i < 4; i++) {
        const line = add();
        keepTinted(line[0]);
        lines.push(line);
      }
      for (let frame = 0; frame < 200; frame++) {
        if (rng.chance(0.4)) mine.root.position.set(rng.range(-1800, 2200), rng.range(-700, 1000));
        const steps = rng.chance(0.5);
        for (let k = rng.int(0, 8); k > 0; k--) {
          const pair = rng.pick(pairs),
            [a, b] = pair,
            op = rng.int(0, 8),
            line = lines.includes(pair);
          if (op === 0) add();
          else if (op <= 2) own(pair);
          else if (op === 3) a.position.copyFrom(b.position.set(rng.range(-2000, 2000), a.y));
          else if (op === 4 && !line) {
            pairs.splice(pairs.indexOf(pair), 1);
            if (rng.chance(0.5)) {
              a.destroy();
              b.destroy();
            } else {
              a.removeFromParent();
              b.removeFromParent();
              // out of the layer, then perhaps back into it
              expect(a.tint).toBe(b.tint);
              mine.elsewhere.addChild(a);
              elsewhere.addChild(b);
              pairs.push(pair);
              // shown here or not is no matter: no cull looks at that layer
              a.culled = false;
            }
          } else if (op === 5 && a.parent !== mine.layer) {
            mine.layer.addChild(a);
            layer.addChild(b);
          } else if (op === 6 && !a.culled) straight(pair);
        }
        // a tint set straight on any object, culled or not, before a colour step
        if (steps) {
          if (rng.chance(0.3)) straight(rng.pick(pairs));
          let next = colour(rng);
          while (next === night) next = colour(rng);
          night = next;
        }
        mine.atmosphere.apply(night);
        full.apply(night);
        // the track's copies are set straight every frame
        for (const pair of lines) straight(pair);
        if (rng.chance(0.3)) own(rng.pick(pairs));
        mine.cull.update(SCREEN.width, SCREEN.height);
        for (const [a, b] of pairs) {
          if (a.parent === mine.layer && a.culled) {
            if (a.tint !== b.tint) stale++;
            continue;
          }
          compared++;
          if (a.tint !== b.tint)
            expect([seed, frame, a.uid, a.tint]).toEqual([seed, frame, a.uid, b.tint]);
        }
      }
    }
    // the runs do show objects, and do leave culled ones behind
    expect(compared).toBeGreaterThan(100000);
    expect(stale).toBeGreaterThan(100000);
  });

  /** 300 objects, every tenth on the screen, under `night`. */
  function row(night = 0x5c6bad) {
    const w = world(),
      all = Array.from({ length: 300 }, (_, i) =>
        w.layer.addChild(sprite(i % 10 ? 9000 : 100, 100)),
      );
    w.cull.update(SCREEN.width, SCREEN.height);
    w.atmosphere.apply(night);
    w.cull.update(SCREEN.width, SCREEN.height);
    return { ...w, all };
  }
  type Counted = Sprite & { _didContainerChangeTick: number };
  const ticks = (all: Sprite[]) => all.map((s) => (s as Counted)._didContainerChangeTick);

  it('writes no more objects at a colour step than are shown, and measures none for it', () => {
    const { all, atmosphere, cull } = row(),
      before = ticks(all);
    atmosphere.apply(0x804020);
    const written = ticks(all).filter((t, i) => t !== before[i]).length;
    expect(written).toBe(30);
    cull.update(SCREEN.width, SCREEN.height);
    expect(cull.measured).toBe(0);
  });

  it('writes no culled object its own new tint, and gives it that when uncovered', () => {
    const { root, all, atmosphere, cull } = row(),
      far = all[1],
      before = ticks([far]);
    setOwnTint(far, 0xc08040, 0.5);
    expect(ticks([far])).toEqual(before);
    atmosphere.apply(0x804020);
    root.x = -8900;
    cull.update(SCREEN.width, SCREEN.height);
    expect(far.culled).toBe(false);
    expect(far.tint).toBe(multiplyTint(0xc08040, shareOf(0x804020, 0.5)));
  });

  it('brings up to date an object that moves into view, and one that leaves the layer', () => {
    const { all, atmosphere, cull, elsewhere } = row();
    atmosphere.apply(0x804020);
    // culled since before the night fell: nothing has written it
    expect(all[1].tint).toBe(0xffffff);
    all[1].x = 100;
    cull.update(SCREEN.width, SCREEN.height);
    expect(all[1].tint).toBe(0x804020);
    expect(all[2].tint).toBe(0xffffff);
    elsewhere.addChild(all[2]);
    expect(all[2].tint).toBe(0x804020);
  });

  it('takes a tint set straight on a culled object as its own, as the sweep did', () => {
    const { root, all, atmosphere, cull } = row(),
      far = all[1];
    far.tint = 0x00ff00;
    // no colour step: found by the sweep while still culled, and written when uncovered
    for (let i = 0; i < 4; i++) atmosphere.apply(0x5c6bad);
    root.x = -8900;
    cull.update(SCREEN.width, SCREEN.height);
    expect(far.tint).toBe(multiplyTint(0x00ff00, 0x5c6bad));
    atmosphere.apply(0xffffff);
    expect(far.tint).toBe(0x00ff00);
  });

  it('still measures a child that moves in the frame of a colour step', () => {
    const { all, atmosphere, cull } = row(),
      [near] = all;
    near.x = 9000;
    atmosphere.apply(0x804020);
    cull.update(SCREEN.width, SCREEN.height);
    expect(near.culled).toBe(true);
    // and one that hides as it goes, which the step must not count as measured either
    all[10].visible = false;
    all[10].x = 9000;
    atmosphere.apply(0x808080);
    cull.update(SCREEN.width, SCREEN.height);
    expect(all[10].culled).toBe(true);
  });

  it('uncovers a culled child that moves into view in the frame of a colour step', () => {
    const { all, atmosphere, cull } = row(),
      far = all[1];
    far.x = 100;
    atmosphere.apply(0x804020);
    cull.update(SCREEN.width, SCREEN.height);
    expect(far.culled).toBe(false);
    expect(far.tint).toBe(0x804020);
  });

  it('writes an object whose owner sets its tint straight at every step, culled or not', () => {
    const { all, atmosphere } = row(),
      line = all[1];
    keepTinted(line);
    atmosphere.apply(0x804020);
    expect(line.culled).toBe(true);
    expect(line.tint).toBe(0x804020);
  });
});
