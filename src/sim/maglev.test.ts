import { describe, it, expect } from 'vitest';
import { content } from '../data/content';
import cargoBase from '../data/cargo.json';
import cargoFull from '../data/cargo_full.json';
import buildingsBase from '../data/buildings.json';
import buildingsFull from '../data/buildings_full.json';
import { BUY_MUL, SELL_MUL } from './trade';
import { craftTier, craftPool } from '../gacha/crafting';
import { TRACK_ITEMS, LINES, lineAge } from '../world/track';
import { unitDef } from '../world/trackGeom';
import { AGE_ORDER } from '../strings';
import { classOf, classRunsOn, gaugeLine, gaugeNetwork, vehicleAccess } from './compat';
import { locoDef, wagonDef } from '../gacha/items';
import { Train } from './trains';
import { consistLength, Polyline, poseVehicle, vehicleFronts } from './body';

const MAGNETIC = AGE_ORDER.indexOf('magnetic');

describe('Maglev Guideway', () => {
  it('is a network of its own, open from the Magnetic age', () => {
    expect(LINES.maglev.network).toBe('maglev');
    expect(lineAge('maglev')).toBe(MAGNETIC);
    expect(LINES.maglev.roadCrossing).toBe(false);
    const kinds = TRACK_ITEMS.filter((i) => i.cls === 'maglev').map((i) => i.kind);
    // its own crossing, then one over each of the four rail lines
    expect(kinds).toEqual(['straight', 'curve', 'switch', ...Array(5).fill('crossing')]);
    // only the tube passes over it
    const over = TRACK_ITEMS.filter((i) => i.cls !== 'maglev' && i.cls2 === 'maglev');
    expect(over.map((i) => i.cls)).toEqual(['hyperloop']);
  });

  it('curves over 5x5 tiles', () => {
    expect(LINES.maglev.n).toBe(5);
    expect(unitDef('curve', LINES.maglev.n, 0).n).toBe(5);
  });

  it('has a coach and a freight car for each engine that let it reach its own speed', () => {
    const maglev = <T extends { gauge?: string }>(list: T[]) =>
      list.filter((d) => d.gauge === 'maglev');
    for (const loco of maglev(content.locomotives))
      for (const carries of ['people', 'bulk'])
        expect(
          maglev(content.wagons).some((w) => w.carries === carries && (w.vmax ?? 0) >= loco.speed),
          `${loco.id} with ${carries}`,
        ).toBe(true);
  });

  it('runs only the Hydrofoil class, which runs nowhere else', () => {
    for (const cls of Object.keys(LINES) as (keyof typeof LINES)[])
      expect(classRunsOn('hydrofoil', cls), cls).toBe(cls === 'maglev');
    for (const tc of ['corvette', 'frigate', 'destroyer', 'cruiser', 'carrier'] as const)
      expect(classRunsOn(tc, 'maglev'), tc).toBe(false);
    expect(vehicleAccess(locoDef('transrapid'), 'maglev')).toBeNull();
    expect(vehicleAccess(locoDef('transrapid'), 'trunk')).not.toBeNull();
    expect(vehicleAccess(locoDef('tgv'), 'maglev')).not.toBeNull();
  });

  it('has a depot of its own that lays guideway, from the Magnetic age', () => {
    const depot = content.stations.defs.find((d) => d.id === 'maglev_depot')!;
    expect(depot.tier).toBe(MAGNETIC);
    expect(depot.gauge).toBe('maglev');
    expect(gaugeNetwork('maglev')).toBe('maglev');
    expect(gaugeLine('maglev')).toBe('maglev');
  });
});

describe('the Hydrofoil sets', () => {
  it('has the values the author chose', () => {
    expect(locoDef('transrapid')).toMatchObject({
      speed: 4,
      power: 160,
      powerPerTile: 0.3,
      rarity: 'SSR',
    });
  });

  it('is of the Hydrofoil class, and a recipe of the Magnetic age', () => {
    expect(classOf(locoDef('transrapid'))).toBe('hydrofoil');
    expect(classOf(wagonDef('transrapid_car'))).toBe('hydrofoil');
    expect(craftTier('transrapid')).toBe(MAGNETIC);
    expect(craftTier('transrapid_car')).toBe(MAGNETIC);
    expect(craftPool('loco', MAGNETIC)).toEqual(['transrapid', 'scmaglev']);
    expect(craftPool('wagon', MAGNETIC)).toEqual([
      'transrapid_car',
      'scmaglev_car',
      'maglev_freight',
    ]);
  });

  it('are two characters: the L0 is faster and dearer in power, the Transrapid pulls more', () => {
    const [tr, l0] = [locoDef('transrapid'), locoDef('scmaglev')];
    expect(l0.speed).toBeGreaterThan(tr.speed);
    expect(l0.powerPerTile!).toBeGreaterThan(tr.powerPerTile!);
    expect(tr.power).toBeGreaterThan(l0.power);
    expect(l0.pushPull).toBe(true);
  });
});

