import { AtlasBuilder, type AtlasImage } from '../engine/atlas';
import { addBridgeFrames } from './bridges';
import { addElectricFrames } from './electric';
import { AGE_WORKS, ageWorks } from './ageWorks';
import { laboratory } from './laboratory';
import { residence, windmill, upgradedWorks, CIVIC_OX, CIVIC_OY } from './civic';
import { PAL, shade, type RGB } from './palette';
import { PixelBuf } from './pixels';
import { drawPrism, drawCylinder, proj, fillPoly } from './iso3d';
import { drawTurned, frontShown } from './view';
import {
  STATION_FAMILIES,
  BUILDING_SPRITES,
  DECOR_SPRITES,
  HOUSE_SPRITES,
  ground,
  shadowRect,
  shadowEllipse,
  patchRect,
  paving,
} from './industry';

const W = 96;
const H = 84;
const OX = 48;
const OY = 68;

function lantern(b: PixelBuf, tx: number, ty: number) {
  const p = proj(OX, OY, tx, ty);
  const x = Math.round(p.x);
  const y = Math.round(p.y);
  b.rect(x, y - 14, 1, 14, PAL.iron[2]);
  b.rect(x - 1, y - 17, 3, 3, PAL.iron[0]);
  b.set(x, y - 16, PAL.amber);
  b.set(x - 1, y - 18, PAL.iron[1]);
  b.set(x, y - 18, PAL.iron[1]);
  b.set(x + 1, y - 18, PAL.iron[1]);
}

/**
 * Station nameboard: a pale board on two posts with dark lettering marks. It reads as a sign at
 * game zoom without spelling anything, and never carries baked text.
 */
function nameboard(b: PixelBuf, tx: number, ty: number, w = 11) {
  const p = proj(OX, OY, tx, ty);
  const x = Math.round(p.x);
  const y = Math.round(p.y);
  for (const px of [x - Math.floor(w / 2) + 1, x + Math.floor(w / 2) - 1])
    b.rect(px, y - 7, 1, 7, PAL.timber[2]);
  b.rect(x - Math.floor(w / 2), y - 12, w, 5, PAL.white);
  b.rect(x - Math.floor(w / 2), y - 12, w, 1, shade(PAL.white, 1.05));
  b.rect(x - Math.floor(w / 2), y - 8, w, 1, shade(PAL.white, 0.78));
  for (let i = 1; i < w - 1; i += 2) b.set(x - Math.floor(w / 2) + i, y - 10, PAL.outline);
  b.set(x - Math.floor(w / 2) + 2, y - 11, PAL.outline);
  b.set(x + Math.floor(w / 2) - 3, y - 11, PAL.outline);
}

function stationL1(): PixelBuf {
  const b = new PixelBuf(W, H);
  // timber shed at the back corner
  drawPrism(b, {
    ox: OX,
    oy: OY,
    cx: -0.12,
    cy: -0.14,
    angle: 0,
    len: 0.58,
    wid: 0.42,
    h: 16,
    top: PAL.roof,
    side: PAL.timber,
    ridge: 7,
    roof: PAL.roof,
    seed: 3,
  });
  // door & window on the visible +y face
  const d = proj(OX, OY, 0.05, 0.07);
  if (frontShown()) b.rect(Math.round(d.x) - 1, Math.round(d.y) - 9, 3, 8, PAL.trunkDark);
  const w = proj(OX, OY, -0.25, 0.07);
  b.rect(Math.round(w.x) - 1, Math.round(w.y) - 10, 3, 3, PAL.amberDark);
  // nameboard, bench and lantern on the front
  if (frontShown()) {
    nameboard(b, -0.3, 0.26, 9);
    lantern(b, 0.32, 0.3);
    const bench = proj(OX, OY, 0.05, 0.36);
    b.rect(Math.round(bench.x) - 5, Math.round(bench.y) - 4, 10, 2, PAL.timber[1]);
    b.rect(Math.round(bench.x) - 5, Math.round(bench.y) - 2, 1, 2, PAL.timber[2]);
    b.rect(Math.round(bench.x) + 4, Math.round(bench.y) - 2, 1, 2, PAL.timber[2]);
  }
  b.outline(PAL.outline, 170);
  // a few flagstones in front of the door, shadow under the shed
  ground(b, [
    ...(frontShown()
      ? [patchRect(0.08, 0.3, 0.46, 0.22, paving(PAL.stone, 11), 11, 255, 0.08)]
      : []),
    shadowRect(-0.12, -0.14, 0.58, 0.42),
  ]);
  return b;
}

