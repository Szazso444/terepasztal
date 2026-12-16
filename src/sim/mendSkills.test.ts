import { beforeEach, describe, expect, it } from 'vitest';
import { wagonDef } from '../gacha/items';
import { depotWith } from '../testing/storeFixtures';
import { line, simWorld, type SimWorld } from '../testing/simWorld';
import { isWorksTrain, MEND, mendRate, type MendPlace } from './mendSkills';
import { DEFAULT_RULES, rules } from './rules';
import { SimStep, startStock, type StepContext } from './step';

beforeEach(() => Object.assign(rules, DEFAULT_RULES));

const plain: MendPlace = { kind: 'straight', broken: false, wired: false };
const rate = (ids: string[], at?: Partial<MendPlace>) =>
  mendRate(ids.map(wagonDef), at && { ...plain, ...at });

describe('the rate of several machines', () => {
  it('is the fastest in full and half of every other, in any order', () => {
    expect(rate(['tamper', 'ballast_hopper'])).toBe(6);
    expect(rate(['ballast_hopper', 'tamper'])).toBe(6);
    expect(rate(['tamper', 'tamper'])).toBe(7.5);
    expect(rate(['maint_wagon_narrow', 'mine_tub'])).toBe(1);
  });

  it('counts a machine double where it is at home, and only that one', () => {
    for (const kind of ['switch', 'switch3', 'crossing'] as const)
      expect(rate(['mow_crane_car'], { kind }), kind).toBe(3);
    expect(rate(['mow_crane_car'], { kind: 'curve' })).toBe(1.5);
    expect(rate(['crane_flat'], { broken: true })).toBe(5);
    expect(rate(['narrow_crane_flat'], { broken: true })).toBe(4);
    expect(rate(['catenary_car'], { wired: true })).toBe(6);
    // the crane at 5 sets the pace over the tamper at 5, which helps at half
    expect(rate(['tamper', 'crane_flat'], { broken: true })).toBe(7.5);
  });
});

describe('a works train', () => {
  const works = (...ids: string[]) => isWorksTrain(ids.map(wagonDef));
  it('has nothing but maintenance machines, and one at least', () => {
    expect(works('tamper', 'ballast_hopper')).toBe(true);
    expect(works('tamper', 'mine_tub')).toBe(false);
    expect(works()).toBe(false);
  });
});

/** A depot at the west end of a straight Branch line, worn by nothing else. */
function world() {
  rules.trackWearMul = 0;
  rules.trackRepairSeconds = 60;
  const w = simWorld({ terrain: 'grass', size: 96 });
  const goods = { ...startStock(), wood: 5000, stone: 5000, iron: 5000, steel: 5000 };
  const store = depotWith(w, goods, { x: 4, y: 30 });
  line(w, 6, 30, 60);
  return { w, store };
}
const health = (w: SimWorld, x: number) => w.track.get(x, 30)!.wear.health;
const wear = (w: SimWorld, x: number, h: number) => w.builder.wear.setHealth(x, 30, h);
/** A maintenance train of these machines rolled out of the depot. */
function send(w: SimWorld, ...machines: string[]) {
  const t = w.fleet.create(
    [w.inventory.add('adler', 0).uid],
    machines.map((m) => w.inventory.add(m, 0).uid),
    [],
    undefined,
    'maintenance',
  );
  if (typeof t === 'string') throw new Error(`fleet.create: ${t}`);
  return t;
}
function until(w: SimWorld, done: () => boolean, limit = 600) {
  const step = new SimStep(w);
  const ctx: StepContext = { mode: 'play', weather: false };
  const end = w.clock.time + limit;
  while (!done()) {
    if (w.clock.time > end) throw new Error(`nothing came of it in ${limit} game seconds`);
    w.clock.run((gdt) => step.run(gdt, ctx));
  }
}
/** Game seconds a train of these machines works on the piece at 20, worn to `from`. */
function seconds(machines: string[], from: number, lay?: (w: SimWorld) => void) {
  const { w } = world();
  lay?.(w);
  wear(w, 20, from);
  const t = send(w, ...machines);
  until(w, () => t.state === 'repairing');
  const start = w.clock.time;
  until(w, () => health(w, 20) >= 1);
  return w.clock.time - start;
}

