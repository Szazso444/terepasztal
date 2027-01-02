/**
 * The ground of the open land: what all biomes hang on. The painter (landscape.worker.ts) asks this
 * for the colour of a point of grass, sand, moss or forest floor; what each biome's ground is made
 * of stands in the biome's own file beside this one.
 *
 * Three things make a ground.
 *
 *  - The form: broad hollows and rises at three sizes (`FORMS`), a function of the world's position
 *    alone, lit softly from the left. It is far too low to be a level: levels are the terraces of
 *    terrainRelief.ts, and near one the form fades out.
 *  - The layers: two to four grounds of a biome laid over each other (`Layer`). Each says where it
 *    lies from what it is told of the point (`Spot`): hollow or rise, how much wood, sand, marsh or
 *    water is around. Where one ends its edge breaks up, with a lit rim and a thin shade below it.
 *  - The strokes: clumps of grass, leaves, moss, pebbles (strokes.ts), laid row by row from the back
 *    to the front in the colours of the layer their foot stands on. They stand over the edges of
 *    layers and of biomes, and that is what knits one ground into the next.
 *
 * The form and the layers are worked out on a lattice of `NODES` points a tile and read between
 * them, so a biome's rules may cost what they like: they are asked some four thousand times a chunk
 * and not once a pixel.
 */
import { hash2 } from '../../engine/rng';
import type { Season } from '../../sim/weather';
import { Biome, Terrain, climateAtIndex } from '../../world/tiles';
import { Material, materialAt, stoneFill, type LandscapeMap } from '../landscapeModel';
import { sampleSurface, surfaceLocation, surfaceMaterial, surfaceNoise } from '../terrainMaterials';
import { bankMaterial, isRiver } from '../waterPaint';
import { onLand } from './meadows';
import { stampsOf, VARIANTS, type Ramp, type RGB } from './strokes';

/** What a biome's rules are told of a point. */
export interface Spot {
  /** the world's seed */
  seed: number;
  /** world point, tiles */
  wx: number;
  wy: number;
  /** the ground's form, -1 in the deepest hollow to 1 on the highest rise */
  form: number;
  /** its three swells alone, each -1 to 1: about 25, 8 and 2.5 tiles across */
  big: number;
  mid: number;
  small: number;
  /** how much of the land within some three tiles is each of these, 0 to 1 */
  sand: number;
  wood: number;
  cold: number;
  marsh: number;
  stone: number;
  water: number;
  /** how near real water is: 1 on it, a half on the tile beside it, 0 from the second on */
  shore: number;
  /** 1 on a tile of wood, 0 off it */
  grove: number;
  /** how far into the pool under a thing of the marsh it lies, 0 to 1 (wells.ts) */
  well: number;
  /** grassland, the red country, and of the grassland what lies open in a forest country */
  grass: number;
  mesa: number;
  glade: number;
  /** how deep under the crowns of a wood it lies: 1 inside, about 0.3 at their edge, 0 in the open */
  crown: number;
  /** how near the foot of a tree is that sheds its leaves here, 1 at it to 0 some 1.5 tiles out */
  shed: number;
  /** 1 where the crown of a tree in the open stands before it on the screen */
  hid: number;
  /** how near the foot of a tree or a bush is, 1 at it to 0 within a tile */
  root: number;
  /** how trodden the ground is where people have set something up, 1 in the middle of it */
  trod: number;
  /** 1 on level open land, down to 0 at the edge of a terrace: keep bare or dark patches off it */
  calm: number;
  /** how steep it is: 0 on the flat, 1 in the middle of a bank of one level */
  slope: number;
  /** levels it lies above the lowland */
  high: number;
  /** on a soft bank (bank.ts): 1 at the foot of the step, -1 on the edge above, 0 elsewhere */
  step: number;
  /** how near a cold country is, 0 to 1, over some six tiles */
  frost: number;
}

/** Strokes of one kind on a layer. */
export interface StrokeUse {
  /** the shape's name (strokes.ts, or one the biome's file defined) */
  shape: string;
  /** the share of the places for a stroke that take this one, 0 to 1, or a rule for it */
  share: number | ((s: Spot) => number);
  ramp: Ramp;
  /** its size against the shape's; two numbers: from, to */
  size?: number | readonly [number, number];
  /** how far (world px) before its foot it counts as standing: what grows this near does not cover it */
  front?: number;
  /** how much of it covers; 1 when left out */
  cover?: number;
  /** tiles across one gathering of them, with quiet ground between; evenly spread when left out */
  gather?: number;
}

/** One ground of a biome. */
export interface Layer {
  /** water: the colour of its bank that shows in it, broken, just below that bank */
  mirror?: RGB;
  /** the painted picture its matter comes from (`Material`) */
  surface: number;
  /** its colour */
  tone: RGB;
  /** its colour well inside, where `lies` has come to 1: water that darkens away from its bank */
  deep?: RGB;
  /** how much of the picture's own light and dark shows; 1 when left out */
  grain?: number;
  /**
   * Where it lies: above 0. About 1 is well inside; the edge breaks up over some 0.3 either side. The
   * first layer of a biome lies everywhere and needs none.
   */
  lies?: (s: Spot) => number;
  /** how ragged its edge is, 1 when left out */
  fray?: number;
  /** how strong the lit rim and the shade at its edge are, 1 when left out, below 0 for a layer that lies lower */
  rim?: number;
  /** its body: strokes that make up the ground, about one to 8 x 4 world px */
  body?: readonly StrokeUse[];
  /** what is found on it here and there: larger or rarer strokes, one place to 30 x 15 world px */
  finds?: readonly StrokeUse[];
  /** how thick the blades that bend in the wind stand (grassTufts.ts), 0 to 1; none when left out */
  blades?: number;
  /** how long those blades are against a meadow's; 1 when left out */
  long?: number;
}
export interface Land {
  layers: readonly Layer[];
  /** how strong the light of the form is, 1 when left out */
  light?: number;
  /** broad light over it, -1 to 1: wide stretches that lie to the sun and others that lie away */
  sun?: (s: Spot) => number;
  /** what stands up out of the form in its light, in the form's own measure: hummocks, say */
  raise?: (s: Spot) => number;
  /** how far its bright colours sink toward the light of a cold country beside it, 0 when left out */
  sinks?: number;
  /** how much of the shade of a bank turned from the light it takes, 1 when left out */
  shade?: number;
  /** it is snow of its own: the painter lays none of winter's on it, and keeps its colours as snow's */
  snow?: boolean;
  /** what its edges and its light break up into; `tongues` when left out */
  edge?: Edge;
}
/** What a biome's file gives: its ground in each season. */
export type LandBook = (season: Season) => Land;