function stationL2(): PixelBuf {
  const b = new PixelBuf(W, H);
  // stone building with slate roof
  drawPrism(b, {
    ox: OX,
    oy: OY,
    cx: -0.1,
    cy: -0.14,
    angle: 0,
    len: 0.7,
    wid: 0.46,
    h: 22,
    top: PAL.roofSlate,
    side: PAL.stone,
    ridge: 9,
    roof: PAL.roofSlate,
    seed: 5,
  });
  // chimney
  drawCylinder(b, OX, OY, -0.32, -0.28, 0.05, 30, 8, PAL.stone, PAL.stone[2], 6);
  // windows row on +y face
  for (const tx of [-0.32, -0.1, 0.12]) {
    const w = proj(OX, OY, tx, 0.09);
    b.rect(Math.round(w.x) - 1, Math.round(w.y) - 14, 3, 4, PAL.amberDark);
    b.set(Math.round(w.x), Math.round(w.y) - 13, PAL.amber);
  }
  // door and canopy along the front edge
  if (frontShown()) {
    const d = proj(OX, OY, 0.2, 0.09);
    b.rect(Math.round(d.x) - 2, Math.round(d.y) - 10, 4, 9, PAL.trunkDark);
    const c0 = proj(OX, OY, -0.44, 0.22);
    const c1 = proj(OX, OY, 0.36, 0.22);
    const c2 = proj(OX, OY, 0.36, 0.42);
    const c3 = proj(OX, OY, -0.44, 0.42);
    const lift = 13;
    fillPoly(
      b,
      [
        { x: c0.x, y: c0.y - lift - 2 },
        { x: c1.x, y: c1.y - lift - 2 },
        { x: c2.x, y: c2.y - lift + 2 },
        { x: c3.x, y: c3.y - lift + 2 },
      ],
      (x, y) => ((x + y) % 2 === 0 ? PAL.roofSlate[1] : PAL.roofSlate[0]),
    );
    for (const p of [c2, c3, { x: (c2.x + c3.x) / 2, y: (c2.y + c3.y) / 2 }])
      b.rect(Math.round(p.x), Math.round(p.y) - lift + 2, 1, lift - 2, PAL.iron[2]);
    nameboard(b, -0.34, 0.42, 11);
    lantern(b, 0.42, 0.34);
  }
  b.outline(PAL.outline, 170);
  // paved strip under the canopy only, shadows under the building and the canopy
  ground(b, [
    ...(frontShown()
      ? [patchRect(-0.04, 0.33, 0.76, 0.18, paving(PAL.stone, 12), 12, 255, 0.06)]
      : []),
    shadowRect(-0.1, -0.14, 0.7, 0.46),
    shadowEllipse(-0.32, -0.28, 0.07, 50),
    ...(frontShown() ? [shadowRect(-0.04, 0.32, 0.8, 0.2, 40)] : []),
  ]);
  return b;
}

function stationL3(): PixelBuf {
  const b = new PixelBuf(W, H);
  // main hall
  drawPrism(b, {
    ox: OX,
    oy: OY,
    cx: -0.08,
    cy: -0.16,
    angle: 0,
    len: 0.84,
    wid: 0.5,
    h: 26,
    top: PAL.roofSlate,
    side: PAL.stone,
    ridge: 10,
    roof: PAL.roofSlate,
    seed: 7,
  });
  // clock gable at the left end: limestone walls under a slate cap, kept below the hall's mass
  drawPrism(b, {
    ox: OX,
    oy: OY,
    cx: -0.42,
    cy: -0.16,
    angle: 0,
    len: 0.2,
    wid: 0.22,
    h: 34,
    top: PAL.stone,
    side: PAL.stone,
    seed: 8,
  });
  drawPrism(b, {
    ox: OX,
    oy: OY,
    cx: -0.42,
    cy: -0.16,
    angle: 0,
    len: 0.22,
    wid: 0.24,
    z0: 34,
    h: 2,
    top: PAL.roofSlate,
    side: PAL.roofSlate,
    ridge: 7,
    roof: PAL.roofSlate,
    seed: 9,
  });
  const clock = proj(OX, OY, -0.42, 0.0);
  b.rect(Math.round(clock.x) - 2, Math.round(clock.y) - 30, 5, 5, PAL.white);
  b.set(Math.round(clock.x), Math.round(clock.y) - 28, PAL.outline);
  b.set(Math.round(clock.x), Math.round(clock.y) - 29, PAL.outline);
  b.set(Math.round(clock.x) + 1, Math.round(clock.y) - 28, PAL.outline);
  // arched windows
  for (const tx of [-0.2, -0.02, 0.16, 0.32]) {
    const w = proj(OX, OY, tx, 0.09);
    b.rect(Math.round(w.x) - 1, Math.round(w.y) - 17, 3, 6, PAL.amberDark);
    b.set(Math.round(w.x), Math.round(w.y) - 18, PAL.amberDark);
    b.set(Math.round(w.x), Math.round(w.y) - 15, PAL.amber);
  }
  // long iron canopy
  if (frontShown()) {
    const c0 = proj(OX, OY, -0.5, 0.2);
    const c1 = proj(OX, OY, 0.5, 0.2);
    const c2 = proj(OX, OY, 0.5, 0.48);
    const c3 = proj(OX, OY, -0.5, 0.48);
    const lift = 15;
    fillPoly(
      b,
      [
        { x: c0.x, y: c0.y - lift - 3 },
        { x: c1.x, y: c1.y - lift - 3 },
        { x: c2.x, y: c2.y - lift + 2 },
        { x: c3.x, y: c3.y - lift + 2 },
      ],
      (x, y) => ((x + y) % 3 === 0 ? PAL.iron[3] : PAL.iron[1]),
    );
    for (let i = 0; i <= 3; i++) {
      const t = i / 3;
      const p = { x: c3.x + (c2.x - c3.x) * t, y: c3.y + (c2.y - c3.y) * t };
      b.rect(Math.round(p.x), Math.round(p.y) - lift + 2, 1, lift - 2, PAL.iron[2]);
    }
    nameboard(b, 0.12, 0.48, 13);
    lantern(b, 0.46, 0.42);
    lantern(b, -0.4, 0.46);
  }
  b.outline(PAL.outline, 170);
  // paved strip under the iron canopy, shadows under the hall, the tower and the canopy
  ground(b, [
    ...(frontShown()
      ? [patchRect(0.0, 0.34, 0.86, 0.2, paving(PAL.stone, 13), 13, 255, 0.06)]
      : []),
    shadowRect(-0.08, -0.16, 0.84, 0.5),
    shadowRect(-0.42, -0.16, 0.2, 0.22, 90),
    ...(frontShown() ? [shadowRect(0.0, 0.34, 0.9, 0.24, 40)] : []),
  ]);
  return b;
}

