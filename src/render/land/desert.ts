/**
 * The desert's ground: warm blown sand heaped into dunes (dunes.ts), bare stony ground and dried
 * clay between them, the bed of a wadi, and green only where there is water.
 */
import type { Season } from '../../sim/weather';
import { hash2 } from '../../engine/rng';
import { Material } from '../landscapeModel';
import { sampleSurface, surfaceNoise } from '../terrainMaterials';
import { broadAt, bendAt, BED, desertAt, fanAt, newSpot, rillAt } from './desertLand';
import { alongWind, duneAt, GREAT, leeWide, LOW, newPoint, fromWind } from './dunes';
import { face, lightCrest, paintFace } from './slipface';
import type { Forms, LandBook, Spot } from './ground';
import { defineStroke, type Ramp, type RGB } from './strokes';

const GRAVEL: Ramp = [
    [116, 84, 60],
    [176, 136, 98],
    [240, 212, 166],
  ],
  /** stones the sun has burnt dark */
  VARNISH: Ramp = [
    [72, 50, 42],
    [122, 88, 68],
    [190, 150, 116],
  ],
  STRAW: Ramp = [
    [142, 116, 60],
    [202, 172, 92],
    [240, 216, 138],
  ],
  GREEN: Ramp = [
    [62, 92, 38],
    [116, 148, 54],
    [184, 200, 88],
  ],
  /** the same in winter, half of it dry */
  FADED: Ramp = [
    [86, 88, 50],
    [140, 136, 76],
    [194, 184, 114],
  ],
  BLOOM: Ramp = [
    [84, 104, 56],
    [138, 152, 78],
    [196, 204, 122],
    [176, 112, 190],
  ];

const GLINT: Ramp = [
  [34, 96, 108],
  [70, 150, 154],
  [186, 224, 214],
];
/** Reeds at the water: upright blades of one clump, a few of them ripe. */
defineStroke('reed', [6, 15, 7, 2], (pen, roll, s) => {
  pen.shade(0.6 * s, 0.4 * s, 5 * s, 1.7 * s, 0.7);
  for (let i = 0; i < 13; i++) {
    const x = (roll() - 0.5) * 7 * s,
      high = (6 + roll() * 7.5) * (1 - Math.abs(x) / (9 * s)) * s;
    pen.blade(
      x,
      (roll() - 0.5) * s,
      x * 1.35 + (roll() - 0.4) * 2 * s,
      -high,
      1.3 * s,
      0.1,
      0.6 + 0.4 * roll(),
    );
  }
});
/** Light on still water: a few short flat dashes. */
defineStroke('pool_glint', [9, 3, 9, 3], (pen, roll, s) => {
  for (let i = 0; i < 3; i++)
    pen.oval(
      (roll() - 0.5) * 12 * s,
      (i - 1) * 1.7 * s,
      (1.6 + 2.4 * roll()) * s,
      0.4 * s,
      0.55 + 0.45 * roll(),
      0,
      0,
      0,
      0,
      0.8,
    );
});

/** The sand's own colours, from the deepest shade of a steep side to the light on a crest. */
interface Sand {
  deep: RGB;
  shade: RGB;
  flat: RGB;
  lit: RGB;
  crest: RGB;
  /** white frost that lies in the shade, 0 to 1 */
  frost: number;
}
const WARM: Sand = {
    deep: [176, 118, 70],
    shade: [204, 150, 94],
    flat: [232, 194, 130],
    lit: [251, 222, 160],
    crest: [255, 240, 196],
    frost: 0,
  },
  COLD: Sand = {
    deep: [154, 128, 104],
    shade: [186, 158, 124],
    flat: [220, 194, 152],
    lit: [242, 224, 186],
    crest: [250, 240, 214],
    frost: 1,
  };
/** Under spring's green tint (SEASON_FX, sim/weather.ts) sand would turn olive: it is redder by as much. */
const SPRING: Sand = {
  deep: [185, 119, 71],
  shade: [213, 151, 94],
  flat: [242, 194, 131],
  lit: [254, 222, 161],
  crest: [255, 239, 197],
  frost: 0,
};
const sandOf = (season: Season) =>
  season === 'winter' ? COLD : season === 'spring' ? SPRING : WARM;

const unit = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t),
  step = (t: number) => {
    const k = unit(t);
    return k * k * (3 - 2 * k);
  };
