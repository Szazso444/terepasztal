import { hash2 } from '../engine/rng';
import {
  CANYON_READ,
  GAP,
  canyonLevels,
  canyonPlans,
  hillLevels,
  onCanyon,
  onFloor,
  type CanyonPlan,
} from './canyon';
import { MASSIF_LINE, massifAt } from './mountains';
import { fbm, valueNoise } from './noise';
import type { Rect as Span } from './rivers';
import { Biome, Terrain } from './tiles';

/**
 * The mesa: a country of its own cut out of the desert climate, with table mountains, buttes, low
 * rises, the canyons between them and dry washes.
 *
 * Everything here reads world tiles. Where the mesa lies depends on the climate, the world's mesa
 * seed and the start chunk; what stands on a tile depends on the cell of the form grid it lies in
 * and the ground inside that cell. So a map that grows keeps the mesa it had.
 *
 * Only tiles of the mesa region change: nothing else of a world moves.
 */

/** How tall the rock stands: calm (A), middle (B) or bold (C). A choice of the code, not saved. */
export type MesaStyle = 'calm' | 'middle' | 'bold';
export const MESA_STYLE: MesaStyle = 'middle';

/** What the author may switch on beside the style, each on its own. Not saved. */
export interface MesaSwitches {
  /** slimmer table mountains of lobed outline, and slim buttes where room is left */
  tiers: boolean;
  /** the massifs' hills inside the mesa stand in tables' steps, not as the ground made them */
  hills: boolean;
}
export const MESA_SWITCHES: Readonly<MesaSwitches> = { tiers: true, hills: true };

interface Style {
  /** the terraces of a table mountain, each a list of step heights from the foot up */
  table: readonly (readonly number[])[];
  /** a butte's foot and core */
  butte: readonly [number, number];
  /** the most two neighbouring tiles of a form differ */
  step: number;
}
export const MESA_STYLES: Readonly<Record<MesaStyle, Style>> = {
  calm: {
    table: [
      [2, 2],
      [1, 1, 1],
    ],
    butte: [2, 2],
    step: 2,
  },
  middle: {
    table: [
      [3, 3],
      [2, 2, 2],
    ],
    butte: [3, 3],
    step: 3,
  },
  bold: {
    table: [
      [4, 4],
      [3, 3, 3],
    ],
    butte: [4, 4],
    step: 4,
  },
};

/** The seed of a world's mesa: a hash of the world seed, so no draw of generation's rng moves. */
export const mesaSeed = (seed: number) => 1 + Math.floor(hash2(seed, 10, 9173) * 1e6);

/** The wavelength of the noise that picks the mesa out of the desert, in tiles. */
const PATCH_SCALE = 60;
/** The noise above which desert is mesa: between a third and a half of all desert land. */
export const PATCH_LINE = 0.42;
/**
 * A patch is built on disks of this radius that are eligible all through (177 tiles each), so there
 * is no patch under 150 tiles and no crumb.
 */
export const PATCH_RADIUS = 7.5;
/** How many tiles a patch reaches from its disks into the narrow desert joined to it. */
const PATCH_SPREAD = 5;
/** How far mesaRegion reads around the tiles it answers for. */
export const REGION_REACH = 2 * Math.floor(PATCH_RADIUS) + PATCH_SPREAD;

/** Whether desert world tile (`wx`, `wy`) may be mesa, by the noise alone. */
export const mesaNoise = (wx: number, wy: number, seed: number) =>
  fbm(wx / PATCH_SCALE, wy / PATCH_SCALE, seed, 3) > PATCH_LINE;

/** The disk's half width on each of its rows, from the top. */
const DISK: readonly number[] = Array.from({ length: 2 * Math.floor(PATCH_RADIUS) + 1 }, (_, k) => {
  const dy = k - Math.floor(PATCH_RADIUS);
  return Math.floor(Math.sqrt(PATCH_RADIUS * PATCH_RADIUS - dy * dy));
});

/**
 * The mesa region on the tiles of `span` of a `w` x `h` plane, as 1s: the union of every disk of
 * PATCH_RADIUS whose tiles are all `eligible`, and the eligible tiles PATCH_SPREAD steps or fewer
 * from it, across tile sides over eligible tiles. Reads `eligible` REGION_REACH tiles around
 * `span`, which the plane must hold.
 */
export function mesaRegion(
  w: number,
  h: number,
  span: Span,
  eligible: (x: number, y: number) => boolean,
): Uint8Array {
  const r = Math.floor(PATCH_RADIUS);
  const x0 = Math.max(0, span.x0 - REGION_REACH);
  const y0 = Math.max(0, span.y0 - REGION_REACH);
  const x1 = Math.min(w, span.x1 + REGION_REACH);
  const y1 = Math.min(h, span.y1 + REGION_REACH);
  const bw = x1 - x0;
  const bh = y1 - y0;
  const out = new Uint8Array(w * h);
  if (bw <= 0 || bh <= 0) return out;
  // prefix sums along each row
  const sums = new Int32Array((bw + 1) * bh);
  let any = 0;
  for (let y = 0; y < bh; y++)
    for (let x = 0, at = y * (bw + 1); x < bw; x++, at++) {
      const v = eligible(x + x0, y + y0) ? 1 : 0;
      any |= v;
      sums[at + 1] = sums[at] + v;
    }
  if (!any) return out;
  const is = (i: number) => {
    const at = Math.floor(i / bw) * (bw + 1) + (i % bw);
    return sums[at + 1] > sums[at];
  };
  // the disks that are eligible all through, filled into `part`
  const part = new Uint8Array(bw * bh);
  for (let y = r; y < bh - r; y++)
    for (let x = r; x < bw - r; x++) {
      let all = true;
      for (let k = 0; all && k < DISK.length; k++) {
        const row = (y + k - r) * (bw + 1);
        all = sums[row + x + DISK[k] + 1] - sums[row + x - DISK[k]] === 2 * DISK[k] + 1;
      }
      if (!all) continue;
      for (let k = 0; k < DISK.length; k++) {
        const at = (y + k - r) * bw + x;
        part.fill(1, at - DISK[k], at + DISK[k] + 1);
      }
    }
  // then outward, a step at a time
  let front: number[] = [];
  for (let i = 0; i < part.length; i++) if (part[i]) front.push(i);
  for (let step = 0; step < PATCH_SPREAD; step++) {
    const next: number[] = [];
    const go = (n: number) => {
      if (!part[n] && is(n)) {
        part[n] = 1;
        next.push(n);
      }
    };
    for (const i of front) {
      const x = i % bw;
      if (x > 0) go(i - 1);
      if (x < bw - 1) go(i + 1);
      if (i >= bw) go(i - bw);
      if (i < bw * (bh - 1)) go(i + bw);
    }
    front = next;
  }
  for (let y = Math.max(y0, span.y0); y < Math.min(y1, span.y1); y++)
    for (let x = Math.max(x0, span.x0); x < Math.min(x1, span.x1); x++)
      if (part[(y - y0) * bw + x - x0]) out[y * w + x] = 1;
  return out;
}