/**
 * One-track narrow-gauge shed on two tiles, anchored at its footprint centre: rot 0 runs along x
 * (gates west and east), rot 1 along y; rot 2 and 3 are those turned half way round. Timber
 * walls, a slate roof, the narrow track (rails at ±0.08 tile) running out of a door at each end.
 */
const NW = 128;
const NH = 108;
const NOX = 64;
const NOY = 80;
function narrowDepot(rot: number): PixelBuf {
  const b = new PixelBuf(NW, NH);
  const along = rot % 2 === 0;
  // half way round, what stood at the back stands at the front: the shed itself is symmetric
  const s = rot >= 2 ? -1 : 1;
  const P = (a: number, c: number, z = 0) =>
    along ? proj(NOX, NOY, a, c, z) : proj(NOX, NOY, c, a, z);
  const px = (p: { x: number; y: number }) => Math.round(p.x);
  const py = (p: { x: number; y: number }) => Math.round(p.y);
  // the track out of both ends: a little ballast, short sleepers, two close rails
  for (const end of [-1, 1])
    for (let a = 0.8; a <= 1.0; a += 0.02) {
      const t = end * a;
      for (let c = -0.17; c <= 0.17; c += 0.02) {
        const q = P(t, c);
        b.set(px(q), py(q), PAL.ballast[(px(q) + py(q)) % PAL.ballast.length]);
      }
      if (Math.round(a * 100) % 10 === 0) {
        const l = P(t, -0.13);
        const r = P(t, 0.13);
        b.line(px(l), py(l), px(r), py(r), PAL.sleeper);
      }
    }
  for (const c of [-0.08, 0.08])
    for (const [a0, a1] of [
      [-1.0, -0.8],
      [0.8, 1.0],
    ]) {
      const q0 = P(a0, c);
      const q1 = P(a1, c);
      b.line(px(q0), py(q0), px(q1), py(q1), PAL.railLight);
      b.line(px(q0), py(q0) + 1, px(q1), py(q1) + 1, PAL.railDark);
    }
  // the shed: a long timber prism under a slate roof, ridge along the track
  drawPrism(b, {
    ox: NOX,
    oy: NOY,
    cx: 0,
    cy: 0,
    angle: along ? 0 : Math.PI / 2,
    len: 1.6,
    wid: 0.66,
    h: 20,
    top: PAL.roofSlate,
    side: PAL.timber.map((c) => shade(c, 0.9)),
    ridge: 9,
    roof: PAL.roofSlate,
    seed: 23,
  });
  // the door on the visible end, dark inside with a lamp
  const d = P(0.8, 0);
  const sl = along ? 0.5 : -0.5;
  for (let y = -15; y < 0; y++) {
    const w = y < -12 ? 2 + (y + 15) : 4;
    b.line(px(d) - w, py(d) + y + Math.round(-w * sl), px(d) + w, py(d) + y + Math.round(w * sl), [
      26, 24, 24,
    ] as RGB);
  }
  b.set(px(d), py(d) - 17, PAL.amber);
  // a stove pipe at the back (at the front once turned)
  const ch = P(-0.5 * s, -0.15 * s, 30);
  b.rect(px(ch) - 1, py(ch) - 6, 3, 6, PAL.iron[0]);
  b.outline(PAL.outline, 190);
  return b;
}

/**
 * Two-tile engine shed: gates on the ±x faces (rot 0) or the ±y faces (rot 1); rot 2 and 3 turn
 * those half way round, which moves the chimney, the vents, the water crane and the coal stage.
 */
