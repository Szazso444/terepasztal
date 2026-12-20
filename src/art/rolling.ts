/**
 * Rolling stock sprites. Bodies use 48 facings, drawing one member of each horizontal mirror pair. Bodies come in three sizes: 1, 2 and
 * 3 tiles long. Articulated engines retain their rigid segments; separate four- or six-wheel
 * bogies follow the rail below a raised chassis.
 */
import { AtlasBuilder, type AtlasImage } from '../engine/atlas';
import { PAL, shade, type RGB } from './palette';
import { PixelBuf } from './pixels';
import { drawPrism, drawCylinder } from './iso3d';
import {
  DRAWN_FACINGS,
  DRAWN_WIDTH,
  facingAngle,
  vehicleSpec,
  type BogieKind,
  type SegmentSpec,
} from '../sim/body';
import { content, type LocoDef, type WagonDef } from '../data/content';

const PAINTS: Record<string, RGB[]> = {
  iron: PAL.iron,
  rust: PAL.rust,
  black: [
    [50, 60, 62],
    [66, 78, 82],
    [36, 44, 48],
    [88, 100, 104],
  ],
  green: [
    [44, 88, 64],
    [58, 108, 78],
    [32, 66, 50],
    [80, 132, 98],
  ],
  wood: PAL.timber,
  blue: [
    [40, 58, 94],
    [54, 76, 116],
    [28, 42, 70],
    [74, 100, 140],
  ],
  red: [
    [124, 40, 42],
    [146, 52, 52],
    [94, 28, 32],
    [170, 72, 66],
  ],
  yellow: [
    [198, 152, 58],
    [218, 172, 74],
    [162, 122, 44],
    [234, 192, 104],
  ],
  brown: [
    [112, 74, 50],
    [132, 92, 62],
    [86, 56, 38],
    [154, 112, 78],
  ],
  silver: [
    [168, 174, 182],
    [190, 196, 204],
    [140, 146, 154],
    [212, 218, 226],
  ],
  orange: [
    [206, 108, 40],
    [228, 130, 54],
    [166, 84, 30],
    [242, 154, 82],
  ],
  white: [
    [220, 214, 200],
    [236, 230, 216],
    [192, 186, 172],
    [246, 242, 232],
  ],
};
const WHEELS: RGB[] = [
  [30, 30, 32],
  [44, 44, 48],
  [22, 22, 24],
];
const COAL: RGB[] = [
  [40, 40, 42],
  [52, 52, 56],
  [30, 30, 32],
];

/** Sprite canvas for a segment `L` tiles long: room for the worst facing plus height. */
function canvasFor(L: number) {
  const W = Math.ceil(L * 46) + 40;
  const H = Math.ceil(L * 23) + 58;
  return { W, H, OX: Math.floor(W / 2), OY: H - 14 };
}

/** Narrow-gauge stock: bodies three quarters as wide, wheels on rails half as far apart. */
const NARROW_BODY = 0.75;
const NARROW_GAUGE = 0.5;