/** The swells of the form: tiles across, and their share in it. */
export const FORMS = [
  { size: 25, share: 0.46, seed: 2901 },
  { size: 8, share: 0.36, seed: 2903 },
  { size: 2.6, share: 0.18, seed: 2909 },
] as const;
/** Value noise keeps to its middle: it is stretched by this, and rounded off at the ends. */
const STRETCH = 3.1;
const reach = (n: number) => {
  const t = (n - 0.5) * STRETCH;
  return t / Math.sqrt(1 + t * t * 0.9);
};
/** The lattice of the form is turned off the tiles' axes, each swell by itself. */
const TURNS = [0.52, 1.13, 0.21].map((a) => [Math.cos(a), Math.sin(a)] as const);
function swell(n: number, wx: number, wy: number) {
  const { size, seed } = FORMS[n],
    [c, s] = TURNS[n],
    // bent by a swell of its own size, so that no hollow is round
    bend = (surfaceNoise(wx / size / 0.8 + 7.7, wy / size / 0.8 - 3.1, seed + 40) - 0.5) * 0.7,
    a = (wx * c + wy * s) / size + bend,
    b = (wy * c - wx * s) / size - bend;
  return reach(surfaceNoise(a, b, seed));
}
/** The ground's form at world point (wx, wy), -1 to 1, and its three swells. */
export function swells(wx: number, wy: number) {
  const big = swell(0, wx, wy),
    mid = swell(1, wx, wy),
    small = swell(2, wx, wy),
    sum = FORMS[0].share * big + FORMS[1].share * mid + FORMS[2].share * small;
  return { form: Math.max(-1, Math.min(1, sum * 1.25)), big, mid, small };
}

/** Lattice points a tile, and tiles of it round a chunk. */
const NODES = 6,
  FINEST = 1 << 20,
  /** Tiles past a chunk from which a stroke may still reach up into it: tall grass, on a slope. */
  TALLEST = 0.7,
  MARGIN = 1.5;
/** Tiles out that a cold country dulls the ground beside it. */
const CHILL = 8;
/** The darkest that sinks, how much of the light above it stays, and the hue of what has sunk. */
const HEATH_LUMA = 66,
  STAYS = 0.45,
  SUNK = [0.96, 1.08, 0.72];
/** Tiles out that the land round a point is looked at. */
const AROUND = 3;
/** Tiles out that a wood's crowns shade the ground. */
const CROWNS = 1.2;
/** Tiles out over which two countries mix along their border, and how far their claims swell. */
const MIXED = 2.2,
  TANGLE = 0.85;
/** The kinds of land a spot is told of. */
const KINDS = [
  'sand',
  'wood',
  'cold',
  'marsh',
  'stone',
  'water',
  'grass',
  'mesa',
  'glade',
] as const;

/** How much the form's light makes of a colour, and how the lit side warms and the other cools. */
const LIGHT = 0.15,
  WARM = 0.03,
  COOL = 0.07;
/** Tiles toward the light a layer's edge is read again, for its rim. */
const RIM = 0.075;
const RIM_LIT: RGB = [0.2, 0.17, 0.08],
  RIM_DARK: RGB = [0.4, 0.38, 0.3];
/** World px between two places for a stroke of a body, and for a find. */
const BODY = [8, 4] as const,
  FIND = [30, 15] as const;
/** How far (tiles) a stroke may take the ground of a point beside its foot, across an edge. */
const STRAY = 0.34;

/** How far into the nearest of `wells` (x, y, half width) world point (wx, wy) lies: 1 in its middle, 0 outside. */
export function wellOf(wells: ArrayLike<number>, wx: number, wy: number) {
  let most = 0;
  for (let k = 0; k < wells.length; k += 3) {
    const dx = wx - wells[k],
      dy = wy - wells[k + 1],
      d = (dx * dx + dy * dy) / (2.25 * wells[k + 2] * wells[k + 2]);
    if (d < 1) most = Math.max(most, 1 - d);
  }
  return most;
}

const unit = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

/** The mean colour of each painted picture, by the sheet it was read from. */
const means = new WeakMap<Uint8ClampedArray, Map<number, number[]>>();
function meanOf(sheet: Uint8ClampedArray, surface: number) {
  let list = means.get(sheet);
  if (!list) means.set(sheet, (list = new Map()));
  let mean = list.get(surface);
  if (mean) return mean;
  mean = [0, 0, 0];
  const c = [0, 0, 0],
    n = 24;
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      sampleSurface(sheet, surface, x * 1.37 + 0.31, y * 1.37 + 0.77, c);
      for (let k = 0; k < 3; k++) mean[k] += c[k] / (n * n);
    }
  list.set(surface, mean);
  return mean;
}

/**
 * How an edge breaks up: a sheet of small shapes over each other, 0 to 1, `FRAY` texels a side that
 * repeat, one to half a world pixel. Only edges read it, so its repeat is never seen.
 *
 *  - `tongues`: tufts and leaves, for ground that grows
 *  - `drifts`: long flat streaks, as the wind lays sand and snow
 *  - `blades`: narrow blades of grass, for a meadow
 *  - `crumbs`: small rounded crumbs without a step between them, for moss and mud by still water
 *  - `grit`: broken crumbs, for stone and earth
 */
export type Edge = 'tongues' | 'drifts' | 'blades' | 'grit' | 'crumbs';
const FRAY = 512;
/** Per edge: how many shapes, their half width and how much that varies, their height to it, and their lean. */
const EDGES: Record<Edge, readonly [number, number, number, number, number]> = {
  tongues: [9000, 3, 5, 1.1, 0.9],
  drifts: [5200, 9, 22, 0.16, -0.22],
  blades: [22000, 1.1, 1.5, 2.7, 0.9],
  grit: [12000, 2.4, 4.5, 0.62, 0],
  crumbs: [15000, 2.2, 3.4, 0.8, 0.8],
};
const fraySheets: Partial<Record<Edge, Float32Array>> = {};
export function frayOf(edge: Edge) {
  const known = fraySheets[edge];
  if (known) return known;
  const out = new Float32Array(FRAY * FRAY).fill(0.5),
    [count, least, more, flat, lean] = EDGES[edge],
    own = 2951 + edge.length;
  // from the back to the front, each shape of one height: they cover each other as brush strokes do
  for (let n = 0; n < count; n++) {
    const cx = Math.floor(hash2(n, 1, own) * FRAY),
      cy = Math.floor((n / count) * FRAY),
      rx = least + hash2(n, 3, own) * more,
      ry = Math.max(1.6, rx * flat),
      v = hash2(n, 4, own),
      // tongues lean either way, streaks all lie along the wind
      slant = edge === 'drifts' ? lean : (hash2(n, 5, own) - 0.5) * lean;
    for (let y = -Math.ceil(ry * 1.6); y <= ry * 1.6; y++)
      for (let x = -Math.ceil(rx * 1.6); x <= rx * 1.6; x++) {
        const a = (edge === 'drifts' ? x : x + slant * y) / rx,
          b = (edge === 'drifts' ? y - slant * x : y) / ry;
        const k = ((cy + y + 2 * FRAY) % FRAY) * FRAY + ((cx + x + 2 * FRAY) % FRAY),
          far = Math.hypot(a, b);
        if (edge !== 'drifts') {
          if (far <= 1) out[k] = v;
          continue;
        }
        // a flat streak shows its rim as a stair of pixels, so a texel takes as much of it as it covers
        const steep = Math.hypot(a / rx - (slant * b) / ry, b / ry) / Math.max(1e-6, far),
          cover = Math.min(1, (1 - far) / steep + 0.5);
        if (cover > 0) out[k] += (v - out[k]) * cover;
      }
  }
  // crumbs run into each other, so that an edge winds round them and has no steps
  if (edge === 'crumbs')
    for (let pass = 0; pass < 2; pass++) {
      const from = out.slice();
      for (let y = 0; y < FRAY; y++)
        for (let x = 0; x < FRAY; x++) {
          let sum = 0;
          for (let b = -1; b <= 1; b++)
            for (let a = -1; a <= 1; a++)
              sum += from[((y + b) & (FRAY - 1)) * FRAY + ((x + a) & (FRAY - 1))];
          out[y * FRAY + x] = sum / 9;
        }
    }
  return (fraySheets[edge] = out);
}