const lies = newSpot();
/** How far a spot is from all that ends the desert: 1 in the open, 0 beside green land or water. */
/** How near the green country is: 1 in it, down to 0 some three tiles out in the sand. */
const near = (s: Spot) => s.grass + s.wood + s.marsh;
const bare = (s: Spot) =>
  unit(1.3 - (s.grass + s.wood + s.marsh + s.cold) * 2.2 - s.water * 2.4 - s.stone * 1.4);
/** The same, and off the edge of a level: where there is room for the wide forms. */
const open = (s: Spot) => bare(s) * unit(s.calm * 1.3 - 0.15);
let askedX = NaN,
  askedY = NaN,
  askedWay = NaN;
/** How the desert lies at a spot: every layer asks it of the same one. */
function at(s: Spot) {
  if (s.wx === askedX && s.wy === askedY && s.oasis === askedWay) return lies;
  askedX = s.wx;
  askedY = s.wy;
  askedWay = s.oasis;
  return desertAt(s.wx, s.wy, s.oasis, lies);
}

/** Cracks: tiles across a plate of clay, across the small ones it breaks into, and how wide a gap is. */
const PLATE = 0.4,
  SHARD = 0.15,
  GAP = 0.015;
/** The nine plates round the last point asked, so that a row of pixels does not work them out again. */
const nine = () => ({ i: NaN, j: NaN, x: new Float32Array(9), y: new Float32Array(9) }),
  plates = nine(),
  shards = nine();
/** How far (tiles) world point (wx, wy) is from the crack between its plate and the next, and which it is on. */
function crackAt(
  plates: ReturnType<typeof nine>,
  size: number,
  wx: number,
  wy: number,
): [number, number] {
  const x = wx / size,
    y = wy / size,
    i = Math.floor(x),
    j = Math.floor(y);
  if (i !== plates.i || j !== plates.j) {
    plates.i = i;
    plates.j = j;
    for (let q = 0; q < 9; q++) {
      const a = i + (q % 3) - 1,
        b = j + Math.floor(q / 3) - 1;
      plates.x[q] = a + 0.1 + 0.8 * hash2(a, b, 4201);
      plates.y[q] = b + 0.1 + 0.8 * hash2(a, b, 4202);
    }
  }
  let near = 9,
    own = 0;
  for (let q = 0; q < 9; q++) {
    const d = (plates.x[q] - x) ** 2 + (plates.y[q] - y) ** 2;
    if (d < near) {
      near = d;
      own = q;
    }
  }
  let gap = 9;
  for (let q = 0; q < 9; q++) {
    if (q === own) continue;
    const dx = plates.x[q] - plates.x[own],
      dy = plates.y[q] - plates.y[own],
      l = Math.hypot(dx, dy);
    gap = Math.min(
      gap,
      ((plates.x[q] + plates.x[own]) / 2 - x) * (dx / l) +
        ((plates.y[q] + plates.y[own]) / 2 - y) * (dy / l),
    );
  }
  return [gap * size, plates.x[own]];
}

/** Tiles to the nearest trail over the sand, below 0 on its one side; 9 where none runs. */
function trailAt(wx: number, wy: number) {
  const at = (x: number, y: number) => surfaceNoise(x / 9 + 8.8, y / 9 - 3.3, 4155) - 0.5,
    here = at(wx, wy);
  if (Math.abs(here) > 0.05 || surfaceNoise(wx / 7 - 1.1, wy / 7, 4157) < 0.44) return 9;
  const g = Math.hypot(at(wx + 0.3, wy) - here, at(wx, wy + 0.3) - here) / 0.3;
  return here / Math.max(0.02, g);
}

const low = newPoint(),
  great = newPoint(),
  grain = [0, 0, 0],
  tone = [0, 0, 0];
const toward = (out: number[], to: RGB, k: number) => {
  for (let c = 0; c < 3; c++) out[c] += (to[c] - out[c]) * k;
};
/** How much darker packed sand is, by channel. */
const PACKED: RGB = [0.06, 0.1, 0.16];
const SILT: RGB = [240, 220, 180],
  CUT: RGB = [166, 116, 74],
  COLD_CUT: RGB = [148, 122, 98],
  LIP: RGB = [255, 238, 194],
  CRACK: RGB = [138, 98, 66],
  FROST: RGB = [222, 224, 220],
  VARNISHED: RGB = [136, 96, 70],
  /** ground the wind has packed hard */
  PACKED_PALE: RGB = [250, 226, 176],
  PACKED_COLD: RGB = [222, 209, 184];
