import { Biome, Terrain } from '../../world/tiles';
import { COAST_SHALLOWS, COAST_WOBBLE, coastShore } from '../edgeCoast';
import type { LandscapeMap } from '../landscapeModel';
import { surfaceNoise } from '../terrainMaterials';
import { FIELD_RES, WAY_RES, type WaterField } from './field';

/**
 * The sea round the map: the water's drawing goes on EDGE_SEA tiles past the map's outline and
 * thins out over the dark sea of the edge strip (edgeStripMesh.ts), and the coast along the outline
 * (edgeCoast.ts) is a shore like any other, with its shallows and its bottom. For that the field is
 * worked out on the map with a rim of sea round it.
 */
export const EDGE_SEA = 7;
/** Tiles past the outline from which the drawing thins out. */
export const EDGE_THINS = 1.5;
/**
 * The least the coast lies in from the outline, in tiles, and what it wanders on top of that: past
 * the outline there is no painted ground for a clear edge to show, so the water has to be its own
 * by there. Under a tile, so the last row of tiles still reads as land.
 */
const COAST_LEAST = 0.36,
  COAST_WANDER = COAST_SHALLOWS - COAST_LEAST;

/** `map` with `rim` tiles of sea round it. */
export function rimmed(map: LandscapeMap, rim = EDGE_SEA): LandscapeMap {
  const { w, h } = map,
    W = w + 2 * rim,
    H = h + 2 * rim,
    out = { ...map } as LandscapeMap & Record<string, unknown>,
    from = map as unknown as Record<string, unknown>;
  for (const key in from) {
    const plane = from[key];
    if (!ArrayBuffer.isView(plane) || (plane as Uint8Array).length !== w * h) continue;
    const old = plane as Uint8Array,
      wide = new (old.constructor as Uint8ArrayConstructor)(W * H);
    if (key === 'terrain') wide.fill(Terrain.Water);
    else if (key === 'biome') wide.fill(Biome.Ocean);
    for (let y = 0; y < h; y++) wide.set(old.subarray(y * w, (y + 1) * w), (y + rim) * W + rim);
    (out as Record<string, unknown>)[key] = wide;
  }
  out.w = W;
  out.h = H;
  out.originX = map.originX - rim;
  out.originY = map.originY - rim;
  return out;
}

/**
 * How far out from the coast along the outline of a `w` x `h` map the point lies, in tiles: above 0
 * in the sea, below it on the land.
 */
export function coastSide(x: number, y: number, w: number, h: number): number {
  let most = -Infinity;
  const look = (along: number, inward: number, length: number, edge: number) => {
    // no coast reaches this far in
    if (inward > COAST_WOBBLE + 1) return;
    const t = Math.max(0, Math.min(length, along));
    const n = (surfaceNoise(t * 0.5, edge * 9.7, 991) - 0.3) / 0.4,
      least = COAST_LEAST + COAST_WANDER * Math.max(0, Math.min(1, n));
    most = Math.max(most, Math.max(least, coastShore(t, length, edge)) - inward);
  };
  look(x + 0.5, y + 0.5, w, 0);
  look(x + 0.5, h - 0.5 - y, w, 1);
  look(y + 0.5, x + 0.5, h, 2);
  look(y + 0.5, w - 0.5 - x, h, 3);
  return most;
}

/** The part of a field on a rimmed map that is the map's own: what the parts read by map tile. */
export function withoutRim(field: WaterField, rim = EDGE_SEA): WaterField {
  const w = field.w - 2 * rim,
    h = field.h - 2 * rim,
    cut = (plane: Uint8Array, res: number) => {
      const out = new Uint8Array(w * h * res * res * 4),
        row = w * res * 4;
      for (let y = 0; y < h * res; y++) {
        const at = ((y + rim * res) * field.w * res + rim * res) * 4;
        out.set(plane.subarray(at, at + row), y * row);
      }
      return out;
    };
  return {
    w,
    h,
    near: cut(field.near, FIELD_RES),
    lie: cut(field.lie, FIELD_RES),
    way: cut(field.way, WAY_RES),
  };
}