const DW = 176;
const DH = 132;
const DOX = 88;
const DOY = 100;
function depot2(rot: number): PixelBuf {
  const b = new PixelBuf(DW, DH);
  const along = rot % 2 === 0; // shed axis along +x (gates west / east)
  const s = rot >= 2 ? -1 : 1; // half way round: the shed and its gates are symmetric
  const P = (tx: number, ty: number, z = 0) => proj(DOX, DOY, tx, ty, z);
  const px = (p: { x: number; y: number }) => Math.round(p.x);
  const py = (p: { x: number; y: number }) => Math.round(p.y);
  // ground: shadow and two rail pairs running through the footprint on the gate axis
  for (let ty = -1; ty <= 1; ty += 0.02)
    for (let tx = -1; tx <= 1; tx += 0.02) {
      const a = along ? tx : ty;
      const c = along ? ty : tx;
      const inShed = Math.abs(a) < 0.88 && Math.abs(c) < 0.9;
      if (inShed) continue;
      const q = P(tx, ty);
      const ballast = Math.abs(Math.abs(c) - 0.5) < 0.22;
      if (ballast) b.set(px(q), py(q), PAL.ballast[(px(q) + py(q)) % PAL.ballast.length]);
    }
  for (const lane of [-0.5, 0.5])
    for (const off of [-0.09, 0.09]) {
      const c = lane + off;
      for (const seg of [
        [-1.0, -0.85],
        [0.85, 1.0],
      ]) {
        const a0 = along ? P(seg[0], c) : P(c, seg[0]);
        const a1 = along ? P(seg[1], c) : P(c, seg[1]);
        b.line(px(a0), py(a0), px(a1), py(a1), PAL.railLight);
        b.line(px(a0), py(a0) + 1, px(a1), py(a1) + 1, PAL.railDark);
      }
    }
  // the coal stage beside the near gates; a turned shed's stands behind it, so it is drawn first
  const coal = (along ? 0.95 : -0.95) * s;
  const coalBehind = s < 0 && coal < 0;
  const coalStage = () =>
    drawCylinder(b, DOX, DOY, coal, coal, 0.16, 8, 8, PAL.stone, PAL.stone[2], 12);
  if (coalBehind) coalStage();
  // the shed: long brick prism with a slate roof, ridge along the gate axis
  drawPrism(b, {
    ox: DOX,
    oy: DOY,
    cx: 0,
    cy: 0,
    angle: along ? 0 : Math.PI / 2,
    len: 1.8,
    wid: 1.7,
    h: 30,
    top: PAL.roofSlate,
    side: PAL.rust.map((c) => shade(c, 0.78)),
    ridge: 12,
    roof: PAL.roofSlate,
    seed: 21,
  });
  // two arched doors on the visible gate face (+x for rot 0, +y for rot 1)
  for (const lane of [-0.5, 0.5]) {
    const d = along ? P(0.9, lane) : P(lane, 0.9);
    const dx = px(d);
    const dy = py(d);
    const sl = along ? 0.5 : -0.5;
    // limestone surround one pixel outside the opening, then the dark interior
    for (let y = -23; y < 1; y++) {
      const w = y < -19 ? 4 + (y + 23) : 8;
      b.line(
        dx - w,
        dy + y + Math.round(-w * sl),
        dx + w,
        dy + y + Math.round(w * sl),
        PAL.stone[1],
      );
    }
    for (let y = -21; y < 0; y++) {
      const w = y < -18 ? 3 + (y + 21) : 6;
      // interior: darkest at the back, a faint warm glow deep inside the shed
      const col = y > -4 ? [22, 20, 20] : y < -15 ? shade(PAL.iron[2], 0.5) : [30, 28, 28];
      b.line(dx - w, dy + y + Math.round(-w * sl), dx + w, dy + y + Math.round(w * sl), col as RGB);
    }
    b.set(dx, dy - 8, PAL.amberDark);
    b.set(dx, dy - 20, PAL.amber);
  }
  // roof vents and a brick chimney at the back corner
  for (const t of [-0.35, 0, 0.35]) {
    const v = along ? P(t, -0.2 * s, 44) : P(-0.2 * s, t, 44);
    b.rect(px(v) - 2, py(v) - 3, 4, 3, PAL.iron[1]);
  }
  // turned, the chimney stands on the near slope, so it starts lower on the roof
  const ch = P(-0.6 * s, -0.6 * s, s > 0 ? 40 : 34);
  b.rect(px(ch) - 2, py(ch) - 10, 4, 10, PAL.rust[2]);
  b.rect(px(ch) - 3, py(ch) - 11, 6, 2, PAL.rust[0]);
  // water crane beside the near gates
  const cr = along ? P(0.95 * s, -0.95 * s) : P(-0.95 * s, 0.95 * s);
  b.rect(px(cr) - 1, py(cr) - 22, 2, 22, PAL.iron[2]);
  b.rect(px(cr) - 1, py(cr) - 22, 8, 2, PAL.iron[1]);
  b.set(px(cr) + 6, py(cr) - 19, PAL.cyan);
  if (!coalBehind) coalStage();
  b.outline(PAL.outline, 170);
  return b;
}

/**
 * Semaphore signal: a post with a ladder, a red home arm with a white stripe pivoting at the
 * top and a yellow fishtailed distant arm below. `m` and `d` are the arm positions from 0
 * (horizontal: danger / caution) to 3 (raised 45°: clear); the in-between frames animate the
 * sweep. Lamps beside the pivots show the colour the arm means.
 */
export const SEMAPHORE_STEPS = 4;
function semaphore(m: number, d: number): PixelBuf {
  const W = 26;
  const H = 46;
  const b = new PixelBuf(W, H);
  const postX = 14;
  // post, base and ladder
  b.rect(postX, 6, 2, 38, PAL.iron[2]);
  b.rect(postX - 1, 6, 4, 2, PAL.iron[1]);
  b.rect(postX - 2, 42, 6, 3, PAL.iron[0]);
  for (let y = 12; y < 42; y += 3) b.rect(postX + 3, y, 3, 1, PAL.iron[3]);
  b.rect(postX + 3, 10, 1, 32, PAL.iron[1]);
  b.rect(postX + 5, 10, 1, 32, PAL.iron[1]);
  const arm = (
    px: number,
    py: number,
    angle: number,
    len: number,
    col: RGB,
    dark: RGB,
    fishtail: boolean,
  ) => {
    const ca = Math.cos(angle);
    const sa = Math.sin(angle);
    for (let i = 0; i <= len; i++) {
      const x = Math.round(px - ca * i);
      const y = Math.round(py - sa * i);
      // white stripe near the tip
      const stripe = i >= len - 4 && i <= len - 2;
      const c: RGB = stripe ? PAL.white : col;
      b.set(x, y, c);
      b.set(x, y + 1, stripe ? [190, 190, 184] : dark);
      if (fishtail && i === len) {
        b.set(x, y, PAL.outline);
      }
    }
    // pivot bolt
    b.set(px, py, PAL.iron[3]);
  };
  const up = (i: number) => (Math.PI / 4) * (i / (SEMAPHORE_STEPS - 1));
  // home arm: red, raises 45° for clear
  arm(postX, 8, up(m), 12, PAL.red, [110, 36, 30], false);
  // distant arm: yellow fishtail, drops 45° for clear
  arm(postX, 24, -up(d), 11, PAL.amber, [140, 96, 30], true);
  // lamps: colour they currently show
  const homeClear = m >= SEMAPHORE_STEPS - 1;
  const distClear = d >= SEMAPHORE_STEPS - 1;
  b.rect(postX + 2, 7, 3, 3, homeClear ? PAL.cyan : PAL.red);
  b.set(postX + 3, 8, homeClear ? [190, 240, 250] : [230, 120, 100]);
  b.rect(postX + 2, 23, 3, 3, distClear ? PAL.cyan : PAL.amber);
  b.set(postX + 3, 24, distClear ? [190, 240, 250] : [240, 200, 120]);
  b.outline(PAL.outline, 170);
  return b;
}
/**
 * Electrification overlay for one track tile: a live rail beside the track, or a mast at the
 * tile edge with a wire across the tile. `axis` is the track direction on the tile.
 */