/** What the shaded side of a broad swell takes from each colour. */
const SWALE: RGB = [0.2, 0.28, 0.37];
/** Which way along a crest of the dunes the picture goes down. */
const DOWNHILL = Math.sign(fromWind(0, 1)[0] + fromWind(0, 1)[1]);

/** What is kept a lattice point. */
const DUNES = 0,
  BEND = 1,
  WADI = 2,
  FACES = 3,
  PAN = 4,
  RIPPLES = 5,
  SWAY = 6,
  BEDS = 7,
  TONE = 8,
  SWELL = 9,
  LOWS = 10,
  TRAIL = 11,
  RILL = 12,
  WARP = 13,
  LEVEL = 14,
  /** the light of the broad swells on the wide flats */
  BROAD = 15,
  /** how far a dune's steep side has thinned out where an oasis ends its field, 0 at its end */
  THINS = 16;

/** Grains and pebbles on the sand at world point (wx, wy): each pebble lit from the left and with its shade at its right. */
function grit(wx: number, wy: number, share: number, color: number[]) {
  const n = (hash2(Math.floor(wx * 88), Math.floor(wy * 88), 4175) - 0.5) * 13 * share;
  for (let c = 0; c < 3; c++) color[c] += n;
  const x = wx * 11,
    y = wy * 11,
    i = Math.floor(x),
    j = Math.floor(y);
  if (hash2(i, j, 4177) > 0.16 * share) return;
  const dx = x - i - 0.35 - 0.3 * hash2(i, j, 4179),
    dy = y - j - 0.35 - 0.3 * hash2(i, j, 4181),
    r = 0.13 + 0.16 * hash2(i, j, 4183) ** 2,
    // across the picture, and down it
    u = (dx - dy) / r / 1.3,
    v = (dx + dy) / r / 1.3;
  if (u * u + v * v < 1) {
    const lit = 0.5 - 0.35 * u - 0.45 * v;
    toward(color, lit > 0.5 ? LIP : CUT, 0.55);
    for (let c = 0; c < 3; c++) color[c] *= 0.8 + 0.3 * lit;
  } else if ((u - 0.8) ** 2 + (v - 0.5) ** 2 < 1) for (let c = 0; c < 3; c++) color[c] *= 0.84;
}

/** Dark gravel the wind has left at world point (wx, wy): in drifts, close in the heart of each and a few about it. */
function gravel(wx: number, wy: number, share: number, color: number[]) {
  const drift =
    share *
    unit(
      (surfaceNoise(wx * 1.3, wy * 0.8 + wx * 0.3, 4223) * 0.7 +
        surfaceNoise(wx * 3.9 + 7, wy * 3.9, 4225) * 0.3 -
        0.4) /
        0.3,
    );
  for (let c = 0; c < 3; c++) color[c] *= 1 - (0.05 * share + 0.09 * drift) * (c === 2 ? 0.8 : 1);
  for (const [size, much] of [
    [5.3, 0.22],
    [10.7, 0.4],
    [19, 0.46],
  ] as const) {
    const x = wx * size + wy * 1.7 + size,
      y = wy * size - wx * 1.3,
      i = Math.floor(x),
      j = Math.floor(y),
      lot = hash2(i, j, 4215 + Math.round(size));
    if (lot > much * drift ** 1.5 + 0.012 * share) continue;
    const dx = x - i - 0.3 - 0.4 * hash2(i, j, 4217),
      dy = y - j - 0.3 - 0.4 * hash2(i, j, 4219),
      r = 0.12 + 0.24 * hash2(i, j, 4221) ** 2,
      u = (dx - dy) / r / 1.35,
      w = (dx + dy) / r / 1.25;
    if (u * u + w * w < 1) {
      const lit = 0.5 - 0.4 * u - 0.5 * w;
      toward(
        color,
        lit > 0.74 ? LIP : VARNISHED,
        lit > 0.74 ? 0.4 : 0.5 + 0.32 * hash2(i, j, 4227),
      );
    } else if ((u - 0.9) ** 2 + (w - 0.55) ** 2 < 1) for (let c = 0; c < 3; c++) color[c] *= 0.83;
  }
}

