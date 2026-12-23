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
 * The radius of the rounded corner, tiles: the shore at a corner cuts in this far and curves back
 * to the outline over this many tiles along each edge, so the map is no sharp-cornered diamond.
 */
export const CORNER_RADIUS = 4;
/**
 * How far the shore itself (where the sea's solid colour ends and the layers begin) lies in from the
 * map's outline at most, in tiles: at a rounded corner, the radius; along an edge the swell's 1.3
 * and an inlet's 1.3 over it, and the ripple.
 */
export const COAST_WOBBLE = 4;
/** Of that, what the slow swell alone reaches: a broad bay. */
const SWELL = 1.3;
/** What an inlet adds to the swell where one cuts in, tiles. */
const INLET = 1.3;
/** The ripple on the shore: the ragged line of small headlands, tiles either way. */
const RIPPLE = 0.14;
/**
 * Tiles in from the outline the coast reaches at most, the shore and the deepest layer past it:
 * the ground this near the edge moving means the coast is painted again (`moveCoast`,
 * worldRenderer.ts).
 */
export const COAST_TILES = Math.ceil(COAST_WOBBLE + COAST_LAYERS[0][0]);
/**
 * Tiles the solid sea colour reaches out past the outline. The painted ground's last pixels lie up
 * to a pixel or two beyond it, past where any layer begins, and showed there as a pale dotted
 * hairline on the sea side of the sand.
 */
export const COAST_OVERLAP = 0.14;
/**
 * Tiles in from the outline that shallow water stands on even where the shore lies on it, `t` tiles
 * along an edge: past the outline there is no painted ground for a clear edge to show, so the water
 * has to be its own by there. Under a tile, so the last row of tiles still reads as land, and it is.
 */
export function coastShallows(t: number, seed: number): number {
  const n = (surfaceNoise(t * 0.5, seed * 9.7, 991) - 0.3) / 0.4;
  return 0.36 + 0.44 * Math.max(0, Math.min(1, n));
}
/** Tiles from a corner, past the rounding, over which the bays and inlets come in. */
const CORNER_TAPER = 3;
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

const unit = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

/**
 * How far in from the outline the shore lies `t` tiles along an edge of `length` tiles, 0 to
 * COAST_WOBBLE: a slow swell over some ten tiles, inlets every few tiles that cut in up to a tile
 * further with headlands between them, and a fine ripple on the line, so the coast is no ruler line
 * from one corner to the next. At a corner it is the arc of a circle of CORNER_RADIUS tiles, and
 * the bays come in past it. A pure function of its arguments, so the coast is the same every time
 * it is painted.
 */
export function coastShore(t: number, length: number, seed: number): number {
  const swell =
      0.7 * surfaceNoise(t * 0.08, seed * 4.9, 953) + 0.3 * surfaceNoise(t * 0.21, seed * 7.3, 959),
    inlet = unit((surfaceNoise(t * 0.13, seed * 6.1, 967) - 0.55) / 0.42),
    ripple = surfaceNoise(t * 1.9, seed * 8.3, 971) * 2 - 1;
  const along = Math.min(t, length - t),
    taper = unit((along - CORNER_RADIUS) / CORNER_TAPER);
  const shore = SWELL * unit((swell - 0.25) / 0.5) + INLET * inlet + RIPPLE * ripple;
  // the corner's arc: R at the corner itself, back to the outline R tiles along the edge
  const arc =
    along >= CORNER_RADIUS
      ? 0
      : CORNER_RADIUS - Math.sqrt(CORNER_RADIUS ** 2 - (CORNER_RADIUS - along) ** 2);
  return Math.min(COAST_WOBBLE, Math.max(arc, Math.max(0, shore) * taper));
}

/**
 * Whether the map point (x, y), tiles, lies under the sea of the coast: closer to the outline than
 * the shore is and `margin` tiles past it, where the shallows still run over the ground: a tree or a
 * flower there would stand in the sea, and one on the very rim hangs over it.
 */
export function seaCovers(x: number, y: number, w: number, h: number, margin = 0.6): boolean {
  // too far in from every edge for any shore to reach
  if (Math.min(x + 0.5, y + 0.5, w - 0.5 - x, h - 0.5 - y) >= COAST_WOBBLE + margin) return false;
  // each edge as paintCoast has it: the tiles along it, how far in the point is, the edge's length
  const edges: [number, number, number][] = [
    [x + 0.5, y + 0.5, w],
    [x + 0.5, h - 0.5 - y, w],
    [y + 0.5, x + 0.5, h],
    [y + 0.5, w - 0.5 - x, h],
  ];
  return edges.some(
    ([t, depth, length], edge) =>
      depth < coastShore(t, length, edge) + margin ||
      // no tree stands in the shallows either
      (margin > 0 && depth < coastShallows(t, edge)),
  );
}

