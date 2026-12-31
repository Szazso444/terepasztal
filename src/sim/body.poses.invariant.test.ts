// Posing a moving train allocates a lot; the work was cut without changing a result. This pins the
// results: every number the pose path returns, as exact bits, for seeded consists on seeded curvy
// trails that advance as a moving train's does. Any change to a pose, however small, fails it.
import { describe, it, expect } from 'vitest';
import { content } from '../data/content';
import { Rng } from '../engine/rng';
import {
  vehicleSpec,
  poseConsist,
  type BodyFields,
  type ConsistPoses,
  type VehicleSpec,
} from './body';

type P = { x: number; y: number };

/** a hinged half on a truck of its own, hanging on a body with two; and two halves hinged to each other */
const HINGED: BodyFields[] = [
  {
    gear: {
      parts: [
        { part: 'rear', from: 0, to: 0.47, trucks: [[0.06, 0.12, 0.18]], hinge: 'front' },
        {
          part: 'body',
          from: 0.47,
          to: 1,
          trucks: [
            [0.51, 0.57, 0.63],
            [0.81, 0.87, 0.93],
          ],
        },
      ],
    },
    lengthTiles: 4.3,
    spriteGear: true,
    truckSprites: { rear: [0], body: [0, 1] },
  },
  {
    gear: {
      parts: [
        {
          part: 'rear',
          from: 0,
          to: 0.41817,
          trucks: [[0.07749, 0.14762, 0.21774, 0.28787]],
          hinge: 'front',
        },
        {
          part: 'body',
          from: 0.41817,
          to: 1,
          trucks: [[0.71494, 0.78506, 0.85519, 0.92532]],
          hinge: 'rear',
        },
      ],
    },
    lengthTiles: 4.8115,
    spriteGear: true,
    truckSprites: { rear: [0], body: [0] },
  },
];

const f64 = new Float64Array(1);
const u32 = new Uint32Array(f64.buffer);

/** FNV-1a over the exact bits of every number fed to it. */
class Hash {
  h = 0x811c9dc5;
  private mix(v: number) {
    this.h = Math.imul(this.h ^ v, 0x01000193) >>> 0;
  }
  num(n: number) {
    f64[0] = n;
    this.mix(u32[0]);
    this.mix(u32[1]);
  }
  flag(b: boolean | undefined) {
    this.mix(b === undefined ? 2 : b ? 1 : 0);
  }
}

function hashPoses(h: Hash, r: ConsistPoses) {
  for (const v of r.vehiclePoses) {
    h.num(v.x);
    h.num(v.y);
    h.num(v.heading);
    for (const s of v.segments) {
      h.num(s.x);
      h.num(s.y);
      h.num(s.angle);
      h.num(s.L);
      h.flag(s.mirror);
      h.num(s.delta);
      h.num(s.residualGap);
      h.num(s.wheelGap);
      for (const b of s.bogies) {
        for (const n of [b.x, b.y, b.angle, b.foreAft, b.lateral, b.drawX, b.drawY]) h.num(n);
        h.flag(b.hidden);
        h.num(b.truck ?? -1);
      }
    }
  }
  for (const p of r.poses) {
    h.num(p.x);
    h.num(p.y);
    h.num(p.heading);
  }
}

