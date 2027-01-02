/**
 * What hangs in the air of the cold country: the smoke of a trapper's hut (land/places/taiga.ts) and
 * thin mist over the pools in the hollows, both drawn along by the wind. A few sprites for what is
 * in view, made once and used again. And the picture the map's own boulders have there: grey granite.
 */
import { Sprite, type Container } from 'pixi.js';
import type { AtlasRegistry } from '../../engine/atlas';
import { depthKey, TILE_H, TILE_W } from '../../engine/iso';
import { hash2 } from '../../engine/rng';
import { Biome, Terrain, climateAtIndex, type GameMap, type PropInstance } from '../../world/tiles';
import { setOwnTint } from '../atmosphere';
import { swells } from './ground';
import { wetAt } from './taiga';
import { isTree } from '../assetScale';
import type { BankContext } from '../riverBank';
import { coldBy, placeAt, placesFor } from './places';

type Choice = readonly [id: string, share: number, low: number, high: number];
const STONE: readonly Choice[] = [
    ['boulders', 0.34, 0.5, 0.95],
    ['boulders_low', 0.6, 0.55, 1],
    ['boulders_sunk', 0.93, 0.6, 1.05],
    ['slab_split', 1, 0.5, 0.8],
  ],
  CONIFER: readonly Choice[] = [
    ['spruce_tall', 0.26, 0.72, 1.02],
    ['spruce_slim', 0.46, 0.7, 1],
    ['spruce_old', 0.7, 0.68, 0.98],
    ['spruce_bent', 0.82, 0.75, 1],
    ['spruce_young', 0.93, 0.8, 1.1],
    ['larch_slim', 1, 0.75, 0.95],
  ],
  LARCHES: readonly Choice[] = [
    ['larch_full', 0.3, 0.75, 1],
    ['larch_old', 0.52, 0.75, 1],
    ['larch_slim', 0.78, 0.75, 1],
    ['larch_young', 1, 0.8, 1.1],
  ],
  // the broad trees of milder land do not grow here: what is left is stunted, or dead
  STUNTED: readonly Choice[] = [
    ['spruce_bent', 0.35, 0.7, 0.9],
    ['deadtree', 0.55, 0.7, 0.95],
    ['larch_young', 0.8, 0.85, 1.1],
    ['spruce_young', 1, 0.85, 1.15],
  ],
  SHRUB: readonly Choice[] = [
    ['birch_dwarf', 0.45, 0.75, 1.15],
    ['bilberry_low', 0.7, 0.6, 1],
    ['heather_low', 0.85, 0.7, 1],
    ['hummock', 1, 0.6, 0.95],
  ];
const COLD_PROPS: Readonly<Partial<Record<PropInstance['kind'], readonly Choice[]>>> = {
  ...{ boulder: STONE, rock: STONE, pine: CONIFER, spruce: CONIFER, larch: LARCHES },
  ...{ tree: STUNTED, oak: STUNTED, birch: STUNTED, beech: STUNTED, maple: STUNTED },
  ...{ poplar: STUNTED, willow: STUNTED, apple: STUNTED, deadtree: [['deadtree', 1, 0.75, 1.1]] },
  bush: SHRUB,
};
/**
 * The picture a tree, a bush or a stone of the map's own has in the cold country, and where that
 * country's ground reaches out over the grassland's edge; null for the one it has anywhere.
 */
export function coldPicture(map: GameMap, x: number, y: number, p: PropInstance) {
  const list = COLD_PROPS[p.kind];
  if (!list) return null;
  const climate: number = climateAtIndex(map, y * map.w + x);
  if (climate !== Biome.Taiga && !(climate === Biome.Plains && coldBy(map, x, y, 4))) return null;
  const a = Math.round((x + map.originX + p.ox) * 16),
    b = Math.round((y + map.originY + p.oy) * 16),
    r = hash2(a, b, map.seed + 3121),
    [id, , low, high] = list.find((c) => r < c[1]) ?? list[list.length - 1];
  return {
    key: `land_taiga/${id}`,
    scale: low + (high - low) * hash2(b, a, map.seed + 3123),
  };
}

/** What of the places is tall enough to hide an animal behind it. */
const TALL = /^land_taiga\/(spruce|larch|hut|cache)/,
  NOTHING: BankContext = { occupied: () => false, paved: () => false, deck: () => false };
const hiding = new WeakMap<Uint8Array, Map<number, boolean>>();
/** Whether something tall of the cold country stands on tile (x, y) or close before it. */
export function hidesAt(map: GameMap, x: number, y: number) {
  let known = hiding.get(map.terrain);
  if (!known) hiding.set(map.terrain, (known = new Map()));
  const i = y * map.w + x;
  let hides = known.get(i);
  if (hides === undefined) {
    // nor does one stand in a pool
    hides = wetAt(x + map.originX, y + map.originY);
    for (const [dx, dy] of [
      [0, 0],
      [1, 0],
      [0, 1],
      [1, 1],
    ])
      hides ||=
        placesFor(map, x + dx, y + dy, NOTHING).some((p) => TALL.test(p.id)) ||
        !!map.props.get(i + dy * map.w + dx)?.some((p) => isTree(p.kind));
    known.set(i, hides);
  }
  return hides;
}

