/**
 * The cold country's ground: deep moss and heath, silver reindeer lichen and frost-split granite on
 * the dry backs, stretches of berry leaves gone red, peat with dark pools in the hollows, needles
 * under the spruces. In winter it lies under snow of its own: blown into ridges, bared on the
 * backs, blue in the hollows, with ice on the pools and the tracks of animals across it.
 */
import { hash2 } from '../../engine/rng';
import { Material } from '../landscapeModel';
import { swells, type LandBook, type Layer, type Spot, type StrokeUse } from './ground';
import { surfaceNoise } from '../terrainMaterials';
import { defineStroke, type Pen, type Ramp } from './strokes';

/** What a growing mass is made of: its dabs' half width, height and count, how round they lie, and what stands up out of it. */
interface Growth {
  dab: readonly [number, number, number];
  turn: number;
  /** the share of its dabs that have the second hue, and how much of it */
  tips: readonly [number, number];
  sprigs: number;
  /** how much lighter or darker one dab is than the next */
  play: number;
  /** how strongly it is lit on top and dark at its foot */
  relief: number;
  /** what one dab is: a leaf, a tuft of moss, a forked twig of lichen */
  as: 'leaf' | 'tuft' | 'fork';
}
const MOSSY: Growth = {
    dab: [1.35, 1, 1],
    turn: 0.8,
    tips: [0.3, 0.45],
    sprigs: 4,
    play: 0.2,
    relief: 1.3,
    as: 'tuft',
  },
  LEAFY: Growth = {
    dab: [1.5, 0.85, 0.9],
    turn: 2.6,
    tips: [0.13, 1],
    sprigs: 6,
    play: 0.36,
    relief: 1.15,
    as: 'leaf',
  },
  KNOBBY: Growth = {
    dab: [1.35, 1.1, 0.7],
    turn: 0,
    tips: [0.14, 0.4],
    sprigs: 0,
    play: 0.3,
    relief: 1,
    as: 'fork',
  },
  // low and of nearly one light: what the eye rests on between the masses
  CALM: Growth = {
    dab: [1.5, 1.05, 0.8],
    turn: 0.8,
    tips: [0.06, 0.4],
    sprigs: 0,
    play: 0.12,
    relief: 0.62,
    as: 'tuft',
  };
/**
 * A mass that has grown together: a few domes run into one of an irregular outline, dense and raised
 * in its middle, lit from the upper left, deep at its lower right, with a dark line where it meets
 * the ground and a few crumbs of it lying outside. `wide` is its half width in world px.
 */