/** One case: a consist, a direction and a trail that grows at the front and is trimmed behind. */
export function runCase(seed: number, pose: typeof poseConsist, seen = new Set<string>()): number {
  const rng = new Rng(seed);
  const locos = content.locomotives;
  const wagons = content.wagons;
  // the first cases take each locomotive in turn, so none goes unposed
  const defs: BodyFields[] = [
    seed <= locos.length ? locos[seed - 1] : locos[rng.int(0, locos.length - 1)],
  ];
  // no vehicle in the content has hinged halves yet: some cases bring their own
  if (seed % 7 === 0) defs[0] = HINGED[(seed / 7) % HINGED.length];
  const nw = rng.int(0, 3);
  for (let i = 0; i < nw; i++) defs.push(wagons[rng.int(0, wagons.length - 1)]);
  const specs: VehicleSpec[] = defs.map((d) => vehicleSpec(d));
  const reversed = rng.chance(0.4);
  if (reversed) seen.add('reversed');
  for (const v of specs)
    v.segments.forEach((g, i) => {
      if (g.pinned) seen.add('pinned');
      if (g.hinge) seen.add('hinged');
      if (g.mirror) seen.add('mirrored');
      if (g.pinned && g.part === 'tender' && v.segments[i - 1]?.part === 'engine')
        seen.add('engine and tender');
      if (g.pinned && !g.rigid?.length && (g.at?.length ?? 0) > 2) seen.add('articulated');
      if (g.rigid && g.rigid.length >= 2) seen.add('fixed axles');
    });
  const length = specs.reduce((a, s) => a + s.L + 0.2, 0);
  const trail: (P & { seg: number })[] = [];
  const trailLen: number[] = [];
  let x = 0;
  let y = 0;
  let a = rng.range(0, Math.PI * 2);
  let turn = 0;
  let cum = 0;
  const cums: number[] = [];
  const h = new Hash();
  const push = () => {
    // a curve now and then, straight between
    if (rng.chance(0.05)) turn = rng.chance(0.4) ? 0 : rng.range(-0.12, 0.12);
    a += turn;
    const step = rng.range(0.04, 0.12);
    x += Math.cos(a) * step;
    y += Math.sin(a) * step;
    const last = trail[trail.length - 1];
    const d = last ? Math.hypot(x - last.x, y - last.y) : 0;
    cum += d;
    cums.push(cum);
    trailLen.push(d);
    trail.push({ x, y, seg: 0 });
    while (trail.length > 2 && cum - cums[1] > length + 2) {
      trail.shift();
      cums.shift();
      trailLen.shift();
    }
  };
  while (cum < length + 2) push();
  for (let call = 0; call < 40; call++) {
    const steps = rng.int(1, 3);
    for (let i = 0; i < steps; i++) push();
    hashPoses(h, pose(trail, trailLen, specs, reversed));
  }
  return h.h;
}

/**
 * The hash of each case, taken from the code before the allocation work and again when the rolling
 * stock was rebuilt after its pictures (new lengths and axle plans for the Rocket, the 490 and the
 * wagons). The cases draw from the content's vehicle lists, so adding a vehicle moves them too: record
 * again (PRINT_GOLDEN=1) only after the old lists still give the old numbers.
 */
const CASES = 120;
const GOLDEN: number[] = [
  2685995240, 2519981792, 420723201, 1390696628, 227167972, 2702928350, 2028898177, 2905208861,
  3275677990, 1792822357, 3837179359, 3521143859, 881887214, 1477658290, 122872247, 653498205,
  1052533938, 4291518739, 4226611706, 3604508185, 28403619, 3262474357, 3222615814, 1119026323,
  4244098780, 1362141858, 1781451286, 1669472857, 89393907, 339046192, 4195467792, 1090526021,
  656280572, 240476689, 3215663414, 2436829590, 1384686320, 4258640442, 779183139, 3223660909,
  1245527473, 2598010243, 3631608157, 4011807343, 2420856212, 426653592, 2905225830, 1111042444,
  3593080910, 654236885, 1673549431, 3419352673, 4179004822, 3972054827, 171860081, 538270345,
  4067150203, 1983017362, 2935741160, 2728231164, 183687947, 241742621, 904390250, 4050319050,
  3868114941, 3597872735, 950541950, 595513991, 1500162750, 2772542281, 4037941168, 1183585287,
  2128058926, 1797458266, 2102476847, 3013730535, 3714486837, 219113826, 3480619328, 2422141236,
  1491488547, 2338446496, 242812744, 4281791060, 4116271222, 198585824, 2265158062, 978756103,
  3760220906, 3543464666, 3751060398, 1473307981, 132614475, 3277194680, 2804763992, 1056668460,
  3588828089, 676152891, 3539099816, 4051747131, 1646931616, 3389469967, 1202022059, 2644069599,
  1986360738, 4091739572, 2181555965, 1277049185, 888662943, 3239172723, 2536224793, 1904824553,
  3594646798, 2413038494, 1942073868, 3122966730, 1388656893, 2418680567, 488476478, 3312067009,
];

describe('posing a consist', () => {
  it('reaches every way of posing a body', () => {
    const seen = new Set<string>();
    for (let seed = 1; seed <= CASES; seed++) runCase(seed, poseConsist, seen);
    for (const kind of [
      'reversed',
      'pinned',
      'hinged',
      'mirrored',
      'engine and tender',
      'articulated',
      'fixed axles',
    ])
      expect(seen, kind).toContain(kind);
  });

  it('gives the same numbers as before (exact bits, seeded)', () => {
    const got: number[] = [];
    for (let seed = 1; seed <= CASES; seed++) got.push(runCase(seed, poseConsist));
    if (process.env.PRINT_GOLDEN) console.log('GOLDEN', JSON.stringify(got));
    expect(got).toEqual(GOLDEN);
  });
});
