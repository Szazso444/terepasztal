import { Container, Sprite, Texture } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { tileToWorld } from '../engine/iso';
import { BORE_DROP, BORE_RAMP, type Bore, type BorePiece } from '../world/below';
import { LEVEL_TILES } from '../world/clearance';
import { railLevel } from '../world/railProfile';
import { bedLevel, belowPath, groundLevel, outside, placeOn } from './belowPath';
import { BoreView } from './boreView';

const PX = 10;
/** A stretch along x (or y) from tile 5 on row 8, `n` pieces long. */
function straight(cls: Bore['cls'], n = 20, alongX = true): Bore {
  const path = Array.from({ length: n }, (_, i): BorePiece =>
    alongX ? [5 + i, 8, 1, 'straight'] : [8, 5 + i, 0, 'straight'],
  );
  return { cls, path, way: 'under', wet: path.map(() => false) };
}
/** One that turns once below. */
const turning: Bore = {
  cls: 'maglev',
  path: [
    ...Array.from({ length: 7 }, (_, i): BorePiece => [9 + i, 8, 1, 'straight']),
    [16, 8, 2, 'curve'],
    ...Array.from({ length: 8 }, (_, i): BorePiece => [20, 13 + i, 0, 'straight']),
  ],
  way: 'under',
  wet: Array.from({ length: 16 }, () => false),
};
const flat = () => 0;

describe('the line of a stretch below', () => {
  for (const cls of ['maglev', 'hyperloop'] as const)
    it(`${cls}: starts and ends on the ground, and is as deep as told between its mouths`, () => {
      for (const alongX of [true, false]) {
        const p = belowPath(straight(cls, 20, alongX), flat);
        expect(p.length).toBeCloseTo(20);
        expect(p.mouths.map((m) => m.at)).toEqual([BORE_RAMP, 20 - BORE_RAMP]);
        expect(p.mouths.map((m) => m.away)).toEqual([false, true]);
        expect(bedLevel(p, 0)).toBeCloseTo(0);
        expect(bedLevel(p, p.length)).toBeCloseTo(0);
        // from half a tile past a mouth on (`stretchShare`)
        for (let s = BORE_RAMP + 0.5; s <= 13.5; s++)
          expect(bedLevel(p, s) * LEVEL_TILES).toBeCloseTo(-BORE_DROP[cls]);
        // down all the way, and no steps
        for (let s = 0.1; s <= BORE_RAMP; s += 0.1) {
          expect(bedLevel(p, s)).toBeLessThanOrEqual(bedLevel(p, s - 0.1) + 1e-9);
          expect(bedLevel(p, s - 0.1) - bedLevel(p, s)).toBeLessThan(0.3);
        }
      }
    });
  it('goes from the level of one ramp to that of the other below', () => {
    const p = belowPath(straight('hyperloop'), (x) => (x > 15 ? 3 : 1));
    expect(groundLevel(p, 0)).toBe(1);
    expect(groundLevel(p, p.length)).toBe(3);
    expect(groundLevel(p, 10)).toBeCloseTo(2);
  });
  it('follows the arc of a turn, and finds a place on it from either end', () => {
    const p = belowPath(turning, flat);
    for (let i = 1; i < p.points.length; i++)
      expect(p.along[i] - p.along[i - 1], `${i}`).toBeLessThan(0.2);
    for (let i = 0; i < p.points.length; i += 7) {
      const at = placeOn(p, p.points[i].x, p.points[i].y);
      if (at !== undefined) expect(at).toBeCloseTo(p.along[i], 1);
    }
    expect(outside(p, 0)).toBe(BORE_RAMP);
    expect(outside(p, p.length / 2)).toBeLessThan(0);
  });
});