function grow(pen: Pen, roll: () => number, s: number, wide: number, domes: number, g: Growth) {
  const list = Array.from({ length: domes }, (_, k) => {
      const f = domes > 1 ? k / (domes - 1) - 0.5 : 0,
        r = wide * (0.62 - 0.4 * Math.abs(f)) * (0.72 + 0.5 * roll());
      return {
        x: (f * 1.25 + (roll() - 0.5) * 0.24) * wide * s,
        y: (roll() - 0.5) * 0.42 * wide * s,
        rx: r * s,
        ry: r * 0.52 * s,
        up: r * (0.26 + 0.18 * roll()) * s,
        // its outline is no circle
        lobes: [roll() * 6.3, roll() * 6.3],
      };
    }).sort((a, b) => a.y - b.y),
    dabs: { x: number; y: number; at: number; v: number; far: number }[] = [];
  for (const d of list)
    pen.oval(d.x + 0.12 * d.rx, d.y + 0.34 * d.ry, d.rx * 0.96, d.ry * 0.98, 0, 0, 0, 0, 0, 0.8);
  for (const d of list) pen.oval(d.x, d.y - d.up * 0.3, d.rx * 0.8, d.ry * 0.86 + d.up * 0.3, 0.16);
  const area = list.reduce((sum, d) => sum + (d.rx * d.ry) / s / s, 0),
    count = Math.round((area * 2.6 * g.dab[2]) / (g.dab[0] * g.dab[1]));
  for (let i = 0; i < count; i++) {
    let r = roll() * list.reduce((sum, d) => sum + d.rx * d.ry, 0);
    const d = list.find((q) => (r -= q.rx * q.ry) < 0) ?? list[0],
      a = roll() * 6.283,
      far = Math.sqrt(roll()),
      wide = 0.94 + 0.17 * Math.sin(3 * a + d.lobes[0]) + 0.12 * Math.sin(5 * a + d.lobes[1]),
      px = Math.cos(a) * far * wide,
      py = Math.sin(a) * far * wide,
      z = Math.sqrt(1 - far * far);
    dabs.push({
      x: d.x + px * d.rx,
      y: d.y + py * d.ry - z * d.up,
      at: d.y + py * d.ry,
      v: 0.42 + g.relief * (0.2 * z - 0.3 * px - 0.36 * py - 0.02) + (roll() - 0.5) * g.play,
      far,
    });
  }
  // what lies outside: crumbs, each on its own little shadow
  for (let i = 0; i < domes * 3; i++) {
    const a = roll() * 6.283,
      k = 0.95 + 0.3 * roll(),
      x = Math.cos(a) * wide * k * s,
      y = Math.sin(a) * wide * 0.52 * k * s;
    pen.oval(x + 0.4 * s, y + 0.5 * s, g.dab[0] * 1.1 * s, g.dab[1] * 0.9 * s, 0, 0, 0, 0, 0, 0.6);
    if (g.as === 'leaf') pen.oval(x, y, g.dab[0] * s, g.dab[1] * 0.85 * s, 0.3 + 0.3 * roll(), 0.4);
    else
      for (let k = -1; k <= 1; k++)
        pen.blade(
          x,
          y + 0.4 * s,
          x + (k * 1.3 + roll() - 0.5) * s,
          y - (0.8 + roll()) * s,
          1.3 * s,
          0.15,
          0.6,
        );
  }
  dabs.sort((a, b) => a.at - b.at);
  dabs.forEach((d, i) => {
    const tip = roll() < g.tips[0],
      // a berry is smaller than the leaves round it
      size = (0.72 + 0.5 * roll()) * s * (tip && g.tips[1] === 1 ? 0.62 : 1),
      v = Math.max(0.04, Math.min(1, d.v));
    if (g.as !== 'leaf') {
      // short stems from one foot: a tuft fans out upward, lichen forks any way round
      const fork = g.as === 'fork',
        turn = fork ? roll() * 6.283 : -1.57 + (roll() - 0.5) * 0.7,
        long = (fork ? 1.9 : 2.1) * size,
        foot = d.y + (fork ? 0 : 0.8 * size);
      for (let k = -1; k <= 1; k++) {
        const a = turn + k * (0.55 + 0.4 * roll()),
          far = long * (0.7 + 0.5 * roll());
        pen.blade(
          d.x,
          foot,
          d.x + Math.cos(a) * far,
          foot + Math.sin(a) * far * (fork ? 0.7 : 1),
          (fork ? 1.15 : 1.75) * size,
          Math.max(0, v - 0.26),
          Math.min(1, v + 0.12),
        );
      }
      return;
    }
    pen.oval(
      d.x,
      d.y,
      g.dab[0] * size,
      g.dab[1] * size,
      v,
      0.36,
      (roll() - 0.5) * g.turn,
      tip ? g.tips[1] : 0,
      0.3,
    );
    // blades and twigs come up through it, most of them on its lit side
    if (g.sprigs && i % Math.ceil(count / (g.sprigs * domes * 0.4 + 1)) === 1)
      pen.blade(
        d.x,
        d.y,
        d.x + (roll() - 0.4) * 2.4 * s,
        d.y - (2 + 2.6 * roll()) * s,
        0.8 * s,
        0.3,
        0.95,
      );
  });
}
for (const [name, growth] of [
  ['moss', MOSSY],
  ['leaf', LEAFY],
  ['lichen', KNOBBY],
] as const) {
  // the same mass at two sizes: a mound three to five times the pad
  defineStroke(`${name} mound`, [31, 21, 31, 16], (pen, roll, s) =>
    grow(pen, roll, s, 21, 4 + Math.floor(roll() * 3), growth),
  );
  defineStroke(`${name} pad`, [10, 8, 10, 6], (pen, roll, s) =>
    grow(pen, roll, s, 5.6, 2 + Math.floor(roll() * 2), growth),
  );
}
/** A low cushion of moss. They lie close and cover the ground, quiet beside the mounds. */
defineStroke('cushion', [11, 8, 11, 6], (pen, roll, s) => grow(pen, roll, s, 6.6, 2, CALM));
/** What lies between: chips of bark and dead leaves, a rootlet, a crumb of stone, a small dark dip. */
defineStroke('duff', [10, 6, 10, 5], (pen, roll, s) => {
  if (roll() < 0.6) pen.shade((roll() - 0.5) * 6 * s, roll() * s, 5 * s, 1.9 * s, 0.55);
  if (roll() < 0.22) {
    const y = (roll() - 0.5) * 3 * s,
      up = (roll() - 0.5) * 4 * s;
    pen.blade(-8 * s, y + 0.6 * s, 6 * s, y + up + 0.6 * s, 1.1 * s, 0.02, 0.02);
    pen.blade(-8 * s, y, 6 * s, y + up, 1.1 * s, 0.5, 0.75);
  }
  for (let i = 0; i < 9; i++) {
    const x = (roll() - 0.5) * 16 * s,
      y = (roll() - 0.5) * 7 * s,
      a = roll() * 3.1;
    pen.oval(x + 0.3 * s, y + 0.4 * s, 1.2 * s, 0.7 * s, 0, 0, a, 0, 0, 0.6);
    pen.oval(x, y, (0.7 + 0.7 * roll()) * s, 0.55 * s, 0.35 + 0.6 * roll(), 0.4, a);
  }
});
/** A few stems of heath and crowberry with small leaves: the finest of what grows. */
defineStroke('sprig', [7, 7, 7, 3], (pen, roll, s) => {
  pen.shade(0.5 * s, 0.5 * s, 4 * s, 1.3 * s, 0.5);
  for (let i = 0; i < 6; i++) {
    const x = (roll() - 0.5) * 7 * s,
      y = (roll() - 0.5) * 2 * s,
      tx = x + (roll() - 0.45) * 3 * s,
      ty = y - (2.2 + 2.6 * roll()) * s;
    pen.blade(x, y, tx, ty, 0.9 * s, 0.15, 0.6);
    for (let k = 1; k < 4; k++)
      pen.oval(
        x + ((tx - x) * k) / 3 + (k % 2 ? 0.6 : -0.6) * s,
        y + ((ty - y) * k) / 3,
        0.8 * s,
        0.5 * s,
        0.35 + 0.2 * k * roll() + 0.1 * k,
        0.4,
        (roll() - 0.5) * 2,
        0,
        0.5,
      );
  }
});
/** A granite boulder sunk in the ground: broad facets, a rough grain, lichen, its foot in the dark. */
defineStroke('granite', [15, 12, 16, 6], (pen, roll, s) => {
  const one = (cx: number, cy: number, k: number) => {
    const at = (x: number, y: number): [number, number] => [
        cx + (x + (roll() - 0.5) * 2.2) * k,
        cy + (y + (roll() - 0.5) * 1.6) * k,
      ],
      l = at(-10, -2.5),
      tl = at(-6, -8),
      t = at(0.5, -10),
      tr = at(6.5, -7),
      r = at(10, -2),
      br = at(7, 2.4),
      b = at(0, 3.6),
      bl = at(-7, 2.2),
      m = at(-1, -3.6),
      n = at(4.6, -3.2);
    pen.shade(cx + 1.6 * k, cy + 1.8 * k, 12 * k, 4.2 * k, 0.85);
    pen.poly([l, tl, t, tr, r, br, b, bl], 0.3);
    pen.poly([l, tl, m, bl], 0.66 + 0.1 * roll());
    pen.poly([tl, t, tr, n, m], 0.9 + 0.08 * roll());
    pen.poly([m, n, b, bl], 0.46 + 0.1 * roll());
    pen.poly([n, tr, r, br, b], 0.2);
    for (let i = 0; i < 16; i++) {
      const x = cx + (roll() - 0.5) * 15 * k,
        y = cy + (-3.4 + (roll() - 0.5) * 9) * k,
        up = roll();
      pen.oval(x, y, (0.4 + 0.5 * roll()) * k, 0.4 * k, up < 0.5 ? 0.14 : 0.8, 0, 0, 0, 0.2, 0.75);
    }
    for (let i = 0; i < 4; i++)
      pen.oval(
        cx + (-3 + (roll() - 0.5) * 10) * k,
        cy + (-5 + (roll() - 0.5) * 5) * k,
        (0.7 + roll()) * k,
        0.7 * k,
        0.6 + 0.3 * roll(),
        0.2,
        roll(),
        0.85,
      );
  };
  if (roll() < 0.55) one(8.5 * s, 1.2 * s, 0.42 * s);
  one(-1 * s, 0, (0.6 + 0.4 * roll()) * s);
});
/** A thick low dome of bog moss, its top in the light and a dark line at its foot. */
defineStroke('hassock', [17, 13, 17, 9], (pen, roll, s) =>
  grow(pen, roll, s, 11, 2 + Math.floor(roll() * 2), { ...MOSSY, relief: 1.6, play: 0.14 }),
);
/** A tuft of cotton grass: thin stems with white heads that hang a little. */
defineStroke('cotton', [9, 13, 10, 3], (pen, roll, s) => {
  pen.shade(0.6 * s, 0.6 * s, 6 * s, 1.9 * s, 0.5);
  for (let i = 0; i < 12; i++) {
    const x = (roll() - 0.5) * 9 * s;
    pen.blade(x, 0.8 * s, x + (roll() - 0.5) * 5 * s, -(2 + 3.4 * roll()) * s, 1 * s, 0.1, 0.8);
  }
  for (let i = 0; i < 6; i++) {
    const x = (roll() - 0.5) * 12 * s,
      y = (i / 5 - 0.6) * 2.6 * s,
      high = (5.5 + 4.5 * roll()) * s,
      to = x + (0.3 + 1.6 * roll()) * s,
      r = (0.62 + 0.4 * roll()) * s;
    pen.blade(x, y, to, y - high, 0.75 * s, 0.25, 0.7);
    pen.oval(to + 0.3 * s, y - high + 0.5 * s, r, r * 1.1, 0.35, 0, 0, 0.7, 1);
    pen.oval(to, y - high, r, r * 1.05, 0.8, 0.5, 0, 1, 1);
  }
});
/** Sedge that stands in water or at it: its stems, and under them what the water gives back of them. */
defineStroke('sedge', [8, 11, 8, 6], (pen, roll, s) => {
  const stems = Array.from({ length: 10 }, () => [
    (roll() - 0.5) * 9 * s,
    (roll() - 0.5) * 1.6 * s,
    (roll() - 0.42) * 4.5 * s,
    (3.6 + roll() * 5.4) * s,
  ]);
  for (const [x, y, lean, high] of stems)
    for (let k = 0; k < 3; k++)
      pen.oval(
        x + lean * 0.16 * (k + 1),
        y + high * 0.17 * (k + 0.8),
        0.55 * s,
        high * 0.07,
        0.08,
        0,
        0,
        0,
        0,
        0.5 - 0.13 * k,
      );
  pen.oval(0, 0.5 * s, 5.4 * s, 1.1 * s, 0, 0, 0, 0, 0, 0.45);
  for (const [x, y, lean, high] of stems)
    pen.blade(x, y, x + lean, y - high, 1 * s, 0.18, 0.72 + 0.28 * roll());
});
/** Moss afloat: a low pad, the dark of the water right under it and what the water gives back of it. */
defineStroke('raft', [11, 8, 11, 8], (pen, roll, s) => {
  for (let i = 0; i < 9; i++)
    pen.oval(
      (roll() - 0.5) * 9 * s,
      (2.6 + 2.6 * roll()) * s,
      (1.2 + 1.8 * roll()) * s,
      0.5 * s,
      0.12 + 0.14 * roll(),
      0,
      0,
      0,
      0,
      0.45,
    );
  pen.oval(0.3 * s, 1.5 * s, 8 * s, 2.6 * s, 0, 0, 0, 0, 0, 0.85);
  // a thin line of light where the water meets it
  for (let i = 0; i < 12; i++) {
    const a = 0.25 + 2.6 * (i / 11);
    if (roll() < 0.35) continue;
    pen.oval(
      0.3 * s + 8 * s * Math.cos(a),
      (1.6 + 2.6 * Math.sin(a)) * s,
      1.1 * s,
      0.3 * s,
      0.62,
      0,
      0,
      0,
      0,
      0.6,
    );
  }
  grow(pen, roll, s, 5.6, 2, { ...MOSSY, relief: 1, sprigs: 0 });
});
/** Wet mud: one surface of fine smears, here and there a low ridge that wanders over it. */
defineStroke('mud', [13, 5, 13, 5], (pen, roll, s) => {
  for (let i = 0; i < 26; i++)
    pen.oval(
      (roll() - 0.5) * 20 * s,
      (roll() - 0.5) * 7 * s,
      (1.4 + roll() * 2.6) * s,
      (0.5 + roll() * 0.5) * s,
      0.4 + 0.2 * roll(),
      0,
      (roll() - 0.5) * 0.5,
      0,
      0,
      0.7,
    );
  if (roll() > 0.45) return;
  const a = (roll() - 0.5) * 3 * s,
    bend = roll() * 6.3;
  for (const [low, v] of [
    [0.9, 0.14],
    [0, 0.86],
  ])
    for (let k = 0; k < 16; k++) {
      const f = k / 15 - 0.5;
      pen.oval(
        f * 21 * s,
        a + (1.5 * Math.sin(f * 7 + bend) + low) * s,
        0.95 * s,
        (0.4 + 0.25 * Math.cos(f * 3)) * s,
        v,
        0,
        0,
        0,
        0,
        0.5,
      );
    }
});
/** A film of water on mud: one thin ragged shine. */
defineStroke('film', [12, 4, 12, 4], (pen, roll, s) => {
  for (let i = 0; i < 5; i++)
    pen.oval(
      (roll() - 0.5) * 13 * s,
      (roll() - 0.5) * 3 * s,
      (2 + roll() * 4.5) * s,
      (0.6 + 0.6 * roll()) * s,
      0.4 + 0.35 * roll(),
      0,
      0,
      0,
      0,
      0.8,
    );
});
/** A soft stretch of still water, its rim running out. */
defineStroke('sheen', [15, 6, 15, 6], (pen, roll, s) => {
  const wide = (7 + roll() * 5) * s,
    high = (1.9 + roll() * 1.3) * s;
  for (let k = 5; k > 0; k--)
    pen.oval(0, 0, (wide * k) / 5, (high * k) / 5, 0.5 + 0.2 * roll(), 0, 0, 0, 0, 0.3);
});
/** A little of the sky on still water, or a crack and blown snow on ice: flat thin streaks. */
defineStroke('glint', [12, 4, 12, 4], (pen, roll, s) => {
  for (let i = 0; i < 4; i++)
    pen.oval(
      (roll() - 0.5) * 12 * s,
      (roll() - 0.5) * 4 * s,
      (2 + roll() * 3.5) * s,
      0.5 * s,
      0.5 + 0.5 * roll(),
      0,
      0,
      0,
      0,
      0.75,
    );
});
/** Thin snow with the ground showing through: small ragged flecks along the wind. */
defineStroke('thin snow', [10, 5, 10, 5], (pen, roll, s) => {
  for (let i = 0; i < 12; i++)
    pen.oval(
      (roll() - 0.5) * 15 * s,
      (roll() - 0.5) * 6 * s,
      (1 + 2.6 * roll()) * s,
      (0.5 + 0.5 * roll()) * s,
      0.55 + 0.45 * roll(),
      0.2,
      -0.2,
      0,
      0,
      0.9,
    );
});
/** A ridge of blown snow: a soft back, lit on its upper left, a breath of blue in its lee. None lies quite as the next. */
defineStroke('snowdrift', [26, 8, 26, 9], (pen, roll, s) => {
  const half = (7 + roll() * 15) * s,
    bow = (roll() * 5 - 1.2) * s,
    turn = -0.2 + (roll() - 0.5) * 0.3,
    steps = 34;
  for (const [low, v, wide, cover] of [
    [2.1, 0.3, 2.4, 0.16],
    [1.2, 0.2, 1.6, 0.26],
    [-0.5, 1, 1.5, 0.7],
  ])
    for (let i = 0; i < steps; i++) {
      const f = (i / (steps - 1)) * 2 - 1,
        w = (1 - f * f) * wide * s;
      if (w > 0.1)
        pen.oval(
          f * half,
          turn * f * half - bow * (1 - f * f) + low * (1 - f * f) * s,
          half / steps + 0.8 * s,
          w,
          v,
          0,
          turn,
          0,
          0,
          cover,
        );
    }
});
/** The print of a hoof or a paw or two in the snow, or in a trodden path. */
defineStroke('prints', [5, 3, 5, 3], (pen, roll, s) => {
  const x = (roll() - 0.5) * 1.6 * s;
  for (const [dx, dy] of [
    [-1.5, -0.7],
    [1.6, 0.8],
  ]) {
    pen.oval(x + dx * s, dy * s, 1.25 * s, 0.8 * s, 0.02, 0, 0.3, 0, 0, 0.8);
    pen.oval(x + (dx + 0.5) * s, (dy + 0.75) * s, 1.05 * s, 0.35 * s, 0.95, 0, 0.3, 0, 0, 0.7);
  }
});