/** The washes run this far apart, in tiles. */
const WASH_GAP = 48;
/** How far a wash swings to either side of its course, at most. */
const WASH_SWING = 14;

/** The rows washRow has answered for the seed last asked: a wash is asked for tile by tile. */
const rows = new Map<number, number>();
let rowsSeed = 0;

/** The row wash `k` runs through at world column `wx`. */
function washRow(k: number, wx: number, seed: number) {
  if (seed !== rowsSeed || rows.size > 1e5) {
    rows.clear();
    rowsSeed = seed;
  }
  const key = k * 2 ** 22 + wx;
  let row = rows.get(key);
  if (row === undefined) rows.set(key, (row = courseRow(k, wx, seed)));
  return row;
}

function courseRow(k: number, wx: number, seed: number) {
  const broad = fbm(wx / 26, k * 7.31, seed + 5, 3) - 0.5;
  const fine = valueNoise(wx / 5, k * 3.17, seed + 6) - 0.5;
  return Math.round(k * WASH_GAP + WASH_GAP / 2 + 2 * WASH_SWING * broad + 2.5 * fine);
}

/**
 * Whether the dry wash of the world with mesa seed `seed` (mesaSeed) runs through world tile
 * (`wx`, `wy`): a wandering line of tiles, joined side to side, for the painter. It is drawn on
 * mesa sand at level 0; no rock of a mesa form stands on it or beside it.
 */
export function washAt(wx: number, wy: number, seed: number): boolean {
  const near = Math.floor(wy / WASH_GAP);
  for (let k = near - 1; k <= near + 1; k++) {
    const a = washRow(k, wx, seed);
    const b = washRow(k, wx + 1, seed);
    if (wy >= Math.min(a, b) && wy <= Math.max(a, b)) return true;
  }
  return false;
}

/** The edge of a cell of the form grid, in tiles; every other row of cells is half a cell along. */
export const FORM_CELL = 22;
/** A form keeps this far inside its cell, so the floor between two is twice this wide or more. */
export const FORM_INSET = 2;
/** The clear tiles between two forms of a lobed style. */
const LOBED_GAP = 5;
/** The fewest tiles a form stands on. */
const FORM_LEAST = 4;

/** A form as levels over a square of `size` tiles from (`x`, `y`) of the world. */
interface Form {
  x: number;
  y: number;
  size: number;
  levels: Uint8Array;
}

/**
 * Lowers what is thinner than two tiles: each tile stands no higher than the highest 2 x 2 block
 * of the form that holds it stands all through.
 */
function trim(levels: Uint8Array, size: number) {
  const low = new Uint8Array(size * size);
  for (let y = 0; y < size - 1; y++)
    for (let x = 0, i = y * size; x < size - 1; x++, i++)
      low[i] = Math.min(levels[i], levels[i + 1], levels[i + size], levels[i + size + 1]);
  for (let y = 0; y < size; y++)
    for (let x = 0, i = y * size; x < size; x++, i++) {
      const block = Math.max(
        low[i],
        x > 0 ? low[i - 1] : 0,
        y > 0 ? low[i - size] : 0,
        x > 0 && y > 0 ? low[i - size - 1] : 0,
      );
      levels[i] = Math.min(levels[i], block);
    }
}

/** Keeps the largest piece of a form, its tiles joined by sides or corners. */
function largest(levels: Uint8Array, size: number) {
  const seen = new Uint8Array(levels.length);
  let best: number[] = [];
  for (let i = 0; i < levels.length; i++) {
    if (!levels[i] || seen[i]) continue;
    const piece = [i];
    seen[i] = 1;
    for (let head = 0; head < piece.length; head++) {
      const x = piece[head] % size;
      for (let dy = -size; dy <= size; dy += size)
        for (let dx = x > 0 ? -1 : 0; dx <= (x < size - 1 ? 1 : 0); dx++) {
          const n = piece[head] + dy + dx;
          if (n >= 0 && n < levels.length && levels[n] && !seen[n]) {
            seen[n] = 1;
            piece.push(n);
          }
        }
    }
    if (piece.length > best.length) best = piece;
  }
  const keep = new Set(best);
  for (let i = 0; i < levels.length; i++) if (!keep.has(i)) levels[i] = 0;
}

