/**
 * A harbour's place on the water: a station whose def has a `jetty` stands on the shore with its
 * front to the rails and its back to the water, where a jetty runs out from it. The tiles the
 * jetty needs lie behind the footprint, as wide as it and `jetty` tiles deep. The Builder keeps
 * them water and free (`Builder.checkStation`), and the renderer draws the jetty and berths the
 * harbour's boats there (src/render/harbourWater.ts).
 */
import type { StationDef } from '../data/content';
import { DIR_DX, DIR_DY, Dir } from '../engine/iso';
import { placeSpan } from './doors';
import { rotationAxis, wrapRotation } from './rotation';

/** The way out over the water from a harbour turned to `rot`: away from its front (rotation.ts). */
export function seaward(rot: number): Dir {
  return [Dir.N, Dir.E, Dir.S, Dir.W][wrapRotation(rot)];
}

/** Rows of water a harbour needs past the end of its jetty, for its boats to come and go. */
export const FAIRWAY = 1;

/**
 * The tiles a harbour's jetty takes, the row at the quay first; none for any other station.
 * `more` adds rows past its end (`FAIRWAY`).
 */
export function jettyTiles(
  def: StationDef,
  x: number,
  y: number,
  rot: number,
  more = 0,
): { x: number; y: number }[] {
  if (!def.jetty) return [];
  const span = placeSpan(def),
    turned = rotationAxis(rot) === 1,
    w = turned ? span.h : span.w,
    h = turned ? span.w : span.h,
    out = seaward(rot),
    dx = DIR_DX[out],
    dy = DIR_DY[out],
    // the corner of the row behind the footprint, and how far that row runs along each axis
    fromX = dx > 0 ? x + w : dx < 0 ? x - 1 : x,
    fromY = dy > 0 ? y + h : dy < 0 ? y - 1 : y,
    tiles: { x: number; y: number }[] = [];
  for (let far = 0; far < def.jetty + more; far++)
    for (let k = 0; k < (dx ? h : w); k++)
      tiles.push({
        x: fromX + dx * far + (dx ? 0 : k),
        y: fromY + dy * far + (dx ? k : 0),
      });
  return tiles;
}

/** A harbour as its picture needs it: corner, footprint as it stands, turn, and its jetty's tiles. */
export interface Harbour {
  x: number;
  y: number;
  w: number;
  h: number;
  rot: number;
  water: readonly { x: number; y: number }[];
}

/** The harbours among the stations. */
export function harboursOf(
  stations: Iterable<{ x: number; y: number; w: number; h: number; rot: number; def: StationDef }>,
): Harbour[] {
  const out: Harbour[] = [];
  for (const { x, y, w, h, rot, def } of stations)
    if (def.jetty) out.push({ x, y, w, h, rot, water: jettyTiles(def, x, y, rot) });
  return out;
}