const MOSS: Ramp = [
    [18, 38, 36],
    [58, 88, 58],
    [142, 158, 92],
    [150, 148, 62],
  ],
  DEEP: Ramp = [
    [14, 34, 38],
    [44, 76, 62],
    [112, 140, 98],
    [84, 124, 84],
  ],
  // moss where the ground lies to the sun
  SUNNY: Ramp = [
    [34, 58, 36],
    [96, 120, 64],
    [190, 190, 104],
    [168, 160, 70],
  ],
  MAT: Ramp = [
    [60, 78, 62],
    [86, 105, 80],
    [114, 128, 94],
  ],
  MAT_LIT: Ramp = [
    [82, 98, 64],
    [118, 132, 86],
    [156, 162, 108],
  ],
  MAT_DIM: Ramp = [
    [46, 65, 58],
    [66, 89, 74],
    [92, 113, 88],
  ],
  MAT_RUST: Ramp = [
    [58, 44, 28],
    [106, 82, 46],
    [158, 130, 74],
  ],
  HEATH: Ramp = [
    [38, 56, 50],
    [92, 110, 80],
    [164, 174, 130],
  ],
  TWIGS: Ramp = [
    [34, 46, 38],
    [84, 92, 60],
    [160, 158, 102],
    [128, 84, 60],
  ],
  RUST: Ramp = [
    [50, 36, 28],
    [116, 82, 46],
    [186, 144, 82],
    [124, 116, 52],
  ],
  GOLD: Ramp = [
    [40, 34, 20],
    [114, 98, 42],
    [214, 194, 104],
    [160, 88, 46],
  ],
  // the same mosses on the shaded side of a hummock, and on its side to the light
  RUST_DIM: Ramp = [
    [24, 18, 20],
    [55, 36, 29],
    [90, 61, 40],
  ],
  GOLD_DIM: Ramp = [
    [32, 30, 22],
    [72, 62, 32],
    [114, 98, 50],
  ],
  RUST_LIT: Ramp = [
    [94, 62, 35],
    [186, 130, 68],
    [246, 204, 126],
  ],
  // of a low one, which keeps back beside those of the heart
  RUSSET_DIM: Ramp = [
    [34, 27, 24],
    [70, 51, 36],
    [106, 79, 50],
  ],
  RUSSET_BACK: Ramp = [
    [54, 40, 29],
    [110, 80, 47],
    [158, 120, 69],
  ],
  RUSSET_LIT: Ramp = [
    [84, 59, 36],
    [156, 113, 62],
    [214, 168, 100],
  ],
  // the shaded side of green moss
  DARK: Ramp = [
    [14, 26, 26],
    [32, 52, 40],
    [60, 80, 54],
  ],
  // the lawn round them, green in one stretch and russet in the next
  LAWN: Ramp = [
    [74, 90, 46],
    [124, 138, 66],
    [176, 182, 98],
  ],
  LAWN_SUN: Ramp = [
    [98, 110, 46],
    [156, 164, 70],
    [212, 210, 112],
  ],
  LAWN_SHADE: Ramp = [
    [40, 68, 58],
    [74, 108, 82],
    [124, 154, 110],
  ],
  LAWN_DEEP: Ramp = [
    [26, 50, 46],
    [54, 86, 68],
    [98, 130, 94],
  ],
  HASSOCK_GREAT: Ramp = [
    [30, 50, 34],
    [124, 140, 58],
    [244, 240, 148],
  ],
  HASSOCK_SUN: Ramp = [
    [48, 66, 34],
    [158, 168, 70],
    [232, 228, 130],
  ],
  // white heads on stems
  COTTON: Ramp = [
    [84, 88, 50],
    [150, 152, 86],
    [206, 200, 134],
    [248, 246, 236],
  ],
  MUD: Ramp = [
    [62, 53, 39],
    [86, 74, 52],
    [116, 102, 74],
  ],
  PEATY: Ramp = [
    [34, 30, 25],
    [84, 70, 46],
    [150, 130, 86],
  ],
  // the peat at the water
  BLACK: Ramp = [
    [28, 26, 22],
    [44, 39, 30],
    [68, 60, 44],
  ],
  MUD_DIM: Ramp = [
    [44, 36, 28],
    [66, 53, 37],
    [94, 78, 54],
  ],
  DEPTH: Ramp = [
    [20, 32, 36],
    [30, 46, 50],
    [44, 64, 68],
  ],
  LAWN_RUST: Ramp = [
    [104, 92, 44],
    [164, 146, 74],
    [216, 196, 116],
  ],
  PEAT_DRY: Ramp = [
    [56, 48, 30],
    [98, 86, 50],
    [138, 124, 76],
  ],
  LICHEN: Ramp = [
    [54, 70, 68],
    [136, 148, 134],
    [206, 210, 188],
    [178, 176, 126],
  ],
  RED: Ramp = [
    [52, 18, 26],
    [116, 40, 40],
    [184, 84, 60],
    [214, 72, 54],
  ],
  // what grows in the wet and the shade of a step
  SHADED: Ramp = [
    [30, 50, 42],
    [66, 89, 68],
    [110, 131, 92],
  ],
  // small dark leaves of crowberry and heath
  CROWBERRY: Ramp = [
    [30, 42, 32],
    [72, 88, 52],
    [140, 146, 84],
    [132, 78, 62],
  ],
  WINE: Ramp = [
    [40, 20, 32],
    [96, 40, 50],
    [168, 88, 80],
    [186, 62, 54],
  ],
  LEAF: Ramp = [
    [18, 38, 32],
    [54, 82, 48],
    [130, 148, 82],
    [186, 60, 50],
  ],
  NEEDLES: Ramp = [
    [38, 34, 30],
    [92, 78, 58],
    [148, 128, 94],
  ],
  DUFF: Ramp = [
    [34, 40, 34],
    [88, 82, 60],
    [148, 134, 100],
  ],
  STONES: Ramp = [
    [42, 46, 52],
    [112, 114, 114],
    [190, 188, 178],
    [176, 170, 116],
  ],
  SKY: Ramp = [
    [40, 54, 58],
    [92, 120, 126],
    [178, 200, 200],
  ],
  STRAW: Ramp = [
    [66, 58, 36],
    [150, 128, 70],
    [216, 192, 118],
  ],
  // between the moss and the meadow beside it
  VERGE: Ramp = [
    [48, 66, 34],
    [116, 128, 56],
    [186, 184, 88],
  ],
  SEDGE: Ramp = [
    [40, 52, 32],
    [88, 98, 50],
    [146, 146, 78],
  ],
  SNOW: Ramp = [
    [138, 164, 200],
    [206, 215, 226],
    [226, 230, 232],
  ],
  // leaves and lichen that winter has left bare
  WITHERED: Ramp = [
    [50, 42, 40],
    [98, 80, 68],
    [150, 128, 106],
    [122, 74, 66],
  ],
  FROSTED: Ramp = [
    [84, 92, 98],
    [142, 148, 146],
    [206, 212, 208],
  ],
  BARE: Ramp = [
    [48, 48, 44],
    [102, 96, 78],
    [160, 152, 126],
  ],
  PRINT: Ramp = [
    [128, 152, 188],
    [190, 203, 220],
    [228, 232, 234],
  ],
  ICE: Ramp = [
    [120, 150, 174],
    [176, 200, 214],
    [222, 230, 232],
  ];