/** No tile more than `step` above a side of it, the outside of the form being 0. */
function relax(levels: Uint8Array, size: number, step: number) {
  for (let changed = true; changed;) {
    changed = false;
    for (let y = 0; y < size; y++)
      for (let x = 0, i = y * size; x < size; x++, i++) {
        const low = Math.min(
          x > 0 ? levels[i - 1] : 0,
          x < size - 1 ? levels[i + 1] : 0,
          y > 0 ? levels[i - size] : 0,
          y < size - 1 ? levels[i + size] : 0,
        );
        if (levels[i] > low + step) {
          levels[i] = low + step;
          changed = true;
        }
      }
  }
}

/**
 * A terraced hill of rock with radius `rx`, `ry` around (`cx`, `cy`): an outline with straight
 * sides and round corners, roughened by a noise, and a terrace for each step, `ledge` tiles in from
 * the one below.
 */
function terraces(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  steps: readonly number[],
  ledge: number,
  rough: number,
  seed: number,
  lobes = 0,
): Form {
  const x = Math.floor(cx - rx - 1);
  const y = Math.floor(cy - ry - 1);
  const size = Math.ceil(2 * Math.max(rx, ry)) + 3;
  const levels = new Uint8Array(size * size);
  const radius = Math.min(rx, ry);
  // where the lobes of an outline point, and how many there are
  const turn = 6.28 * hash2(x, y, seed + 7);
  const many = 3 + Math.floor(2 * hash2(x, y, seed + 8));
  for (let j = 0; j < size; j++)
    for (let i = 0; i < size; i++) {
      const wx = x + i;
      const wy = y + j;
      const dx = Math.abs(wx + 0.5 - cx) / rx;
      const dy = Math.abs(wy + 0.5 - cy) / ry;
      const d = (dx ** 3 + dy ** 3) ** (1 / 3);
      // so far out that no noise and no lobe brings it in
      if ((1 - d) * radius + rough / 2 + 0.6 * lobes * radius < 0) continue;
      // tiles inside the outline
      let depth = (1 - d) * radius + rough * (fbm(wx / 3.3, wy / 3.3, seed, 2) - 0.5);
      if (lobes) {
        const a = Math.atan2(wy + 0.5 - cy, wx + 0.5 - cx);
        depth += lobes * radius * (Math.sin(many * a + turn) - 0.4);
      }
      let level = 0;
      for (let k = 0; k < steps.length; k++) if (depth >= k * ledge) level += steps[k];
      levels[j * size + i] = level;
    }
  return { x, y, size, levels };
}

/** The kinds of form a cell holds, and the share of cells with each; the rest hold none. */
const TABLES = 0.72;
const BUTTES = 0.18;
const RISES = 0.1;
/** Where in its cell a butte is tried when the cell's own form finds no room, 0 to 1 each way. */
const SPOTS = [
  [0.2, 0.2],
  [0.8, 0.2],
  [0.2, 0.8],
  [0.8, 0.8],
  [0.5, 0.5],
] as const;

/**
 * The forms cell (`cx`, `cy`), whose first tile is world tile (`x0`, `y0`), may hold, the one it
 * would have first and the smaller ones it takes where that does not fit. None for an empty cell.
 */
function cellForms(
  cx: number,
  cy: number,
  x0: number,
  y0: number,
  style: Style,
  seed: number,
): (() => Form)[] {
  const roll = (k: number) => hash2(cx * 16 + k, cy, seed + 11);
  // a centre for radius `rx`, `ry` that keeps the form inside the cell
  const centre = (rx: number, ry: number, tx = roll(1), ty = roll(2)) => {
    const at = (r: number, t: number) => {
      const low = FORM_INSET + r + 0.5;
      return low + t * Math.max(0, FORM_CELL - 2 * low);
    };
    return [x0 + at(rx, tx), y0 + at(ry, ty)] as const;
  };
  const form = (
    rx: number,
    ry: number,
    steps: readonly number[],
    ledge: number,
    rough: number,
    spot?: readonly [number, number],
  ): Form => {
    const [px, py] = centre(rx, ry, spot?.[0], spot?.[1]);
    return terraces(px, py, rx, ry, steps, ledge, rough, seed + 12);
  };
  const butte = (r: number, spot?: readonly [number, number]) => () =>
    form(r, r, style.butte, 1, 0.8, spot);
  const elsewhere = SPOTS.map((spot) => butte(1.7, spot));
  const rise = (r: number) => () => form(r, r * (0.7 + 0.3 * roll(5)), [1, 1], 2, 2.4);
  const kind = roll(0);
  if (kind < TABLES) {
    const rx = 4.5 + 3.5 * roll(3);
    const ry = 4.5 + 3.5 * roll(4);
    const table = (k: number) => () => {
      const ax = Math.max(4.2, rx * k);
      const ay = Math.max(4.2, ry * k);
      const r = Math.min(ax, ay);
      // three terraces only where the top stays broad
      const steps = r >= 5.8 ? style.table[roll(6) < 0.5 ? 0 : 1] : style.table[0];
      return form(ax, ay, steps, Math.min(2, (0.55 * r) / (steps.length - 1)), 1.6);
    };
    return [table(1), table(0.7), ...elsewhere];
  }
  if (kind < TABLES + BUTTES) return [butte(1.3 + 0.9 * roll(3)), ...elsewhere];
  if (kind < TABLES + BUTTES + RISES) return [rise(3.5 + 3 * roll(3)), ...elsewhere];
  return [];
}

/** The side of a cell's room in a lobed style, from `left + LOBED_GAP - FORM_INSET`. */
const ROOM = FORM_CELL - LOBED_GAP;
/** A third level stands only where its top has this many tiles, with a 3 x 3 square among them. */
const TOP_LEAST = 9;
/** The share of its outline a lobed table keeps to count as whole, and the least it may keep. */
const WHOLE = 0.9;
const KEEP_LEAST = 0.75;