interface Laid {
  land: Land;
  /** per layer from the second on, where it lies, by lattice point */
  lies: Float32Array[];
  /** per lattice point, a bit for every layer that can show between it and the next points */
  shows: Uint16Array;
}
/** How far out of its rule a layer's edge reaches, and how much of the raggedness (`Edge`) adds to it. */
const SOFT = 0.1,
  RAGGED = 0.42;

/** What short alpine turf makes of the meadow's light. */
const ALPINE = [0.98, 1.02, 0.52];

/** One chunk's stretch of land, laid out before its pixels are painted. */
export class LandPainter {
  private lands: ReadonlyMap<number, Land> = new Map();
  /** the lattice: its first point in units of 1 / NODES tiles of the world, and its size */
  private i0 = 0;
  private j0 = 0;
  private cols = 0;
  private rows = 0;
  private spots: Spot[] = [];
  /** per lattice point, the light of the form and the ground that lies there (a `Material`) */
  private light = new Float32Array(0);
  private owner = new Uint8Array(0);
  /** per lattice point, how far the colours have sunk (`Land.sinks`), and whether any have */
  private sunk = new Float32Array(0);
  private sinking = false;
  /** per lattice point, how near a cold country is, and whether one is */
  private frost = new Float32Array(0);
  private frosty = false;
  private readonly laid = new Map<number, Laid>();
  /**
   * Where two countries meet: how strong each one's claim to a lattice point is, by material. The
   * strongest has the point, so a border is a line through the claims' own swells and not the edge
   * of a tile. None while the land here is all of one kind.
   */
  private readonly claims = new Map<number, Float32Array>();
  /** the same as a list, for the painting */
  private rivals: { material: number; claim: Float32Array }[] = [];
  /** the claims at the point, and the two strongest */
  private first = -1;
  private second = -1;
  private lead = 1;
  /** the strokes: colour times cover, and cover, four numbers a pixel; and how high up a blade it is */
  private paint = new Float32Array(0);
  /** texels in a row of it: the picture's, and one more on each side, as a texel looks at those beside it */
  private wide = 2;
  private up = new Float32Array(0);
  /** where the pixel being painted lies on the lattice */
  private k = 0;
  private u = 0;
  private v = 0;
  private texel = 0;
  /** strokes cover the point: its matter is not read, nobody would see it */
  private hidden = false;
  /** the picture last read at the point: the layers of a land share few */
  private sampled = -1;
  private fray = 0;
  /** how far back (tiles, along both axes) level ground would lie that is seen where the point is */
  private back = 0;
  /** how strong the light of the ground last coloured is */
  private strong = 1;

  constructor(
    private readonly map: LandscapeMap,
    /** the level of each tile, or none on a level map */
    private readonly levels: Uint8Array | undefined,
    books: ReadonlyMap<number, LandBook>,
    season: Season,
  ) {
    this.lands = new Map([...books].map(([material, book]) => [material, book(season)]));
  }

  /** Whether `material` is a ground laid here. */
  has(material: number) {
    return this.lands.has(material);
  }

  /**
   * Lays out the ground of map rectangle (x, y, w, h), whose picture is `width` x `height` with
   * (left, top) at its corner and `scale` pixels to a world pixel. `lift` is how high the surface
   * lies over a map point, and `shows` whether a foot there is seen.
   */
  begin(
    area: { x: number; y: number; w: number; h: number },
    picture: { left: number; top: number; width: number; height: number; scale: number },
    lift: ((x: number, y: number) => number) | null,
    shows: (x: number, y: number) => boolean,
  ) {
    const { map } = this,
      { originX: ox, originY: oy } = map;
    this.i0 = Math.floor((area.x + ox - MARGIN) * NODES);
    this.j0 = Math.floor((area.y + oy - MARGIN) * NODES);
    this.cols = Math.ceil((area.w + 2 * MARGIN) * NODES) + 2;
    this.rows = Math.ceil((area.h + 2 * MARGIN) * NODES) + 2;
    this.laid.clear();
    this.survey(lift);
    this.stroke(area, picture, lift, shows);
  }

  /** The map's wells (wells.ts) that reach into the lattice, or none. */
  private wellsNear() {
    const { wells } = this.map,
      out: number[] = [];
    for (let k = 0; wells && k < wells.length; k += 3) {
      const [x, y, r] = [wells[k], wells[k + 1], wells[k + 2] * 1.5];
      if (x + r < this.i0 / NODES || y + r < this.j0 / NODES) continue;
      if (x - r > (this.i0 + this.cols) / NODES || y - r > (this.j0 + this.rows) / NODES) continue;
      out.push(wells[k], wells[k + 1], wells[k + 2]);
    }
    return out.length ? out : null;
  }

