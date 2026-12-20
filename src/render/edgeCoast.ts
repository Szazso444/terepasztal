import { Graphics } from 'pixi.js';
import { tileToWorld } from '../engine/iso';
import { SEA_RGB } from './edgeStripMesh';
import { surfaceNoise } from './terrainMaterials';

/** The sea's colour beside the map, as the edge strip has it at the edge. */
export const COAST_COLOR = (SEA_RGB[0] << 16) | (SEA_RGB[1] << 8) | SEA_RGB[2];

/**
 * The coast's layers, how far each reaches in over the map at most, in tiles, and its alpha. One
 * over the other they all but cover the edge itself and thin out unevenly inland.
 */
export const COAST_LAYERS: readonly (readonly [number, number])[] = [
  [1.4, 0.18],
  [1.0, 0.25],
  [0.7, 0.45],
  [0.42, 0.8],
];
/** Tiles between two points of the coast's outline: about four world pixels. */
const COAST_STEP = 0.125;
/**
 * World pixels of the line over the seam at the two lower edges, centred on the map's outline. The
 * ground's last rows are painted in alternate pixels, and where the coast is thin (a headland) they
 * show through it as a dashed line: the half of the line over the ground hides them.
 */
const SEAM_WIDTH = 10;

/**
 * The share of a layer's reach the coast has `t` tiles along an edge, 0.15 to 1: slow bays and
 * headlands with a finer ragged line on them.
 */
export function coastReach(t: number, seed: number): number {
  const bay = Math.max(0, Math.min(1, (surfaceNoise(t * 0.45, seed * 3.7, 941) - 0.5) * 2 + 0.5));
  return 0.15 + 0.65 * bay + 0.2 * surfaceNoise(t * 2.6, seed * 5.3, 947);
}

/**
 * An irregular coast of shallows along the map's four edges, over the painted ground and under what
 * stands on it, so the land does not stop at a ruler line: the edge strip past it starts from the
 * same colour. It follows the ground: `lift` gives the screen offset of the ground at a tile point
 * of the map.
 */
export function paintCoast(
  g: Graphics,
  w: number,
  h: number,
  lift: (x: number, y: number) => number,
): Graphics {
  g.label = 'coast';
  g.clear();
  // each edge: its start, the step along it and the step inward, in tiles, and its length
  const edges = [
    { x: -0.5, y: -0.5, ax: 1, ay: 0, ix: 0, iy: 1, length: w },
    { x: -0.5, y: h - 0.5, ax: 1, ay: 0, ix: 0, iy: -1, length: w },
    { x: -0.5, y: -0.5, ax: 0, ay: 1, ix: 1, iy: 0, length: h },
    { x: w - 0.5, y: -0.5, ax: 0, ay: 1, ix: -1, iy: 0, length: h },
  ];
  const clampX = (x: number) => Math.max(-0.5, Math.min(w - 0.5001, x)),
    clampY = (y: number) => Math.max(-0.5, Math.min(h - 0.5001, y));
  edges.forEach((e, edge) => {
    const at = (t: number, inward: number) => {
      const x = e.x + e.ax * t + e.ix * inward,
        y = e.y + e.ay * t + e.iy * inward,
        p = tileToWorld(x, y);
      return [p.x, p.y + lift(clampX(x), clampY(y))];
    };
    COAST_LAYERS.forEach(([reach, alpha], layer) => {
      const near: number[] = [],
        far: number[][] = [];
      for (let t = 0; t <= e.length; t += COAST_STEP) {
        near.push(...at(t, 0));
        far.push(at(t, reach * coastReach(t, edge * COAST_LAYERS.length + layer)));
      }
      g.poly([...near, ...far.reverse().flat()]).fill({ color: COAST_COLOR, alpha });
    });
  });
  // Past the lower edges the strip lies over the map, cut at the outline, and the painted ground's
  // last pixels stop short of the cut: unfilled, the seam shows as a dashed line along the sea.
  const left = tileToWorld(-0.5, h - 0.5),
    bottom = tileToWorld(w - 0.5, h - 0.5),
    right = tileToWorld(w - 0.5, -0.5);
  g.moveTo(left.x, left.y)
    .lineTo(bottom.x, bottom.y)
    .lineTo(right.x, right.y)
    .stroke({ width: SEAM_WIDTH, color: COAST_COLOR });
  g.eventMode = 'none';
  return g;
}