/** One sprite in the making: a pixel buffer with a heading and drawing helpers in body space. */
class Frame {
  readonly b: PixelBuf;
  readonly ox: number;
  readonly oy: number;
  /** drawn width per body unit across */
  readonly wScale: number;
  constructor(
    readonly L: number,
    readonly a: number,
    readonly seed: number,
    readonly narrow = false,
  ) {
    const c = canvasFor(L);
    this.b = new PixelBuf(c.W, c.H);
    this.ox = c.OX;
    this.oy = c.OY;
    this.wScale = DRAWN_WIDTH * (narrow ? NARROW_BODY : 1);
  }
  /** a wheel's offset across the body, kept on this frame's rails */
  gw(w: number) {
    return this.narrow ? (w * NARROW_GAUGE) / NARROW_BODY : w;
  }
  /** tile-space offset of a body point: l along the heading (front = +), w across */
  along(l: number, w: number) {
    w *= this.wScale;
    return {
      x: Math.cos(this.a) * l - Math.sin(this.a) * w,
      y: Math.sin(this.a) * l + Math.cos(this.a) * w,
    };
  }
  px(l: number, w: number, z = 0) {
    const p = this.along(l, w);
    return {
      x: Math.round(this.ox + (p.x - p.y) * 32),
      y: Math.round(this.oy + (p.x + p.y) * 16) - z,
    };
  }
  /** is the body point on the side facing the viewer? */
  visible(l: number, w: number) {
    const p = this.along(l, w);
    const c = this.along(l, 0);
    return p.x + p.y > c.x + c.y;
  }
  prism(o: {
    l: number;
    w?: number;
    len: number;
    wid: number;
    h: number;
    z0?: number;
    top: RGB[];
    side: RGB[];
    ridge?: number;
    roof?: RGB[];
    seed?: number;
  }) {
    const c = this.along(o.l, o.w ?? 0);
    drawPrism(this.b, {
      ox: this.ox,
      oy: this.oy,
      cx: c.x,
      cy: c.y,
      angle: this.a,
      len: o.len,
      wid: o.wid * this.wScale,
      h: o.h,
      z0: o.z0 ?? 0,
      top: o.top,
      side: o.side,
      seed: this.seed + (o.seed ?? 0),
      ridge: o.ridge,
      roof: o.roof,
    });
  }
  cyl(l: number, w: number, r: number, z0: number, h: number, side: RGB[], top: RGB, seed = 0) {
    const c = this.along(l, w);
    drawCylinder(this.b, this.ox, this.oy, c.x, c.y, r, z0, h, side, top, this.seed + seed);
  }
  dot(l: number, w: number, z: number, c: RGB, size = 2) {
    const p = this.px(l, w, z);
    this.b.rect(p.x - Math.floor(size / 2), p.y - Math.floor(size / 2), size, size, c);
  }
  /** a horizontal cylinder along the body approximated by three stacked prisms */
  boiler(l0: number, l1: number, r: number, z0: number, paint: RGB[], seed = 0) {
    const len = l1 - l0;
    const mid = (l0 + l1) / 2;
    const w = r * 2;
    this.prism({ l: mid, len, wid: w * 0.75, h: 1, z0: z0, top: paint, side: paint, seed });
    this.prism({
      l: mid,
      len,
      wid: w,
      h: r * 40,
      z0: z0 + 1,
      top: paint,
      side: paint,
      seed: seed + 1,
    });
    this.prism({
      l: mid,
      len,
      wid: w * 0.6,
      h: 3,
      z0: z0 + 1 + r * 40,
      top: paint.map((c) => shade(c, 1.15)),
      side: paint,
      seed: seed + 2,
    });
  }
  /** a cab: box with a pitched roof and amber windows on the visible walls */
  cab(
    l0: number,
    l1: number,
    wid: number,
    h: number,
    z0: number,
    paint: RGB[],
    roof: RGB[],
    windows = true,
  ) {
    const mid = (l0 + l1) / 2;
    this.prism({
      l: mid,
      len: l1 - l0,
      wid,
      h,
      z0,
      top: PAL.iron,
      side: paint,
      ridge: 3,
      roof,
      seed: 7,
    });
    if (windows) this.windows([mid], wid / 2, z0 + h - 2, 4);
  }
  /** amber windows on whichever side wall faces the viewer */
  windows(ls: number[], w: number, z: number, hgt = 3) {
    for (const l of ls) {
      for (const side of [-w, w]) {
        if (!this.visible(l, side)) continue;
        const q = this.px(l, side, z);
        this.b.rect(q.x - 1, q.y - hgt, 2, hgt, PAL.amberDark);
        this.b.set(q.x - 1, q.y - hgt, PAL.amber);
      }
    }
  }
  chimney(l: number, z0: number, h: number, r = 0.045) {
    this.cyl(l, 0, r, z0, h, [PAL.iron[2], PAL.iron[0], PAL.iron[1]], PAL.iron[0], 15);
  }
  dome(l: number, z0: number, h = 4, r = 0.05) {
    this.cyl(l, 0, r, z0, h, [PAL.brass, shade(PAL.brass, 0.8)], shade(PAL.brass, 1.1), 16);
  }
  lamp(l: number, z: number) {
    const p = this.px(l, 0, z);
    this.b.rect(p.x - 1, p.y - 1, 2, 2, PAL.amber);
  }
  pantograph(l: number, zRoof: number, wide = false) {
    const base = this.px(l, 0, zRoof);
    const top = this.px(l, 0, zRoof + 9);
    this.b.line(base.x - 2, base.y, top.x + 1, top.y, PAL.iron[3]);
    this.b.line(base.x + 2, base.y, top.x - 1, top.y, PAL.iron[3]);
    const s = wide ? 0.11 : 0.08;
    const a = this.px(l, -s, zRoof + 9);
    const c = this.px(l, s, zRoof + 9);
    this.b.line(a.x, a.y, c.x, c.y, PAL.iron[3]);
  }
  /** underframe bar for bodies whose wheels are separate bogie sprites */
  underframe(len: number, z0 = 3) {
    this.prism({ l: 0, len, wid: 0.18, h: 2, z0: z0 + 2, top: PAL.iron, side: WHEELS, seed: 3 });
    // Leave daylight below the sill: all axle boxes belong to the moving bogie sprites.
    for (const end of [-len / 2, len / 2]) this.dot(end, 0, z0 + 3, PAL.iron[1], 2);
  }

  /** Two fixed axles (four wheels) for stock without separate bogies. */
  chassis(len: number, _big = false) {
    wheelFrame(this, [-len * 0.32, len * 0.32], len);
  }
  finish(threshold = 190) {
    this.b.outline(PAL.outline, threshold);
    return this.b;
  }
}

// ------------------------------------------------------------------ locomotive parts

type PartDrawer = (f: Frame, L: number, paint: RGB[]) => void;

const steamEarly: PartDrawer = (f, L, paint) => {
  f.chassis(L * 0.9, true);
  f.prism({ l: 0, len: L * 0.92, wid: 0.28, h: 2, z0: 5, top: PAL.iron, side: PAL.iron, seed: 1 });
  f.boiler(-0.05, L * 0.4, 0.09, 7, paint, 2);
  f.chimney(L * 0.33, 14, 13, 0.04);
  f.dome(0.1, 15, 3, 0.04);
  // open footplate with a low rail, coal bunker at the rear
  f.prism({
    l: -L * 0.3,
    len: L * 0.28,
    wid: 0.26,
    h: 4,
    z0: 7,
    top: PAL.timber,
    side: PAL.timber,
    seed: 4,
  });
  f.prism({
    l: -L * 0.42,
    len: L * 0.08,
    wid: 0.22,
    h: 7,
    z0: 7,
    top: COAL,
    side: PAL.iron,
    seed: 5,
  });
  f.lamp(L * 0.44, 12);
};