describe('the Transrapid as a push-pull set', () => {
  const car = () => ({ def: wagonDef('transrapid_car'), level: 1 });
  const set = (cars: number) => {
    const t = new Train([{ uid: 1, def: locoDef('transrapid'), level: 1 }]);
    for (let i = 0; i < cars; i++) t.wagons.push({ ...car(), cargo: null, amount: 0 } as never);
    return t;
  };
  /** a straight run of rail along x, head at x = 30 */
  const points = Array.from({ length: 301 }, (_, i) => [i / 10, 0, Math.round(i / 10), 0, 0, 2]);

  it('closes with the same end car, turned round, after the middle cars', () => {
    for (const cars of [0, 1, 3]) {
      const t = set(cars);
      expect(t.vehicleSpecs).toHaveLength(cars + 2);
      const [head, tail] = [t.vehicleSpecs[0], t.vehicleSpecs.at(-1)!];
      expect(tail.L).toBe(head.L);
      expect(tail.segments.map((s) => !!s.mirror)).toEqual(head.segments.map((s) => !s.mirror));
      expect(t.locos).toHaveLength(1);
      expect(t.wagons).toHaveLength(cars);
    }
    const tgv = new Train([{ uid: 1, def: locoDef('tgv'), level: 1 }]);
    expect(tgv.vehicleSpecs).toHaveLength(1);
  });

  it('counts the tail in its length', () => {
    const t = set(2);
    expect(t.length).toBeCloseTo(consistLength(t.carLengths));
    expect(t.length).toBeGreaterThan(set(1).length);
  });

  it('runs as fast with either end ahead, however heavy; a hauled train does not', () => {
    expect(set(0).reverseFactor).toBe(1);
    expect(set(8).reverseFactor).toBe(1);
    expect(new Train([{ uid: 1, def: locoDef('tgv'), level: 1 }]).reverseFactor).toBeLessThan(1);
  });

  it('has an end car at either end of the rail it stands on, and the leading one lights the way', () => {
    const t = set(2);
    t.restoreTrail(points, false);
    expect(t.leadIndex).toBe(0);
    expect(t.poses[0].x).toBeGreaterThan(t.poses[3].x);
    t.restoreTrail(points, true);
    expect(t.leadIndex).toBe(3);
    expect(t.poses[3].x).toBeGreaterThan(t.poses[0].x);
    // symmetrical: turned round, the set stands on the very same rail
    const xs = t.poses.map((p) => p.x).reverse();
    t.restoreTrail(points, false);
    t.poses.forEach((p, i) => expect(p.x).toBeCloseTo(xs[i], 5));
  });

  it('stands in a bend as each car would on its own, the tail still turned round', () => {
    // a quarter turn of 8 tiles' radius between two straights
    const bend = [
      ...Array.from({ length: 100 }, (_, i) => [i / 10, 0, Math.round(i / 10), 0, 0, 2]),
      ...Array.from({ length: 127 }, (_, i) => {
        const a = i / 80;
        const [x, y] = [10 + 8 * Math.sin(a), 8 - 8 * Math.cos(a)];
        return [x, y, Math.round(x), Math.round(y), 0, 2];
      }),
    ];
    const pl = () => new Polyline(bend.map(([x, y]) => ({ x, y })));
    for (const reversed of [false, true]) {
      const t = set(2);
      t.restoreTrail(bend, reversed);
      const specs = t.vehicleSpecs;
      const fronts = vehicleFronts((reversed ? [...specs].reverse() : specs).map((s) => s.L));
      specs.forEach((spec, i) => {
        const front = fronts[reversed ? specs.length - 1 - i : i];
        const alone = poseVehicle(pl(), pl().length - front, spec, reversed);
        expect(t.vehiclePoses[i].x).toBeCloseTo(alone.x, 6);
        expect(t.vehiclePoses[i].heading).toBeCloseTo(alone.heading, 6);
        expect(t.vehiclePoses[i].segments.map((s) => s.mirror)).toEqual(
          alone.segments.map((s) => s.mirror),
        );
      });
      const mirror = (i: number) => t.vehiclePoses[i].segments[0].mirror;
      expect(mirror(3)).toBe(!mirror(0));
    }
  });
});

describe('plastics', () => {
  type Recipe = { in: Record<string, number>; out: Record<string, number> };
  const price: Record<string, number> = Object.fromEntries(
    [...cargoBase, ...cargoFull].map((c) => [c.id, c.price]),
  );
  const worth = (side: Record<string, number>) =>
    Object.entries(side).reduce((a, [id, n]) => a + n * price[id], 0);
  const recipes = [...buildingsBase, ...buildingsFull].flatMap((b) => {
    const { recipe, simpleRecipe, switches } = b as unknown as {
      recipe: Recipe;
      simpleRecipe?: Recipe;
      switches?: (Recipe & { simple?: Recipe })[];
    };
    const all = [recipe, simpleRecipe, ...(switches ?? []).flatMap((s) => [s, s.simple])];
    return all.filter((r): r is Recipe => !!r?.out.plastics);
  });

  it('is never worth making from bought goods to sell again', () => {
    expect(recipes.length).toBeGreaterThanOrEqual(4);
    for (const r of recipes)
      expect(worth(r.out) * SELL_MUL, JSON.stringify(r)).toBeLessThan(worth(r.in) * BUY_MUL);
  });
});