function supplyOverlay(
  kind: 'third_rail' | 'catenary' | 'hv_catenary',
  axis: 'ns' | 'ew' | 'x',
): PixelBuf {
  const b = new PixelBuf(W, H);
  const dir = axis === 'ns' ? { x: 0, y: 1 } : { x: 1, y: 0 };
  const side = axis === 'ns' ? { x: 1, y: 0 } : { x: 0, y: 1 };
  if (kind === 'third_rail') {
    const a = proj(OX, OY, -0.5 * dir.x + 0.25 * side.x, -0.5 * dir.y + 0.25 * side.y);
    const c = proj(OX, OY, 0.5 * dir.x + 0.25 * side.x, 0.5 * dir.y + 0.25 * side.y);
    b.line(Math.round(a.x), Math.round(a.y), Math.round(c.x), Math.round(c.y), [200, 190, 120]);
    b.line(
      Math.round(a.x),
      Math.round(a.y) + 1,
      Math.round(c.x),
      Math.round(c.y) + 1,
      [120, 110, 60],
    );
    if (axis === 'x') {
      const a2 = proj(OX, OY, 0.25, -0.5);
      const c2 = proj(OX, OY, 0.25, 0.5);
      b.line(
        Math.round(a2.x),
        Math.round(a2.y),
        Math.round(c2.x),
        Math.round(c2.y),
        [200, 190, 120],
      );
    }
    return b;
  }
  const hv = kind === 'hv_catenary';
  const mastH = hv ? 34 : 26;
  // mast at the +side edge, bracket over the track, wire along the tile at wire height
  const m = proj(OX, OY, 0.42 * side.x, 0.42 * side.y);
  const mx = Math.round(m.x);
  const my = Math.round(m.y);
  b.rect(mx - 1, my - mastH, hv ? 3 : 2, mastH, PAL.iron[1]);
  b.rect(mx - 2, my - 1, hv ? 5 : 4, 2, PAL.iron[0]);
  const over = proj(OX, OY, 0, 0, mastH - 4);
  b.line(mx, my - mastH + 3, Math.round(over.x), Math.round(over.y), PAL.iron[2]);
  const wireZ = mastH - 6;
  const a = proj(OX, OY, -0.5 * dir.x, -0.5 * dir.y, wireZ);
  const c = proj(OX, OY, 0.5 * dir.x, 0.5 * dir.y, wireZ);
  b.line(Math.round(a.x), Math.round(a.y), Math.round(c.x), Math.round(c.y), [190, 170, 120]);
  if (hv)
    b.line(
      Math.round(a.x),
      Math.round(a.y) - 2,
      Math.round(c.x),
      Math.round(c.y) - 2,
      [190, 170, 120],
    );
  if (axis === 'x') {
    const a2 = proj(OX, OY, 0, -0.5, wireZ);
    const c2 = proj(OX, OY, 0, 0.5, wireZ);
    b.line(Math.round(a2.x), Math.round(a2.y), Math.round(c2.x), Math.round(c2.y), [190, 170, 120]);
  }
  // insulator
  b.set(Math.round(over.x), Math.round(over.y) + 1, PAL.white);
  b.outline(PAL.outline, 150);
  return b;
}
/** Frame name for a pair of arm positions. */
export function semaphoreFrame(m: number, d: number) {
  return `structures/semaphore_m${m}_d${d}`;
}

/** Wooden water tower on a trestle with an iron band. */
function waterTower(): PixelBuf {
  const b = new PixelBuf(W, H);
  for (const [lx, ly] of [
    [-0.16, -0.16],
    [0.16, -0.16],
    [0.16, 0.16],
    [-0.16, 0.16],
  ]) {
    const p = proj(OX, OY, lx, ly);
    b.rect(Math.round(p.x) - 1, Math.round(p.y) - 22, 2, 22, PAL.timber[2]);
  }
  drawCylinder(b, OX, OY, 0, 0, 0.19, 22, 18, PAL.timber, PAL.timber[2], 33);
  const band = proj(OX, OY, 0, 0);
  for (let x = -12; x <= 12; x++) {
    const y = Math.round(band.y) - 30 + Math.round(Math.sqrt(Math.max(0, 1 - (x / 12) ** 2)) * 6);
    b.set(Math.round(band.x) + x, y, PAL.iron[1]);
  }
  const top = proj(OX, OY, 0, 0, 40);
  for (let r = 12; r >= 0; r--) {
    const y = Math.round(top.y) - (12 - r);
    for (let x = -r; x <= r; x++) b.set(Math.round(top.x) + x, y, PAL.roofSlate[(x + r) % 3]);
  }
  const sp = proj(OX, OY, 0.22, 0.05);
  b.rect(Math.round(sp.x) - 2, Math.round(sp.y) - 26, 5, 2, PAL.iron[2]);
  b.rect(Math.round(sp.x) + 2, Math.round(sp.y) - 26, 2, 6, PAL.iron[2]);
  b.outline(PAL.outline, 170);
  return b;
}

/** Amber "!" marker shown over stations that lost their platform track. */
function warnMarker(color: RGB = PAL.amber, shape: 'triangle' | 'disc' = 'triangle'): PixelBuf {
  const b = new PixelBuf(14, 16);
  if (shape === 'triangle') {
    for (let y = 0; y < 14; y++) {
      const hw = Math.round((y / 13) * 6);
      for (let x = 7 - hw; x <= 7 + hw - 1; x++) b.set(x, y + 1, color);
    }
  } else b.ellipse(7, 8, 6, 6, [color, shade(color, 0.85)], 3, 0.3);
  b.rect(6, 4, 2, 6, PAL.outline);
  b.rect(6, 11, 2, 2, PAL.outline);
  b.outline(PAL.outline, 220);
  return b;
}