/** The tiles of `mask`, a ROOM x ROOM square, whose tread of `far` and `near` tiles lies in it. */
function inset(mask: Uint8Array, far: number, near: number) {
  const out = new Uint8Array(ROOM * ROOM);
  for (let y = 0; y < ROOM; y++)
    for (let x = 0; x < ROOM; x++) {
      let all = true;
      for (let b = -far; all && b <= near; b++)
        for (let a = -far; all && a <= near; a++) {
          // the outermost corners are left out, which rounds the level above
          if ((a === -far || a === near) && (b === -far || b === near)) continue;
          const i = x + a;
          const j = y + b;
          all = i >= 0 && j >= 0 && i < ROOM && j < ROOM && mask[j * ROOM + i] === 1;
        }
      if (all) out[y * ROOM + x] = 1;
    }
  return out;
}

/**
 * `mask` with no spike and no notch one tile wide, in its largest piece; a notch is filled only
 * from `within`.
 */
function smooth(mask: Uint8Array, within: Uint8Array) {
  const out = mask.slice();
  for (let pass = 0; pass < 4; pass++) {
    trim(out, ROOM);
    let filled = 0;
    for (let i = 0; i < out.length; i++) {
      if (out[i] || !within[i]) continue;
      const x = i % ROOM;
      const near =
        (x > 0 ? out[i - 1] : 0) +
        (x < ROOM - 1 ? out[i + 1] : 0) +
        (out[i - ROOM] ?? 0) +
        (out[i + ROOM] ?? 0);
      if (near >= 3) {
        out[i] = 1;
        filled++;
      }
    }
    if (!filled) break;
  }
  trim(out, ROOM);
  largest(out, ROOM);
  return out;
}

const tiles = (mask: Uint8Array) => mask.reduce((n, v) => n + v, 0);

/** Whether `mask` holds a 3 x 3 square. */
function broadEnough(mask: Uint8Array) {
  const core = inset(mask, 1, 1);
  // (inset leaves the corners out: ask for them here)
  return core.some(
    (v, i) =>
      !!v &&
      !!(mask[i - ROOM - 1] && mask[i - ROOM + 1] && mask[i + ROOM - 1] && mask[i + ROOM + 1]),
  );
}

/**
 * The level above `below`: where `ring`, the outline's own ring, is set, and a tread inside
 * `below`, two tiles wide where that still leaves what `fits` asks, else two toward the viewer
 * alone, else one. Null where none does.
 */
function above(below: Uint8Array, ring: Uint8Array, fits: (top: Uint8Array) => boolean) {
  for (const [far, near] of [
    [2, 2],
    [1, 2],
    [1, 1],
  ]) {
    const within = inset(below, far, near);
    const top = smooth(
      within.map((v, i) => v & ring[i]),
      within,
    );
    if (fits(top)) return top;
  }
  return null;
}

/**
 * An outline a lobed table may take: `make` gives it with its rings, each `ledge` tiles in from
 * the one before, as levels 1, 2 and 3. A `broad` one has two levels.
 */
interface Outline {
  broad: boolean;
  ledge: number;
  make: (ledge: number) => Form;
}

/**
 * A lobed table cut to the room whose first tile is world tile (`x0`, `y0`), `allowed` saying
 * where rock may stand. The outlines `outlines` gives are tried in turn, each moved or smaller
 * than the one before, and one that the free ground leaves whole is taken before one it cuts:
 * three levels if any outline holds them, else two. Null where none keeps KEEP_LEAST of itself.
 */
function lobedTable(
  x0: number,
  y0: number,
  allowed: Uint8Array,
  outlines: readonly Outline[],
  three: readonly number[],
  two: readonly number[],
): Form | null {
  interface Cut {
    foot: Uint8Array;
    mid: Uint8Array;
    top: Uint8Array | null;
    keep: number;
    steps: readonly number[];
  }
  let bestThree: Cut | null = null;
  let bestTwo: Cut | null = null;
  /** The ring of `form` from its level `k` up, in the room's tiles. */
  const ringOf = (form: Form, k: number) => {
    const ring = new Uint8Array(ROOM * ROOM);
    for (let j = 0; j < form.size; j++)
      for (let i = 0; i < form.size; i++) {
        const a = form.x + i - x0;
        const b = form.y + j - y0;
        if (form.levels[j * form.size + i] >= k && a >= 0 && b >= 0 && a < ROOM && b < ROOM)
          ring[b * ROOM + a] = 1;
      }
    return ring;
  };
  for (const { broad, ledge, make } of outlines) {
    const form = make(ledge);
    const raw = new Uint8Array(ROOM * ROOM);
    let whole = 0;
    for (let j = 0; j < form.size; j++)
      for (let i = 0; i < form.size; i++) {
        if (!form.levels[j * form.size + i]) continue;
        whole++;
        const a = form.x + i - x0;
        const b = form.y + j - y0;
        if (a >= 0 && b >= 0 && a < ROOM && b < ROOM && allowed[b * ROOM + a])
          raw[b * ROOM + a] = 1;
      }
    // no table keeps KEEP_LEAST of an outline this cut
    if (tiles(raw) < KEEP_LEAST * whole) continue;
    const foot = smooth(raw, allowed);
    const keep = tiles(foot) / whole;
    if (keep < KEEP_LEAST) continue;
    const score = Math.min(keep, WHOLE);
    // (a foot that holds no third level with treads of one tile holds none at all)
    if (
      !broad &&
      (!bestThree || score > bestThree.keep) &&
      roomyTop(inset(inset(foot, 1, 1), 1, 1))
    ) {
      // the rings as the outline has them, then closer in where the top would be too small
      for (const step of [ledge, 1.4, 1.1]) {
        const rings = step === ledge ? form : make(step);
        const mid = above(foot, ringOf(rings, 2), (t) => roomyTop(inset(t, 1, 1)));
        const top = mid && above(mid, ringOf(rings, 3), roomyTop);
        if (mid && top) {
          bestThree = { foot, mid, top, keep: score, steps: three };
          break;
        }
      }
    }
    if (bestThree?.keep === WHOLE) break;
    if (!bestTwo || score > bestTwo.keep) {
      const mid = above(foot, ringOf(form, 2), (t) => tiles(t) >= 4);
      if (mid) bestTwo = { foot, mid, top: null, keep: score, steps: two };
    }
    // a broad one stands as it is, if the ground leaves it whole
    if (broad && bestTwo?.keep === WHOLE) break;
  }
  const best = bestThree ?? bestTwo;
  if (!best) return null;
  const levels = new Uint8Array(ROOM * ROOM);
  const { foot, mid, top, steps } = best;
  for (let i = 0; i < levels.length; i++)
    if (top?.[i]) levels[i] = steps[0] + steps[1] + steps[2];
    else if (mid[i]) levels[i] = steps[0] + steps[1];
    else if (foot[i]) levels[i] = steps[0];
  return { x: x0, y: y0, size: ROOM, levels };
}

