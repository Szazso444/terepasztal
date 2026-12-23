import {
  CLEAR,
  GREEN,
  LAWN,
  MARBLE,
  SLATE,
  TRIM,
  YARD,
  arch,
  band,
  brick,
  crate,
  deck,
  door,
  flat,
  gate,
  ground,
  hedge,
  plain,
  rows,
  wall,
  win,
} from './ageWorks';
import { PAL, shade, type RGB } from './palette';
import { Scene, type Picture, type Rect, type Tex, type V3 } from './solids';

/**
 * The Laboratory: a brick institute of about 1890 on 2 x 2 tiles. An observatory tower stands over
 * the street door, its telescope looking out of a green copper dome; behind it runs the two-storey
 * wing with the tall windows, a gate and a loading dock on its east end; beside the tower lies the
 * low hall under a glass roof, and in front of it a brass armillary sphere on the lawn. It has one
 * level and a picture of its own at every rotation.
 */

/** Old copper: the dome and the cap of the vent. */
const VERDIGRIS: RGB[] = [
  [108, 152, 136],
  [122, 166, 149],
  [92, 135, 121],
];
const DARK: RGB = [44, 54, 58];
const BRASS = PAL.brass;

function scene(): Scene {
  const sc = new Scene(2, 2);
  sc.cover([-0.1, 0.7, 0.93, 0.95], ground(LAWN, 201), 202, 0.03);
  sc.cover([0.7, -0.92, 0.95, 0.04], ground(YARD, 203), 204, 0.03);
  sc.cover([-0.64, 0.8, -0.36, 0.97], ground(PAL.stone, 205), 206, 0.01);

  // the wing: two storeys of tall windows under a slate roof
  const wing: Rect = [-0.94, -0.94, 0.72, 0.08];
  const [, y0, x1, y1] = wing;
  const h = 30;
  const depth = (y1 - y0) * 32;
  const courses = [band(h - 2.4, 2.4, 99, TRIM), band(h - 3.4, 1, 99, shade(TRIM, 0.72))];
  const long = (seed: number, lamp: number) =>
    wall(brick(seed), [
      ...[0, 1, 2, 3, 4].map((i) => arch(3.4 + i * 9.9, 5, 7, 20, i % 3 === lamp, TRIM)),
      ...courses,
    ]);
  const dock = wall(brick(213), [
    gate(depth / 64, 13, 15.5, GREEN, TRIM),
    win(2.6, 6, 5, 9, false),
    win(depth - 7.6, 6, 5, 9, true),
    win(5, 19.5, 6, 6, true),
    win(depth / 2 - 3, 19.5, 6, 6),
    win(depth - 11, 19.5, 6, 6),
    ...courses,
  ]);
  const west = wall(brick(214), [
    arch(3.5, 5, 7, 20, false, TRIM),
    arch(depth / 2 - 3.5, 5, 7, 20, true, TRIM),
    arch(depth - 10.5, 5, 7, 20, false, TRIM),
    ...courses,
  ]);
  sc.box(wing, 0, h, { S: long(211, 1), N: long(212, 0), E: dock, W: west }, plain(SLATE[2]));
  const rise = 15;
  const half = depth / 2;
  const pane: Tex = (u, v) => {
    const off = Math.hypot(u - half, v - 5.4);
    const verge = rise * (1 - Math.abs(u - half) / half) - v;
    if (verge < 2) return TRIM;
    return off < 2.5 ? PAL.amber : off < 3.6 ? TRIM : brick(215)(u, v + 3);
  };
  sc.gable(wing, h, rise, rows(SLATE, 3.6, 216), pane, 'x');
  // on the ridge: the flue of the furnaces, and a louvred vent for the fumes under a copper cap
  const ridge = h + rise;
  const soot: Tex = (u, v) => (v > 9 ? TRIM : brick(217)(u, v + 3));
  sc.box([0.33, -0.49, 0.45, -0.37], ridge - 2, 13, soot, plain(DARK));
  sc.seat(ridge);
  const louvre: Tex = (_u, v) => (v % 2 < 0.8 ? shade(TRIM, 0.74) : TRIM);
  sc.box([-0.36, -0.52, -0.18, -0.34], ridge - 2.5, 8, louvre, plain(TRIM));
  sc.seat(ridge);
  sc.pyramid([-0.39, -0.55, -0.15, -0.31], ridge + 5.5, 5, plain(VERDIGRIS[1]));

  // the dock: a stone platform, a crate and a canopy over the gate
  sc.box([x1, -0.78, 0.93, -0.08], 0, 3, plain(MARBLE[2]), plain(MARBLE[1]));
  sc.box([x1, -0.68, 0.92, -0.18], 17, 1.5, plain(GREEN), plain(shade(GREEN, 1.3)));
  crate(sc, 0.84, -0.7, 0.13, 3);

  // the tower over the street door, and the dome on it
  const tower: Rect = [-0.87, 0.1, -0.13, 0.84];
  const side = (tower[2] - tower[0]) * 32;
  const t = 46;
  const lights = (lamp: boolean) => [
    arch(side / 2 - 7.5, 26, 6, 13, lamp, TRIM),
    arch(side / 2 + 1.5, 26, 6, 13, !lamp, TRIM),
    band(21, 1.6, 99, TRIM),
    band(t - 3, 3, 99, TRIM),
    band(t - 4, 1, 99, shade(TRIM, 0.72)),
  ];
  const face = (seed: number, lamp: boolean) =>
    wall(brick(seed), [arch(side / 2 - 3.5, 5, 7, 13, !lamp, TRIM), ...lights(lamp)]);
  const front = wall(brick(221), [door(-0.5 - tower[0], GREEN, TRIM), ...lights(true)]);
  sc.box(
    tower,
    0,
    t,
    { S: front, E: face(222, false), N: face(223, true), W: face(224, false) },
    deck(0.74, 0.74, 225),
  );
  const [cx, cy] = [-0.5, 0.47];
  const r = 0.32;
  sc.drum(cx, cy, r + 0.02, t, 4, (_t, v) => (v > 2.6 ? shade(TRIM, 0.86) : MARBLE[0]), TRIM);
  const copper = flat(VERDIGRIS, 226);
  // a slit from the south foot of the dome to just past its top, between two pale shutters
  sc.dome(cx, cy, r, t + 4, (x, y, z) => {
    if (y > -0.12 && Math.abs(x) < 0.17) return DARK;
    if (y > -0.2 && Math.abs(x) < 0.26) return TRIM;
    const turn = ((Math.atan2(y, x) / Math.PI) * 6 + 12.5) % 1;
    const seam = Math.min(turn, 1 - turn) * Math.hypot(x, y) < 0.05;
    return seam || z < 0.09 ? VERDIGRIS[2] : copper(x * 14 + 40, z * 14 + y * 7 + 40);
  });
  // the telescope, 37 degrees up out of the slit; it is drawn after the dome in every view
  const at = (k: number): V3 => [cx, cy + k * 0.8, t + 4 + k * 0.6 * 39.2];
  sc.rod(at(0.24), at(0.56), 3, BRASS);
  sc.seat(t + 4 + r * 39.2);
  sc.rod(at(0.54), at(0.68), 4.2, shade(BRASS, 1.08));
  sc.seat(t + 5 + r * 39.2);

  // the hall: tall arches in brick, and a roof of glass with the lamps lit under it
  const hall: Rect = [-0.11, 0.1, 0.9, 0.72];
  const hw = (hall[2] - hall[0]) * 32;
  const hd = (hall[3] - hall[1]) * 32;
  const low = 17;
  const sill = band(low - 1.8, 1.8, 99, TRIM);
  const bays = (w: number, n: number, lamp: number, seed: number) =>
    wall(brick(seed), [
      ...Array.from({ length: n }, (_, i) =>
        arch(((i + 0.5) * w) / n - 3.4, 3.4, 6.8, 11.6, i % 2 === lamp, TRIM),
      ),
      sill,
    ]);
  sc.box(
    hall,
    0,
    low,
    {
      S: bays(hw, 3, 0, 231),
      N: bays(hw, 3, 0, 232),
      E: bays(hd, 2, 0, 233),
      W: bays(hd, 2, 1, 234),
    },
    plain(GREEN),
  );
  const rib = shade(GREEN, 1.25);
  const glass: Tex = (u, v) =>
    u % 5.4 < 0.8 || v < 1 || (v > 6.4 && v < 7.1)
      ? rib
      : (Math.floor(u / 5.4) * 3 + Math.floor(v / 6.7)) % 5 === 1
        ? PAL.amber
        : CLEAR[(Math.floor(u / 5.4) + Math.floor(v / 6.7)) % 3 ? 0 : 1];
  sc.gable(
    hall,
    low,
    11,
    glass,
    (u, v) => (u % 5 < 0.7 || v < 1 ? GREEN : CLEAR[v > 5 ? 1 : 0]),
    'x',
  );

  // the lawn: a hedge, and the armillary sphere on its pedestal
  hedge(sc, [0.02, 0.87, 0.3, 0.93], 3.4, 241);
  hedge(sc, [0.64, 0.87, 0.9, 0.93], 3.4, 242);
  sc.drum(0.47, 0.86, 0.07, 0, 4, () => MARBLE[0], MARBLE[1]);
  sc.armillary(0.47, 0.86, 4, 4.5, BRASS);
  return sc;
}

/** The four rotations of the Laboratory. */
export function laboratory(): Picture[] {
  const sc = scene();
  return [0, 1, 2, 3].map((rot) => sc.render(rot));
}