const steamTank: PartDrawer = (f, L, paint) => {
  f.chassis(L * 0.9);
  f.prism({ l: 0, len: L * 0.94, wid: 0.3, h: 2, z0: 5, top: PAL.iron, side: PAL.iron, seed: 1 });
  f.boiler(-0.12, L * 0.42, 0.1, 7, paint, 2);
  // side tanks flanking the boiler
  for (const w of [-0.12, 0.12])
    f.prism({
      l: 0.08,
      w,
      len: L * 0.42,
      wid: 0.07,
      h: 9,
      z0: 7,
      top: paint,
      side: paint,
      seed: 6,
    });
  f.prism({
    l: L * 0.4,
    len: 0.06,
    wid: 0.21,
    h: 11,
    z0: 7,
    top: PAL.iron,
    side: [PAL.iron[2], PAL.iron[0]],
    seed: 8,
  });
  f.chimney(L * 0.36, 17, 8);
  f.dome(L * 0.1, 18);
  f.cab(-L * 0.36, -L * 0.1, 0.28, 16, 7, paint, [PAL.iron[0], PAL.iron[2]]);
  f.prism({ l: -L * 0.42, len: L * 0.1, wid: 0.26, h: 9, z0: 7, top: COAL, side: paint, seed: 9 });
  f.lamp(L * 0.46, 13);
};