const roomyTop = (top: Uint8Array) => tiles(top) >= TOP_LEAST && broadEnough(top);

/**
 * What a cell of a lobed style holds: `outlines`, of which at most one table is made (lobedTable),
 * and `more`, slim buttes that stand wherever room is left.
 */
function lobedForms(
  cx: number,
  cy: number,
  x0: number,
  y0: number,
  style: Style,
  seed: number,
): { outlines: Outline[]; more: (() => Form)[] } {
  const roll = (k: number) => hash2(cx * 16 + k, cy, seed + 11);
  const slim = (k: number, tx: number, ty: number) => () => {
    const r = 2.4 + 0.8 * hash2(cx * 16 + k, cy, seed + 13);
    const low = FORM_INSET + r + 0.5;
    const along = (t: number) => low + t * Math.max(0, FORM_CELL - 2 * low);
    return terraces(x0 + along(tx), y0 + along(ty), r, r, style.butte, 1, 1, seed + 12, 0.05);
  };
  // tried all over the cell, corners first
  const more = [0, 1, 0.5, 0.25, 0.75].flatMap((ty, b) =>
    [0, 1, 0.5, 0.25, 0.75].map((tx, a) => slim(5 * b + a, tx, ty)),
  );
  if (roll(0) >= TABLES) return { outlines: [], more };
  const outline = (r: number, tx: number, ty: number, lobes: number) => (ledge: number) => {
    // in the room: LOBED_GAP - FORM_INSET from the first side, FORM_INSET from the last
    const low = LOBED_GAP - FORM_INSET + r;
    const span = Math.max(0, FORM_CELL - FORM_INSET - r - low);
    const [px, py] = [x0 + low + tx * span, y0 + low + ty * span];
    return terraces(px, py, r, r, [1, 1, 1], ledge, 1, seed + 12, lobes);
  };
  const spots = [
    [roll(1), roll(2)],
    [0.5, 0.5],
    [0, 0],
    [1, 0],
    [0, 1],
    [1, 1],
    [0.5, 0],
    [0, 0.5],
    [1, 0.5],
    [0.5, 1],
  ];
  const first = 6 + roll(3);
  const outlines = [first, 5.4, 4.6, 3.8].flatMap((r) =>
    spots.map(([tx, ty]) => ({
      broad: false,
      ledge: Math.min(2, 0.28 * r),
      make: outline(r, tx, ty, 0.13),
    })),
  );
  // now and then a broad one, of two levels
  if (roll(5) < 0.12)
    outlines.unshift({ broad: true, ledge: 2, make: outline(7.5, roll(1), roll(2), 0.04) });
  return { outlines, more };
}

/**
 * The levels of the mesa forms on the world tiles of the `w` x `h` rectangle from (`x0`, `y0`):
 * 0 where the floor is. A form is cut to the tiles `free` allows, so a canyon wall runs along a
 * river or the mesa's edge, and stands where FORM_LEAST tiles of it are left; `free` is asked of
 * tiles up to FORM_CELL outside the rectangle, and so is `taken`, on whose tiles no form stands.
 * With `tiers` a cell's table is a lobed one (lobedTable), moved or made smaller before it is
 * cut, of three levels where the free ground holds them.
 */