/**
 * Station upgrades: a longer canopy, better frontage and more platform furniture. Stations grow
 * as passenger buildings, so they never take the works' industrial annex.
 */
function upgradedStation(base: PixelBuf, level: number): PixelBuf {
  const b = new PixelBuf(96, 184);
  b.blit(base, 0, CIVIC_OY - 68);
  const P = (tx: number, ty: number, z = 0) => proj(CIVIC_OX, CIVIC_OY, tx, ty, z);
  // the platform's canopy bay, kerb and furniture belong to the front
  if (frontShown()) {
    // extra canopy bay beyond the -x end of the hall, on slender iron columns
    const lift = 15;
    const k0 = P(-0.5, 0.2);
    const k1 = P(-0.5, 0.48);
    const k2 = P(-0.26, 0.48);
    const k3 = P(-0.26, 0.2);
    fillPoly(
      b,
      [
        { x: k0.x, y: k0.y - lift - 3 },
        { x: k3.x, y: k3.y - lift - 3 },
        { x: k2.x, y: k2.y - lift + 2 },
        { x: k1.x, y: k1.y - lift + 2 },
      ],
      (x, y) => ((x + y) % 3 === 0 ? PAL.iron[3] : PAL.iron[1]),
    );
    for (const p of [k1, k2])
      b.rect(Math.round(p.x), Math.round(p.y) - lift + 2, 1, lift - 2, PAL.iron[2]);
    // platform edge: a pale kerb line along the front of the whole platform
    const e0 = P(-0.5, 0.5);
    const e1 = P(0.5, 0.5);
    b.line(Math.round(e0.x), Math.round(e0.y), Math.round(e1.x), Math.round(e1.y), PAL.stone[1]);
    b.line(
      Math.round(e0.x),
      Math.round(e0.y) + 1,
      Math.round(e1.x),
      Math.round(e1.y) + 1,
      PAL.stone[2],
    );
    // benches and a luggage trolley under the new bay
    for (const [bx, by] of [
      [-0.42, 0.34],
      [-0.3, 0.42],
    ]) {
      const p = P(bx, by);
      b.rect(Math.round(p.x) - 4, Math.round(p.y) - 4, 9, 2, PAL.timber[1]);
      b.rect(Math.round(p.x) - 4, Math.round(p.y) - 2, 1, 2, PAL.timber[2]);
      b.rect(Math.round(p.x) + 4, Math.round(p.y) - 2, 1, 2, PAL.timber[2]);
    }
    const tr = P(-0.18, 0.4);
    b.rect(Math.round(tr.x) - 4, Math.round(tr.y) - 5, 8, 4, PAL.timber[0]);
    b.rect(Math.round(tr.x) - 4, Math.round(tr.y) - 6, 8, 1, PAL.timber[1]);
    b.set(Math.round(tr.x) - 3, Math.round(tr.y) - 1, PAL.iron[2]);
    b.set(Math.round(tr.x) + 3, Math.round(tr.y) - 1, PAL.iron[2]);
  }
  if (level >= 4) {
    // parcels office at the far end: cream walls, slate roof, one lit window
    drawPrism(b, {
      ox: CIVIC_OX,
      oy: CIVIC_OY,
      cx: -0.34,
      cy: -0.3,
      angle: 0,
      len: 0.26,
      wid: 0.22,
      h: 16,
      top: PAL.roofSlate,
      side: PAL.stone,
      ridge: 6,
      roof: PAL.roofSlate,
      seed: 41,
    });
    const w = P(-0.34, -0.19);
    b.rect(Math.round(w.x) - 1, Math.round(w.y) - 10, 3, 4, PAL.amberDark);
    b.set(Math.round(w.x), Math.round(w.y) - 9, PAL.amber);
  }
  b.outline(PAL.outline, 170);
  return b;
}

/** A picture drawn again, mirrored left to right. */
function mirrored(b: PixelBuf): PixelBuf {
  const m = new PixelBuf(b.w, b.h);
  m.blit(b, 0, 0, true);
  return m;
}

/**
 * A one-tile building picture and its placeholder turns `_r1` to `_r3` (`view.ts`, and
 * `structureFrame` in `frames.ts`): r1 from behind and mirrored, r2 from behind, r3 mirrored. A
 * mirrored turn's anchor is mirrored with it, so it stands on the same footprint point.
 */
function addTurns(ab: AtlasBuilder, key: string, draw: () => PixelBuf, ax: number, ay: number) {
  ab.add(key, draw().toImageData(), ax, ay);
  for (const rot of [1, 2, 3]) {
    const view = { behind: rot !== 3, mirrored: rot !== 2 };
    const b = drawTurned(view, draw);
    if (view.mirrored) ab.add(`${key}_r${rot}`, mirrored(b).toImageData(), b.w - ax, ay);
    else ab.add(`${key}_r${rot}`, b.toImageData(), ax, ay);
  }
}

/** The engine shed with its level marks: one iron vent on the roof per level above the first. */
function depotAtLevel(rot: number, level: number): PixelBuf {
  const b = depot2(rot);
  for (let i = 0; i < level - 1; i++) {
    const x = DOX - 18 + i * 10,
      y = DOY - 32 - i * 2;
    b.rect(x, y, 5, 8, PAL.iron[1]);
    b.rect(x - 1, y - 2, 7, 3, PAL.iron[0]);
  }
  return b;
}