/** tender-plan engine: long boiler, cab at the rear end (the tender follows as its own segment) */
const steamEngine: PartDrawer = (f, L, paint) => {
  f.underframe(L * 0.96, 3);
  f.prism({ l: 0, len: L * 0.96, wid: 0.3, h: 2, z0: 5, top: PAL.iron, side: PAL.iron, seed: 1 });
  f.boiler(-L * 0.18, L * 0.44, 0.11, 7, paint, 2);
  f.prism({
    l: L * 0.43,
    len: 0.06,
    wid: 0.23,
    h: 12,
    z0: 7,
    top: PAL.iron,
    side: [PAL.iron[2], PAL.iron[0]],
    seed: 8,
  });
  f.chimney(L * 0.39, 18, 8);
  f.dome(L * 0.15, 19);
  f.dome(-L * 0.02, 19, 3, 0.04);
  f.cab(-L * 0.46, -L * 0.2, 0.3, 17, 7, paint, [PAL.iron[0], PAL.iron[2]]);
  // cylinders beside the smokebox
  for (const w of [-0.14, 0.14])
    f.prism({
      l: L * 0.3,
      w,
      len: 0.14,
      wid: 0.06,
      h: 5,
      z0: 4,
      top: PAL.iron,
      side: PAL.iron,
      seed: 11,
    });
  f.lamp(L * 0.47, 14);
};
const steamStreamEngine: PartDrawer = (f, L, paint) => {
  f.underframe(L * 0.96, 3);
  // skirted casing: low wide base, sloped nose built from stepped prisms
  f.prism({
    l: -L * 0.05,
    len: L * 0.86,
    wid: 0.32,
    h: 8,
    z0: 4,
    top: paint,
    side: paint,
    seed: 1,
  });
  f.prism({
    l: -L * 0.1,
    len: L * 0.72,
    wid: 0.24,
    h: 8,
    z0: 12,
    top: paint.map((c) => shade(c, 1.1)),
    side: paint,
    seed: 2,
  });
  f.prism({
    l: -L * 0.14,
    len: L * 0.56,
    wid: 0.16,
    h: 4,
    z0: 20,
    top: paint.map((c) => shade(c, 1.2)),
    side: paint,
    seed: 3,
  });
  f.prism({ l: L * 0.4, len: L * 0.1, wid: 0.28, h: 6, z0: 4, top: paint, side: paint, seed: 4 });
  f.prism({ l: L * 0.36, len: L * 0.1, wid: 0.2, h: 5, z0: 10, top: paint, side: paint, seed: 5 });
  // speed stripe
  for (let i = -8; i <= 8; i++) {
    const l = i * (L * 0.05);
    for (const w of [-0.16, 0.16])
      if (f.visible(l, w)) f.b.set(f.px(l, w, 11).x, f.px(l, w, 11).y, PAL.white);
  }
  f.cab(-L * 0.44, -L * 0.24, 0.3, 17, 7, paint, [PAL.iron[0], PAL.iron[2]]);
  f.chimney(L * 0.3, 24, 3, 0.04);
  f.lamp(L * 0.47, 12);
};
const tender: PartDrawer = (f, L, paint) => {
  f.underframe(L * 0.94, 3);
  f.prism({ l: 0, len: L * 0.94, wid: 0.3, h: 11, z0: 5, top: paint, side: paint, seed: 1 });
  f.prism({ l: L * 0.1, len: L * 0.6, wid: 0.22, h: 4, z0: 16, top: COAL, side: COAL, seed: 2 });
  f.prism({
    l: -L * 0.3,
    len: L * 0.3,
    wid: 0.3,
    h: 3,
    z0: 16,
    top: paint.map((c) => shade(c, 1.1)),
    side: paint,
    seed: 3,
  });
};
/** Garratt engine unit: a water tank or bunker on a powered frame */
const garrattEngine: PartDrawer = (f, L, paint) => {
  f.underframe(L * 0.96, 3);
  f.prism({ l: 0, len: L * 0.94, wid: 0.28, h: 3, z0: 5, top: PAL.iron, side: PAL.iron, seed: 1 });
  f.prism({
    l: L * 0.06,
    len: L * 0.7,
    wid: 0.28,
    h: 12,
    z0: 8,
    top: paint.map((c) => shade(c, 1.08)),
    side: paint,
    seed: 2,
  });
  for (const w of [-0.15, 0.15])
    f.prism({
      l: L * 0.34,
      w,
      len: 0.14,
      wid: 0.06,
      h: 5,
      z0: 4,
      top: PAL.iron,
      side: PAL.iron,
      seed: 3,
    });
  f.lamp(L * 0.47, 10);
};
/** Garratt cradle: boiler and cab slung high between the engine units */
const garrattCradle: PartDrawer = (f, L, paint) => {
  f.prism({ l: 0, len: L * 0.98, wid: 0.3, h: 3, z0: 9, top: PAL.iron, side: PAL.iron, seed: 1 });
  f.boiler(-L * 0.15, L * 0.46, 0.11, 12, paint, 2);
  f.prism({
    l: L * 0.46,
    len: 0.05,
    wid: 0.23,
    h: 12,
    z0: 12,
    top: PAL.iron,
    side: [PAL.iron[2], PAL.iron[0]],
    seed: 8,
  });
  f.chimney(L * 0.42, 23, 6);
  f.dome(L * 0.12, 24);
  f.cab(-L * 0.46, -L * 0.18, 0.3, 17, 12, paint, [PAL.iron[0], PAL.iron[2]]);
};
/** Meyer frame: one long boiler and cab on two swivelling engine units */
const meyerFrame: PartDrawer = (f, L, paint) => {
  f.prism({ l: 0, len: L * 0.98, wid: 0.3, h: 3, z0: 6, top: PAL.iron, side: PAL.iron, seed: 1 });
  f.boiler(-L * 0.14, L * 0.44, 0.12, 9, paint, 2);
  f.prism({
    l: L * 0.45,
    len: 0.06,
    wid: 0.25,
    h: 13,
    z0: 9,
    top: PAL.iron,
    side: [PAL.iron[2], PAL.iron[0]],
    seed: 8,
  });
  f.chimney(L * 0.41, 21, 8);
  f.dome(L * 0.2, 22);
  f.dome(L * 0.02, 22, 3, 0.04);
  f.cab(-L * 0.3, -L * 0.16, 0.32, 18, 9, paint, [PAL.iron[0], PAL.iron[2]]);
  // bunker behind the cab
  f.prism({ l: -L * 0.4, len: L * 0.18, wid: 0.3, h: 12, z0: 9, top: COAL, side: paint, seed: 9 });
  f.lamp(L * 0.48, 16);
};
const dieselSwitcher: PartDrawer = (f, L, paint) => {
  f.chassis(L * 0.9);
  f.prism({ l: 0, len: L * 0.94, wid: 0.3, h: 3, z0: 5, top: PAL.iron, side: PAL.iron, seed: 1 });
  f.prism({
    l: L * 0.1,
    len: L * 0.56,
    wid: 0.22,
    h: 9,
    z0: 8,
    top: paint.map((c) => shade(c, 1.1)),
    side: paint,
    seed: 2,
  });
  f.cab(-L * 0.4, -L * 0.18, 0.3, 15, 8, paint, [PAL.iron[0], PAL.iron[2]]);
  f.cyl(L * 0.2, 0, 0.035, 17, 3, PAL.iron, PAL.iron[0], 4);
  f.lamp(L * 0.45, 13);
};
const dieselCab: PartDrawer = (f, L, paint) => {
  f.underframe(L * 0.96, 3);
  f.prism({
    l: -L * 0.06,
    len: L * 0.84,
    wid: 0.3,
    h: 14,
    z0: 5,
    top: PAL.iron,
    side: paint,
    seed: 1,
  });
  // rounded nose: stepped prisms
  f.prism({ l: L * 0.4, len: L * 0.12, wid: 0.28, h: 9, z0: 5, top: paint, side: paint, seed: 2 });
  f.prism({
    l: L * 0.36,
    len: L * 0.12,
    wid: 0.24,
    h: 5,
    z0: 14,
    top: paint,
    side: paint,
    seed: 3,
  });
  f.prism({
    l: -L * 0.02,
    len: L * 0.7,
    wid: 0.22,
    h: 3,
    z0: 19,
    top: paint.map((c) => shade(c, 1.15)),
    side: paint,
    seed: 4,
  });
  // cab windows near the nose and a side stripe
  f.windows([L * 0.28], 0.15, 18, 4);
  for (let i = -7; i <= 6; i++) {
    const l = i * (L * 0.055);
    for (const w of [-0.155, 0.155])
      if (f.visible(l, w)) f.b.set(f.px(l, w, 12).x, f.px(l, w, 12).y, PAL.white);
  }
  // roof fans
  for (const l of [-L * 0.25, -L * 0.1, L * 0.05])
    f.cyl(l, 0, 0.035, 22, 1, PAL.iron, PAL.iron[3], 5);
  f.lamp(L * 0.47, 12);
};
const dieselHood: PartDrawer = (f, L, paint) => {
  f.underframe(L * 0.96, 3);
  f.prism({ l: 0, len: L * 0.96, wid: 0.32, h: 3, z0: 5, top: PAL.iron, side: PAL.iron, seed: 1 });
  // long hood, cab, short hood
  f.prism({
    l: L * 0.06,
    len: L * 0.62,
    wid: 0.22,
    h: 12,
    z0: 8,
    top: paint.map((c) => shade(c, 1.1)),
    side: paint,
    seed: 2,
  });
  f.cab(-L * 0.36, -L * 0.24, 0.3, 15, 8, paint, [PAL.iron[0], PAL.iron[2]]);
  f.prism({
    l: -L * 0.43,
    len: L * 0.12,
    wid: 0.22,
    h: 9,
    z0: 8,
    top: paint,
    side: paint,
    seed: 3,
  });
  for (const l of [L * 0.2, L * 0.02, -L * 0.14])
    f.cyl(l, 0, 0.035, 20, 1, PAL.iron, PAL.iron[3], 5);
  // Vent banks and a continuous cream waist stripe on the long hood.
  for (const w of [-0.112, 0.112]) {
    if (!f.visible(0, w)) continue;
    for (let l = -L * 0.18; l <= L * 0.31; l += 0.09) {
      const p = f.px(l, w, 18);
      f.b.rect(p.x, p.y, 1, 5, PAL.iron[2]);
      f.dot(l, w, 10, PAL.white, 1);
    }
  }
  // exhaust stack
  f.cyl(L * 0.3, 0, 0.03, 20, 3, PAL.iron, PAL.iron[0], 6);
  for (const w of [-0.16, 0.16])
    if (f.visible(0, w)) f.b.set(f.px(L * 0.36, w, 10).x, f.px(L * 0.36, w, 10).y, PAL.amber);
  f.lamp(L * 0.47, 11);
  f.lamp(-L * 0.48, 11);
};
const electricBox: PartDrawer = (f, L, paint) => {
  if (L <= 1.01) f.chassis(L * 0.9);
  else f.underframe(L * 0.96, 3);
  f.prism({ l: 0, len: L * 0.92, wid: 0.3, h: 14, z0: 5, top: PAL.iron, side: paint, seed: 1 });
  f.prism({
    l: 0,
    len: L * 0.8,
    wid: 0.22,
    h: 3,
    z0: 19,
    top: paint.map((c) => shade(c, 1.15)),
    side: paint,
    seed: 2,
  });
  f.windows([L * 0.36, -L * 0.36], 0.15, 18, 4);
  for (let i = -6; i <= 6; i++) {
    const l = i * (L * 0.06);
    for (const w of [-0.155, 0.155])
      if (f.visible(l, w)) f.b.set(f.px(l, w, 11).x, f.px(l, w, 11).y, PAL.amber);
  }
  if (L > 1.01) {
    f.pantograph(L * 0.22, 22);
    f.pantograph(-L * 0.22, 22);
  } else f.pantograph(0, 22);
  f.lamp(L * 0.46, 12);
  f.lamp(-L * 0.46, 12);
};
const crocNose: PartDrawer = (f, L, paint) => {
  f.underframe(L * 0.96, 3);
  f.prism({ l: 0, len: L * 0.96, wid: 0.28, h: 3, z0: 5, top: PAL.iron, side: PAL.iron, seed: 1 });
  f.prism({
    l: L * 0.02,
    len: L * 0.86,
    wid: 0.22,
    h: 9,
    z0: 8,
    top: paint.map((c) => shade(c, 1.1)),
    side: paint,
    seed: 2,
  });
  for (const w of [-0.14, 0.14])
    f.prism({
      l: L * 0.1,
      w,
      len: L * 0.5,
      wid: 0.05,
      h: 3,
      z0: 6,
      top: PAL.iron,
      side: PAL.iron,
      seed: 3,
    });
  f.lamp(L * 0.47, 12);
};
const crocCentre: PartDrawer = (f, L, paint) => {
  f.prism({ l: 0, len: L * 0.98, wid: 0.3, h: 3, z0: 5, top: PAL.iron, side: PAL.iron, seed: 1 });
  f.prism({ l: 0, len: L * 0.9, wid: 0.3, h: 15, z0: 8, top: PAL.iron, side: paint, seed: 2 });
  f.prism({
    l: 0,
    len: L * 0.8,
    wid: 0.22,
    h: 3,
    z0: 23,
    top: paint.map((c) => shade(c, 1.15)),
    side: paint,
    seed: 3,
  });
  f.windows([L * 0.3, 0, -L * 0.3], 0.15, 21, 4);
  f.pantograph(L * 0.22, 26);
  f.pantograph(-L * 0.22, 26);
};
const electricHs: PartDrawer = (f, L, paint) => {
  f.underframe(L * 0.96, 3);
  // low skirted body with a long sloped nose
  f.prism({
    l: -L * 0.08,
    len: L * 0.8,
    wid: 0.3,
    h: 12,
    z0: 4,
    top: PAL.iron,
    side: paint,
    seed: 1,
  });
  f.prism({ l: L * 0.36, len: L * 0.12, wid: 0.28, h: 6, z0: 4, top: paint, side: paint, seed: 2 });
  f.prism({ l: L * 0.44, len: L * 0.08, wid: 0.24, h: 3, z0: 4, top: paint, side: paint, seed: 3 });
  f.prism({ l: L * 0.3, len: L * 0.12, wid: 0.24, h: 5, z0: 10, top: paint, side: paint, seed: 4 });
  f.prism({
    l: -L * 0.1,
    len: L * 0.7,
    wid: 0.22,
    h: 3,
    z0: 16,
    top: paint.map((c) => shade(c, 1.15)),
    side: paint,
    seed: 5,
  });
  f.windows([L * 0.24], 0.14, 15, 3);
  for (let i = -7; i <= 5; i++) {
    const l = i * (L * 0.055);
    for (const w of [-0.155, 0.155])
      if (f.visible(l, w)) f.b.set(f.px(l, w, 9).x, f.px(l, w, 9).y, PAL.white);
  }
  f.pantograph(-L * 0.2, 19, true);
  f.lamp(L * 0.48, 8);
};