const inside = (t: number) => Math.max(0, Math.min(1, t));
/** Where animals have gone through the snow: along a winding line of one height of the middle swell, here and there. */
const trail = (s: Spot, wide: number) =>
  Math.abs(s.mid - 0.12 + s.small * 0.1) < wide && s.big > -0.25 && s.calm > 0.6 ? 1 : 0;
/** What a pool asks of a point. */
type Point = Pick<
  Spot,
  'wx' | 'wy' | 'form' | 'small' | 'water' | 'marsh' | 'wood' | 'calm' | 'root'
>;
/** The hollows: how deep in one the point lies, above 0 in the peat. */
const hollow = (s: Point) =>
  -s.form * 1.7 +
  s.small * 0.3 +
  s.water * 0.7 +
  s.marsh -
  s.wood * 0.6 -
  (1 - s.calm) * 0.6 -
  0.62;

/** A hummock of the bog: its middle (world tiles), its half depth and which moss it is of. */
interface Hummock {
  x: number;
  y: number;
  r: number;
  kind: number;
}
/** What a hummock is of: bright orange moss, dull russet, green, golden, or dark and low. */
const ORANGE = 0,
  RUSSET = 1,
  GREEN = 2,
  GOLDEN = 3,
  DUSKY = 4;
/** The heart of a stretch of bog: its one large pool, and the high hummocks that stand round it. */
interface Heart {
  x: number;
  y: number;
  /** 1, or -1 where all about it stands the other way round */
  turn: number;
  deep: number;
  round: readonly Hummock[];
}
/** Tiles to a square of the land that may hold one, the half depth of its pool, and how far it keeps others off. */
const HEART = 12,
  WIDE = 1.14,
  OWN = 4.8,
  // and how far off its last hummock ends
  LAST = 6.4,
  // and how far its light is told from it
  LIGHT = 7.8;
/** Where its cotton grass stands, along the screen and down it. */
const COTTONED = [-2.4, 4.1] as const;
/** Beside its pool, along the screen and down it: two behind it with a gap between, the rest lower and at its sides, one far before it. */
const ROUND: readonly (readonly [across: number, down: number, r: number, kind: number])[] = [
  [-1.3, -2.35, 1.2, ORANGE],
  [2.45, -1.65, 0.66, ORANGE],
  [4, 0.1, 0.62, RUSSET],
  [-3.4, -0.1, 0.8, GREEN],
  [2.3, 2.15, 0.8, ORANGE],
  [-2.5, 1.75, 0.42, GOLDEN],
  [1.8, 5.6, 0.8, DUSKY],
];
/** What is worked out once by square of the land; begun anew before it grows large. */
function kept<T>(make: (a: number, b: number) => T) {
  const known = new Map<number, T>();
  let last = NaN,
    value: T;
  return (a: number, b: number): T => {
    const key = (a + 1e6) * 4e6 + b + 1e6;
    if (key === last) return value;
    let v = known.get(key);
    if (v === undefined) {
      if (known.size > 4000) known.clear();
      known.set(key, (v = make(a, b)));
    }
    last = key;
    return (value = v);
  };
}
const SIDES = [
  [0, 0],
  [2.2, 0],
  [-2.2, 0],
  [0, 2.2],
  [0, -2.2],
] as const;
/** Of square (a, b): where its hollow is deepest, or null where it has none. */
const deepest = kept((a, b): Heart | null => {
  let most = 0.12,
    x = 0,
    y = 0;
  for (let k = 0; k < 36; k++) {
    const px = (a + 0.16 + 0.136 * (k % 6)) * HEART,
      py = (b + 0.16 + 0.136 * Math.floor(k / 6)) * HEART;
    // as deep as the shallowest side of what it needs: its pool ends in no edge of the hollow
    let deep = 9;
    for (const [dx, dy] of SIDES) {
      const { form, small } = swells(px + dx, py + dy);
      deep = Math.min(deep, -form * 1.7 + small * 0.3 - 0.62);
    }
    if (deep > most) [most, x, y] = [deep, px, py];
  }
  if (most === 0.12) return null;
  const roll = (n: number) => hash2(a * 7 + n, b * 5 - n, 2969),
    turn = roll(1) < 0.5 ? -1 : 1;
  return {
    x,
    y,
    deep: most,
    turn,
    round: ROUND.map(([across, down, r, kind], n) => {
      const e = across * turn + (roll(n * 3 + 2) - 0.5) * 0.5,
        f = down + (roll(n * 3 + 3) - 0.5) * 0.4;
      return { x: x + (e + f) / 2, y: y + (f - e) / 2, r: r * (0.9 + 0.2 * roll(n * 3 + 4)), kind };
    }),
  };
});
/** The same, but of two that lie close only one: two groups side by side are none. */
const heartOf = kept((a, b): Heart | null => {
  const h = deepest(a, b);
  if (!h) return null;
  for (let j = -1; j <= 1; j++)
    for (let i = -1; i <= 1; i++) {
      const o = i || j ? deepest(a + i, b + j) : null;
      if (o && Math.hypot(o.x - h.x, o.y - h.y) < 10 && o.deep > h.deep) return null;
    }
  return h;
});
/** The heart whose bog the point lies in, if any. */
function heartAt(wx: number, wy: number, far = OWN) {
  const a = Math.floor(wx / HEART - 0.5),
    b = Math.floor(wy / HEART - 0.5);
  for (let j = 0; j < 2; j++)
    for (let i = 0; i < 2; i++) {
      const h = heartOf(a + i, b + j);
      if (h && Math.hypot(wx - h.x, wy - h.y) < far) return h;
    }
  return null;
}
/** Tiles to a square of the hollow that may hold one pool. */
const POOL = 2.7;
const poolOf = kept((a, b) => {
  const x = (a + 0.38 + 0.24 * hash2(a, b, 2919)) * POOL,
    y = (b + 0.38 + 0.24 * hash2(a, b, 2921)) * POOL,
    r = hash2(a, b, 2917);
  // the most of the bog is moss: every third square has none, and none lies beside the large one
  return { x, y, r: r < 0.36 || heartAt(x, y) ? -9 : 0.24 + 0.52 * r };
});
/**
 * The pools in them: at most one to a square, a tile or two across and ragged, so that none can be
 * taken for water one builds round, and a larger one in the heart of a bog. `more` widens them, tiles.
 */
const pool = (s: Point, more = 0) => {
  const deep = hollow(s);
  // (most of the land is no hollow)
  if (deep < -0.6) return -2;
  const own = poolOf(Math.floor(s.wx / POOL), Math.floor(s.wy / POOL)),
    heart = heartAt(s.wx, s.wy),
    // longer along the screen than up it
    away = (p: { x: number; y: number }) =>
      Math.hypot((s.wx - p.x - s.wy + p.y) * 0.6, (s.wx - p.x + s.wy - p.y) * 0.95),
    // every edge of it is ragged: where the hollow or the level ends it, it would run straight (the large
    // one's less, so that it keeps its size)
    ragged =
      (surfaceNoise(s.wx / 1.35, s.wy / 1.35, 2921) - 0.5) * 0.7 +
      (surfaceNoise(s.wx / 0.6, s.wy / 0.6, 2923) - 0.5) * 1.1 +
      (surfaceNoise(s.wx / 0.25, s.wy / 0.25, 2925) - 0.5) * 0.45;
  return Math.min(
    (Math.max(own.r - away(own) - 0.22 * ragged, heart ? WIDE - away(heart) - 0.45 * ragged : -9) +
      more +
      ragged) *
      2.4,
    (deep - 0.22 + 0.3 * ragged) * 4,
    (s.calm - 0.86 + 0.16 * ragged) * 5,
    // none where the river's own water is near, nor where a tree has its roots
    0.6 - s.water * 6,
    (0.45 - s.root + 0.2 * ragged) * 5,
  );
};
/** The same from the world's point alone, for what stands on the ground (places/taiga.ts): never too few. */
export function wetAt(wx: number, wy: number) {
  const s = { wx, wy, ...swells(wx, wy), water: 0, marsh: 0, wood: 0, calm: 1, root: 0 };
  return pool(s, 0.35) > 0;
}

