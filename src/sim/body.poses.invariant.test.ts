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

/** The hash of each case, taken from the code before the allocation work. */
const CASES = 120;
const GOLDEN: number[] = [
  3084286478, 141171400, 2540959915, 2587907197, 2774272101, 618406642, 2028898177, 2905208861,
  1927905908, 1434611763, 1623982656, 460106605, 1061067829, 1824538736, 1651551807, 1666671054,
  1352635394, 3738180468, 4226611706, 4038597154, 2988468196, 4223477264, 3222615814, 2868319978,
  740757808, 2599559463, 2914572298, 237342613, 89393907, 2107870503, 1732016382, 4150447957,
  632838204, 227798906, 3215663414, 3082109137, 3847075288, 3778595731, 779183139, 3998831342,
  2777153839, 2862419434, 825261396, 176805369, 2420856212, 426653592, 2035027746, 2569493238,
  4252834997, 1272939002, 1669059872, 2798636753, 266890353, 3878181079, 1750913711, 915327658,
  3036463137, 3696808975, 2569506804, 294279956, 1505147226, 1716097372, 904390250, 2420986496,
  3425479789, 3597872735, 1856642895, 1434538928, 2071631659, 942465628, 2735359036, 3290881519,
  2785658804, 4080649987, 3053385676, 3396148055, 3714486837, 171062459, 3397680113, 318949126,
  648191100, 3742922350, 819238725, 2833917002, 2318124340, 3448386580, 423161960, 3349502510,
  781237895, 3543464666, 3751060398, 1899939693, 3207994837, 841055549, 1861114905, 1358212532,
  1058569585, 676152891, 3905797846, 886759811, 1117421297, 3456234307, 1450123283, 942781797,
  2034802196, 3731480961, 3906678749, 1594453554, 3917303454, 691726879, 1006852153, 4002915676,
  1112707701, 1560830173, 227432804, 867191683, 3909602859, 3735778452, 2922106779, 3116470771,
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