/** Which drawer draws which body and part. `body` names are the roster's; parts come from the plan. */
function locoDrawer(body: string, part: string): PartDrawer {
  if (part === 'tender') return tender;
  if (part === 'cradle') return body === 'electric_crocodile' ? crocCentre : garrattCradle;
  if (part === 'engine' && body === 'electric_crocodile') return crocNose;
  if (part === 'engine' && body === 'steam_streamlined') return steamStreamEngine;
  if (part === 'engine' && body.startsWith('steam'))
    return body === 'steam_garratt' ? garrattEngine : steamEngine;
  if (part === 'frame') return meyerFrame;
  switch (body) {
    case 'steam_early':
      return steamEarly;
    case 'steam_std':
      return steamTank;
    case 'steam_streamlined':
      return steamStreamEngine;
    case 'diesel_switcher':
      return dieselSwitcher;
    case 'diesel_cab':
      return dieselCab;
    case 'diesel_hood':
      return dieselHood;
    case 'electric_box':
      return electricBox;
    case 'electric_hs':
      return electricHs;
    case 'electric_crocodile':
      return crocCentre;
    default:
      return steamTank;
  }
}

// ------------------------------------------------------------------ wagons

function wagonBody(body: string, L: number, paint: RGB[], f: Frame, service?: string) {
  if (L <= 1.01) f.chassis(L * 0.9);
  else f.underframe(L * 0.96, 3);
  const len = L * 0.9;
  switch (body) {
    case 'box':
      f.prism({
        l: 0,
        len,
        wid: 0.28,
        h: 13,
        z0: 5,
        top: PAL.iron,
        side: paint,
        ridge: 3,
        roof: [PAL.iron[0], PAL.iron[2], PAL.iron[1]],
        seed: 41,
      });
      // door
      for (const w of [-0.145, 0.145])
        if (f.visible(0, w)) {
          const p = f.px(0, w, 12);
          f.b.rect(p.x - 2, p.y - 6, 4, 7, shade(paint[2], 0.85));
        }
      break;
    case 'van':
      f.prism({
        l: L * 0.08,
        len: len * 0.7,
        wid: 0.28,
        h: 13,
        z0: 5,
        top: PAL.iron,
        side: paint,
        ridge: 3,
        roof: [PAL.iron[0], PAL.iron[2], PAL.iron[1]],
        seed: 41,
      });
      f.prism({
        l: -L * 0.36,
        len: len * 0.22,
        wid: 0.28,
        h: 3,
        z0: 5,
        top: PAL.timber,
        side: PAL.timber,
        seed: 42,
      });
      f.windows([L * 0.08], 0.14, 15, 3);
      f.lamp(-L * 0.46, 9);
      break;
    case 'hopper':
      f.prism({
        l: 0,
        len,
        wid: 0.28,
        h: 10,
        z0: 5,
        top: [PAL.iron[2], PAL.iron[0]],
        side: paint,
        seed: 42,
      });
      f.prism({
        l: 0,
        len,
        wid: 0.28,
        h: 1,
        z0: 15,
        top: paint.map((c) => shade(c, 1.2)),
        side: paint,
        seed: 43,
      });
      if (service === 'coal')
        f.prism({ l: 0, len: len * 0.8, wid: 0.2, h: 3, z0: 15, top: COAL, side: COAL, seed: 44 });
      break;
    case 'cart':
      // service cart: low body with the load it carries for the engine
      f.prism({
        l: 0,
        len,
        wid: 0.26,
        h: 8,
        z0: 5,
        top: [PAL.iron[2], PAL.iron[0]],
        side: paint,
        seed: 42,
      });
      if (service === 'coal')
        f.prism({ l: 0, len: len * 0.8, wid: 0.2, h: 4, z0: 13, top: COAL, side: COAL, seed: 44 });
      else if (service === 'fuel') {
        f.prism({
          l: 0,
          len: len * 0.8,
          wid: 0.18,
          h: 7,
          z0: 12,
          top: paint,
          side: paint,
          seed: 45,
        });
        for (const w of [-0.1, 0.1])
          if (f.visible(0, w)) {
            const p = f.px(0, w, 15);
            f.b.rect(p.x - 3, p.y - 1, 6, 2, PAL.amber);
          }
      } else {
        for (const l of [-len * 0.28, 0, len * 0.28])
          f.prism({
            l,
            len: len * 0.2,
            wid: 0.2,
            h: 6,
            z0: 13,
            top: [PAL.cyan, PAL.cyanDark],
            side: [PAL.cyanDark, PAL.cyan],
            seed: 46,
          });
      }
      break;
    case 'flat':
      f.prism({
        l: 0,
        len: L * 0.94,
        wid: 0.28,
        h: 3,
        z0: 5,
        top: paint.map((c) => shade(c, 1.1)),
        side: paint,
        seed: 44,
      });
      for (const l of [-len * 0.4, 0, len * 0.4])
        for (const w of [-0.13, 0.13]) {
          const p = f.px(l, w, 8);
          f.b.rect(p.x, p.y - 4, 1, 5, PAL.iron[2]);
        }
      break;
    case 'tank':
      f.prism({ l: 0, len: L * 0.8, wid: 0.2, h: 9, z0: 6, top: paint, side: paint, seed: 45 });
      f.prism({
        l: 0,
        len: L * 0.8,
        wid: 0.13,
        h: 3,
        z0: 15,
        top: paint.map((c) => shade(c, 1.2)),
        side: paint,
        seed: 46,
      });
      f.cyl(0, 0, 0.04, 18, 3, [PAL.iron[1], PAL.iron[2]], PAL.iron[3], 47);
      break;
    case 'coach':
      f.prism({ l: 0, len, wid: 0.28, h: 13, z0: 5, top: PAL.iron, side: paint, seed: 48 });
      f.prism({
        l: 0,
        len: len * 0.94,
        wid: 0.22,
        h: 3,
        z0: 18,
        top: paint.map((c) => shade(c, 1.15)),
        side: paint,
        seed: 49,
      });
      {
        const ws: number[] = [];
        const n = Math.round(len / 0.16);
        for (let i = 0; i < n; i++) ws.push(-len / 2 + (len / n) * (i + 0.5));
        f.windows(ws, 0.145, 16, 4);
      }
      break;
  }
}