/**
 * The hummocks of the bog: how far inside one the point lies (tiles, below 0 on the low ground between),
 * and which side of it, 1 toward the light in the upper left to -1 away from it. The high ones stand
 * round the large pool; the others are low and dull, in groups with open flats between.
 */
const hump = { x: NaN, y: NaN, deep: 0, side: 0, kind: 0 };
const HUMP = 1.75;
/** All that can reach into a square of the bog. */
const humpsOf = kept((a, b): readonly Hummock[] => {
  const list: Hummock[] = [];
  for (let j = -1; j <= 1; j++)
    for (let i = -1; i <= 1; i++) {
      const c = a + i,
        d = b + j,
        x = (c + 0.2 + 0.6 * hash2(c, d, 2961)) * HUMP,
        y = (d + 0.2 + 0.6 * hash2(c, d, 2963)) * HUMP,
        own = hash2(c, d, 2965);
      if (surfaceNoise(x / 4.2, y / 4.2, 2971) < 0.43 || heartAt(x, y)) continue;
      list.push({
        ...{ x, y, r: 0.4 + 0.42 * hash2(c, d, 2959) },
        kind: own < 0.56 ? RUSSET : own < 0.92 ? GREEN : GOLDEN,
      });
    }
  const heart = heartAt((a + 0.5) * HUMP, (b + 0.5) * HUMP, LAST);
  if (heart) list.push(...heart.round);
  return list;
});
function humpAt(s: Point) {
  if (s.wx === hump.x && s.wy === hump.y) return hump;
  const ragged =
    (surfaceNoise(s.wx / 0.6, s.wy / 0.6, 2955) - 0.5) * 0.4 +
    (surfaceNoise(s.wx / 0.25, s.wy / 0.25, 2957) - 0.5) * 0.25;
  hump.x = s.wx;
  hump.y = s.wy;
  hump.deep = -9;
  hump.side = 0;
  for (const h of humpsOf(Math.floor(s.wx / HUMP), Math.floor(s.wy / HUMP))) {
    // along the screen and down it; they lie wider than they are deep
    const u = (s.wx - h.x - s.wy + h.y) * 0.62,
      v = (s.wx - h.x + s.wy - h.y) * 0.86,
      deep = h.r - Math.hypot(u, v) + ragged;
    if (deep <= hump.deep) continue;
    hump.deep = deep;
    hump.side = Math.max(-1, Math.min(1, (-0.6 * u - 0.8 * v) / h.r + ragged * 0.8));
    hump.kind = h.kind;
  }
  return hump;
}
/**
 * Whether world point (wx, wy) of the cold country lies on a dark hummock of a bog, or in or by a pool: a large
 * dark animal stands on the light moss beside it, where it is seen; in `autumn` beside the bog.
 */
export function darkAt(wx: number, wy: number, autumn = false) {
  const s = { wx, wy, ...swells(wx, wy), water: 0, marsh: 0, wood: 0, calm: 1, root: 0 };
  // in autumn all the moss of a bog is brown
  return hollow(s) > 0 && (autumn || humpAt(s).deep > -0.2 || pool(s, 0.6) > 0);
}
/** The low ground of the bog: it gives way to the meadow beside it in patches, not on a line. */
const peaty = (s: Spot) =>
  Math.min(
    hollow(s),
    1.05 -
      s.grass * 2.6 +
      (surfaceNoise(s.wx / 1.5, s.wy / 1.5, 2973) - 0.5) * 1.6 +
      (surfaceNoise(s.wx / 0.5, s.wy / 0.5, 2975) - 0.5) * 0.7,
  );
/**
 * The wet flats: dark open ground about the pools, one stretch from the large one to those near it. What
 * lies between and round them is a lawn of moss.
 */
const flat = (s: Spot) => {
  const h = heartAt(s.wx, s.wy),
    away = h ? Math.hypot((s.wx - h.x - s.wy + h.y) * 0.42, (s.wx - h.x + s.wy - h.y) * 0.72) : 9,
    ragged =
      (surfaceNoise(s.wx / 1.7, s.wy / 1.7, 2977) - 0.5) * 2 +
      (surfaceNoise(s.wx / 0.6, s.wy / 0.6, 2979) - 0.5) * 0.7;
  return Math.max(
    Math.min(pool(s, 0.62), hollow(s) * 3),
    Math.min(
      (1.75 - away + ragged) * 1.2,
      (hollow(s) - 0.12) * 4,
      (s.calm - 0.8) * 5,
      1 - s.grass * 4,
    ),
  );
};
/** Which of the two mosses the lawn is of, in broad patches: above 0 the russet one. */
const russet = (s: Spot) =>
  surfaceNoise(s.wx / 2.4, s.wy / 2.4, 2981) -
  0.6 +
  (surfaceNoise(s.wx / 0.5, s.wy / 0.5, 2983) - 0.5) * 0.3;
/**
 * The light on the bog, 0 in the cool shade to 1 in the sun: one broad stretch from the upper left over its
 * large pool, and where it has none the slow change of a wide swell.
 */
const sunlit = (s: Spot) => {
  const h = heartAt(s.wx, s.wy, LIGHT),
    wide = 0.62 + (surfaceNoise(s.wx / 5.5, s.wy / 5.5, 2985) - 0.5) * 1.5,
    fine =
      (surfaceNoise(s.wx / 2.1, s.wy / 2.1, 2987) - 0.5) * 0.85 +
      (surfaceNoise(s.wx / 0.9, s.wy / 0.9, 3001) - 0.5) * 0.34 +
      (surfaceNoise(s.wx / 0.45, s.wy / 0.45, 2989) - 0.5) * 0.22 -
      // at its end it is as dim as the moss beside it
      0.34 * inside(1 - hollow(s) * 3.2);
  if (!h) return wide + fine;
  const dx = s.wx - h.x,
    dy = s.wy - h.y,
    near = inside((LIGHT - Math.hypot(dx, dy)) / 2.5),
    own = 0.86 - 0.085 * (dx - dy) - 0.05 * (dx + dy);
  return wide + (own + (wide - 0.62) * 0.3 - wide) * near + fine;
};
/** How much of the bog's shade lies on the point, 0 to 1. */
const shaded = (s: Spot) => inside((0.36 - sunlit(s)) * 6);
/** Above 0 where the moss has swollen into cushions that lie close. */
const swollen = (s: Spot) =>
  surfaceNoise(s.wx / 2.9, s.wy / 2.9, 2991) -
  0.46 +
  (surfaceNoise(s.wx / 0.7, s.wy / 0.7, 2993) - 0.5) * 0.24 -
  (cottony(s) > -0.1 ? 0.4 : 0);
/** What the carpet in the shade is of, in stretches of two tiles: sedge where it is high, low heath where it is low. */
const carpet = (s: Spot) =>
  surfaceNoise(s.wx / 2.1, s.wy / 2.1, 3003) +
  (surfaceNoise(s.wx / 0.55, s.wy / 0.55, 3005) - 0.5) * 0.22;
/** How much of a thing there is along an edge, 0 to 1, over a tile or so. */
const uneven = (s: Point) => surfaceNoise(s.wx / 1.05, s.wy / 1.05, 2995);
/** Above 0 where still water has the sky on it, or mud a film of water. */
const filmy = (s: Spot) =>
  surfaceNoise((s.wx - s.wy) / 2.6, (s.wx + s.wy) / 1.2, 2997) -
  0.5 +
  (surfaceNoise(s.wx / 0.4, s.wy / 0.4, 2998) - 0.5) * 0.12;
/** The stand of cotton grass, one to a bog: above 0 within it. */
const cottony = (s: Spot) => {
  const h = heartAt(s.wx, s.wy, LAST);
  if (!h) return -1;
  const e = s.wx - h.x - s.wy + h.y - h.turn * COTTONED[0],
    f = s.wx - h.x + s.wy - h.y - COTTONED[1];
  return (
    1 - Math.hypot(e / 2.5, f / 1.35) + (surfaceNoise(s.wx / 0.9, s.wy / 0.9, 2999) - 0.5) * 1.1
  );
};
/** Where sedge stands in it: at the water and at the foot of a hummock. The flats between lie open. */
const sedgy = (s: Spot) => {
  const h = humpAt(s).deep;
  return h > -0.32 && h < 0.1 ? 1 : pool(s, 0.55) > 0 ? 0.8 : 0.08;
};
/** Above 0 where moss has grown together, about 1 in the heart of a mass. */
const mossy = (s: Spot) =>
  0.28 +
  s.mid * 0.7 +
  s.small * 0.75 +
  (surfaceNoise(s.wx / 1.3, s.wy / 1.3, 2927) - 0.5) * 1.6 -
  s.grass * 0.8;
/** Above 0 where the moss stays open and low heath grows, most round where people live. */
const heathy = (s: Spot) =>
  0.24 -
  mossy(s) * 0.75 +
  (surfaceNoise(s.wx / 2.6, s.wy / 2.6, 2941) - 0.5) * 1.5 +
  s.grass * 0.9 -
  s.wood * 0.5;