  /** Works out the form, the surroundings and the ground of every lattice point. */
  private survey(lift: ((x: number, y: number) => number) | null) {
    onLand(this.map);
    const { map, cols, rows, levels } = this,
      { w: mw, h: mh, originX: ox, originY: oy } = map,
      n = cols * rows;
    if (this.light.length !== n) {
      this.light = new Float32Array(n);
      this.owner = new Uint8Array(n);
      this.sunk = new Float32Array(n);
      this.frost = new Float32Array(n);
      this.spots = Array.from({ length: n }, () => ({
        ...{ seed: 0, wx: 0, wy: 0, form: 0, big: 0, mid: 0, small: 0, calm: 1, slope: 0 },
        ...{ trod: 0, crown: 0, shed: 0, hid: 0, root: 0, high: 0, glade: 0, step: 0, frost: 0 },
        ...{ sand: 0, wood: 0, cold: 0, marsh: 0, stone: 0, water: 0, grass: 0, mesa: 0 },
        ...{ shore: 0, grove: 0, well: 0 },
      }));
    }
    // the kinds of land by tile, wide enough for the borders' wander and the look around
    const pad = Math.max(AROUND + 5, CHILL + 2),
      tx0 = Math.floor(this.i0 / NODES) - ox - pad,
      ty0 = Math.floor(this.j0 / NODES) - oy - pad,
      tw = Math.ceil(cols / NODES) + 2 * pad + 1,
      th = Math.ceil(rows / NODES) + 2 * pad + 1,
      kinds = new Uint8Array(tw * th),
      frost = new Uint8Array(tw * th),
      labels = new Uint8Array(tw * th),
      calm = new Float32Array(tw * th).fill(1),
      high = new Float32Array(tw * th);
    for (let y = 0; y < th; y++)
      for (let x = 0; x < tw; x++) {
        const mx = Math.max(0, Math.min(mw - 1, x + tx0)),
          my = Math.max(0, Math.min(mh - 1, y + ty0)),
          i = my * mw + mx;
        kinds[y * tw + x] = kindOf(map, i);
        if (climateAtIndex(map, i) === Biome.Taiga) frost[y * tw + x] = 1;
        const own = materialAt(map, mx, my);
        labels[y * tw + x] = highGround(
          own === Material.Rock ? stoneFill(map, i) : own,
          levels?.[i] ?? 0,
        );
        if (!levels) continue;
        high[y * tw + x] = levels[i];
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++) {
            const j =
              Math.max(0, Math.min(mh - 1, my + dy)) * mw + Math.max(0, Math.min(mw - 1, mx + dx));
            if (levels[j] !== levels[i]) calm[y * tw + x] = 0;
          }
      }
    // past the edge of the map lies the sea that is drawn round it
    const banks = new Float32Array(tw * th),
      sea = (k: number) => {
        const x = (k % tw) + tx0,
          y = Math.floor(k / tw) + ty0;
        return kinds[k] === 5 || x < 0 || y < 0 || x >= mw || y >= mh;
      };
    for (let k = 0; k < tw * th; k++)
      banks[k] = sea(k) ? 1 : [k - 1, k + 1, k - tw, k + tw].some(sea) ? 0.5 : 0;
    const groves = new Float32Array(tw * th),
      wells = this.wellsNear();
    for (let k = 0; k < tw * th; k++) {
      const x = (k % tw) + tx0,
        y = Math.floor(k / tw) + ty0;
      if (x >= 0 && y >= 0 && x < mw && y < mh && map.terrain[y * mw + x] === Terrain.Forest)
        groves[k] = 1;
    }
    const shares = around(kinds, tw, th, KINDS.length, AROUND),
      read = (plane: Float32Array, x: number, y: number) => {
        const fx = Math.max(0, Math.min(tw - 1.001, x - tx0)),
          fy = Math.max(0, Math.min(th - 1.001, y - ty0)),
          ix = Math.floor(fx),
          iy = Math.floor(fy),
          // in steps: a chunk's own corner is in the last places of fx, and two chunks share pixels
          u = Math.round((fx - ix) * FINEST) / FINEST,
          v = Math.round((fy - iy) * FINEST) / FINEST,
          k = iy * tw + ix;
        return (
          (plane[k] * (1 - u) + plane[k + 1] * u) * (1 - v) +
          (plane[k + tw] * (1 - u) + plane[k + tw + 1] * u) * v
        );
      };
    const crowns = kinds.includes(1)
      ? around(
          kinds.map((k) => (k === 1 ? 1 : 0)),
          tw,
          th,
          2,
          CROWNS,
        )[1]
      : null;
    this.claims.clear();
    const countries = [...new Set(labels)].filter((m) => this.lands.has(m)),
      parts = countries.length > 1 ? around(labels, tw, th, Material.Mesa + 1, MIXED) : null;
    if (parts) for (const m of countries) this.claims.set(m, new Float32Array(n));
    this.rivals = [...this.claims].map(([material, claim]) => ({ material, claim }));
    for (let j = 0; j < rows; j++)
      for (let i = 0; i < cols; i++) {
        const k = j * cols + i,
          s = this.spots[k],
          wx = (this.i0 + i) / NODES,
          wy = (this.j0 + j) / NODES,
          x = wx - ox,
          y = wy - oy;
        s.seed = map.seed;
        s.wx = wx;
        s.wy = wy;
        Object.assign(s, swells(wx, wy));
        s.calm = read(calm, x, y);
        s.shore = read(banks, x, y);
        s.grove = read(groves, x, y);
        s.well = wells ? wellOf(wells, wx, wy) : 0;
        s.slope =
          lift && s.calm < 0.99
            ? Math.min(
                1,
                Math.hypot(
                  lift(x + 0.2, y) - lift(x - 0.2, y),
                  lift(x, y + 0.2) - lift(x, y - 0.2),
                ) / 6,
              )
            : 0;
        s.high = read(high, x, y);
        s.step = lift && s.calm < 0.999 && this.step ? this.step(x, y) : 0;
        s.frost = 0;
        // the land around, read where the borders' wander leads to, so it follows the painted border
        const location = surfaceLocation(map, x, y),
          [bx, by] = location;
        for (let q = 0; q < KINDS.length; q++)
          s[KINDS[q]] = shares[q] ? read(shares[q]!, bx, by) : 0;
        s.grass += s.glade;
        s.trod = 0;
        s.shed = 0;
        s.hid = 0;
        s.root = 0;
        // of the trees where they stand, not of the border's wander
        s.crown = crowns ? read(crowns, x, y) : 0;
        this.owner[k] = this.ownerAt(x, y, location);
        if (!parts) continue;
        let best = -Infinity,
          to = -1;
        for (const [m, plane] of this.claims) {
          const share = read(parts[m]!, bx, by);
          plane[k] =
            share < 0.02
              ? -1
              : share +
                // between the marsh and a beach no sliver of a third country shows
                (m === Material.Swamp ? s.sand * 1.2 : 0) +
                (surfaceNoise(wx / 2.3 + m * 7.1, wy / 2.3 - m * 3.3, 2993) - 0.5) * TANGLE +
                (surfaceNoise(wx / 0.8 + m * 2.9, wy / 0.8 + m * 5.7, 2999) - 0.5) * TANGLE * 0.5;
          if (plane[k] > best) {
            best = plane[k];
            to = m;
          }
        }
        if (to >= 0 && this.claims.has(this.owner[k])) this.owner[k] = to;
      }
    this.tread();
    const lifted = new Float32Array(n);
    for (let k = 0; k < n; k++)
      lifted[k] = this.spots[k].form + (this.lands.get(this.owner[k])?.raise?.(this.spots[k]) ?? 0);
    this.strewLeaves();
    // a meadow all within the cold country is as cold as its border
    const chill = !frost.includes(1)
      ? null
      : frost.includes(0)
        ? spread(frost, tw, th, CHILL / 2)
        : new Float32Array(tw * th).fill(1);
    this.sinking = false;
    this.frosty = !!chill;
    if (chill)
      for (let j = 0, k = 0; j < rows; j++)
        for (let i = 0; i < cols; i++, k++) {
          const near = read(chill, (this.i0 + i) / NODES - ox, (this.j0 + j) / NODES - oy);
          this.frost[k] = this.spots[k].frost = Math.min(1, Math.sqrt(near * 4.5));
          this.sunk[k] = (this.lands.get(this.owner[k])?.sinks ?? 0) * this.frost[k];
          this.sinking ||= this.sunk[k] > 0;
        }
    // lit from the left and a little from above: a slope that climbs to the right faces the light
    for (let j = 0; j < rows; j++)
      for (let i = 0; i < cols; i++) {
        const at = (di: number, dj: number) =>
            lifted[
              Math.max(0, Math.min(rows - 1, j + dj)) * cols +
                Math.max(0, Math.min(cols - 1, i + di))
            ],
          climb = (at(2, 0) - at(-2, 0)) * 1.0 - (at(0, 2) - at(0, -2)) * 0.45,
          s = this.spots[j * cols + i];
        this.light[j * cols + i] =
          Math.max(
            -1,
            Math.min(
              1,
              climb * 2.1 +
                s.form * 0.22 +
                (this.lands.get(this.owner[j * cols + i])?.sun?.(s) ?? 0),
            ),
          ) *
          (0.35 + 0.65 * s.calm);
      }
  }

  /** The tone of a soft bank at a map point (`Spot.step`). */
  step: ((x: number, y: number) => number) | null = null;
  /** What stands about map tile (x, y) that has worn the ground: its foot in map tiles, and how far out. */
  trodden: ((x: number, y: number) => readonly { x: number; y: number; r: number }[]) | null = null;
  /** The trees whose shade falls here (land/shade.ts): their feet in map tiles, and how wide they stand. */
  trees: readonly { x: number; y: number; r: number; sheds: boolean; wide?: number }[] = [];
  /** Leaves lie round a tree as far as its crown reaches. */
  private strewLeaves() {
    const { cols, rows, spots, map } = this;
    for (const p of this.trees) {
      const ci = (p.x + map.originX) * NODES - this.i0,
        cj = (p.y + map.originY) * NODES - this.j0,
        r = p.r * NODES;
      for (let j = Math.max(0, Math.ceil(cj - r)); j <= Math.min(rows - 1, cj + r); j++)
        for (let i = Math.max(0, Math.ceil(ci - r)); i <= Math.min(cols - 1, ci + r); i++) {
          const s = spots[j * cols + i];
          const near = 1 - Math.hypot(i - ci, j - cj) / r;
          s.root = Math.max(s.root, near);
          if (p.sheds) s.shed = Math.max(s.shed, near);
        }
      if (!p.wide) continue;
      // the crown reaches up the screen: what lies behind it is up to three tiles away
      const back = 3 * NODES;
      for (let j = Math.max(0, Math.ceil(cj - back)); j <= Math.min(rows - 1, cj + NODES); j++)
        for (let i = Math.max(0, Math.ceil(ci - back)); i <= Math.min(cols - 1, ci + NODES); i++) {
          const up = (-(i - ci + j - cj) / NODES) * 16,
            aside = Math.abs((i - ci - j + cj) / NODES) * 32;
          if (aside < p.wide * 0.5 && up > p.wide * 0.32 && up < p.wide * 1.15)
            spots[j * cols + i].hid = 1;
        }
    }
  }
  private tread() {
    const { trodden, map, cols, rows, spots } = this;
    if (!trodden) return;
    const x0 = Math.floor(this.i0 / NODES) - map.originX - 3,
      y0 = Math.floor(this.j0 / NODES) - map.originY - 3;
    for (let y = Math.max(0, y0); y <= Math.min(map.h - 1, y0 + rows / NODES + 6); y++)
      for (let x = Math.max(0, x0); x <= Math.min(map.w - 1, x0 + cols / NODES + 6); x++)
        for (const p of trodden(x, y)) {
          const ci = (p.x + map.originX) * NODES - this.i0,
            cj = (p.y + map.originY) * NODES - this.j0,
            r = p.r * NODES;
          for (let j = Math.max(0, Math.ceil(cj - r)); j <= Math.min(rows - 1, cj + r); j++)
            for (let i = Math.max(0, Math.ceil(ci - r)); i <= Math.min(cols - 1, ci + r); i++) {
              const s = spots[j * cols + i];
              s.trod = Math.max(s.trod, 1 - Math.hypot(i - ci, j - cj) / r);
            }
        }
  }

  /** The ground at map point (x, y): on a river's tile that of its bank, between stones the turf. */
  private ownerAt(x: number, y: number, location: readonly number[]) {
    const { map } = this;
    if (x < -0.5 || y < -0.5 || x >= map.w - 0.5 || y >= map.h - 0.5) return Material.Water;
    const m = surfaceMaterial(map, x, y, location),
      tile = Math.round(y) * map.w + Math.round(x),
      level = this.levels?.[tile] ?? 0;
    if (m === Material.Water)
      return isRiver(map, tile) ? highGround(bankMaterial(map, tile, x, y), level) : m;
    if (m === Material.Rock || m === Material.Mountain || m === Material.HighRock)
      return highGround(stoneFill(map, tile), level);
    return highGround(m, level);
  }

  /** The lattice points at or beside which the ground of `material` may show: another country has the rest. */
  private near(material: number, n: number) {
    const claim = this.claims.get(material),
      { cols, owner, spots } = this,
      out = new Uint8Array(n);
    if (!claim) return out.fill(1);
    for (let k = 0; k < n; k++)
      // (turf grows on bare rock, whose own claim is another's)
      if (claim[k] > -1 || owner[k] === material || spots[k].stone > 0)
        for (const d of [0, 1, -1, cols, -cols, cols + 1, cols - 1, 1 - cols, -cols - 1])
          if (k + d >= 0 && k + d < n) out[k + d] = 1;
    return out;
  }

  /** The layers of `material` over the lattice, worked out when first asked for. */
  private laidOf(material: number) {
    let laid = this.laid.get(material);
    if (laid) return laid;
    const land = this.lands.get(material)!,
      n = this.cols * this.rows,
      wanted = this.near(material, n);
    laid = {
      land,
      lies: land.layers.map((layer, q) => {
        const out = new Float32Array(n);
        if (q && layer.lies)
          for (let k = 0; k < n; k++)
            out[k] = wanted[k] ? Math.max(-1.5, Math.min(1.5, layer.lies(this.spots[k]))) : -1.5;
        return out;
      }),
      shows: new Uint16Array(n).fill(1),
    };
    const { lies, shows } = laid,
      { cols, rows } = this;
    for (let q = 1; q < lies.length; q++) {
      const plane = lies[q],
        // below this at every corner it cannot show between them
        least = -SOFT - 0.5 * RAGGED * (land.layers[q].fray ?? 1) - 0.01;
      for (let j = 0; j < rows - 1; j++)
        for (let i = 0; i < cols - 1; i++) {
          const k = j * cols + i,
            // the shade at its edge is read a step back
            back = i ? k - 1 : k;
          if (
            plane[k] > least ||
            plane[k + 1] > least ||
            plane[k + cols] > least ||
            plane[k + cols + 1] > least ||
            plane[back] > least ||
            plane[back + cols] > least
          )
            shows[k] |= 1 << q;
        }
    }
    this.laid.set(material, laid);
    return laid;
  }

  private read(plane: Float32Array, k = this.k, u = this.u, v = this.v) {
    const c = this.cols;
    return (
      (plane[k] * (1 - u) + plane[k + 1] * u) * (1 - v) +
      (plane[k + c] * (1 - u) + plane[k + c + 1] * u) * v
    );
  }

  /**
   * Goes to world point (wx, wy), whose surface lies `up` world px high: `colour`, `strokes` and `lit`
   * are of that point from now on. The matter of the ground is read where the point is seen, so a bank
   * that falls toward the viewer has it as fine as the ground beside it and not drawn out. `p` is the
   * pixel: under strokes that hide it the ground is its plain tone.
   */
  at(wx: number, wy: number, up = 0, p = -1) {
    this.hidden = p >= 0 && this.paint[this.texelOf(p) * 4 + 3] > 0.99;
    this.back = up / 32;
    const fi = wx * NODES - this.i0,
      fj = wy * NODES - this.j0,
      i = Math.max(0, Math.min(this.cols - 2, Math.floor(fi))),
      j = Math.max(0, Math.min(this.rows - 2, Math.floor(fj)));
    this.k = j * this.cols + i;
    this.u = Math.max(0, Math.min(1, fi - i));
    this.v = Math.max(0, Math.min(1, fj - j));
    const sx = Math.floor((wx - wy) * 64) & (FRAY - 1),
      sy = Math.floor((wx + wy - 2 * this.back) * 32) & (FRAY - 1);
    this.texel = sy * FRAY + sx;
    this.first = -1;
    this.sampled = -1;
  }

  /**
   * The colour of `material`'s ground at the point, without strokes and light, in `out`: near a
   * border that of the country with the stronger claim to it.
   */
  colour(sheet: Uint8ClampedArray, material: number, wx: number, wy: number, out: number[]) {
    if (!this.claims.has(material)) {
      this.layers(sheet, material, wx, wy, out);
      this.sandy = SANDY.has(material) ? 1 : 0;
      this.snowy = this.lands.get(material)!.snow ? 1 : 0;
      return;
    }
    if (this.first < 0) this.contest();
    this.layers(sheet, this.first, wx, wy, out);
    this.sandy = SANDY.has(this.first) ? 1 : 0;
    this.snowy = this.lands.get(this.first)!.snow ? 1 : 0;
    if (this.lead > 0.16 || this.second < 0) return;
    // the two mesh along the same tongues as the layers; the first has at least half
    const t = this.lead + this.fray * 0.3,
      other = 1 - unit(t * 6 + 0.5);
    if (other <= 0) return;
    this.layers(sheet, this.second, wx, wy, guest);
    for (let c = 0; c < 3; c++) out[c] += (guest[c] - out[c]) * other;
    this.sandy += ((SANDY.has(this.second) ? 1 : 0) - this.sandy) * other;
    this.snowy += ((this.lands.get(this.second)!.snow ? 1 : 0) - this.snowy) * other;
  }
  /** How much of the shade of a bank the ground last coloured takes. */
  get shade() {
    return this.shades;
  }
  private shades = 1;
  /** How much of the ground last coloured is a winter ground, its snow laid already, 0 to 1. */
  snowy = 0;
  /** The colour of plain turf at the point, whatever the ground there is: what grows on bare rock. */
  turf(sheet: Uint8ClampedArray, wx: number, wy: number, out: number[]) {
    this.layers(sheet, Material.Grass, wx, wy, out);
    // short alpine turf: the tone of the high ground beside it, not the meadow's
    const light = 0.3 * out[0] + 0.59 * out[1] + 0.11 * out[2];
    for (let c = 0; c < 3; c++) out[c] = light * ALPINE[c];
  }
  /** How much of the ground last coloured is sand, 0 to 1. */
  sandy = 0;

  /** Finds the two strongest claims to the point. */
  private contest() {
    let a = -Infinity,
      b = -Infinity;
    this.second = -1;
    const { rivals, k, u, v } = this;
    for (let n = 0; n < rivals.length; n++) {
      const m = rivals[n].material,
        claim = this.read(rivals[n].claim, k, u, v);
      if (claim > a) {
        b = a;
        this.second = this.first;
        a = claim;
        this.first = m;
      } else if (claim > b) {
        b = claim;
        this.second = m;
      }
    }
    this.lead = a - b;
  }

  /** The layers of `material` at the point. */
  private layers(
    sheet: Uint8ClampedArray,
    material: number,
    wx: number,
    wy: number,
    out: number[],
  ) {
    const { land, lies, shows } = this.laidOf(material),
      { layers } = land,
      some = shows[this.k];
    this.fray = frayOf(land.edge ?? 'tongues')[this.texel] - 0.5;
    this.strong = land.light ?? 1;
    this.shades = land.shade ?? 1;
    let left = 1,
      r = 0,
      g = 0,
      b = 0,
      rim = 0;
    for (let q = layers.length - 1; q >= 0 && left > 0.01; q--) {
      if (!(some & (1 << q))) continue;
      const layer = layers[q];
      let a = 1,
        far = 0,
        shine = 0;
      if (q) {
        const at = this.read(lies[q]) + this.fray * RAGGED * (layer.fray ?? 1);
        a = unit(at * 5 + 0.5);
        if (at > -0.4 && at < 0.4 && layer.rim !== 0 && !this.hidden) {
          // a step toward the light: climbing into the layer it is lit, falling out of it it shades
          const du = this.u - RIM * NODES,
            back = du < 0 && this.k % this.cols > 0,
            sun = this.read(lies[q], back ? this.k - 1 : this.k, back ? du + 1 : Math.max(0, du)),
            to = unit((sun + this.fray * RAGGED * (layer.fray ?? 1)) * 5 + 0.5);
          rim += (a - to) * left * (layer.rim ?? 1);
        }
        if (a <= 0) continue;
        if (layer.deep) far = unit(at);
        if (layer.mirror && this.k > this.cols) {
          // the bank a little up the screen shows in it upside down, in broken flat streaks
          const over = this.read(lies[q], this.k - this.cols - 1);
          if (over < 0.35)
            shine =
              unit((0.35 - over) * 1.6) *
              unit((frayOf('drifts')[this.texel] - 0.42) * 6) *
              unit(at * 5) *
              0.55;
        }
      }
      if (this.hidden) {
        const w = left * a;
        r += w * layer.tone[0];
        g += w * layer.tone[1];
        b += w * layer.tone[2];
        left -= w;
        continue;
      }
      if (layer.surface !== this.sampled) {
        sampleSurface(sheet, layer.surface, wx - this.back, wy - this.back, texel);
        this.sampled = layer.surface;
      }
      const mean = meanOf(sheet, layer.surface),
        grain = layer.grain ?? 1,
        tone = layer.tone,
        deep = layer.deep ?? tone,
        w = left * a;
      r += w * (tone[0] + (deep[0] - tone[0]) * far + (texel[0] - mean[0]) * grain);
      g += w * (tone[1] + (deep[1] - tone[1]) * far + (texel[1] - mean[1]) * grain);
      b += w * (tone[2] + (deep[2] - tone[2]) * far + (texel[2] - mean[2]) * grain);
      if (shine > 0) {
        const tint = layer.mirror!;
        r += w * shine * (tint[0] - tone[0]);
        g += w * shine * (tint[1] - tone[1]);
        b += w * shine * (tint[2] - tone[2]);
      }
      left -= w;
    }
    const tones = rim > 0 ? RIM_LIT : RIM_DARK;
    out[0] = r * (1 + rim * tones[0]);
    out[1] = g * (1 + rim * tones[1]);
    out[2] = b * (1 + rim * tones[2]);
  }

  /** Where pixel `p` of the picture is in the strokes' plane, which has one texel more on each side. */
  private texelOf(p: number) {
    return p + this.wide + 1 + 2 * Math.floor(p / (this.wide - 2));
  }

  /**
   * Lays the strokes at pixel `p` over `color`, as much as `share` says. Returns how far up a blade it
   * is. With `crisp` above 0 each texel is that much farther from the mean of those beside it: the
   * close copies are shown larger than they are painted, and there grass and flowers keep their edges.
   */
  strokes(p: number, color: number[], share: number, crisp = 0) {
    const { paint, wide } = this,
      q = this.texelOf(p),
      o = q * 4,
      row = wide * 4;
    if (crisp > 0) {
      const sharp = (k: number) =>
          paint[k] +
          crisp *
            (paint[k] - (paint[k - 4] + paint[k + 4] + paint[k - row] + paint[k + row]) * 0.25),
        own = Math.min(1, sharp(o + 3)) * share;
      if (own <= 0) return 0;
      for (let c = 0; c < 3; c++)
        color[c] = color[c] * (1 - own) + Math.max(0, Math.min(255 * own, sharp(o + c) * share));
      return this.up[q] * share;
    }
    const a = paint[o + 3] * share;
    if (a <= 0) return 0;
    for (let c = 0; c < 3; c++) color[c] = color[c] * (1 - a) + paint[o + c] * share;
    return this.up[q] * share;
  }

  /**
   * The mean colour of what grows at map point (x, y), into `out`; false where little does. By the
   * ground's own rule and not by the strokes laid so far: every chunk that shows the point says the same.
   */
  grown(x: number, y: number, out: number[]) {
    const k = this.node(x + this.map.originX, y + this.map.originY),
      m = this.owner[k];
    if (!this.lands.has(m)) return false;
    const uses = this.layerAt(this.laidOf(m), k, 0.5).body ?? [];
    let left = 1,
      all = 0;
    out[0] = out[1] = out[2] = 0;
    for (let q = 0; q < uses.length && left > 0; q++) {
      const { ramp, size = 1, cover = 1 } = uses[q],
        share = Math.min(left, Math.max(0, this.shareOf(uses[q], q, this.spots[k]))),
        // a large one covers more
        wide = typeof size === 'number' ? size : (size[0] + size[1]) / 2,
        much = share * cover * wide * wide;
      left -= share;
      all += much;
      for (let c = 0; c < 3; c++) out[c] += ramp[1][c] * much;
    }
    if (all < 0.1) return false;
    for (let c = 0; c < 3; c++) out[c] /= all;
    return true;
  }

  /** The light of the form over `color`, as much as `share` says; the light itself, -1 to 1. */
  lit(color: number[], share: number) {
    // the light breaks along the same tongues as the edges, so it lies on the ground and is no haze
    // (on snow only a breath of them: streaks all over it would be ruled lines)
    const t = (this.read(this.light) + this.fray * (this.snowy ? 0.13 : 0.3)) * share,
      k = 1 + LIGHT * this.strong * t;
    color[0] *= k + WARM * t;
    color[1] *= k;
    color[2] *= k - COOL * t;
    const sunk = this.sinking ? this.read(this.sunk) * share : 0;
    if (sunk > 0) {
      const grey = 0.36 * color[0] + 0.56 * color[1] + 0.08 * color[2];
      if (grey > HEATH_LUMA) {
        // a grey stone keeps its light
        const high = Math.max(color[0], color[1], color[2]),
          hued = Math.min(
            1,
            Math.max(0, (2.6 * (high - Math.min(color[0], color[1], color[2]))) / high - 0.35),
          );
        const to = HEATH_LUMA + (grey - HEATH_LUMA) * STAYS;
        // most of its own hue is kept
        for (let c = 0; c < 3; c++)
          color[c] += ((0.5 * color[c] * to) / grey + 0.5 * to * SUNK[c] - color[c]) * sunk * hued;
      }
    }
    return t;
  }

  /** How near a cold country is, 0 to 1, from the ground of any other. */
  chill() {
    return this.frosty ? this.read(this.frost) : 0;
  }

  /** How a broad light breaks up over the ground last coloured, -0.5 to 0.5. */
  breaks() {
    return this.fray;
  }

  /** How far into a hollow (below 0) or up a rise the point lies, -1 to 1. */
  form() {
    const { k, u, v, cols, spots } = this;
    return (
      (spots[k].form * (1 - u) + spots[k + 1].form * u) * (1 - v) +
      (spots[k + cols].form * (1 - u) + spots[k + cols + 1].form * u) * v
    );
  }

  /** How much of the land round the point is marsh, 0 to 1. */
  marsh() {
    return this.spots[this.k].marsh;
  }

  /** The nearest lattice point to world point (wx, wy). */
  private node(wx: number, wy: number) {
    const i = Math.max(0, Math.min(this.cols - 1, Math.round(wx * NODES) - this.i0)),
      j = Math.max(0, Math.min(this.rows - 1, Math.round(wy * NODES) - this.j0));
    return j * this.cols + i;
  }
  /** The layer that shows at lattice point `k`; an edge is crossed now and then by `r` (0 to 1). */
  private layerAt(laid: Laid, k: number, r: number) {
    for (let q = laid.lies.length - 1; q > 0; q--)
      if (laid.lies[q][k] + (r - 0.5) * 0.3 > 0) return laid.land.layers[q];
    return laid.land.layers[0];
  }

  /** The layer on top at map point (x, y), or none where the ground is not laid here. */
  private top(x: number, y: number) {
    const k = this.node(x + this.map.originX, y + this.map.originY),
      m = this.owner[k];
    return this.lands.has(m) ? this.layerAt(this.laidOf(m), k, 0.5) : null;
  }
  /** How thick the blades that bend stand at map point (x, y), 0 to 1. */
  blades(x: number, y: number) {
    return this.top(x, y)?.blades ?? 0;
  }
  /** How long they are there, against a meadow's. */
  long(x: number, y: number) {
    return this.top(x, y)?.long ?? 1;
  }

  private stroke(
    area: { x: number; y: number; w: number; h: number },
    picture: { left: number; top: number; width: number; height: number; scale: number },
    lift: ((x: number, y: number) => number) | null,
    shows: (x: number, y: number) => boolean,
  ) {
    const { left, top, width, height, scale } = picture,
      { originX: ox, originY: oy } = this.map;
    // the buffers stay as large as the largest picture so far: sharp and plain chunks take turns
    const size = (width + 2) * (height + 2);
    this.wide = width + 2;
    if (this.up.length < size) {
      this.paint = new Float32Array(size * 4);
      this.up = new Float32Array(size);
    } else {
      this.paint.fill(0, 0, size * 4);
      this.up.fill(0, 0, size);
    }
    // the world's own screen plane, so that every chunk has the same places for them
    const shiftX = (ox - oy) * 32,
      shiftY = (ox + oy) * 16,
      x0 = left + shiftX - 20,
      x1 = left + shiftX + width / scale + 20,
      y0 = (area.x + area.y - 1) * 16 + shiftY - 16,
      y1 = (area.x + area.y + area.w + area.h) * 16 + shiftY + 20,
      { list } = this;
    list.length = 0;
    for (const find of [false, true]) {
      const [px, py] = find ? FIND : BODY,
        seed = this.map.seed + (find ? 2971 : 2963);
      for (let j = Math.floor(y0 / py); j <= Math.ceil(y1 / py); j++)
        for (let i = Math.floor(x0 / px); i <= Math.ceil(x1 / px); i++) {
          const X = (i + (j & 1 ? 0.5 : 0) + (hash2(i, j, seed) - 0.5) * 0.9) * px,
            Y = (j + (hash2(i, j, seed + 1) - 0.5) * 0.9) * py,
            wx = X / 64 + Y / 32,
            wy = Y / 32 - X / 64,
            x = wx - ox,
            y = wy - oy;
          if (x < area.x - 1.3 || y < area.y - 1.3 || x > area.x + area.w + TALLEST) continue;
          if (y > area.y + area.h + TALLEST) continue;
          const r = hash2(i, j, seed + 2),
            k = this.node(
              wx + (hash2(i, j, seed + 3) - 0.5) * STRAY,
              wy + (hash2(i, j, seed + 4) - 0.5) * STRAY,
            ),
            m = this.owner[k];
          // the foot itself has to stand on land
          if (!this.lands.has(m) || !this.lands.has(this.owner[this.node(wx, wy)])) continue;
          const layer = this.layerAt(this.laidOf(m), k, hash2(i, j, seed + 5)),
            uses = find ? layer.finds : layer.body;
          if (!uses) continue;
          const use = this.choose(uses, this.spots[k], r);
          if (!use || !shows(x, y)) continue;
          const z = lift ? lift(x, y) : 0;
          list.push({ X, Y, i, j, seed, use, z });
          if (!lift || find) continue;
          // a bank that falls toward the viewer shows more ground than the places on it: fill it
          const fall = z - lift(x + py / 32, y + py / 32),
            more = Math.min(6, Math.round(fall / py));
          for (let n = 1; n <= more; n++) {
            const f = n / (more + 1),
              again = this.choose(uses, this.spots[k], hash2(i, j, seed + 11 + n)) ?? use;
            list.push({
              X: X + (hash2(i, j, seed + 31 + n) - 0.5) * px,
              Y: Y + py * f,
              // draws of its own, so that it is no copy of the one above
              ...{ i: i + 7919 * n, j, seed, use: again },
              z: lift(x + (py * f) / 32, y + (py * f) / 32),
            });
          }
        }
    }
    list.sort((a, b) => a.Y + (a.use.front ?? 0) - b.Y - (b.use.front ?? 0) || a.X - b.X);
    for (const s of list) {
      const { i, j, seed, use } = s,
        span = use.size ?? 1,
        // sizes in steps, so that few pictures are drawn
        size =
          typeof span === 'number'
            ? span
            : span[0] + (Math.round(hash2(i, j, seed + 6) * 3) / 3) * (span[1] - span[0]),
        stamp = stampsOf(use.shape, size, scale)[Math.floor(hash2(i, j, seed + 7) * VARIANTS)];
      this.lay(
        stamp,
        Math.round((s.X - shiftX - left) * scale) + 1,
        Math.round((s.Y - shiftY - s.z - top) * scale) + 1,
        use,
        0.93 + 0.14 * hash2(i, j, seed + 8),
        width + 2,
        height + 2,
      );
    }
  }
  private readonly list: {
    X: number;
    Y: number;
    i: number;
    j: number;
    seed: number;
    use: StrokeUse;
    z: number;
  }[] = [];

  /** The stroke of `uses` that draw `r` (0 to 1) falls to at this spot, or none. */
  private choose(uses: readonly StrokeUse[], s: Spot, r: number) {
    for (let q = 0; q < uses.length; q++) {
      const share = this.shareOf(uses[q], q, s);
      if (r < share) return uses[q];
      r -= Math.max(0, share);
    }
    return null;
  }
  /** The share of the places at `s` that stroke `use`, the `q`th of its list, has. */
  private shareOf(use: StrokeUse, q: number, s: Spot) {
    const share = typeof use.share === 'number' ? use.share : use.share(s);
    if (!use.gather || share <= 0) return share;
    const n = surfaceNoise(s.wx / use.gather + q * 5.3, s.wy / use.gather - q * 3.7, 2981 + q);
    return share * 2.2 * unit((n - 0.42) / 0.24);
  }

  /** Lays one stroke with its foot at pixel (fx, fy). */
  private lay(
    stamp: { w: number; h: number; ax: number; ay: number; px: Uint8Array },
    fx: number,
    fy: number,
    use: StrokeUse,
    tone: number,
    width: number,
    height: number,
  ) {
    const { w, h, px } = stamp,
      x0 = fx - stamp.ax,
      y0 = fy - stamp.ay,
      { ramp } = use,
      cover = (use.cover ?? 1) / 255,
      [dark, body, lit] = ramp,
      bloom = ramp[3] ?? lit,
      { paint, up } = this;
    for (let y = Math.max(0, -y0); y < h && y + y0 < height; y++)
      for (let x = Math.max(0, -x0); x < w && x + x0 < width; x++) {
        const k = (y * w + x) * 4;
        if (!px[k + 1]) continue;
        const a = px[k + 1] * cover,
          keep = 1 - a,
          light = px[k] / 127.5,
          f = px[k + 3] / 255,
          low = light < 1 ? dark : body,
          high = light < 1 ? body : lit,
          t = light < 1 ? light : light - 1,
          p = (y + y0) * width + x + x0,
          o = p * 4;
        for (let c = 0; c < 3; c++) {
          const own = low[c] + (high[c] - low[c]) * t,
            // a blossom is shaded by its own light and nothing of the leaves shows in it
            petal = bloom[c] * (0.72 + 0.16 * light);
          paint[o + c] = paint[o + c] * keep + (own + (petal - own) * f) * tone * a;
        }
        paint[o + 3] = paint[o + 3] * keep + a;
        up[p] = up[p] * keep + (px[k + 2] / 255) * a;
      }
  }
}
const texel = [0, 0, 0],
  guest = [0, 0, 0];