export function generateStructuresAtlas(): AtlasImage {
  const ab = new AtlasBuilder();
  addBridgeFrames(ab);
  addTurns(ab, 'structures/station_1', stationL1, OX, OY);
  addTurns(ab, 'structures/station_2', stationL2, OX, OY);
  addTurns(ab, 'structures/station_3', stationL3, OX, OY);
  for (let l = 4; l <= 5; l++)
    addTurns(
      ab,
      `structures/station_${l}`,
      () => upgradedStation(stationL3(), l - 1),
      CIVIC_OX,
      CIVIC_OY,
    );
  // depots keep today's r0 and r1 pictures; `_r2` and `_r3` turn them half way round
  for (const r of [0, 1])
    for (const [rot, turn] of [
      [r, ''],
      [r + 2, `_r${r + 2}`],
    ] as const) {
      ab.add(`structures/depot_r${r}${turn}`, depot2(rot).toImageData(), DOX, DOY);
      for (let l = 2; l <= 5; l++)
        ab.add(
          `structures/depot_r${r}_lv${l}${turn}`,
          depotAtLevel(rot, l).toImageData(),
          DOX,
          DOY,
        );
    }
  ab.add('structures/depot_1', depot2(0).toImageData(), DOX, DOY);
  // these depots' pictures come from their models (assets/source/models) and replace these when the atlas is
  // packed; the drawn shed stays as the fallback
  for (const art of ['depot_narrow', 'depot_maglev', 'tube_terminal']) {
    for (const r of [0, 1]) {
      ab.add(`structures/${art}_r${r}`, narrowDepot(r).toImageData(), NOX, NOY);
      ab.add(`structures/${art}_r${r}_r${r + 2}`, narrowDepot(r + 2).toImageData(), NOX, NOY);
    }
    ab.add(`structures/${art}_1`, narrowDepot(0).toImageData(), NOX, NOY);
  }
  // the harbour is drawn from its model (assets/source/harbour-2026-12-22), a picture for every turn;
  // until the atlas is packed a warehouse stands in for it
  for (let l = 1; l <= 5; l++)
    addTurns(ab, `structures/harbour_${l}`, () => STATION_FAMILIES.warehouse(1), OX, OY);
  // the Uranium Mine, the Reactor and the Fuel Works are drawn from their models too, a picture for
  // every turn (assets/source/models); until the atlas is packed a quarry, a power plant and a wire
  // mill stand in for them
  for (let l = 1; l <= 5; l++)
    addTurns(ab, `structures/uranium_mine_${l}`, () => STATION_FAMILIES.quarry(1), OX, OY);
  for (const [id, as] of [
    ['reactor', 'power_plant'],
    ['fuel_works', 'wire_mill'],
  ])
    for (let l = 1; l <= 4; l++)
      addTurns(ab, `structures/${id}${l > 1 ? '_lv' + l : ''}`, BUILDING_SPRITES[as], OX, OY);
  // the near side and roof of the stations a line runs through, drawn again over the trains (from
  // their models; empty until packed)
  for (let s = 0; s < ELEVATOR_ART.stages; s++)
    ab.add(
      `structures/space_elevator_s${s}`,
      spaceElevator(s).toImageData(),
      ELEVATOR_ART.ox,
      ELEVATOR_ART.oy,
    );
  // the station families are asked for by level too (the build menu's icon)
  ab.add(
    'structures/space_elevator_1',
    spaceElevator(1).toImageData(),
    ELEVATOR_ART.ox,
    ELEVATOR_ART.oy,
  );
  for (const art of ['depot_maglev', 'tube_terminal'])
    for (const r of [0, 1]) {
      ab.add(`structures/${art}_front_r${r}`, new ImageData(2, 2), 1, 1);
      ab.add(`structures/${art}_front_r${r}_r${r + 2}`, new ImageData(2, 2), 1, 1);
    }
  for (const k of ['third_rail', 'catenary', 'hv_catenary'] as const)
    for (const ax of ['ns', 'ew', 'x'] as const)
      ab.add(`structures/supply_${k}_${ax}`, supplyOverlay(k, ax).toImageData(), OX, OY);
  for (let m = 0; m < SEMAPHORE_STEPS; m++)
    for (let d = 0; d < SEMAPHORE_STEPS; d++)
      ab.add(semaphoreFrame(m, d), semaphore(m, d).toImageData(), 15, 44);
  // the old names stay valid for the toolbar preview and old callers
  ab.add('structures/signal', semaphore(0, 0).toImageData(), 15, 44);
  ab.add('structures/signal_red', semaphore(0, 0).toImageData(), 15, 44);
  ab.add('structures/signal_green', semaphore(3, 3).toImageData(), 15, 44);
  addTurns(ab, 'structures/water_tower', waterTower, OX, OY);
  ab.add('structures/warn', warnMarker().toImageData(), 7, 15);
  ab.add('structures/alert', warnMarker(PAL.red, 'disc').toImageData(), 7, 15);
  ab.add('structures/note', warnMarker(PAL.cyanDark, 'disc').toImageData(), 7, 15);
  for (const [fam, gen] of Object.entries(STATION_FAMILIES))
    for (let l = 1; l <= 5; l++) {
      if (l <= 3) addTurns(ab, `structures/${fam}_${l}`, () => gen(l), OX, OY);
      else
        addTurns(
          ab,
          `structures/${fam}_${l}`,
          () => upgradedWorks(gen(3), l - 1),
          CIVIC_OX,
          CIVIC_OY,
        );
    }
  for (const [id, gen] of Object.entries(BUILDING_SPRITES)) {
    addTurns(ab, `structures/${id}`, gen, OX, OY);
    for (let l = 2; l <= 4; l++)
      addTurns(ab, `structures/${id}_lv${l}`, () => upgradedWorks(gen(), l), CIVIC_OX, CIVIC_OY);
  }
  // these have a drawing for every rotation, so no turn of theirs is a placeholder
  for (const id of AGE_WORKS)
    for (let l = 1; l <= 4; l++)
      ageWorks(id, l).forEach(({ b, ax, ay }, rot) =>
        ab.add(
          `structures/${id}${l > 1 ? '_lv' + l : ''}${rot ? '_r' + rot : ''}`,
          b.toImageData(),
          ax,
          ay,
        ),
      );
  laboratory().forEach(({ b, ax, ay }, rot) =>
    ab.add(`structures/laboratory${rot ? '_r' + rot : ''}`, b.toImageData(), ax, ay),
  );
  for (let l = 1; l <= 4; l++)
    addTurns(
      ab,
      `structures/windmill${l > 1 ? '_lv' + l : ''}`,
      () => windmill(l),
      CIVIC_OX,
      CIVIC_OY,
    );
  for (const [id, gen] of Object.entries(DECOR_SPRITES))
    if (id !== 'townhouse') addTurns(ab, `structures/${id}`, gen, OX, OY);
  for (const [id, gen] of Object.entries(HOUSE_SPRITES))
    if (id.includes('_s')) addTurns(ab, `structures/${id}`, gen, OX, OY);
  for (let l = 1; l <= 4; l++)
    addTurns(
      ab,
      `structures/townhouse${l > 1 ? '_' + l : ''}`,
      () => residence(l),
      CIVIC_OX,
      CIVIC_OY,
    );
  // a house's other looks and its two highest levels (HOUSE_LOOKS, sim/houses.ts): paintings of
  // their own, and without them the drawing of their level
  for (const look of [12, 13, 22, 32, 42, 5, 52, 6, 62]) {
    const level = Math.min(4, look > 9 ? Math.floor(look / 10) : look);
    addTurns(ab, `structures/townhouse_${look}`, () => residence(level), CIVIC_OX, CIVIC_OY);
  }
  addElectricFrames(ab);
  return ab.build(2048);
}