const lichened = (s: Spot) =>
  s.form * 1.3 + s.small * 0.75 + s.mid * 0.3 + s.stone * 0.7 - s.wood * 1.4 - s.grass * 0.6 - 0.82;
const berried = (s: Spot, more: number) =>
  s.mid * 0.9 +
  s.small * 0.5 -
  s.big * 0.5 -
  Math.abs(s.form - 0.1) * 0.7 -
  s.slope * 0.4 -
  s.grass * 0.4 -
  0.36 +
  // a ragged end, single plants before it
  (surfaceNoise(s.wx / 0.8, s.wy / 0.8, 2947) - 0.5) * 0.7 +
  (surfaceNoise(s.wx / 0.33, s.wy / 0.33, 2949) - 0.5) * 0.4 +
  more;
/**
 * The broad light: 1 where a wide stretch lies to the sun, -1 where it lies away, over 8 to 25 tiles.
 * People built where the sun comes: it is light round a hut.
 */
const sunny = (s: Spot) =>
  Math.max(
    -1,
    Math.min(1, s.mid * 0.85 + s.big * 0.45 + s.small * 0.12 - s.wood * 0.3 + s.trod * 1.6),
  );
/** 0 in and at a pool, 1 well off it: what has no root there. */
const ashore = (s: Spot) => inside(-pool(s, 0.35) * 2);
/** Large mounds stand close in the heart of a mass that `grown` tells of, and none at its rim. */
const heart = (most: number, grown: (s: Spot) => number) => (s: Spot) =>
  most * inside(grown(s) * 2 - 0.2) * (1 - 0.7 * s.slope);
/** None of it beside a step: what is dark there is the step's own shade. */
const level = (share: (s: Spot) => number) => (s: Spot) => share(s) * inside(s.calm * 1.6 - 0.4);
/** The pads of it: everywhere in it, thinning out over its edge. */
const edge = (most: number, grown: (s: Spot) => number) => (s: Spot) =>
  most * inside(grown(s) * 2 + 0.45);

/** Fingers of the meadow's grass that come in from beside it, and thin out over three tiles. */
const verge: StrokeUse = {
  shape: 'sward',
  share: (s) =>
    0.95 *
    inside(
      s.grass * 3.4 + s.small * 0.5 + (surfaceNoise(s.wx, s.wy * 1.7, 2939) - 0.5) * 2.6 - 0.7,
    ),
  ramp: VERGE,
  size: [0.6, 1.4],
};
/** The same in a bog: single clumps of many sizes, among moss that closes toward the meadow. */
const wetVerge: readonly StrokeUse[] = [
  {
    shape: 'moss pad',
    share: (s) => 0.6 * inside(s.grass * 2.6 + s.small * 0.4 - 0.35),
    ramp: MOSS,
    size: [0.6, 1.4],
  },
  {
    shape: 'sward',
    share: (s) => 0.34 * inside(s.grass * 3 - 0.3),
    ramp: SEDGE,
    size: [0.45, 1.5],
    gather: 1.5,
  },
];
/** The lip of a pool: moss that hangs over its edge, and sedge. */
const lip = (s: Spot, more: number) => {
  const p = pool(s, more);
  return p > -0.75 && p < 0.02 ? 1 : 0;
};

