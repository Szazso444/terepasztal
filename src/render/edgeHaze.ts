import { FillGradient, Graphics } from 'pixi.js';
import { tileToWorld } from '../engine/iso';

/** How far in from the map's edge the haze reaches, in tiles, and its colour and strength there. */
export const HAZE_TILES = 8;
export const HAZE_COLOR = 0x1a3a4e;
export const HAZE_ALPHA = 0.85;

/**
 * A band of sea haze laid along each of the map's four edges, strongest at the edge and gone
 * HAZE_TILES in: the land stops in a mist over the water beyond it rather than at a ruler line.
 * Drawn once; the gradient runs across the edge, in world pixels.
 */
export function buildEdgeHaze(w: number, h: number): Graphics {
  const g = new Graphics();
  // the gradient is a canvas; with none (the tests run under Node) there is no haze
  if (typeof document === 'undefined') return g;
  const b = 0.5,
    d = HAZE_TILES,
    edges: [number, number, number, number, number, number][] = [
      // x0, y0, x1, y1 along the edge, then the inward step (dx, dy) in tiles
      [-b, -b, w - b, -b, 0, -d],
      [-b, h - b, w - b, h - b, 0, d],
      [-b, -b, -b, h - b, -d, 0],
      [w - b, -b, w - b, h - b, d, 0],
    ];
  for (const [x0, y0, x1, y1, dx, dy] of edges) {
    const a = tileToWorld(x0, y0),
      c = tileToWorld(x1, y1),
      a2 = tileToWorld(x0 + dx, y0 + dy),
      c2 = tileToWorld(x1 + dx, y1 + dy),
      mid = tileToWorld((x0 + x1) / 2, (y0 + y1) / 2),
      inner = tileToWorld((x0 + x1) / 2 + dx, (y0 + y1) / 2 + dy),
      fill = new FillGradient({
        type: 'linear',
        start: mid,
        end: inner,
        textureSpace: 'global',
        colorStops: [
          { offset: 0, color: (HAZE_COLOR << 8) | Math.round(HAZE_ALPHA * 255) },
          { offset: 1, color: HAZE_COLOR << 8 },
        ].map((s) => ({ offset: s.offset, color: rgba(s.color) })),
      });
    g.poly([a.x, a.y, c.x, c.y, c2.x, c2.y, a2.x, a2.y]).fill(fill);
  }
  g.eventMode = 'none';
  return g;
}

function rgba(v: number): string {
  const a = (v & 0xff) / 255;
  return `rgba(${(v >> 24) & 0xff}, ${(v >> 16) & 0xff}, ${(v >> 8) & 0xff}, ${a})`;
}
