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
  2685995240, 393511230, 1142280368, 861256388, 1598601086, 4118513887, 2028898177, 2905208861,
  3275677990, 3072474891, 2507632832, 537356245, 1879253498, 432343727, 122872247, 1503823347,
  3672789754, 987520262, 4226611706, 266192238, 1021910356, 4021928133, 3222615814, 1119026323,
  3341159563, 854494364, 1781451286, 3166355189, 89393907, 402482406, 3270112787, 3715528051,
  4110607298, 1120566960, 3215663414, 407623656, 1384686320, 339209748, 779183139, 455962501,
  1588008507, 1411770427, 1880327164, 1263083082, 2420856212, 426653592, 606336194, 1596565070,
  3593080910, 3715280528, 1669059872, 420371163, 3566931991, 1325651628, 3877568302, 3082512813,
  3477755751, 1766072139, 2214463990, 1409231592, 1818441981, 1716097372, 904390250, 2980260491,
  1381076887, 3597872735, 3690948017, 2440333102, 465589124, 3899855079, 3705956029, 868770647,
  445783191, 1451825327, 3053385676, 2100014890, 3714486837, 1524304991, 2111892046, 2253936291,
  3169809514, 1666096994, 3786239531, 3991521625, 305052064, 3446243526, 1323306352, 1648890306,
  261544575, 3543464666, 3751060398, 3427429161, 2545722616, 841055549, 4132822190, 1056668460,
  2431110690, 676152891, 2607804321, 1925026898, 1108289117, 2287946003, 1475023481, 1011376732,
  1986360738, 2487751473, 1313392005, 3101058250, 4242674946, 187898498, 4256230933, 2575380381,
  797805115, 534116414, 2073339674, 3367588092, 2383103547, 2418680567, 3209292356, 3312067009,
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