/** What spring has left of the winter: snow in the lee and under the trees. */
const OLD_SNOW: Layer = {
  surface: Material.Snow,
  tone: [204, 212, 220],
  grain: 0.7,
  rim: 1.2,
  fray: 1.1,
  lies: (s) => s.small * 1.1 - s.form * 0.6 + s.wood * 0.5 - s.water - 0.8,
  body: [
    { shape: 'needles', share: 0.06, ramp: NEEDLES, size: [0.6, 0.9], cover: 0.7 },
    { shape: 'sprig', share: 0.09, ramp: TWIGS, size: [0.7, 1.1] },
    { shape: 'moss pad', share: 0.05, ramp: DEEP, size: [0.6, 1] },
  ],
};
/** The mosses by the side of a hummock (0 away from the light, 1 its back, 2 toward it) and its kind. */
const HUMPS: readonly (readonly [side: number, kind: number, Ramp])[] = [
  [0, ORANGE, RUST_DIM],
  [0, RUSSET, RUSSET_DIM],
  [0, GREEN, DARK],
  [0, GOLDEN, GOLD_DIM],
  [1, ORANGE, RUST],
  [1, RUSSET, RUSSET_BACK],
  [1, GREEN, DEEP],
  [1, GOLDEN, GOLD_DIM],
  [2, ORANGE, RUST_LIT],
  [2, RUSSET, RUSSET_LIT],
  [2, GREEN, MOSS],
  [2, GOLDEN, GOLD],
  [0, DUSKY, RUSSET_DIM],
  [1, DUSKY, RUSSET_DIM],
  [2, DUSKY, RUSSET_BACK],
];
const isHump = (s: Spot, side: number, kind: number) => {
  const h = humpAt(s);
  return h.kind === kind && (h.side < -0.25 ? 0 : h.side < 0.18 ? 1 : 2) === side;
};
/** The ground without snow. */
function bare(season: 'spring' | 'summer' | 'autumn'): readonly Layer[] {
  const autumn = season === 'autumn',
    spring = season === 'spring',
    red = autumn ? RED : WINE,
    more = autumn ? 0.18 : 0,
    swell = spring ? 0.1 : 0,
    berries = (s: Spot) => berried(s, more),
    sward = spring || autumn ? STRAW : HEATH,
    litter: StrokeUse = { shape: 'duff', share: 0.05, ramp: DUFF, size: [0.8, 1.2], gather: 3 },
    /** moss grown together in masses, quiet mats and a little heath between them */
    moss = (tone: Layer['tone'], own: Ramp, other: Ramp, mat: Ramp): Layer => ({
      surface: Material.Grass,
      tone,
      grain: 0.25,
      body: [
        verge,
        { shape: 'moss pad', share: edge(0.24, mossy), ramp: own, size: [0.6, 1.35] },
        { shape: 'moss pad', share: level(edge(0.09, mossy)), ramp: other, size: [0.7, 1.2] },
        { shape: 'sprig', share: 0.03, ramp: TWIGS, size: [0.7, 1.15], gather: 2.8 },
        { shape: 'tuft', share: 0.02, ramp: sward, size: [0.5, 0.8], gather: 3.4 },
        // (closed at a step: open ground there is a smooth stain in its light)
        { shape: 'cushion', share: (s) => 0.95 - 0.45 * s.calm, ramp: mat, size: [0.5, 1.4] },
      ],
      finds: [
        { shape: 'moss mound', share: heart(0.56, mossy), ramp: own, size: [0.4, 1.15] },
        { shape: 'moss mound', share: level(heart(0.2, mossy)), ramp: other, size: [0.4, 1] },
        {
          shape: 'granite',
          front: 8,
          share: (s) => 0.012 + 0.07 * s.slope,
          ramp: STONES,
          size: [0.45, 1],
        },
        { shape: 'leaf pad', share: 0.05, ramp: autumn ? RED : LEAF, size: [0.9, 1.5], gather: 4 },
      ],
    });
  /** the moss of a stretch in the sun */
  const lit = moss(
    autumn ? [118, 100, 60] : spring ? [116, 110, 68] : [126, 134, 86],
    SUNNY,
    MOSS,
    autumn ? MAT_RUST : MAT_LIT,
  );
  return [
    moss(
      autumn ? [92, 82, 54] : spring ? [94, 94, 64] : [80, 97, 75],
      MOSS,
      DEEP,
      autumn ? MAT_RUST : MAT,
    ),
    // stretches that lie away from the sun
    {
      ...moss(autumn ? [68, 66, 50] : [54, 75, 68], DEEP, MOSS, MAT_DIM),
      rim: 0,
      // no dark ground of its own beside a step: it would be taken for the step's shade
      lies: (s) => -sunny(s) * 1.1 - 0.42 - (1 - s.calm) * 1.3,
    },
    {
      // low heath where the moss has not closed: twigs, small leaves, lichen, and the soil between
      surface: Material.Bank,
      tone: autumn ? [98, 82, 56] : spring ? [98, 92, 68] : [80, 90, 64],
      grain: 0.35,
      rim: 0,
      fray: 1.4,
      lies: heathy,
      body: [
        verge,
        { shape: 'cushion', share: 0.3, ramp: autumn ? MAT_RUST : MAT, size: [0.5, 1.3] },
        { shape: 'leaf pad', share: 0.16, ramp: CROWBERRY, size: [0.5, 1.15], gather: 1.5 },
        { shape: 'sprig', share: 0.16, ramp: TWIGS, size: [0.7, 1.1] },
        { shape: 'lichen pad', share: 0.05, ramp: LICHEN, size: [0.45, 0.9], gather: 2 },
        litter,
      ],
      finds: [
        { shape: 'leaf mound', share: 0.12, ramp: CROWBERRY, size: [0.35, 0.7], gather: 2 },
        { shape: 'lichen mound', share: 0.06, ramp: LICHEN, size: [0.3, 0.55], gather: 3 },
        { shape: 'granite', front: 8, share: 0.05, ramp: STONES, size: [0.4, 0.8], gather: 2.4 },
        { shape: 'twig', share: 0.05, ramp: NEEDLES, size: [0.8, 1.2] },
      ],
    },
    // and wide ones that lie to it
    {
      ...lit,
      rim: 0,
      lies: (s) => sunny(s) * 1.1 - 0.42,
      finds: [
        { shape: 'moss mound', share: 0.13, ramp: SUNNY, size: [0.4, 1.1], gather: 1.9 },
        ...lit.finds!,
      ],
    },
    {
      // lichen in cushions, and bare stone, on the dry backs
      surface: Material.Bank,
      tone: autumn ? [104, 98, 76] : [92, 96, 78],
      grain: 0.6,
      rim: 0,
      lies: lichened,
      body: [
        verge,
        { shape: 'lichen pad', share: edge(0.24, lichened), ramp: LICHEN, size: [0.5, 1.6] },
        { shape: 'moss pad', share: 0.14, ramp: MOSS, size: [0.6, 1.1], gather: 1.6 },
        { shape: 'sprig', share: 0.16, ramp: TWIGS, size: [0.7, 1.1] },
        litter,
      ],
      finds: [
        { shape: 'granite', front: 8, share: 0.13, ramp: STONES, size: [0.7, 1.25], gather: 2 },
        { shape: 'lichen mound', share: heart(0.4, lichened), ramp: LICHEN, size: [0.35, 1] },
        { shape: 'leaf mound', share: 0.07, ramp: red, size: [0.4, 0.7], gather: 2.6 },
      ],
    },
    spring
      ? OLD_SNOW
      : {
          // berry leaves gone red, grown together along the slopes
          surface: Material.Forest,
          tone: autumn ? [92, 58, 42] : [80, 66, 48],
          grain: 0.75,
          rim: 0,
          lies: berries,
          body: [
            verge,
            {
              shape: 'leaf pad',
              // brightest in its heart, dull at its end
              share: (s) => (autumn ? 0.42 : 0.26) * inside(berries(s) * 2.4 + 0.1),
              ramp: RED,
              size: [0.7, 1.4],
            },
            { shape: 'leaf pad', share: edge(0.24, berries), ramp: WINE, size: [0.7, 1.2] },
            { shape: 'moss pad', share: 0.1, ramp: MOSS, size: [0.7, 1.2], gather: 1.4 },
            { shape: 'sprig', share: 0.12, ramp: TWIGS, size: [0.8, 1.2] },
            litter,
          ],
          finds: [
            {
              shape: 'leaf mound',
              share: heart(autumn ? 0.5 : 0.36, berries),
              ramp: RED,
              size: [0.4, 1.05],
            },
            { shape: 'leaf mound', share: heart(0.34, berries), ramp: WINE, size: [0.4, 1] },
            { shape: 'granite', front: 8, share: 0.05, ramp: STONES, size: [0.6, 1.1], gather: 2 },
          ],
        },
    {
      // the wet at the foot of a step: dark moss and small dark leaves, in tufts that thin out from it
      surface: Material.Grass,
      tone: autumn ? [72, 64, 48] : [68, 85, 66],
      grain: 0.25,
      rim: 0,
      fray: 1.5,
      lies: (s) =>
        s.step < 0.05
          ? -1.5
          : s.step * 1.7 -
            0.8 +
            // in groups along it, so that it is no band
            (surfaceNoise(s.wx / 1.5, s.wy / 1.5, 2967) - 0.5) * 1.5 +
            (surfaceNoise(s.wx / 0.62, s.wy / 0.62, 2951) - 0.5) * 1.3 +
            (surfaceNoise(s.wx / 0.26, s.wy / 0.26, 2953) - 0.5) * 1.3,
      body: [
        {
          shape: 'leaf pad',
          share: (s) => (autumn && berries(s) > 0 ? 0.5 : 0.16),
          ramp: autumn ? WINE : SHADED,
          size: [0.6, 1.1],
        },
        { shape: 'moss pad', share: 0.17, ramp: SHADED, size: [0.6, 1.2] },
        { shape: 'cushion', share: 0.62, ramp: SHADED, size: [0.7, 1.3] },
        { shape: 'sprig', share: 0.06, ramp: TWIGS, size: [0.7, 1.1] },
      ],
      finds: [{ shape: 'tuft', share: 0.12, ramp: SHADED, size: [0.7, 1] }],
    },
    {
      // peat in the hollows, low and calm between its hummocks
      surface: Material.Forest,
      tone: autumn ? [82, 64, 38] : [96, 102, 54],
      grain: autumn ? 0.4 : 0.25,
      rim: 0,
      fray: 1.5,
      // what shows between the mosses in the shade is dark too: the deeper it lies, the more
      ...(!autumn && { deep: [52, 78, 58] as const }),
      lies: (s) => {
        const dim = autumn ? 0 : shaded(s);
        return Math.min(peaty(s) * (1 + 2 * dim), 0.12 + 0.9 * dim);
      },
      body: [
        ...wetVerge,
        { shape: 'stalks', share: (s) => 0.16 * sedgy(s), ramp: STRAW, size: [0.7, 1.2] },
        {
          shape: 'cotton',
          share: (s) => (autumn ? 0.3 : 0.62) * inside(cottony(s) * 3),
          ramp: COTTON,
          size: [0.8, 1.3],
        },
        {
          shape: 'cushion',
          share: (s) => (autumn || (russet(s) > 0 && sunlit(s) > 0.48) ? (autumn ? 0.66 : 0.9) : 0),
          ramp: autumn ? PEAT_DRY : LAWN_RUST,
          size: [0.6, 1.3],
        },
        // closed: between them no ground is seen, so the light on the bog is theirs
        {
          shape: 'cushion',
          share: (s) => (!autumn && sunlit(s) > 0.6 ? 0.96 : 0),
          ramp: LAWN_SUN,
          size: [0.6, 1.4],
        },
        // the shade: tips that reach up into the light, most where it begins; then one stretch of sedge, the
        // next of low heath, and between them two mosses in cushions of many sizes
        {
          shape: 'moss pad',
          share: (s) => (!autumn && shaded(s) > 0.5 ? 0.05 + 0.3 * inside(sunlit(s) * 7 - 1.4) : 0),
          ramp: LAWN,
          size: [0.45, 1],
          gather: 1.3,
        },
        {
          shape: 'sward',
          share: (s) => (!autumn && shaded(s) > 0.5 ? 0.7 * inside((carpet(s) - 0.57) * 9) : 0),
          ramp: LAWN_SHADE,
          size: [0.7, 1.5],
        },
        {
          shape: 'leaf pad',
          share: (s) => (!autumn && shaded(s) > 0.5 ? 0.55 * inside((0.4 - carpet(s)) * 9) : 0),
          ramp: SHADED,
          size: [0.6, 1.3],
        },
        {
          shape: 'cushion',
          share: (s) => (!autumn && shaded(s) > 0.5 ? 0.96 * inside(0.5 - russet(s) * 9) : 0),
          ramp: LAWN_DEEP,
          size: [0.5, 2],
        },
        {
          shape: 'cushion',
          share: (s) => (!autumn && shaded(s) > 0.5 ? 0.96 : 0),
          ramp: LAWN_SHADE,
          size: [0.5, 1.8],
        },
        { shape: 'cushion', share: autumn ? 0 : 0.96, ramp: LAWN, size: [0.6, 1.4] },
      ],
      finds: [
        // a few great ones in the sun
        {
          shape: 'hassock',
          share: (s) => (!autumn && sunlit(s) > 0.58 && cottony(s) < -0.1 ? 0.22 : 0),
          ramp: HASSOCK_GREAT,
          size: [1.2, 1.8],
          front: 8,
        },
        {
          shape: 'hassock',
          share: (s) => (!autumn && sunlit(s) > 0.56 ? 0.9 * inside(swollen(s) * 5) : 0),
          ramp: HASSOCK_SUN,
          size: [0.5, 1.25],
        },
        {
          shape: 'hassock',
          share: (s) => (autumn ? 0 : 0.85 * inside(swollen(s) * 5)),
          ramp: MOSS,
          size: [0.5, 1.2],
        },
        {
          shape: 'leaf pad',
          share: (s) => 0.1 * ashore(s) * inside(s.small * 3),
          ramp: red,
          size: [0.9, 1.5],
        },
      ],
    },
    {
      // and the hummocks, each of one kind of moss: light on the side to the sun, dark on the other
      surface: Material.Forest,
      tone: [62, 48, 31],
      grain: 0.3,
      rim: 0,
      fray: 1.2,
      lies: (s) => Math.min(hollow(s) * 2 - 0.1, humpAt(s).deep * 3.4),
      body: [
        ...HUMPS.map(([side, kind, ramp]): StrokeUse => ({
          shape: 'moss pad',
          share: (s) => (isHump(s, side, kind) ? 0.85 : 0),
          ramp,
          size: [0.6, 1.35],
        })),
        { shape: 'stalks', share: (s) => 0.6 * sedgy(s), ramp: STRAW, size: [0.8, 1.3] },
      ],
      // its leaves and stems are as sharp in the middle as at the edge
      finds: HUMPS.map(([side, kind, ramp]): StrokeUse => ({
        shape: 'moss pad',
        share: (s) => (humpAt(s).deep > 0.1 && isHump(s, side, kind) ? 0.7 : 0),
        ramp,
        size: [1.3, 1.9],
      })),
    },
    {
      // the wet flats: open mud with a film of water on it, black at the pool in a rim of changing width
      surface: Material.Forest,
      tone: autumn ? [60, 48, 34] : [78, 68, 48],
      grain: 0.3,
      rim: 0.25,
      lies: (s) =>
        humpAt(s).deep > -0.06 ? -1.5 : Math.max(flat(s), pool(s, swell + 0.1 + 0.34 * uneven(s))),
      body: [
        {
          shape: 'sedge',
          share: (s) => (pool(s, 0.3) > 0 ? 0.3 : 0),
          ramp: STRAW,
          size: [0.8, 1.35],
          gather: 1.3,
        },
        // crumbs of peat and single shoots on the mud
        {
          shape: 'duff',
          share: (s) => (pool(s, swell + 0.3) < 0 ? 0.12 : 0),
          ramp: autumn ? MUD_DIM : PEATY,
          size: [0.6, 1],
        },
        {
          shape: 'moss pad',
          share: (s) =>
            pool(s, swell + 0.3) < 0
              ? 0.5 * inside(0.9 - flat(s) * 2.6 + (uneven(s) - 0.5) * 2)
              : 0.02,
          ramp: autumn ? MOSS : SUNNY,
          size: [0.45, 1],
        },
        // moss that hangs over the edge
        {
          shape: 'moss pad',
          share: (s) => (pool(s, swell + 0.12) > 0 ? 0.55 * inside(uneven(s) * 6 - 2.4) : 0),
          ramp: autumn ? GOLD : MOSS,
          size: [0.6, 1.3],
        },
        {
          shape: 'film',
          share: (s) => (pool(s, swell + 0.3) < 0 ? 0.6 * inside(filmy(s) * 7 + 0.5) : 0),
          ramp: SKY,
          size: [0.7, 1.5],
          cover: 0.62,
        },
        {
          shape: 'mud',
          share: (s) => (pool(s, swell + 0.06 + 0.3 * uneven(s)) < 0 ? 0 : 1),
          ramp: BLACK,
          size: [0.5, 0.9],
        },
        { shape: 'prints', share: (s) => 0.5 * trail(s, 0.07), ramp: BLACK, size: [0.7, 0.9] },
        { shape: 'mud', share: 1, ramp: autumn ? MUD_DIM : MUD, size: [0.7, 1.2] },
      ],
    },
    {
      // the pools: clear brown at the edge and black further in, moss afloat in rafts, sedge in the shallows
      surface: Material.River,
      tone: [62, 80, 78],
      grain: 0.3,
      rim: -0.7,
      fray: 0.8,
      lies: (s) => pool(s, swell),
      body: [
        {
          shape: 'sedge',
          share: (s) => (pool(s, swell) < 0.3 ? 0.4 * inside(3.2 - uneven(s) * 6) : 0),
          ramp: STRAW,
          size: [0.7, 1.3],
          gather: 1.3,
        },
        {
          shape: 'raft',
          share: (s) => {
            const p = pool(s, swell);
            return p < 0.36 ? 0.8 * inside(uneven(s) * 9 - 5) : 0;
          },
          ramp: autumn ? GOLD : SUNNY,
          size: [0.5, 1.1],
        },
        // the sky lies on it in one soft patch
        {
          shape: 'sheen',
          share: (s) => 0.75 * inside(pool(s, swell) * 4 - 0.8) * inside(filmy(s) * 6),
          ramp: SKY,
          size: [0.8, 1.5],
          cover: 0.5,
        },
        {
          shape: 'sheen',
          share: (s) => 0.95 * inside(pool(s, swell) * 4 - 1),
          ramp: DEPTH,
          size: [0.9, 1.6],
          cover: 0.7,
        },
      ],
    },
    {
      // the needles under the spruces
      surface: Material.Forest,
      tone: [70, 66, 54],
      grain: 0.7,
      rim: 0,
      lies: (s) => s.wood * 2.6 + s.small * 0.5 - 0.95,
      body: [
        { shape: 'needles', share: 0.24, ramp: NEEDLES, size: [0.8, 1.1] },
        { shape: 'moss pad', share: 0.2, ramp: DEEP, size: [0.7, 1.3], gather: 2 },
        { shape: 'leaf pad', share: 0.09, ramp: autumn ? RED : LEAF, gather: 1.7 },
        { shape: 'sprig', share: 0.08, ramp: TWIGS, size: [0.7, 1.1] },
        litter,
      ],
      finds: [
        { shape: 'moss mound', share: 0.24, ramp: DEEP, size: [0.5, 1.05], gather: 2.6 },
        { shape: 'twig', share: 0.16, ramp: NEEDLES, size: [0.8, 1.2] },
      ],
    },
  ];
}