/** The grounds that are sand: snow, light and shade treat them so (landscape.worker.ts). */
const SANDY: ReadonlySet<number> = new Set([Material.Desert, Material.Mesa]);

/** The level from which green country is alpine turf and grit, whatever its climate. */
const ALPINE_FROM = 6;
/** The ground of a tile of `material` at `level`: below the snow no meadow is in flower. */
export function highGround(material: number, level: number) {
  const green =
    material === Material.Grass || material === Material.Forest || material === Material.Taiga;
  return level >= ALPINE_FROM && green ? Material.Alpine : material;
}
/** Which of `KINDS` a tile is. */
function kindOf(map: LandscapeMap, i: number) {
  const t = map.terrain[i];
  if (t === Terrain.Water || t === Terrain.Ice) return 5;
  if (t === Terrain.Rock || t === Terrain.Mountain) return 4;
  const climate: number = climateAtIndex(map, i);
  if (climate === Biome.Mesa) return 7;
  if (climate === Biome.Desert || t === Terrain.Sand) return 0;
  if (climate === Biome.Taiga) return t === Terrain.Forest ? 1 : 2;
  if (climate === Biome.Swamp) return 3;
  return t === Terrain.Forest ? 1 : climate === Biome.Forest ? 8 : 6;
}
/**
 * The share of each of the kinds 0 to `count` - 1 in `kinds` round every tile, nearer tiles for
 * more, out to `out` tiles; none for a kind that is nowhere near.
 */
