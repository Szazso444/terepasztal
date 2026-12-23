import { Terrain } from '../../world/tiles';
import type { LandscapeMap } from '../landscapeModel';

/**
 * How open each shore lies to the waves, and how much sand it has for them to run up: a small
 * picture the surf reads (surf.ts), one texel a tile, worked out once from the terrain.
 *
 * r     how far open water runs from here, over all directions, 0 to 1
 * g, b  which way it runs further than the other, a vector in tiles (0.5 is 0). The reach toward
 *       a unit vector v is about r + dot(gb * 2 - 1, v): one lookup answers for any wind
 * a     1 on sand, 0 elsewhere
 */
/** Tiles upwind past which open water makes no bigger waves. */
export const FETCH = 9;
const WAYS = 16;
/** Tiles out from a shore the picture is worked out for: a wave reads it at the shore itself. */
const BAND = 2;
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

export function shoreExposure(map: LandscapeMap): Uint8Array {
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
  // the land beside takes what its water has, and it all runs into one another
  for (let round = 0; round < 3; round++) {
    const was = known.slice(),
      had = open.slice();
    for (let i = 0; i < n; i++) {
      if (round === 2 ? !was[i] : was[i]) continue;
      let count = round === 2 ? 2 : 0;
      const sum = [had[i * 3] * count, had[i * 3 + 1] * count, had[i * 3 + 2] * count];
      beside(i, (k) => {
        if (!was[k]) return;
        count++;
        for (let c = 0; c < 3; c++) sum[c] += had[k * 3 + c];
      });
      if (!count) continue;
      known[i] = 1;
      for (let c = 0; c < 3; c++) open[i * 3 + c] = sum[c] / count;
    }
  }
  const out = new Uint8Array(n * 4),
    byte = (v: number) => Math.round(Math.max(0, Math.min(1, v)) * 255);
  for (let i = 0; i < n; i++) {
    out[i * 4] = byte(open[i * 3]);
    out[i * 4 + 1] = byte(0.5 + open[i * 3 + 1] / 2);
    out[i * 4 + 2] = byte(0.5 + open[i * 3 + 2] / 2);
    out[i * 4 + 3] = terrain[i] === Terrain.Sand ? 255 : 0;
  }
  return out;
}