export function mesaForms(
  x0: number,
  y0: number,
  w: number,
  h: number,
  seed: number,
  style: MesaStyle,
  free: (wx: number, wy: number) => boolean,
  taken: (wx: number, wy: number) => boolean = () => false,
  tiers = false,
): Uint8Array {
  const out = new Uint8Array(w * h);
  const s = MESA_STYLES[style];
  for (let cy = Math.floor(y0 / FORM_CELL); cy * FORM_CELL < y0 + h; cy++) {
    const shift = cy & 1 ? FORM_CELL / 2 : 0;
    for (let cx = Math.floor((x0 - shift) / FORM_CELL); cx * FORM_CELL + shift < x0 + w; cx++) {
      const left = cx * FORM_CELL + shift;
      const top = cy * FORM_CELL;
      // a lobed style's forms stand LOBED_GAP apart, also from those of the cells beside
      const near = tiers ? LOBED_GAP - FORM_INSET : FORM_INSET;
      // whether world tile (wx, wy) may rise, for this cell
      const inside = (wx: number, wy: number) =>
        wx >= left + near &&
        wy >= top + near &&
        wx < left + FORM_CELL - FORM_INSET &&
        wy < top + FORM_CELL - FORM_INSET;
      // asked once a tile: a lobed style tries many forms over the same ground
      const asked = new Int8Array(FORM_CELL * FORM_CELL);
      const may = (wx: number, wy: number) => {
        if (!inside(wx, wy)) return false;
        const k = (wy - top) * FORM_CELL + wx - left;
        if (!asked[k]) asked[k] = free(wx, wy) ? 1 : -1;
        return asked[k] > 0;
      };
      /** The cell's tiles that have a form, in world tiles. */
      const stood: (readonly [number, number])[] = [];
      /** Stands the form `make` gives where it fits, `gap` clear of the rest; says whether it did. */
      const stand = (make: () => Form, gap: number) => {
        const { x, y, size, levels } = make();
        for (let j = 0; j < size; j++)
          for (let i = 0; i < size; i++) {
            const k = j * size + i;
            if (levels[k] && !may(x + i, y + j)) levels[k] = 0;
          }
        trim(levels, size);
        // a lobe cut off from its form would stand as a crumb beside it
        if (tiers) largest(levels, size);
        relax(levels, size, s.step);
        const tiles: (readonly [number, number])[] = [];
        for (let k = 0; k < levels.length; k++)
          if (levels[k]) tiles.push([x + (k % size), y + Math.floor(k / size)]);
        if (tiles.length < FORM_LEAST) return false;
        // a form keeps off a canyon's plateau, whole: a smaller one may fit beside it
        if (tiles.some(([wx, wy]) => taken(wx, wy))) return false;
        const close = ([wx, wy]: readonly [number, number]) =>
          stood.some(([a, b]) => Math.abs(a - wx) <= gap && Math.abs(b - wy) <= gap);
        if (gap && tiles.some(close)) return false;
        stood.push(...tiles);
        for (let j = 0; j < size; j++)
          for (let i = 0; i < size; i++) {
            const v = levels[j * size + i];
            const ox = x + i - x0;
            const oy = y + j - y0;
            if (v && ox >= 0 && oy >= 0 && ox < w && oy < h) out[oy * w + ox] = v;
          }
        return true;
      };
      if (tiers) {
        const { outlines, more } = lobedForms(cx, cy, left, top, s, seed);
        if (outlines.length) {
          const allowed = new Uint8Array(ROOM * ROOM);
          for (let j = 0; j < ROOM; j++)
            for (let i = 0; i < ROOM; i++) {
              const wx = left + near + i;
              const wy = top + near + j;
              if (may(wx, wy) && !taken(wx, wy)) allowed[j * ROOM + i] = 1;
            }
          const form =
            tiles(allowed) < 16
              ? null
              : lobedTable(left + near, top + near, allowed, outlines, s.table[1], s.table[0]);
          // where no lobed table fits at all, the table the cell has without tiers stands, cut as
          // ever
          if (!form || !stand(() => form, 0))
            cellForms(cx, cy, left, top, s, seed)
              .slice(0, 2)
              .some((make) => stand(make, 0));
        }
        for (const make of more) stand(make, LOBED_GAP);
      } else cellForms(cx, cy, left, top, s, seed).some((make) => stand(make, 0));
    }
  }
  return out;
}

/** The planes of generation's field layMesa reads and writes. */
export interface MesaField {
  w: number;
  h: number;
  /** world tile of the field's tile (0, 0) */
  originX: number;
  originY: number;
  terrain: Uint8Array;
  /** the biomes after the landform rules, and the climate under them */
  biome: Uint8Array;
  climate: Uint8Array;
  /** the generated levels */
  levels: Uint8Array;
}

/** What layMesa asks of the field besides its planes. */
export interface MesaGround {
  seed: number;
  style: MesaStyle;
  switches: Readonly<MesaSwitches>;
  /** the tiles no mesa comes into: the start chunk and the ring of chunks round it */
  keepOut: Span;
  /** the desert climate, before anything here, known REGION_REACH and more around the span */
  desert: (x: number, y: number) => boolean;
  /**
   * The desert climate of world tile (`wx`, `wy`) from its noise alone, anywhere: the edges of
   * `desert` differ a little, so only the choice of the canyons' places reads it.
   */
  hot: (wx: number, wy: number) => boolean;
  /** whether world tile (`wx`, `wy`) is water of the world's river plan, anywhere */
  planWet: (wx: number, wy: number) => boolean;
  /** names the world whose answers `hot` and `planWet` give */
  key: string;
  /** false for the mesa with no canyons, as worlds were made before them */
  canyons: boolean;
  /** the ground's height noise against the Rock line: above it no form stands */
  rocky: (x: number, y: number) => boolean;
  /** the seed of the world's massifs, whose ground keeps its shape */
  massifSeed: number;
  /** the mountains' levels: where one is above 0 the ground keeps its shape */
  raised: Uint8Array;
}

/** How far from water the ground keeps its shape, in tiles along either axis. */
export const MESA_DRY = 2;

/**
 * Lays the mesa over the tiles of `span` of generation's field:
 *
 * - the climate of every tile of the region (mesaRegion over the desert) becomes Mesa, and its
 *   biome with it where the biome was Desert: water, beach and mountain keep theirs;
 * - the floor is Sand at level 0, but for water and the ground MESA_DRY tiles from it, and the
 *   massifs' raised ground and mountains, which keep their terrain and level;
 * - the forms (mesaForms) rise from it: Rock where a neighbour is lower, Sand on the flat tops.
 *
 * Tiles outside the region are not touched. The planes must be true FORM_CELL + MESA_DRY tiles
 * around `span`, and `desert` REGION_REACH tiles further.
 *
 * A broad region may be a plateau with a canyon cut into it instead (canyon.ts); returns the plans
 * of those near the span.
 */