function around(kinds: Uint8Array, w: number, h: number, count: number, out: number) {
  const planes = new Array<Float32Array | null>(count).fill(null),
    weights: [number, number, number][] = [],
    far = Math.ceil(out);
  // the plane of the commonest kind is what the others leave of the whole
  const many = new Uint32Array(count);
  for (const k of kinds) many[k]++;
  const most = many.indexOf(Math.max(...many));
  let all = 0;
  for (let dy = -far; dy <= far; dy++)
    for (let dx = -far; dx <= far; dx++) {
      const k = 1 - Math.hypot(dx, dy) / (out + 0.8);
      if (k <= 0) continue;
      weights.push([dx, dy, k]);
      all += k;
    }
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const kind = kinds[y * w + x];
      if (kind === most) continue;
      const plane = (planes[kind] ??= new Float32Array(w * h));
      for (const [dx, dy, k] of weights) {
        const a = x + dx,
          b = y + dy;
        if (a >= 0 && b >= 0 && a < w && b < h) plane[b * w + a] += k / all;
      }
    }
  const rest = (planes[most] = new Float32Array(w * h).fill(1));
  for (let k = 0; k < count; k++) {
    const plane = planes[k];
    if (plane && k !== most) for (let i = 0; i < rest.length; i++) rest[i] -= plane[i];
  }
  for (let i = 0; i < rest.length; i++) if (rest[i] < 1e-6) rest[i] = 0;
  return planes;
}
/**
 * The share of `marked` tiles round every tile, nearer ones for more, out to twice `half`: two boxes
 * over one another along each axis, whose cost does not grow with how far they reach.
 */
function spread(marked: Uint8Array, w: number, h: number, half: number) {
  let from = Float32Array.from(marked),
    to = new Float32Array(w * h);
  for (let pass = 0; pass < 4; pass++) {
    const along = pass % 2 === 0,
      step = along ? 1 : w,
      lines = along ? h : w,
      n = along ? w : h;
    for (let q = 0; q < lines; q++) {
      const start = along ? q * w : q,
        at = (i: number) => from[start + Math.max(0, Math.min(n - 1, i)) * step];
      let sum = 0;
      for (let i = -half; i <= half; i++) sum += at(i);
      for (let i = 0; i < n; i++) {
        to[start + i * step] = sum / (2 * half + 1);
        sum += at(i + half + 1) - at(i - half);
      }
    }
    [from, to] = [to, from];
  }
  return from;
}
