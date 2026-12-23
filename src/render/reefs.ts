/**
 * Rocks in the shallows round the map: single stones and small reefs, in knots along the coast with
 * open water between them. The land ends along the straight edges of the map whatever its bays do,
 * and the rocks past it break the line. They stand in the edge strip's sea (edgeStripMesh.ts), off
 * the map, so nothing in the game knows of them.
 */
import { Sprite, type Container } from 'pixi.js';
import type { AtlasRegistry } from '../engine/atlas';
import { depthKey, tileToWorld } from '../engine/iso';
import { hash2 } from '../engine/rng';
import { levelAt } from '../world/elevation';
import type { GameMap } from '../world/tiles';
import { coastShore, CORNER_RADIUS } from './edgeCoast';
import { surfaceNoise } from './terrainMaterials';

export interface Reef {
  /** its picture in the `searocks` atlas group, which has its ring of foam too */
  id: string;
  /** where it stands, in map tiles */
  x: number;
  y: number;
  /** the map tile it lies off: it shows when that one does */
  off: { x: number; y: number };
  /** its size against the picture's */
  size: number;
  /** past one of the two lower edges: drawn over the strip that lies there */
  front: boolean;
}

/** The rocks right by the land, and the lower ones further out. */
const NEAR = ['massif', 'crag', 'slabs_x', 'fallen_y', 'ridge_x', 'knot'],
  FAR = ['stub', 'lean', 'block', 'slabs_x', 'stub', 'stub'];
/** Where the slow noise along the coast is above this, a reef lies off it. */
const KNOT = 0.6;
/** Of the places in a reef, those with a rock; elsewhere a lone one is rare. */
const IN_KNOT = 0.8,
  ALONE = 0.015;
/** The farthest a rock stands past the map's outline, in tiles. */
export const REEF_REACH = 2.6;
/** Tiles along the coast to a place for a rock. */
const EVERY = 0.8;

/** The rocks round `map`, the same every time. */
export function reefsOf(map: GameMap): Reef[] {
  const { w, h, seed } = map,
    out: Reef[] = [];
  // the four edges in the coast's order (edgeCoast.ts): upper right, lower left, upper left, lower right
  for (let edge = 0; edge < 4; edge++) {
    const alongX = edge < 2,
      far = edge === 1 || edge === 3,
      length = alongX ? w : h,
      origin = alongX ? map.originX : map.originY;
    for (let n = 0, t = CORNER_RADIUS; t < length - CORNER_RADIUS; n++, t += EVERY) {
      const at = t + origin,
        roll = (k: number) => hash2(Math.round(at * 5), edge * 31 + k, seed + 2711),
        knot = surfaceNoise(at * 0.13, edge * 6.7 + 0.5, seed + 2719) > KNOT;
      if (roll(1) > (knot ? IN_KNOT : ALONE)) continue;
      const along = t + (roll(2) - 0.5) * EVERY,
        // from the shore out; behind the map the ground hides whatever lies within its outline
        shore = far ? -coastShore(along, length, edge) + 0.35 : 0.3,
        // most lie close in
        past = shore + (REEF_REACH - shore) * roll(3) ** 1.6,
        across = far ? (alongX ? h : w) - 0.5 + past : -0.5 - past,
        near = (past - shore) / (REEF_REACH - shore) < 0.45,
        ids = near && knot ? NEAR : FAR,
        x = alongX ? along - 0.5 : across,
        y = alongX ? across : along - 0.5,
        off = {
          x: Math.max(0, Math.min(w - 1, Math.round(x))),
          y: Math.max(0, Math.min(h - 1, Math.round(y))),
        };
      // behind the map the strip stands at the height of the land beside it, and is no sea there
      if (!far && levelAt(map, off.x, off.y) > 0) continue;
      out.push({
        id: ids[Math.floor(roll(4) * ids.length)],
        x,
        y,
        off,
        front: far,
        size: near ? 0.8 + 0.5 * roll(5) : 0.55 + 0.4 * roll(5),
      });
    }
  }
  return out;
}

/** Seconds between two looks at the foam. */
const FOAM_EVERY = 0.15;

/** The rocks on the page, in the two layers of the edge strip. */
export class ReefView {
  private readonly rocks: {
    reef: Reef;
    body: Sprite;
    under: Sprite;
    foam: Sprite | null;
    phase: number;
  }[] = [];
  private since = 0;
  constructor(
    atlas: AtlasRegistry,
    map: GameMap,
    back: Container,
    front: Container,
    private readonly revealed: (x: number, y: number) => boolean,
  ) {
    if (!atlas.has('searocks/stub')) return;
    const place = (key: string, reef: Reef, z: number, alpha = 1) => {
      const f = atlas.get(key),
        s = new Sprite(f.texture),
        p = tileToWorld(reef.x, reef.y);
      s.anchor.set(f.anchorX, f.anchorY);
      s.position.set(Math.round(p.x), Math.round(p.y));
      s.zIndex = z;
      s.alpha = alpha;
      s.scale.set(reef.size);
      s.cullable = true;
      (reef.front ? front : back).addChild(s);
      return s;
    };
    for (const layer of [back, front]) layer.sortableChildren = true;
    for (const reef of reefsOf(map)) {
      const key = `searocks/${reef.id}`;
      if (!atlas.has(key)) continue;
      // all foam lies under all rock
      const z = depthKey(reef.x, reef.y, 0),
        foam = atlas.has(`${key}_foam`) ? place(`${key}_foam`, reef, z - 1e6) : null,
        body = place(key, reef, z),
        // how it goes on below the water
        under = place(`${key}_under`, reef, z - 2e6, 0.8);
      this.rocks.push({
        reef,
        body,
        under,
        foam,
        phase: (reef.x * 1.7 + reef.y * 2.3) % (Math.PI * 2),
      });
    }
    this.refresh();
  }

  /** Shows the rocks off the land in sight, and no others. */
  refresh() {
    for (const { reef, body, under, foam } of this.rocks) {
      under.visible = body.visible = this.revealed(reef.off.x, reef.off.y);
      if (foam) foam.visible = body.visible;
    }
  }

  /** The foam breathes with the swell while the water moves. */
  update(dt: number, clock: number, moving: boolean) {
    this.since += dt;
    if (!moving || this.since < FOAM_EVERY) return;
    this.since = 0;
    for (const { foam, phase } of this.rocks)
      if (foam?.visible) foam.alpha = 0.78 + 0.22 * Math.sin(clock * 1.1 + phase);
  }
}