const blown = (s: Spot) => s.form * 1.2 + s.small * 0.9 + s.stone * 0.4 - s.wood - 1.4;
/** The ground under snow. */
const WHITE: readonly Layer[] = [
  {
    surface: Material.Snow,
    tone: [206, 215, 226],
    grain: 0.7,
    body: [
      { shape: 'prints', share: (s) => 0.95 * trail(s, 0.045), ramp: PRINT, size: 1.1 },
      // where the snow thins out toward a bared back the twigs stand through it
      { shape: 'sprig', share: (s) => 0.4 * inside(blown(s) * 2 + 1), ramp: BARE, size: [0.6, 1] },
      { shape: 'stalks', share: 0.022, ramp: STRAW, size: [0.6, 0.9], gather: 1.8 },
    ],
    finds: [
      { shape: 'granite', front: 8, share: (s) => 0.09 * s.slope, ramp: STONES, size: [0.5, 0.9] },
      {
        shape: 'snowdrift',
        share: (s) => 0.24 * inside(0.6 + s.small),
        ramp: SNOW,
        size: [0.5, 1.5],
        gather: 6,
      },
    ],
  },
  {
    // deep and blue in the hollows
    surface: Material.Snow,
    tone: [188, 203, 222],
    grain: 0.5,
    rim: -0.6,
    lies: hollow,
    body: [
      { shape: 'prints', share: (s) => 0.95 * trail(s, 0.045), ramp: PRINT, size: 1.1 },
      { shape: 'stalks', share: (s) => 0.05 + 0.3 * lip(s, -0.01), ramp: STRAW, size: [0.7, 1.1] },
    ],
    finds: [{ shape: 'snowdrift', share: 0.13, ramp: SNOW, size: [0.5, 1.4], gather: 5 }],
  },
  {
    // the pools, under ice
    surface: Material.Ice,
    tone: [132, 164, 184],
    grain: 0.6,
    rim: -0.6,
    fray: 0.4,
    lies: (s) => pool(s, -0.01),
    body: [
      { shape: 'glint', share: 0.16, ramp: ICE, size: [0.8, 1.3], gather: 1.2 },
      // snow blown over its rim
      {
        shape: 'glint',
        share: (s) => (pool(s, -0.01) < 0.3 ? 0.7 : 0),
        ramp: SNOW,
        size: [0.9, 1.4],
      },
    ],
  },
  {
    // blown off the backs down to lichen and stone, thin snow still lying along the edge
    surface: Material.Bank,
    tone: [112, 106, 92],
    grain: 0.6,
    rim: -0.4,
    fray: 1.2,
    lies: blown,
    body: [
      {
        shape: 'thin snow',
        share: (s) => 1 - inside(blown(s) * 2 - 0.1),
        ramp: SNOW,
        size: [0.8, 1.3],
        cover: 0.85,
      },
      { shape: 'lichen pad', share: 0.26, ramp: FROSTED, size: [0.6, 1.2], gather: 1.4 },
      { shape: 'sprig', share: 0.26, ramp: BARE, size: [0.7, 1.1] },
      { shape: 'leaf pad', share: 0.1, ramp: WITHERED, size: [0.6, 1.1], gather: 1.5 },
      { shape: 'thin snow', share: 0.2, ramp: SNOW, size: [0.6, 1.1], cover: 0.9 },
    ],
    finds: [
      { shape: 'granite', front: 8, share: 0.16, ramp: STONES, size: [0.7, 1.1], gather: 2.4 },
      { shape: 'lichen mound', share: heart(0.3, blown), ramp: FROSTED, size: [0.4, 0.8] },
    ],
  },
  {
    // needles and twigs on the snow under the spruces
    surface: Material.Snow,
    tone: [186, 196, 206],
    grain: 0.6,
    rim: -0.3,
    lies: (s) => s.wood * 2.6 + s.small * 0.5 - 0.95,
    body: [
      { shape: 'needles', share: 0.07, ramp: NEEDLES, size: [0.7, 1], cover: 0.7, gather: 1.4 },
    ],
    finds: [{ shape: 'twig', share: 0.05, ramp: NEEDLES, size: [0.7, 1] }],
  },
];

export const taiga: LandBook = (season) =>
  season === 'winter'
    ? { layers: WHITE, light: 0.8, shade: 0.6, edge: 'drifts', snow: true }
    : { layers: bare(season), light: 1.7, shade: 0.9 };