function forms(season: Season): Forms {
  const sand = sandOf(season);
  return {
    planes: 17,
    under: 3,
    survey(s, out) {
      const d = at(s),
        free = open(s);
      // no scrap of a dune on a small flat between steps
      out[DUNES] =
        d.dunes *
        free *
        step((s.room - 0.52) / 0.2) * // nor between a wadi and the water
        Math.max(unit(1.2 - s.water * 6), unit(Math.abs(d.wadi) - 4.5));
      // on the wide sand between them low ones stand together here and there
      out[LOWS] =
        step((surfaceNoise(s.wx / 4.4 + 2.2, s.wy / 4.4 - 6.1, 4151) - 0.4) / 0.1) *
        step((s.room - 0.42) / 0.12) *
        step((0.3 - out[DUNES]) / 0.3) *
        unit(1.2 - d.stony * 0.6) *
        unit((Math.abs(d.wadi) - 0.9) * 2) *
        unit(d.oasis - 1.8) *
        free;
      // a trail across the country, and how far it is from it (tiles)
      out[TRAIL] = trailAt(s.wx, s.wy) + (free < 0.6 || d.oasis < 1.5 ? 9 : 0);
      // a shallow wash runs out where the dunes stand
      out[RILL] =
        rillAt(s.wx, s.wy) +
        (1 - unit((free - 0.05) / 0.3)) * 1.5 +
        (1 - unit((d.oasis - 1.6) / 0.6)) * 3 +
        out[DUNES] * 3;
      out[BEND] = bendAt(s.wx, s.wy);
      // it runs out in the green land and before a level
      out[WADI] = d.wadi;
      out[BEDS] = d.bed * unit(free * 1.8);
      out[FACES] = d.faces;
      out[PAN] = Math.min(d.pan, free * 3 - 1.4);
      out[RIPPLES] =
        // a field of them begins and ends, with smooth sand between
        step((surfaceNoise(s.wx / 4.9 - 1, s.wy / 4.9 - 5, 4143) - 0.6) / 0.08) *
        (0.6 + 0.9 * surfaceNoise(s.wx / 0.9, s.wy / 0.9, 4153)) *
        // they run thin over the stony ground, and do not stop at its edge
        unit(1.1 - d.stony * 0.45) *
        // and stop where a step or its slide begins
        (0.12 + 0.88 * step((s.calm - 0.1) / 0.7)) *
        unit(bare(s) * 2);
      // how the land climbs away from the sun, over some six tiles and some three
      // they lie closer here and wider there, and bend about whatever rises
      out[WARP] =
        (surfaceNoise(s.wx / 2.7 + 6.1, s.wy / 2.7 - 1.3, 4187) - 0.5) * 1.7 +
        (surfaceNoise(s.wx / 1.1 - 2.6, s.wy / 1.1 + 4.4, 4189) - 0.5) * 0.55 +
        s.high * 0.9;
      out[LEVEL] = s.high;
      out[THINS] = unit((d.oasis - 2.9) / 1.4);
      out[BROAD] = broadAt(s.wx, s.wy) * unit(free * 1.3) * unit((d.oasis - 1.8) / 0.8);
      out[SWELL] =
        ((surfaceNoise(s.wx / 6.3 + 0.13, s.wy / 6.3 - 0.13, 4147) -
          surfaceNoise(s.wx / 6.3 - 0.13, s.wy / 6.3 + 0.13, 4147)) *
          3.6 +
          (surfaceNoise(s.wx / 2.9 + 0.16, s.wy / 2.9 - 0.16, 4149) -
            surfaceNoise(s.wx / 2.9 - 0.16, s.wy / 2.9 + 0.16, 4149)) *
            1.3) *
        unit(free * 1.6);
      out[TONE] = s.mid * 0.75 + s.small * 0.35 + (s.big > 0 ? 0.1 : -0.05);
      out[SWAY] = (surfaceNoise(s.wx / 1.5, s.wy / 1.5, 4145) - 0.5) * 0.9;
    },
    paint(v, wx, wy, fray, sheet, color, soft) {
      const [a, b] = alongWind(wx, wy),
        along = a + v[BEND];
      // broad sheets of packed and of freshly blown sand, their edges drawn out along the wind
      // (none about a dune, whose shade it would drown)
      const packed = step((v[TONE] - 0.22 + fray * 0.5) * 5) * (1 - 0.8 * unit(v[DUNES] * 1.5)),
        blown = step((-v[TONE] - 0.3 + fray * 0.5) * 5);
      if (packed > 0) for (let c = 0; c < 3; c++) color[c] *= 1 - PACKED[c] * packed;
      else if (blown > 0) toward(color, sand.lit, 0.4 * blown);
      // the clay's plates, each a shade of its own, the crack dark and its far lip lit
      if (v[PAN] > 0) {
        const k = step(v[PAN] * 1.6 + fray * 0.6),
          x = wx + v[SWAY] * 0.12,
          y = wy - v[SWAY] * 0.12,
          [gap, own] = crackAt(plates, PLATE, x, y),
          [small] = crackAt(shards, SHARD, x, y),
          // wide in the heart of the pan and hair thin at its rim, and no two alike
          wide = GAP * (0.4 + 0.8 * unit(v[PAN] * 0.8) + fray * 0.5),
          shift = 1 + (((own * 7.31) % 1) - 0.5) * 0.09 * k;
        for (let c = 0; c < 3; c++) color[c] *= shift;
        if (gap < wide) toward(color, CRACK, k * 0.75 * step((wide - gap) / wide / 0.6));
        else if (gap < wide * 2.4) toward(color, LIP, k * 0.32);
        else if (small < 0.008) toward(color, CRACK, k * 0.45 * unit(0.5 + fray + v[SWAY]));
      }
      // a shallow wash: a hollow of packed sand between two pale lips
      // a dry wash: a pale bed of silt between two low banks, and what the last water left in it
      if (v[RILL] < 1) {
        const off = v[RILL] + fray * 0.14,
          bed = 1 - unit((off - 0.42) / 0.16),
          bank = unit((off - 0.4) / 0.12) * (1 - unit((off - 0.56) / 0.34));
        toward(color, sand.frost ? PACKED_COLD : PACKED_PALE, 0.6 * bed);
        toward(color, sand.shade, bank * (0.72 + 0.4 * fray));
        if (bed > 0) gravel(wx, wy, bed * (0.36 + fray), color);
      }
      // the wadi: a pale bed of silt in threads, a cut bank on its far side
      const beds = v[BEDS],
        off = Math.abs(v[WADI]) + fray * 0.018,
        half = BED * (0.35 + 0.65 * beds);
      if (beds > 0.02 && off < half + 0.5) {
        const facing = v[WADI] < 0 ? -v[FACES] : v[FACES],
          cut = (0.05 + 0.13 * unit(facing)) * beds;
        if (off < half) {
          const deep = step((half - off) / 0.12) * beds,
            thread = Math.sin(v[WADI] * 34 + v[SWAY] * 9);
          toward(color, SILT, deep * (0.6 + 0.1 * thread * unit(thread + fray)));
          // the shade the near bank throws into it
          const near = step((facing + 0.45) / 0.5);
          toward(
            color,
            sand.frost ? COLD_CUT : CUT,
            0.45 * near * beds * unit(1 - (half - off) / 0.05),
          );
        } else {
          // both edges of the cut are soft by a pixel or two, so that neither is a stair
          const far = step((facing + 0.45) / 0.5),
            inside = unit((half + cut - off) / 0.022 + 0.5);
          // on the side to the sun its rim is a low swell of sand, not a line
          const swell = step(
            1 - Math.abs(off - half - cut - 0.05 + 0.03 * far) / (0.2 - 0.11 * far),
          );
          toward(color, LIP, (0.2 + 0.1 * fray + 0.25 * far) * beds * swell);
          // the cut fades in and out with the way the bank looks and never starts at once
          toward(color, sand.frost ? COLD_CUT : CUT, 0.45 * far * inside * beds);
        }
      }
      // blown sand
      duneAt(GREAT, along, b, v[DUNES], great);
      const lee = great.crest > 0 && great.crest < 9,
        // what a low ridge does to the ground before its crest fades with it
        // and where the field of dunes ends
        field = step((v[DUNES] - 0.5) / 0.35),
        tall = step((great.height - 0.15) / 0.5) * field,
        body = Math.max(
          lee ? 0 : great.sand * tall,
          unit(v[DUNES] * 1.6 + fray * 0.7 - 0.1) * 0.85,
        ),
        thin = unit(body + fray * 0.5 * (1 - body) * body * 4);
      // broad backs and hollows give the wide sand its light, in streaks and not as a haze
      const light =
        (lee ? 0 : great.light * tall) +
        Math.max(-0.46, v[SWELL] * 0.9) +
        (v[SWELL] ? fray * 0.34 : 0);
      let matterAt = 0;
      if (thin > 0) {
        sampleSurface(sheet, Material.Sand, wx, wy, grain);
        const { flat, shade, deep, lit } = sand;
        for (let c = 0; c < 3; c++) {
          tone[c] =
            light < 0
              ? light > -0.5
                ? flat[c] + (shade[c] - flat[c]) * light * -2
                : shade[c] + (deep[c] - shade[c]) * unit((-light - 0.5) * 2.6)
              : flat[c] + (lit[c] - flat[c]) * unit(light * 1.35);
        }
        const matter = (matterAt = (grain[0] + grain[1] + grain[2]) / 3 - sandMean(sheet));
        for (let c = 0; c < 3; c++) color[c] += (tone[c] + matter * 0.5 - color[c]) * thin;
        if (sand.frost && light < -0.3) toward(color, FROST, 0.3 * unit((-light - 0.3) * 2) * thin);
      }
      // ripples across the wind, under what slides down over them
      if (v[RIPPLES] > 0.02) {
        // all across one wind, but none is ruled and none runs through
        const p = (a + 0.2 * v[BEND] + v[WARP]) * 5,
          t = p - Math.floor(p),
          // a line of them is strong here and lost there
          k =
            v[RIPPLES] *
            step((v[RIPPLES] - 0.3) / 0.35) *
            (0.75 + fray) *
            unit(1.7 * surfaceNoise(wx * 0.9 + Math.floor(p) * 3.7, wy * 0.9, 4185) - 0.35) *
            1.25;
        // each climbs slowly into the light and falls off at once, with a thin shade behind it
        if (t < 0.72) toward(color, sand.crest, 0.36 * k * (t / 0.72) ** 2);
        else
          toward(
            color,
            sand.shade,
            0.34 * k * Math.min(1, (t - 0.72) / 0.06) * (1 - (t - 0.72) / 0.28),
          );
      }
      // its steep side, on over the ground before it; it fades where the ridge runs out
      const high = lee ? great.height : great.above,
        steep = high > 0 && (lee || great.foot < 1.3);
      if (steep) {
        const f = face;
        // (at its ends it runs to a point)
        f.wide = leeWide(GREAT, high) * (0.05 + 0.95 * step(high / 0.42) * v[THINS]);
        f.down = lee ? great.crest : great.foot + f.wide;
        f.cx = b * 0.55;
        f.cy = 7.7;
        f.tx = 1;
        f.ty = 0;
        f.away = 1;
        f.slant = DOWNHILL * 0.34;
        f.along = b * DOWNHILL;
        f.share = step((high - 0.15) / 0.45) * field;
        // a low ridge is round on top
        paintFace(color, f, soft + 0.3 * (1 - f.share) * (1 - f.share), matterAt, sand.frost);
      }
      // the low crests, each with its narrow slip face
      let behind = false;
      if (v[LOWS] > 0.05 && !lee) {
        duneAt(LOW, along * 0.9 + 3.1, b, v[LOWS], low);
        const tall = low.crest > 0 && low.crest < 9 ? low.height : low.above;
        behind = low.crest > 0 && low.crest < 9;
        if (low.crest <= 0) {
          toward(color, sand.lit, 0.4 * unit(low.light));
          lightCrest(color, -low.crest, 0.3 * step(low.height * 2.5 - 0.3), soft, sand.frost);
        }
        if (behind || low.foot < 0.4) {
          const f = face;
          f.wide = leeWide(LOW, tall);
          f.down = behind ? low.crest : low.foot + f.wide;
          f.cx = b * 0.8;
          f.cy = 3.3;
          f.tx = 1;
          f.ty = 0;
          f.away = 0.9;
          f.slant = DOWNHILL * 0.3;
          f.along = undefined;
          f.share = 0.38 * step((tall - 0.06) / 0.4);
          paintFace(color, f, soft, matterAt, sand.frost);
        }
      }
      // grain and small stones, as sharp as what stands there, in places; between them the sand is calm
      let rough = step(
        // (the lower the ground the stonier, as the sand is blown up out of the hollows)
        (surfaceNoise(wx / 1.7 + 3.1, wy / 1.7 - 5.2, 4173) -
          0.57 +
          0.12 * Math.max(0, 1 - v[LEVEL]) -
          0.05 * Math.max(0, v[LEVEL] - 1) +
          fray * 0.12) /
          0.12,
      );
      // the quiet of a wide flat: here the wind has packed it, pale and smooth, there it has left dark gravel
      if (!lee && !behind) {
        // (on the long back of a dune too, but not up at its crest)
        const calm =
            (1 - tall * (1 - (great.crest <= 0 ? unit((-great.crest - 0.3) / 0.5) : 1))) *
            (1 - 0.3 * unit(v[RIPPLES] * 2)) *
            // the clay keeps its plates
            (1 - unit(v[PAN] * 3 + 0.4)),
          hard =
            calm *
            unit(
              (surfaceNoise(wx / 5.3 + 56, wy / 4.1 - 2, 4211) * 0.72 +
                surfaceNoise(wx / 1.6 + 5, wy / 1.6, 4229) * 0.28 -
                0.73 +
                fray * 0.07) /
                0.03,
            ),
          dark =
            calm *
            unit(
              (surfaceNoise(wx / 4.4 - 3, wy / 5.6 + 42, 4213) * 0.8 +
                surfaceNoise(wx / 1.4, wy / 1.4 + 9, 4231) * 0.2 -
                0.52 +
                fray * 0.16) /
                0.1,
            );
        if (hard > 0) {
          toward(color, sand.lit, 0.5 * hard);
          toward(
            color,
            sand.frost ? PACKED_COLD : PACKED_PALE,
            (0.46 + 0.4 * Math.max(0, 1 - v[LEVEL])) * hard,
          );
          // where it ends the loose sand lies a finger higher
          toward(color, sand.shade, 1.5 * hard * (1 - hard));
        }
        if (dark > 0) gravel(wx, wy, dark, color);
        rough *= 1 - hard;
      }
      // a long low swell, its one side in a soft light and the other in a soft shade
      if (v[BROAD] && !lee) {
        const k = v[BROAD] * (0.9 + fray * 0.3);
        if (k > 0) toward(color, sand.crest, 0.66 * k);
        else for (let c = 0; c < 3; c++) color[c] *= 1 + k * SWALE[c];
      }
      if (rough > 0.02 && !lee) grit(wx, wy, rough * (1 - 0.6 * v[RIPPLES]), color);
      // the prints of those who came this way, left and right by turns
      const aside = Math.abs(v[TRAIL]);
      if (aside < 0.34 && !lee && !behind)
        toward(color, sand.lit, 0.26 * (1 - unit((aside + fray * 0.1 - 0.12) / 0.2)));
      if (aside < 0.12 && !lee && !behind) {
        const pace = (wx * 0.8 + wy * 0.6) / 0.17,
          left = v[TRAIL] > 0 ? 0.5 : 0,
          at = pace + left - Math.floor(pace + left) - 0.5,
          d = Math.hypot(at * 0.17, aside - 0.045);
        if (d < 0.034) toward(color, sand.deep, 0.7 * unit((0.034 - d) / 0.014));
        else if (d < 0.05 && at < 0) toward(color, sand.lit, 0.4);
      }
      // the crest itself: a bright edge before the shade
      if (great.crest < 9)
        lightCrest(
          color,
          -great.crest,
          0.95 * unit(great.height * 2.2 - 0.75) * field,
          soft,
          sand.frost,
        );
    },
  };
}
const means = new WeakMap<Uint8ClampedArray, number>();
/** The mean light of the painted sand. */
function sandMean(sheet: Uint8ClampedArray) {
  let mean = means.get(sheet);
  if (mean !== undefined) return mean;
  mean = 0;
  const c = [0, 0, 0];
  for (let y = 0; y < 24; y++)
    for (let x = 0; x < 24; x++) {
      sampleSurface(sheet, Material.Sand, x * 1.37 + 0.31, y * 1.37 + 0.77, c);
      mean += (c[0] + c[1] + c[2]) / 3 / 576;
    }
  means.set(sheet, mean);
  return mean;
}