describe('the skills at work', () => {
  it('a second machine shortens the job', () => {
    const one = seconds(['ballast_hopper'], 0.2);
    expect(one / seconds(['ballast_hopper', 'ballast_hopper'], 0.2)).toBeCloseTo(1.5, 1);
  });

  it('the crane flat is twice as fast on a piece that had failed', () => {
    // 100% at 5 against 80% at 2.5
    expect(seconds(['crane_flat'], 0)).toBeCloseTo(60 / 5, 0);
    expect(seconds(['crane_flat'], 0.2)).toBeCloseTo(48 / 2.5, 0);
  });

  it('the catenary car is twice as fast under the wire', () => {
    const bare = seconds(['catenary_car'], 0.2);
    const wired = seconds(['catenary_car'], 0.2, (w) => {
      w.fleet.supplyAt = (x) => (x === 20 ? 'third_rail' : null);
    });
    expect(bare / wired).toBeCloseTo(2, 1);
  });

  it('the tamper takes work under 70%, the others leave it', () => {
    for (const [machine, takes] of [
      ['tamper', true],
      ['ballast_hopper', false],
    ] as const) {
      const { w } = world();
      wear(w, 20, 0.6);
      expect(send(w, machine).maint?.ax === 20, machine).toBe(takes);
    }
    const { w } = world();
    wear(w, 20, 0.75);
    expect(send(w, 'tamper').maint).toBeNull();
  });

  it('the regulator mends the pieces on either side at half speed, and no others', () => {
    const { w } = world();
    for (const x of [18, 19, 21, 22]) wear(w, x, 0.5);
    wear(w, 20, 0.2);
    const t = send(w, 'ballast_regulator');
    until(w, () => t.state === 'repairing');
    until(w, () => health(w, 20) >= 1);
    expect(health(w, 19)).toBeCloseTo(0.9, 1);
    expect(health(w, 21)).toBeCloseTo(0.9, 1);
    expect([health(w, 18), health(w, 22)]).toEqual([0.5, 0.5]);
  });

  it('the hopper leaves fresh ballast: less wear for ten days, then none', () => {
    const { w } = world();
    wear(w, 20, 0.2);
    send(w, 'ballast_hopper');
    until(w, () => health(w, 20) >= 1);
    expect(w.track.get(20, 30)!.wear.bedding).toBe(MEND.beddingDays);
    rules.trackWearMul = 1;
    w.builder.wear.daily();
    expect(1 - health(w, 20)).toBeCloseTo((1 - health(w, 30)) * MEND.beddingWear, 6);
    for (let i = 1; i < MEND.beddingDays; i++) w.builder.wear.daily();
    expect(w.track.get(20, 30)!.wear.bedding).toBeUndefined();
  });

  it('a save keeps the fresh ballast, and a broken one is left out', () => {
    const { w } = world();
    w.builder.wear.bed(20, 30);
    w.builder.wear.daily();
    const saved = JSON.parse(JSON.stringify(w.builder.wear.toJSON())) as never;
    const again = world().w;
    again.builder.wear.fromJSON(saved);
    expect(again.track.get(20, 30)!.wear.bedding).toBe(9);
    const broken = world().w;
    const bad = { bedding: [7, [20, 30], [21, 30, 'x'], [1, 1, 5], [22, 30, 900]] };
    broken.builder.wear.fromJSON(bad as never);
    expect(broken.builder.wear.toJSON().bedding).toEqual([[22, 30, MEND.beddingDays]]);
  });

  it('the tool van pays a quarter less', () => {
    const paid = (skilled: boolean) => {
      const { w, store } = world();
      rules.trackRepairPrice = 100;
      wear(w, 20, 0.2);
      const t = send(w, 'maint_wagon_branch');
      if (skilled) t.wagons[0].def = { ...t.wagons[0].def, mendSkill: 'cheap' };
      const goods = Object.keys(w.builder.wear.repairDue(w.track.get(20, 30)!, 1));
      const sum = () => goods.reduce((n, k) => n + store.get(k), 0);
      const before = sum();
      until(w, () => health(w, 20) >= 1);
      return before - sum();
    };
    const full = paid(false);
    expect(full).toBeGreaterThan(20);
    expect(paid(true) / full).toBeCloseTo(MEND.price, 1);
  });

  it('the small locomotive burns half on Maintenance, and as ever on another mode', () => {
    const { w } = world();
    const t = send(w, 'maint_wagon_branch');
    t.locos[0].def = { ...t.locos[0].def, type: 'diesel', fuelPerTile: 0.04 };
    t.locos[0].engaged = true;
    const usual = t.oilRate;
    expect(usual).toBeGreaterThan(0);
    t.locos[0].def = { ...t.locos[0].def, mendSkill: 'thrifty' };
    expect(t.oilRate).toBeCloseTo(usual * MEND.fuel, 9);
    t.mode = 'freight';
    expect(t.oilRate).toBeCloseTo(usual, 9);
  });

  it('the cab locomotive keeps its speed on degraded track', () => {
    const top = (steady: boolean) => {
      const { w } = world();
      for (let x = 14; x <= 44; x++) wear(w, x, 0.25);
      wear(w, 50, 0);
      const t = send(w, 'maint_wagon_branch');
      if (steady) t.locos[0].def = { ...t.locos[0].def, mendSkill: 'steady' };
      let best = 0;
      until(w, () => {
        const x = t.headTile?.x ?? 0;
        if (x >= 25 && x <= 35) best = Math.max(best, t.speed);
        return x > 36;
      });
      return best;
    };
    expect(top(false) / top(true)).toBeCloseTo(rules.trackDegradedSpeed, 1);
  });
});