/**
 * Whether the tile (x, y) is not wholly land: the sea of the coast covers its middle or one of its
 * corners, so a rounded corner of the map hides part of it. Nothing is built on such a tile.
 */
export function tileUnderSea(x: number, y: number, w: number, h: number): boolean {
  if (Math.min(x, y, w - 1 - x, h - 1 - y) >= COAST_WOBBLE + 1) return false;
  return [
    [0.5, 0.5],
    [0, 0],
    [1, 0],
    [0, 1],
    [1, 1],
  ].some(([dx, dy]) => seaCovers(x + dx, y + dy, w, h, 0));
}

/**
 * Tiles in from the outline over which the waves of open water die down to the calm colour of the
 * sea past the map. Stopped at the shore alone they ended along a ruler line.
 */
export const CALM_TILES = 6;
/** The layers that calm the water, and the alpha of each: together they leave a tenth of a wave. */
const CALM_LAYERS = 9;
const CALM_ALPHA = 0.23;
/** Tiles of water left as they are before a shore, so none of the calm lies on land. */
const CALM_CLEAR = 1.2;

/**
 * How far in from the outline the calm may reach `t` tiles along an edge, 0 to CALM_TILES: to a
 * little before the first land on the way in, here and a tile to either side. `water(along, depth)`
 * says whether that tile, counted from the edge's start and from the outline, is open water.
 */
export function calmReach(
  t: number,
  length: number,
  water: (along: number, depth: number) => boolean,
): number {
  let reach = CALM_TILES;
  for (let a = Math.floor(t - 1); a <= Math.floor(t + 1); a++) {
    if (a < 0 || a >= length) continue;
    let depth = 0;
    while (depth < CALM_TILES + 2 && water(a, depth)) depth++;
    // the nearer the column, the more its land counts
    const beside = Math.max(0, Math.abs(a + 0.5 - t) - 0.5);
    reach = Math.min(reach, Math.max(0, depth - CALM_CLEAR) + beside * CALM_TILES);
  }
  return reach;
}

/**
 * An irregular coast of shallows along the map's four edges, over the painted ground and under what
 * stands on it, so the land does not stop at a ruler line: the edge strip past it starts from the
 * same colour. It follows the ground: `lift` gives the screen offset of the ground at a tile point
 * of the map, and `water` whether a tile is open water, whose waves die down toward the edge.
 */
export function paintCoast(
  g: Graphics,
  w: number,
  h: number,
  lift: (x: number, y: number) => number,
  water: (x: number, y: number) => boolean = () => false,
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
    // the sea: solid from just past the outline to the shore, which wanders in from it
    const out: number[] = [],
      shore: number[][] = [];
    for (let t = 0; t <= e.length; t += COAST_STEP) {
      out.push(...at(t, -COAST_OVERLAP));
      shore.push(at(t, coastShore(t, e.length, edge)));
    }
    g.poly([...out, ...shore.slice().reverse().flat()]).fill({ color: COAST_COLOR });
    const calm: number[] = [],
      open = (along: number, depth: number) =>
        water(
          e.x + e.ax * (along + 0.5) + e.ix * (depth + 0.5),
          e.y + e.ay * (along + 0.5) + e.iy * (depth + 0.5),
        );
    for (let t = 0; t <= e.length; t += COAST_STEP) calm.push(calmReach(t, e.length, open));
    for (let layer = 0; layer < CALM_LAYERS; layer++) {
      const share = (layer + 1) / CALM_LAYERS,
        near: number[] = [],
        far: number[][] = [];
      for (let n = 0, t = 0; t <= e.length; n++, t += COAST_STEP) {
        const shore = coastShore(t, e.length, edge),
          // each layer wanders by itself, so no two of them end along one line
          wander = 0.55 + 0.9 * surfaceNoise(t * 0.34, edge * 9.1 + layer * 2.3, 977);
        near.push(...at(t, shore));
        far.push(at(t, shore + Math.max(0, calm[n] - shore) * Math.min(1, share * wander)));
      }
      g.poly([...near, ...far.reverse().flat()]).fill({ color: COAST_COLOR, alpha: CALM_ALPHA });
    }
    COAST_LAYERS.forEach(([reach, alpha], layer) => {
      const near: number[] = [],
        far: number[][] = [];
      for (let t = 0; t <= e.length; t += COAST_STEP) {
        const shore = coastShore(t, e.length, edge);
        near.push(...at(t, shore));
        far.push(at(t, shore + reach * coastReach(t, edge * COAST_LAYERS.length + layer)));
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