// ------------------------------------------------------------------ overlays and bogies

/** The hopper body's footprint (`len` along the heading, `wid` across, body units) at wagon length `L`. */
export function hopperFootprint(L: number) {
  return { len: L * 0.9, wid: 0.28 };
}

/**
 * The heap's footprint. A narrow heap is sized from the tiny hopper body (the mine tub): a little
 * inside its walls, so the rim shows all round. A standard heap is the hopper's old numbers.
 */
export function heapFootprint(narrow: boolean, s = 1) {
  if (!narrow) return { len: 0.76 * s, wid: 0.2 };
  const body = hopperFootprint(vehicleSpec({ size: 'tiny' }).L);
  return { len: body.len * 0.55, wid: body.wid * 0.5 };
}

/** Cargo overlays; `s` shortens them for narrow wagons. */
function load(kind: string, f: Frame, s = 1) {
  const grey: RGB[] = [
    [200, 200, 200],
    [230, 230, 230],
    [170, 170, 170],
  ];
  switch (kind) {
    case 'heap': {
      const h = heapFootprint(f.narrow, s);
      // a narrow heap is the mine tub's: a low mound inside its walls, peaking just over the rim
      const z = f.narrow ? 3 : 15;
      f.prism({ l: 0, len: h.len, wid: h.wid, h: 3, z0: z, top: grey, side: grey, seed: 51 });
      f.prism({
        l: 0,
        len: h.len * 0.65,
        wid: h.wid * 0.6,
        h: f.narrow ? 2 : 3,
        z0: z + 3,
        top: grey,
        side: grey,
        seed: 52,
      });
      break;
    }
    case 'crates':
      for (const l of [-0.28, 0, 0.28])
        f.prism({
          l: l * s,
          len: 0.18 * s,
          wid: 0.18,
          h: 6,
          z0: 8,
          top: grey,
          side: grey,
          seed: 53,
        });
      break;
    case 'bales':
      for (const l of [-0.3, -0.1, 0.1, 0.3].map((v) => v * s)) {
        f.prism({
          l,
          len: 0.14 * s,
          wid: 0.2,
          h: 5,
          z0: 8,
          top: grey,
          side: grey.map((c) => shade(c, 0.85)),
          seed: 55,
        });
        const q = f.px(l, 0.1, 10);
        f.b.set(q.x, q.y, [120, 120, 120]);
      }
      break;
    case 'logs':
      for (const w of [-0.08, 0.02, 0.1])
        f.prism({
          l: 0,
          w,
          len: 0.8 * s,
          wid: 0.07,
          h: 4,
          z0: w === 0.02 ? 12 : 8,
          top: grey,
          side: grey,
          seed: 54,
        });
      break;
  }
  f.b.outline(PAL.outline, 120);
  return f.b;
}

