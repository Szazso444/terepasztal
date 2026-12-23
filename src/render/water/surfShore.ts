import { Terrain } from '../../world/tiles';
import type { LandscapeMap } from '../landscapeModel';
import { FAR, FIELD_RES, NEAR, type WaterField } from './field';

/**
 * How open each shore lies to the waves, and how far off it is with its corners rounded: a small
 * picture the surf reads (surf.ts), SURF_RES texels a tile, worked out once from the terrain.
 *
 * r     how far open water runs from the shore near here, over all directions, 0 to 1
 * g, b  which way it runs further than the other, a vector in tiles (0.5 is 0). The reach toward
 *       a unit vector v is about r + dot(gb * 2 - 1, v): one lookup answers for any wind
 * a     the way to the shore line, blurred over about a tile, so that no ridge lies midway between
 *       two shores where the fronts of a wave would meet in a point: (a * SOFT_SPAN - SOFT_LAND)
 *       tiles, more on the water
 */
export const SURF_RES = 2;
export const SOFT_LAND = 1.5,
  SOFT_SPAN = 8;
/** Tiles upwind past which open water makes no bigger waves. */
export const FETCH = 9;
const WAYS = 16;
/** Tiles out from a shore the picture is worked out for: a wave reads it at the shore itself. */
const BAND = 2;
/** Tiles the answer is handed on, over the land and out to where a wave is first seen. */
const SPREAD = 6;
/** The tiles from here out along each way, in turn. */
const STEPS = Array.from({ length: WAYS }, (_, k) => {
  const a = (k / WAYS) * Math.PI * 2,
    x = Math.cos(a),
    y = Math.sin(a);
  return {
    x,
    y,
    at: Int8Array.from({ length: FETCH * 2 }, (_, i) =>
      Math.round((i % 2 ? y : x) * ((i >> 1) + 1)),
    ),
  };
});

export function shoreExposure(map: LandscapeMap, field: Pick<WaterField, 'near'>): Uint8Array {
  const { w, h, terrain } = map,
    n = w * h,
    water = (i: number) => terrain[i] === Terrain.Water && !map.flowDir?.[i],
    open = new Float32Array(n * 3),
    known = new Uint8Array(n);
  // the still water near a shore
  const near = new Uint8Array(n);
  let edge: number[] = [];
  const beside = (i: number, visit: (k: number) => void) => {
    const x = i % w;
    if (x) visit(i - 1);
    if (x + 1 < w) visit(i + 1);
    if (i >= w) visit(i - w);
    if (i + w < n) visit(i + w);
  };
  for (let i = 0; i < n; i++) if (!water(i)) edge.push(i);
  for (let d = 0; d < BAND; d++) {
    const out: number[] = [];
    for (const i of edge)
      beside(i, (k) => {
        if (near[k] || !water(k)) return;
        near[k] = 1;
        out.push(k);
      });
    edge = out;
  }
  for (let i = 0; i < n; i++) {
    if (!near[i]) continue;
    const x = i % w,
      y = (i - x) / w;
    for (const way of STEPS) {
      let far = 0;
      for (; far < FETCH; far++) {
        const u = x + way.at[far * 2],
          v = y + way.at[far * 2 + 1];
        // the sea goes on past the edge of the map
        if (u < 0 || v < 0 || u >= w || v >= h) far = FETCH;
        else if (!water(v * w + u)) break;
      }
      const f = Math.min(1, far / FETCH) / WAYS;
      open[i * 3] += f;
      open[i * 3 + 1] += 2 * f * way.x;
      open[i * 3 + 2] += 2 * f * way.y;
    }
    known[i] = 1;
  }
  // the land beside and the water further out take what their shore has, and it all runs together
  for (let round = 0; round < SPREAD + 2; round++) {
    const last = round >= SPREAD,
      was = known.slice(),
      had = open.slice();
    for (let i = 0; i < n; i++) {
      if (last ? !was[i] : was[i]) continue;
      let count = last ? 2 : 0;
      const o = i * 3;
      let a = had[o] * count,
        b = had[o + 1] * count,
        c = had[o + 2] * count;
      const x = i % w;
      for (let side = 0; side < 4; side++) {
        const k =
          side === 0
            ? x
              ? i - 1
              : -1
            : side === 1
              ? x + 1 < w
                ? i + 1
                : -1
              : side === 2
                ? i - w
                : i + w;
        if (k < 0 || k >= n || !was[k]) continue;
        count++;
        a += had[k * 3];
        b += had[k * 3 + 1];
        c += had[k * 3 + 2];
      }
      if (!count) continue;
      known[i] = 1;
      open[o] = a / count;
      open[o + 1] = b / count;
      open[o + 2] = c / count;
    }
  }
  const W = w * SURF_RES,
    H = h * SURF_RES,
    soft = softDistance(field.near, w, W, H),
    out = new Uint8Array(W * H * 4),
    byte = (v: number) => Math.round(Math.max(0, Math.min(1, v)) * 255);
  for (let j = 0; j < H; j++)
    for (let i = 0; i < W; i++) {
      // between the middles of the tiles
      const gx = Math.max(0, Math.min(w - 1.001, (i + 0.5) / SURF_RES - 0.5)),
        gy = Math.max(0, Math.min(h - 1.001, (j + 0.5) / SURF_RES - 0.5)),
        ix = Math.floor(gx),
        iy = Math.floor(gy),
        u = gx - ix,
        v = gy - iy,
        k = (iy * w + ix) * 3,
        o = (j * W + i) * 4;
      for (let c = 0; c < 3; c++) {
        const value =
          (open[k + c] * (1 - u) + open[k + 3 + c] * u) * (1 - v) +
          (open[k + w * 3 + c] * (1 - u) + open[k + w * 3 + 3 + c] * u) * v;
        out[o + c] = byte(c ? 0.5 + value / 2 : value);
      }
      out[o + 3] = byte((soft[j * W + i] + SOFT_LAND) / SOFT_SPAN);
    }
  return out;
}

/** The signed distance of the field at SURF_RES a tile, three box blurs of three cells each way. */
function softDistance(near: Uint8Array, w: number, W: number, H: number): Float32Array {
  const step = FIELD_RES / SURF_RES;
  let from: Float32Array = new Float32Array(W * H),
    to: Float32Array = new Float32Array(W * H);
  for (let j = 0; j < H; j++)
    for (let i = 0; i < W; i++) {
      const k = ((j * step + (step >> 1)) * w * FIELD_RES + i * step + (step >> 1)) * 4,
        line = (near[k] / 255 - 0.5) * 2 * NEAR;
      from[j * W + i] = line < NEAR - 0.05 ? line : Math.max(line, (near[k + 1] / 255) * FAR);
    }
  for (let pass = 0; pass < 6; pass++) {
    const along = pass % 2 ? W : 1,
      count = pass % 2 ? H : W;
    for (let k = 0; k < W * H; k++) {
      const at = pass % 2 ? Math.floor(k / W) : k % W;
      to[k] = (from[at ? k - along : k] + from[k] + from[at + 1 < count ? k + along : k]) / 3;
    }
    [from, to] = [to, from];
  }
  return from;
}