/**
 * The Space Elevator at one of its stages (0 the pad, 1 the ground station, 2 to 4 the cable's
 * three sections, 5 the drive, 6 in service): a code-drawn picture until painted views come.
 * Its anchor is the centre of its 4 x 4 footprint.
 */
const LAMP: RGB = [255, 215, 106];
export const ELEVATOR_ART = { w: 272, h: 760, ox: 136, oy: 690, stages: 7 } as const;

export function spaceElevator(stage: number): PixelBuf {
  const { w, h, ox, oy } = ELEVATOR_ART;
  const b = new PixelBuf(w, h);
  const box = (
    cx: number,
    cy: number,
    len: number,
    wid: number,
    z0: number,
    height: number,
    top: RGB[],
    side: RGB[],
  ) => drawPrism(b, { ox, oy, cx, cy, angle: 0, len, wid, z0, h: height, top, side, seed: 31 });
  const stone = PAL.ballast;
  const metal = PAL.roofSlate;
  const dim = metal.map((c) => shade(c, 0.75));
  // the pad
  box(
    0,
    0,
    3.8,
    3.8,
    0,
    6,
    stone,
    stone.map((c) => shade(c, 0.8)),
  );
  if (stage === 0) {
    // footings and the stumps of four posts
    for (const [x, y] of [
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1],
    ])
      box(x, y, 0.4, 0.4, 6, 14, metal, dim);
    b.outline(PAL.sleeper);
    return b;
  }
  // the station: a wide hall, a drum over it
  box(0, 0, 2.8, 2.8, 6, 26, metal, dim);
  box(
    0,
    0,
    1.8,
    1.8,
    32,
    16,
    stone,
    stone.map((c) => shade(c, 0.9)),
  );
  box(0, 0, 0.9, 0.9, 48, 22, metal, dim);
  // the cable, a section a stage, out of the picture's top at the third
  const top = [70, 70, 270, 470, h, h, h][stage];
  const line = (x: number, y0: number, y1: number, color: RGB) => {
    for (let y = y0; y < y1; y++) b.set(x, oy - y, color);
  };
  for (let y = 70; y < top && y < oy; y++) {
    for (let dx = -3; dx <= 2; dx++)
      b.set(ox + dx, oy - y, shade(metal[0], dx < -1 ? 1.35 : dx < 1 ? 1.1 : 0.7));
    if (y % 24 === 0) line(ox - 4, y, y + 3, PAL.sleeper);
  }
  if (stage >= 2) {
    // the lookout
    box(0, 0, 0.9, 0.9, 190, 6, stone, dim);
    box(0, 0, 0.6, 0.6, 196, 9, PAL.roofSlate, PAL.timber);
  }
  if (stage >= 3)
    // two wings of solar panels
    for (const side of [-1, 1]) {
      const cx = side * 0.85;
      box(cx, -cx, 0.9, 0.5, 370, 3, PAL.water, dim);
      for (let dx = 4; dx < 30; dx++) b.set(ox + side * dx, oy - 372, PAL.sleeper);
    }
  if (stage >= 5) {
    // the drive: a lit collar round the foot of the cable
    box(0, 0, 1.2, 1.2, 70, 8, PAL.roofSlate, dim);
    for (let dx = -34; dx <= 34; dx += 6)
      for (let dy = 0; dy < 3; dy++) b.set(ox + dx, oy - 58 - dy, LAMP);
  }
  if (stage >= 6) {
    // a cabin on its way
    for (let y = 120; y < 146; y++)
      for (let dx = -10; dx <= 10; dx++)
        b.set(ox + dx, oy - y, y > 128 && y < 138 && dx % 5 ? PAL.water[0] : LAMP);
  }
  b.outline(PAL.sleeper);
  return b;
}