export function layMesa(f: MesaField, span: Span, g: MesaGround): CanyonPlan[] {
  const { w, h, originX, originY, terrain, biome, climate, levels } = f;
  const seed = mesaSeed(g.seed);
  const eligible = (x: number, y: number) => {
    const k = g.keepOut;
    if (x >= k.x0 && y >= k.y0 && x < k.x1 && y < k.y1) return false;
    return g.desert(x, y) && mesaNoise(x + originX, y + originY, seed);
  };
  const reach = grow(span, FORM_CELL);
  const region = mesaRegion(w, h, grow(reach, MESA_DRY), eligible);
  let any = false;
  for (let y = span.y0; y < span.y1 && !any; y++)
    for (let x = span.x0; x < span.x1 && !any; x++) any = region[y * w + x] === 1;
  if (!any) return [];
  const wet = (x: number, y: number) => {
    for (let dy = -MESA_DRY; dy <= MESA_DRY; dy++)
      for (let dx = -MESA_DRY; dx <= MESA_DRY; dx++)
        if (terrain[(y + dy) * w + x + dx] === Terrain.Water) return true;
    return false;
  };
  // asked five times a tile by `free`, so kept
  const lumps = new Int8Array(w * h);
  const massif = (wx: number, wy: number) => {
    const i = (wy - originY) * w + wx - originX;
    if (!lumps[i]) lumps[i] = massifAt(wx, wy, g.massifSeed) > MASSIF_LINE ? 1 : -1;
    return lumps[i] > 0;
  };
  // the tile and its neighbours in the region and clear of the washes
  const clear = (wx: number, wy: number) => {
    const x = wx - originX;
    const y = wy - originY;
    // the tile and its neighbours in the region: floor lies between a form and the desert
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        if (!region[(y + dy) * w + x + dx]) return false;
        if (washAt(wx + dx, wy + dy, seed)) return false;
      }
    return true;
  };
  const free = (wx: number, wy: number) => {
    const x = wx - originX;
    const y = wy - originY;
    if (!clear(wx, wy) || wet(x, y) || g.rocky(x, y)) return false;
    return !(
      massif(wx, wy) ||
      massif(wx - 2, wy) ||
      massif(wx + 2, wy) ||
      massif(wx, wy - 2) ||
      massif(wx, wy + 2)
    );
  };
  // the canyon regions near enough to shape a tile of the span or to keep a form off one
  const near = grow(span, FORM_CELL + CANYON_READ);
  const plans = g.canyons
    ? canyonPlans(
        near.x0 + originX,
        near.y0 + originY,
        near.x1 + originX,
        near.y1 + originY,
        seed,
        g.key,
        {
          hot: g.hot,
          mesa: (wx, wy) => mesaNoise(wx, wy, seed),
          keepOut: (wx, wy) => {
            const k = g.keepOut;
            const x = wx - originX;
            const y = wy - originY;
            return x >= k.x0 && y >= k.y0 && x < k.x1 && y < k.y1;
          },
          // (the plan reads the broad noise of massif and climate on every other tile)
          massif: (wx, wy) => massifAt(wx, wy, g.massifSeed) > MASSIF_LINE + MASSIF_HEART,
          wash: (wx, wy) => washAt(wx, wy, seed),
          wet: g.planWet,
          region: (pw, ph, ok) => mesaRegion(pw, ph, { x0: 0, y0: 0, x1: pw, y1: ph }, ok),
        },
      )
    : [];
  // the forms on the span and one tile around it, which the rims read
  // (hills settle over a wider margin, so that the map's edge tiles read what a wider map would)
  const pad = g.switches.hills ? HILL_PAD : 1;
  const fw = span.x1 - span.x0 + 2 * pad;
  const fh = span.y1 - span.y0 + 2 * pad;
  const fx = span.x0 - pad;
  const fy = span.y0 - pad;
  // the ground's levels as they are before the mesa is laid over them
  const natural = levels.slice();
  // what keeps its own level: whatever is not mesa region, water and its banks, mountain and ice.
  // Not the biome: a mountain's field is labelled on the map's own tiles only.
  const kept = (i: number) => {
    const t = terrain[i];
    if (!region[i] || t === Terrain.Water || t === Terrain.Mountain || t === Terrain.Ice)
      return true;
    return wet(i % w, Math.floor(i / w));
  };
  // a hill the massifs raised inside the mesa: it stands as a table does
  const tiered = g.switches.hills;
  const onHill = (x: number, y: number) => tiered && g.raised[y * w + x] > 0 && !kept(y * w + x);
  const taken = (wx: number, wy: number) => plans.some((p) => onCanyon(p, wx, wy, SHUT_GAP));
  const forms = mesaForms(
    fx + originX,
    fy + originY,
    fw,
    fh,
    seed,
    g.style,
    free,
    taken,
    g.switches.tiers,
  );
  const isWater = (wx: number, wy: number) =>
    terrain[(wy - originY) * w + wx - originX] === Terrain.Water;
  // (the hills look a little further for the walls they give way to)
  const more = tiered ? GAP + 1 : 0;
  const canyonWalls = canyonLevels(
    fx - more + originX,
    fy - more + originY,
    fw + 2 * more,
    fh + 2 * more,
    plans,
    MESA_STYLES[g.style].butte,
    {
      // the plateau stands back from the plain by 1 tile or 2
      free: (wx, wy) => {
        const x = wx - originX;
        const y = wy - originY;
        const back = valueNoise(wx / 7, wy / 7, seed + 21) > 0.5 ? 2 : 1;
        for (let dy = -back; dy <= back; dy++)
          for (let dx = -back; dx <= back; dx++) if (!region[(y + dy) * w + x + dx]) return false;
        // the plateau goes round what the massifs raised, and stands on their flat ground
        const i = y * w + x;
        return !(
          g.raised[i] ||
          terrain[i] === Terrain.Mountain ||
          washAt(wx, wy, seed) ||
          washAt(wx, wy - 1, seed) ||
          washAt(wx, wy + 1, seed)
        );
      },
      water: isWater,
    },
  );
  const plateau = (x: number, y: number) =>
    x < fx - more || y < fy - more || x >= fx + fw + more || y >= fy + fh + more
      ? 0
      : canyonWalls[(y - fy + more) * (fw + 2 * more) + x - fx + more];
  for (let y = fy; y < fy + fh; y++)
    for (let x = fx; x < fx + fw; x++)
      if (plateau(x, y)) forms[(y - fy) * fw + x - fx] = plateau(x, y);
  if (tiered) {
    const hills = hillLevels(
      fx + originX,
      fy + originY,
      fw,
      fh,
      MESA_STYLES[g.style].butte,
      (wx, wy) => {
        const x = wx - originX;
        const y = wy - originY;
        if (!onHill(x, y) || onFloor(plans, wx, wy, isWater)) return 0;
        return natural[y * w + x] < HILL_TOP ? 1 : 2;
      },
      (wx, wy) => plateau(wx - originX, wy - originY) > 0,
    );
    for (let i = 0; i < forms.length; i++) if (!forms[i]) forms[i] = hills[i];
  }
  // a hill's tiles by ground that keeps its level come within a step of it, by steps of 3 levels
  // and treads of 2 tiles
  for (let y = fy; y < fy + fh; y++)
    for (let x = fx; x < fx + fw; x++) {
      const j = (y - fy) * fw + x - fx;
      if (!onHill(x, y)) continue;
      // what the ground that keeps its level asks, and the most the flat floor near by bears
      let low = 0;
      let high = 255;
      let floor = 255;
      for (let dy = -HILL_REACH; dy <= HILL_REACH; dy++) {
        const across = HILL_REACH - Math.abs(dy);
        for (let dx = -across; dx <= across; dx++) {
          const n = (y + dy) * w + x + dx;
          const d = Math.abs(dx) + Math.abs(dy);
          if (!d) continue;
          if (!kept(n)) {
            if (!g.raised[n]) floor = Math.min(floor, 3 * d + 1);
            continue;
          }
          const give = 3 + 3 * Math.floor((d - 1) / 2);
          low = Math.max(low, 3 * Math.ceil((natural[n] - 1 - give) / 3));
          high = Math.min(high, natural[n] + 1 + give);
        }
      }
      let v = Math.max(low, Math.min(high, forms[j]));
      // ground that cannot have all of it stays as it was: only a tile lifted past its table
      // could stand too high over the floor
      if (low > high || (v > forms[j] && v > floor)) v = natural[y * w + x];
      forms[j] = v;
    }
  // and none is left more than 4 levels under a neighbour
  for (let pass = 0; tiered && pass < HILL_PAD - 1; pass++) {
    const was = forms.slice();
    for (let y = fy + 1; y < fy + fh - 1; y++)
      for (let x = fx + 1; x < fx + fw - 1; x++) {
        if (!onHill(x, y)) continue;
        const j = (y - fy) * fw + x - fx;
        for (const [dx, dy] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ]) {
          const n = (y + dy) * w + x + dx;
          const level = kept(n) ? natural[n] : was[j + dy * fw + dx];
          forms[j] = Math.max(forms[j], level - 4);
        }
      }
  }
  // a mountain stands in two rings of Rock (coverMountains), and a hill there stays rock
  const skirt = (x: number, y: number) => {
    for (let dy = -2; dy <= 2; dy++)
      for (let dx = -2; dx <= 2; dx++)
        if (terrain[(y + dy) * w + x + dx] === Terrain.Mountain) return true;
    return false;
  };
  for (let y = span.y0; y < span.y1; y++)
    for (let x = span.x0; x < span.x1; x++) {
      const i = y * w + x;
      if (!region[i]) continue;
      const ring = onHill(x, y) && terrain[i] === Terrain.Rock && skirt(x, y);
      climate[i] = Biome.Mesa;
      // (a hill folded into a table is the mesa's rock, whatever its mountain made of it)
      if (biome[i] === Biome.Desert || onHill(x, y)) biome[i] = Biome.Mesa;
      const j = (y - fy) * fw + x - fx;
      const v = forms[j];
      if (v) {
        let rim = false;
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++) if (forms[j + dy * fw + dx] < v) rim = true;
        terrain[i] = rim || ring ? Terrain.Rock : Terrain.Sand;
        levels[i] = v;
        continue;
      }
      const t = terrain[i];
      if (t === Terrain.Water || t === Terrain.Mountain || t === Terrain.Ice) continue;
      if (biome[i] !== Biome.Mesa || (!tiered && g.raised[i]) || wet(x, y)) continue;
      terrain[i] = ring ? Terrain.Rock : Terrain.Sand;
      levels[i] = 0;
    }
  return plans;
}

/** The height from which a hill of the mesa has a table's upper step, not its foot alone. */
const HILL_TOP = 5;
/** The margin round the span the hills are laid on. */
const HILL_PAD = 3;
/** How far a hill's tile looks for ground that keeps its level. */
const HILL_REACH = 7;

/** How far above MASSIF_LINE a massif counts as raised in a canyon's plan. */
const MASSIF_HEART = 0.05;

/** How far from a canyon's plateau the other forms stand. */
const SHUT_GAP = 4;

/** `s` grown by `d` tiles on every side. */
const grow = (s: Span, d: number): Span => ({
  x0: s.x0 - d,
  y0: s.y0 - d,
  x1: s.x1 + d,
  y1: s.y1 + d,
});