function wheelFrame(f: Frame, xs: number[], len: number) {
  const wheels = (near: boolean) => {
    for (const l of xs)
      for (const w of [f.gw(-0.105), f.gw(0.105)]) {
        if (f.visible(l, w) !== near) continue;
        const p = f.px(l, w, 1);
        f.b.rect(p.x - 1, p.y - 3, 2, 4, WHEELS[2]);
        f.b.rect(p.x, p.y - 2, 1, 2, near ? PAL.iron[3] : PAL.iron[0]);
      }
  };
  wheels(false);
  for (const l of xs) {
    const a = f.px(l, f.gw(-0.105), 2),
      b = f.px(l, f.gw(0.105), 2);
    f.b.line(a.x, a.y, b.x, b.y, PAL.iron[0]);
  }
  f.prism({ l: 0, len, wid: 0.1, h: 1, z0: 3, top: PAL.iron, side: WHEELS, seed: 61 });
  wheels(true);
}

function bogie(kind: BogieKind, f: Frame) {
  const len = kind === 'bogie' ? 0.34 : kind === 'bogie3' ? 0.52 : kind === 'bogie4' ? 0.66 : 0.7;
  // Each axle carries two wheels. Drawing both sides around the narrow frame keeps the
  // four- and six-wheel groups legible when the truck swivels out from under its body.
  const xs =
    kind === 'bogie'
      ? [-0.12, 0.12]
      : kind === 'bogie3'
        ? [-0.18, 0, 0.18]
        : kind === 'bogie4'
          ? [-0.24, -0.08, 0.08, 0.24]
          : [-0.24, 0, 0.24];
  wheelFrame(f, xs, len);
  if (kind === 'engine_unit') {
    for (const w of [-0.14, 0.14])
      f.prism({
        l: 0.2,
        w,
        len: 0.14,
        wid: 0.05,
        h: 4,
        z0: 2,
        top: PAL.iron,
        side: PAL.iron,
        seed: 62,
      });
  }
  f.b.outline(PAL.outline, 190);
  return f.b;
}

// ------------------------------------------------------------------ atlas

function paintOf(name: string): RGB[] {
  return PAINTS[name] ?? PAINTS.iron;
}