/** Green stands where the ground is wet: by a river and round an oasis. */
const wet = (s: Spot) =>
  Math.max(s.water * 4 - 0.9, (1.6 - at(s).oasis) * 0.9, -1) + s.small * 0.3 - s.stone;

export const desert: LandBook = (season) => {
  const cold = season === 'winter',
    { flat } = sandOf(season),
    spring = season === 'spring',
    green = cold ? FADED : GREEN,
    bed = (s: Spot) => {
      const d = at(s);
      return unit(1 - Math.abs(Math.abs(d.wadi) - BED * 0.6) * 3) * d.bed * open(s);
    };
  return {
    light: 0.3,
    edge: 'drifts',
    forms: forms(season),
    layers: [
      {
        surface: Material.Sand,
        tone: flat,
        grain: 0.9,
        finds: [
          { shape: 'pebbles', share: (s) => bed(s) * 0.5, ramp: GRAVEL, size: [0.6, 1.1] },
          {
            shape: 'stalks',
            share: (s) => (at(s).dunes > 0.5 ? 0.03 : 0.12),
            ramp: STRAW,
            size: [0.7, 1.1],
            gather: 3,
          },
        ],
      },
      {
        // bare ground where the wind has taken the sand
        surface: Material.Desert,
        tone: cold ? [196, 167, 132] : spring ? [222, 168, 115] : [213, 168, 114],
        grain: 1.1,
        rim: -0.5,
        lies: (s) =>
          Math.max(
            Math.min(at(s).stony, bare(s) * 2 - 0.5) + (1 - s.calm) * 0.6,
            Math.min(fanAt(s.wx, s.wy), bare(s) * 2 - 0.5, 0.9 - at(s).dunes * 2),
            // and where the grass of the green country gives up
            near(s) * 5 - 0.45 + s.mid * 0.7 * unit(near(s) * 6),
          ) +
          s.small * 0.35,
        body: [
          { shape: 'pebbles', share: 0.07, ramp: GRAVEL, size: [0.35, 0.7], gather: 1.3 },
          { shape: 'pebbles', share: 0.05, ramp: VARNISH, size: [0.4, 0.8], gather: 2.1 },
        ],
        finds: [
          // none by a step, whose crest they would stand over
          {
            shape: 'stone',
            share: (s) => (s.calm > 0.9 ? 0.05 : 0),
            ramp: GRAVEL,
            size: [0.5, 1.3],
            gather: 2.6,
          },
          { shape: 'stalks', share: 0.1, ramp: STRAW, size: [0.7, 1.1], gather: 2 },
        ],
      },
      {
        // a dried pan: smooth clay
        surface: Material.Sand,
        tone: cold ? [214, 196, 168] : spring ? [235, 190, 143] : [226, 190, 142],
        grain: 0.45,
        rim: -0.8,
        fray: 0.8,
        lies: (s) => Math.min(at(s).pan, open(s) * 3 - 1.4),
      },
      {
        // dry grass comes out over the sand from the green country beside it
        surface: Material.Grass,
        tone: cold ? [190, 172, 118] : [198, 178, 98],
        grain: 0.5,
        fray: 1.3,
        lies: (s) =>
          Math.max(
            near(s) * 3.4 - 0.75 + (s.mid * 0.75 + s.small * 0.5) * unit(near(s) * 6),
            wet(s) + 0.35,
          ),
        // it thins out into tufts
        body: [
          {
            shape: 'sward',
            share: (s) => 0.1 + 0.36 * unit(Math.max(near(s) * 2.6, wet(s) + 0.8)),
            ramp: STRAW,
            size: [0.7, 1.1],
          },
          { shape: 'stalks', share: 0.14, ramp: STRAW, size: [0.7, 1] },
        ],
        finds: [{ shape: 'tuft', share: 0.3, ramp: STRAW, size: [0.7, 1], gather: 1.6 }],
      },
      {
        // the green of wet ground
        surface: Material.Grass,
        tone: cold ? [156, 148, 86] : spring ? [116, 140, 52] : [124, 138, 54],
        grain: 0.8,
        fray: 1.4,
        lies: wet,
        blades: 0.5,
        // close in its heart, open at its rim
        body: [
          {
            shape: 'sward',
            share: (s) => 0.22 + 0.7 * unit(wet(s) * 1.1),
            ramp: green,
            size: [0.8, 1.2],
          },
        ],
        finds: [
          { shape: 'leaves', share: 0.2, ramp: green, size: [0.8, 1.2], gather: 1.4 },
          { shape: 'tuft', share: 0.25, ramp: green, size: [0.8, 1.2] },
          { shape: 'blossom', share: spring ? 0.2 : cold ? 0 : 0.04, ramp: BLOOM, gather: 1.6 },
        ],
      },
      {
        // the wet earth round it, grown over with reeds
        surface: Material.Forest,
        tone: cold ? [100, 88, 58] : [78, 78, 42],
        grain: 0.5,
        rim: -0.4,
        lies: (s) => (0.98 - at(s).oasis) * 2.4,
        body: [{ shape: 'sward', share: 0.3, ramp: green, size: [0.8, 1.1] }],
        finds: [{ shape: 'reed', share: 0.62, ramp: green, size: [0.8, 1.25] }],
      },
      {
        // the water of an oasis: a small pool among its palms, level with the ground
        surface: Material.River,
        tone: cold ? [66, 118, 124] : [40, 116, 126],
        grain: 0.7,
        rim: -0.9,
        fray: 0.5,
        lies: (s) => (0.62 - at(s).oasis) * 2.4,
        finds: [{ shape: 'pool_glint', share: 0.5, ramp: GLINT, size: [0.7, 1.1] }],
      },
    ],
  };
};