describe('the view of the stretches below', () => {
  const setup = (bore: Bore, water: (x: number, y: number) => boolean = () => false) => {
    const objects = new Container(),
      view = new BoreView({
        objects,
        levelAt: flat,
        levelPx: () => PX,
        water,
        tint: () => 0xffffff,
      });
    view.sync([bore]);
    return { objects, view };
  };
  const car = (objects: Container, x: number, y: number) => {
    const s = objects.addChild(new Sprite(Texture.WHITE)),
      p = tileToWorld(x, y);
    s.position.set(p.x, p.y);
    return s;
  };
  /** The twins shown in the bores now. */
  const twins = (view: BoreView) => {
    const out: Sprite[] = [],
      walk = (c: Container) => {
        if (c instanceof Sprite && c.parent?.sortableChildren) out.push(c);
        for (const k of c.children) walk(k as Container);
      };
    walk(view.under);
    walk(view.wet);
    return out;
  };

  it('sinks the ramp’s own bed to where a train on it runs', () => {
    const bore = straight('maglev'),
      { view } = setup(bore),
      p = view.paths[0].path;
    for (const x of [5, 8, 10, 19, 22, 24]) {
      const ramp = view.rampAt(x, 8)!;
      const bed = {
        axis: 'x' as const,
        spans: [{ from: x - 2, to: x + 2, a: 0, b: 0 }],
        flat: false,
        sink: {
          at: ramp.at,
          out: ramp.out,
          levels: BORE_DROP.maglev / LEVEL_TILES,
          ramp: ramp.ramp,
        },
      };
      for (const t of [x - 0.5, x, x + 0.4])
        expect(railLevel(bed, t), `${x} ${t}`).toBeCloseTo(
          bedLevel(p, placeOn(p, t, 8) ?? t - 4.5),
        );
    }
    expect(view.rampAt(12, 8)).toBeNull();
  });

  it('cuts a car on a ramp, hides it below, and shows it there only where the bore shows', () => {
    const bore = straight('hyperloop'),
      { objects, view } = setup(bore);
    const pass = (x: number, below: boolean) => {
      const s = car(objects, x, 8);
      view.begin();
      view.enter(x, 8, below ? -1 : 0);
      view.dress(s, x, 8, 0.9);
      view.end();
      return s;
    };
    const up = pass(7, false);
    expect(up.visible && !!up.mask).toBe(true);
    const down = pass(15, true);
    expect(down.visible).toBe(false);
    expect(twins(view)).toHaveLength(0);
    view.reveal(() => true);
    expect(pass(15, true).visible).toBe(false);
    expect(twins(view)).toHaveLength(1);
    // half in a mouth: seen on both sides of it, each picture cut
    const half = pass(10.6, true);
    expect(half.visible && !!half.mask).toBe(true);
    expect(twins(view)).toHaveLength(1);
    expect(twins(view)[0].mask).toBeTruthy();
    // a car on the surface over the line is left alone
    const over = pass(15, false);
    expect(over.visible && !over.mask).toBe(true);
    expect(twins(view)).toHaveLength(0);
    view.sync([]);
    expect(view.under.children).toHaveLength(0);
  });

  it('shows through water without being revealed', () => {
    const bore = straight('maglev'),
      { objects, view } = setup(bore, (x) => x >= 13 && x <= 16),
      s = car(objects, 15, 8);
    view.begin();
    view.enter(15, 8, -1);
    view.dress(s, 15, 8, 1.5);
    view.end();
    expect(twins(view)).toHaveLength(1);
  });

  it('shows what is in the water under all that stands over it, what is revealed over the ground', () => {
    const { view } = setup(straight('maglev'), (x) => x >= 13 && x <= 16);
    expect(view.wet.children.length).toBeGreaterThan(0);
    const dry = view.under.children.length + view.over.children.length,
      wet = view.wet.children.length;
    view.reveal(() => true);
    expect(view.wet.children).toHaveLength(wet);
    expect(view.under.children.length + view.over.children.length).toBeGreaterThan(dry);
  });

  it('lets no lamp shine past a portal', () => {
    const { view } = setup(straight('maglev')),
      light = (x: number, dir: number, below = false) =>
        view.light({ x, y: 8 }, { x: x + Math.cos(dir), y: 8 }, dir, below);
    expect(light(2, 0)).toBe(1);
    expect(light(9.8, 0)).toBe(0);
    expect(light(15, 0, true)).toBe(0);
    expect(light(15, 0)).toBe(1);
    // coming up it falls on the ramp again
    expect(light(21, 0)).toBeGreaterThan(0.5);
  });
});