/** The grey a bank's warm stones take here, so that all the stones of the country are one kind. */
const GRANITE = 0xc3ccd8,
  WARM =
    /^(rock_|boulder|cluster|trio|pair|split|slab|outcrop|ledge|run_|pebbles|land_stone\/crag_)/;
/** The tint of the wild piece `id` on tile (x, y): white, but for a stone in the cold country. */
export function coldTint(map: GameMap, x: number, y: number, id: string) {
  const tx = Math.max(0, Math.min(map.w - 1, Math.round(x))),
    ty = Math.max(0, Math.min(map.h - 1, Math.round(y)));
  if (/^land_forest\//.test(id)) return dimBy(map, x, y);
  return WARM.test(id) && climateAtIndex(map, ty * map.w + tx) === Biome.Taiga ? GRANITE : 0xffffff;
}
/** Tiles from the cold country over which a wood beside it takes its dim light, and what that leaves of its leaves. */
const DIM_FAR = 7,
  DIM = [0.64, 0.7, 0.8];
/** The tint of a tree or a shrub of the leafy woods at (x, y): dim and cool by the cold country, white far from it. */
export function dimBy(map: GameMap, x: number, y: number) {
  const tx = Math.round(x),
    ty = Math.round(y);
  let near = DIM_FAR;
  for (let b = Math.max(0, ty - DIM_FAR); b <= Math.min(map.h - 1, ty + DIM_FAR); b++)
    for (let a = Math.max(0, tx - DIM_FAR); a <= Math.min(map.w - 1, tx + DIM_FAR); a++)
      if (climateAtIndex(map, b * map.w + a) === Biome.Taiga)
        near = Math.min(near, Math.hypot(a - x, b - y));
  const t = 1 - near / DIM_FAR;
  return DIM.reduce((all, k) => (all << 8) | Math.round(255 * (1 - (1 - k) * t ** 0.7)), 0);
}
/** One tint over another. */
export function overTint(a: number, b: number) {
  let out = 0;
  for (const s of [16, 8, 0]) out |= Math.round((((a >> s) & 255) * ((b >> s) & 255)) / 255) << s;
  return out;
}

/** Whether a tree of the map's own has its foot in a pool of the cold country's ground: it is not drawn. */
export const drowned = (map: GameMap, x: number, y: number, p: PropInstance) =>
  isTree(p.kind) &&
  climateAtIndex(map, y * map.w + x) === Biome.Taiga &&
  map.terrain[y * map.w + x] === Terrain.Grass &&
  wetAt(x + p.ox + map.originX, y + p.oy + map.originY);

export interface ColdHost {
  atlas: AtlasRegistry;
  map: GameMap;
  objects: Container;
  surface(x: number, y: number): { x: number; y: number };
  /** nothing is built on the tile and it is in sight */
  clear(x: number, y: number): boolean;
}
interface View {
  x: number;
  y: number;
  w: number;
  h: number;
}
interface Wind {
  /** where it blows to, in tiles */
  tile: { x: number; y: number };
  strength: number;
}

const HUT = 'land_taiga/hut';
/** The mouth of its chimney from its foot, world px, the puffs of its smoke, and how long one lives (s). */
const CHIMNEY = { x: 11, y: -23 },
  PUFFS = 7,
  LIFE = 6.5;
/** How many huts and wisps of mist are drawn at most. */
export const MAX_HUTS = 3,
  MAX_WISPS = 26;
/** Seconds between two looks at what is in view, and a wisp's drift to and fro (s). */
const LOOK = 0.6,
  DRIFT = 44,
  WISP = 2;

/** Whether mist lies over tile (x, y): in the deep hollows, close enough to run into one layer. */
export function mistAt(map: GameMap, x: number, y: number) {
  const i = y * map.w + x;
  if (climateAtIndex(map, i) !== Biome.Taiga || map.terrain[i] !== Terrain.Grass) return false;
  const wx = x + map.originX,
    wy = y + map.originY;
  return hash2(wx, wy, map.seed + 3109) < 0.13 && swells(wx, wy).form < -0.38;
}

interface Spot {
  sprites: Sprite[];
  key: number;
  x: number;
  y: number;
  /** its own time, so that no two go together */
  phase: number;
}

export class ColdAir {
  private readonly huts: Spot[] = [];
  private readonly wisps: Spot[] = [];
  private since = LOOK;
  private clock = 0;
  private shown = true;

  constructor(private readonly host: ColdHost) {}

  private spots(list: Spot[], most: number, sprites: number, picture?: string) {
    const { atlas, objects } = this.host;
    while (list.length < most) {
      const of: Sprite[] = [];
      for (let k = 0; k < sprites; k++) {
        const f = atlas.get(picture ?? `steam/puff_${(list.length + k) % 6}`),
          s = new Sprite(f.texture);
        s.anchor.set(f.anchorX, f.anchorY);
        s.eventMode = 'none';
        s.visible = false;
        objects.addChild(s);
        setOwnTint(s, 0xffffff);
        of.push(s);
      }
      list.push({ sprites: of, key: -1, x: 0, y: 0, phase: 0 });
    }
  }

  /** Finds the huts and the misty tiles in view. */
  private look(view: View) {
    const { map, atlas, surface, clear } = this.host;
    if (!atlas.has(HUT) || !atlas.has('steam/puff_0')) return;
    let huts = 0,
      wisps = 0;
    const v0 = Math.floor(view.y / (TILE_H / 2)),
      v1 = Math.ceil((view.y + view.h + 60) / (TILE_H / 2)),
      u0 = Math.floor(view.x / (TILE_W / 2)),
      u1 = Math.ceil((view.x + view.w) / (TILE_W / 2));
    for (let v = v0; v <= v1; v++)
      for (let u = u0 + ((u0 + v) & 1); u <= u1; u += 2) {
        const x = (u + v) / 2,
          y = (v - u) / 2;
        if (x < 0 || y < 0 || x >= map.w || y >= map.h) continue;
        if (climateAtIndex(map, y * map.w + x) !== Biome.Taiga) continue;
        const place = huts < MAX_HUTS ? placeAt(map, x, y) : null;
        if (place?.some((p) => p.id === HUT) && clear(x, y)) {
          this.spots(this.huts, huts + 1, PUFFS);
          this.set(this.huts[huts++], y * map.w + x, surface(x, y));
        }
        if (wisps < MAX_WISPS && mistAt(map, x, y) && clear(x, y)) {
          this.spots(this.wisps, wisps + 1, WISP, 'land_taiga/mist');
          this.set(this.wisps[wisps++], y * map.w + x, surface(x, y));
        }
      }
    for (let k = huts; k < this.huts.length; k++) this.huts[k].key = -1;
    for (let k = wisps; k < this.wisps.length; k++) this.wisps[k].key = -1;
  }
  private set(s: Spot, key: number, at: { x: number; y: number }) {
    if (s.key === key) return;
    const { w } = this.host.map,
      x = key % w,
      y = Math.floor(key / w);
    s.key = key;
    s.x = at.x;
    s.y = at.y;
    s.phase = hash2(x + this.host.map.originX, y + this.host.map.originY, 3113) * 60;
    for (const q of s.sprites) q.zIndex = depthKey(x, y, 14);
  }

  /** `dt` seconds on (0: it hangs still); `near` false hides it in the far view. */
  update(dt: number, near: boolean, view: View, wind: Wind | undefined, night = 0) {
    this.clock += dt;
    this.since += dt || 0.016;
    if (near && this.since >= LOOK) {
      this.since = 0;
      this.look(view);
    }
    if (!near && !this.shown) return;
    this.shown = near;
    const tx = wind?.tile.x ?? 1,
      ty = wind?.tile.y ?? 0,
      long = Math.hypot(tx, ty) || 1,
      dx = (tx - ty) / long,
      dy = (tx + ty) / long / 2,
      force = wind?.strength ?? 0.2;
    for (const h of this.huts)
      for (let k = 0; k < PUFFS; k++) {
        const s = h.sprites[k],
          t = ((this.clock + h.phase) / LIFE + k / PUFFS) % 1;
        s.visible = near && h.key >= 0;
        if (!s.visible) continue;
        // up, then off with the wind, wider and thinner
        const off = t * t * (10 + 34 * force);
        s.position.set(
          h.x + CHIMNEY.x + dx * off + Math.sin(t * 5 + k) * 1.2,
          h.y + CHIMNEY.y - t * (26 - 12 * force) + dy * off,
        );
        s.scale.set(0.2 + 0.62 * t);
        s.alpha = 0.85 * Math.min(1, t * 9) * (1 - t) ** 1.3;
      }
    // it gathers as the day goes and is gone by the light of the next
    const lies = Math.max(0, Math.min(1, night / 0.6));
    for (const m of this.wisps)
      for (let k = 0; k < WISP; k++) {
        const s = m.sprites[k];
        s.visible = near && m.key >= 0 && lies > 0.02;
        if (!s.visible) continue;
        const t = ((this.clock + m.phase) / DRIFT + k / WISP) % 1;
        s.position.set(
          m.x + (t - 0.5) * (40 + 60 * force) * (dx < 0 ? -1 : 1),
          m.y - 4 + (k - 0.5) * 5,
        );
        s.scale.set(3 + 0.6 * k, 1.15 + 0.25 * k);
        s.alpha = 0.34 * lies * Math.sin(t * Math.PI);
      }
  }
}