/** Every body/size/paint combination the roster uses, plus an iron fallback per body and size. */
function locoVariants(): { body: string; size: string; paint: string; def: LocoDef }[] {
  const seen = new Map<string, { body: string; size: string; paint: string; def: LocoDef }>();
  for (const d of content.locomotives) {
    const size = `${d.size ?? 'small'}${d.gauge === 'narrow' ? '_n' : ''}`;
    for (const paint of [d.paint, 'iron']) {
      const key = `${d.body}|${size}|${paint}`;
      // the shared frames are drawn at the size's length and plan, not at one engine's own
      if (!seen.has(key))
        seen.set(key, {
          body: d.body,
          size,
          paint,
          def: { ...d, paint, gear: undefined, lengthTiles: undefined },
        });
    }
  }
  return [...seen.values()];
}
function wagonVariants(): { body: string; size: string; paint: string; def: WagonDef }[] {
  const seen = new Map<string, { body: string; size: string; paint: string; def: WagonDef }>();
  for (const d of content.wagons) {
    const size = `${d.size ?? 'small'}${d.gauge === 'narrow' ? '_n' : ''}`;
    for (const paint of [d.paint, 'iron']) {
      const key = `${d.body}|${size}|${paint}|${d.service ?? ''}`;
      // the shared frames are drawn at the size's length, not at one wagon's own
      if (!seen.has(key))
        seen.set(key, {
          body: d.body,
          size,
          paint,
          def: { ...d, paint, gear: undefined, lengthTiles: undefined },
        });
    }
  }
  // the renderer's last-resort frame
  if (!seen.has('flat|small|wood|'))
    seen.set('flat|small|wood|', {
      body: 'flat',
      size: 'small',
      paint: 'wood',
      def: { ...content.wagons[0], body: 'flat', paint: 'wood', size: 'small' },
    });
  return [...seen.values()];
}

/** Locomotive bodies: one atlas group of their own (with 48 facings they no longer fit beside the wagons). */
export function generateRollingAtlas(): AtlasImage {
  const ab = new AtlasBuilder();
  const facings = [...DRAWN_FACINGS].sort((a, b) => a - b);
  for (const v of locoVariants()) {
    const spec = vehicleSpec(v.def);
    const parts = new Map<string, SegmentSpec>();
    for (const s of spec.segments) if (!parts.has(s.part)) parts.set(s.part, s);
    for (const [part, seg] of parts)
      for (const fi of facings) {
        const f = new Frame(seg.L, facingAngle(fi), 100 + fi, v.def.gauge === 'narrow');
        locoDrawer(v.body, part)(f, seg.L, paintOf(v.paint));
        ab.add(
          `rolling/loco_${v.body}_${v.size}_${v.paint}_${part}_f${fi}`,
          f.finish().toImageData(),
          f.ox,
          f.oy,
        );
      }
  }
  // an engine with its own length and running gear but no rendered model: its body drawn at that
  // length under its own frame names (a rendered sprite of the same name replaces these)
  for (const d of content.locomotives) {
    if (!d.gear || d.spriteGear) continue;
    const parts = new Map<string, SegmentSpec>();
    for (const s of vehicleSpec(d).segments) if (!parts.has(s.part)) parts.set(s.part, s);
    for (const [part, seg] of parts)
      for (const fi of facings) {
        const f = new Frame(seg.L, facingAngle(fi), 100 + fi, d.gauge === 'narrow');
        locoDrawer(d.body, part)(f, seg.L, paintOf(d.paint));
        ab.add(`rolling/loco_${d.id}_${part}_f${fi}`, f.finish().toImageData(), f.ox, f.oy);
      }
  }
  // drawn on a 1x grid, but placed in sixths of a pixel like the painted stock: smooth sampling
  return { ...ab.build(4096), smooth: true };
}

/** Wagons, cargo overlays and bogies. */
export function generateWagonAtlas(): AtlasImage {
  const ab = new AtlasBuilder();
  const facings = [...DRAWN_FACINGS].sort((a, b) => a - b);
  for (const v of wagonVariants()) {
    const spec = vehicleSpec(v.def);
    for (const fi of facings) {
      const f = new Frame(spec.L, facingAngle(fi), 300 + fi, v.def.gauge === 'narrow');
      wagonBody(v.body, spec.L, paintOf(v.paint), f, v.def.service);
      ab.add(
        `rolling/wagon_${v.body}_${v.size}_${v.paint}_f${fi}`,
        f.finish().toImageData(),
        f.ox,
        f.oy,
      );
    }
  }
  for (const fi of facings) {
    for (const k of ['heap', 'crates', 'logs', 'bales']) {
      const f = new Frame(1, facingAngle(fi), 500 + fi);
      ab.add(`rolling/load_${k}_f${fi}`, load(k, f).toImageData(), f.ox, f.oy);
      const n = new Frame(1, facingAngle(fi), 500 + fi, true);
      ab.add(`rolling/load_${k}_n_f${fi}`, load(k, n, 0.6).toImageData(), n.ox, n.oy);
    }
    for (const k of ['bogie', 'bogie3', 'bogie4', 'engine_unit'] as const) {
      const f = new Frame(1, facingAngle(fi), 600 + fi);
      ab.add(`rolling/${k}_f${fi}`, bogie(k, f).toImageData(), f.ox, f.oy);
      const n = new Frame(1, facingAngle(fi), 600 + fi, true);
      ab.add(`rolling/${k}_n_f${fi}`, bogie(k, n).toImageData(), n.ox, n.oy);
    }
  }
  // drawn on a 1x grid, but placed in sixths of a pixel like the painted stock: smooth sampling
  return { ...ab.build(4096), smooth: true };
}
