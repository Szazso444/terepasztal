import { drawBit, layGreen, paintRim, paintSand, RIM_STEP, strew, vergeAt } from './beachPaint';
import { duneLight } from './duneLight';
import { lumaOf, sunLight } from './sunLight';
import { Material, materialAt, snowLineAt, stoneFill, type LandscapeMap } from './landscapeModel';
import {
  heightFactor,
  snowChannelLight,
  snowTint,
  reliefHeight,
  surfaceAlongRay,
  RELIEF_MAX,
  type TerrainRelief,
} from './terrainRelief';
import {
  BLEND_SIZE,
  SLOTS,
  SLOT_TILE,
  SLOT_WEIGHT,
  WATER_SLOT,
  grassDetail,
  hasWildSheet,
  paintedWater,
  plainTile,
  rockExposure,
  shareSurfaceDetail,
  shareWildSheet,
  surfaceNoise,
  surfaceColor,
  surfaceMaterial,
  wildTexel,
} from './terrainMaterials';
import {
  bankMaterial,
  channelsOf,
  frontAt,
  glaze,
  iceAt,
  iceSideAt,
  isRiver,
  moraineAt,
  riverAt,
  type Channels,
  type Lay,
  type RiverPoint,
} from './waterPaint';
import { cobble, streamAt, type StreamSite } from './hillStream';
import { FRINGE_EARTH, PAVING_FAR, PAVING_FRINGE, PAVING_SOLID, TownPaving } from './townPaving';
import { BuildingYards } from './buildingYard';
import { pavingFade, RoadPaint } from './roadPaint';
import { TUFT_HIDDEN, baseShows, ledgeAt, tuftShows } from './cliffFace';
import { PEAK, clusterDensity } from './clusters';
import { hash2 } from '../engine/rng';
import { Biome, Terrain, climateAtIndex, isArid } from '../world/tiles';
import { shoreOf, type Shore } from './water/shore';
import { BED_SINK } from './water/bed';
import { TALL_FROM, TALL_GRASS } from './grassTufts';
import { LandPainter, highGround } from './land/ground';
import { LANDS } from './land';
import { LitterPainter } from './land/litter';
import { ShadePainter } from './land/shade';
import { wornBy } from './land/places';
import { bankAt, bankShade, lightBank, lightSnow, noBank, SOFT_BANKS } from './land/bank';
import {
  between,
  earthAt,
  edgeAt,
  farLight,
  HillForm,
  openAt,
  slopeLight,
  spurAt,
  stepLight,
  withinStep,
  type SlopeLight,
} from './land/treads';
import { Verdure, grassOf } from './land/verdure';
import { MesaRock, redShare } from './mesaRock';
import { MesaWash } from './mesaWash';

let map: LandscapeMap,
  relief: TerrainRelief,
  samples: Uint8ClampedArray,
  reduced: Uint8ClampedArray;
// No map yet: every job is turned away until the first one arrives.
let version = -1,
  tint = 0xffffff,
  // how much of the ground the winter's snow covers, 0..1
  winter = 0;
/** The towns' paving: the paved tiles and the doorsteps, with the outline drawn from them. */
let paving = new TownPaving(0, 0, 0, 0, []);
/** The buildings' yards and door paths (buildingYard.ts). */
let yards = new BuildingYards(0, 0, 0, 0, []);
/** The roads (roadPaint.ts), none on the paving. */
let roads = new RoadPaint(0, 0, 0, 0, []);
/** The roads on the paving alone: the lanes of setts laid along them (townPaving.ts). */
let lanes = new RoadPaint(0, 0, 0, 0, []);
// Where snow starts, by biome id: sent by the landscape, as this worker cannot read the content.
let snowLevels: readonly number[] = [];
/** Rivers, falls and glaciers of the map (waterPaint.ts). */
let channels: Channels;
/** The sheet the current job reads, for `wildTexel`. */
let sheet: Uint8ClampedArray;
/** The ground of the open land: its form, layers and strokes (land/ground.ts). */
let land: LandPainter;
/** the pools of shade under trees, laid into it */
const pooled = new ShadePainter();
/** the small stones in the turf, laid over it */
const litter = new LitterPainter();
/** The hill through the steps of stony ground, and its light at the point being painted (land/treads.ts). */
const hill = new HillForm(),
  onSlope: SlopeLight = { light: 1, shade: 0, bare: 0, patch: 0, open: 0, rim: 0, blue: 0 };
/** The mesa's cliffs (mesaRock.ts). */
let cliffs: MesaRock;
/** Its dry washes (mesaWash.ts). */
let wash: MesaWash;
/** The bank at the point being painted, and what grows on the banks (land/verdure.ts). */
const bank = noBank(),
  verdure = new Verdure(),
  /** the ground before a bank's light, which is the colour of the blades on it */
  turf = [0, 0, 0];
const exactAt = (x: number, y: number) => reliefHeight(map, relief, x, y),
  heightAt = (x: number, y: number) => (cliffs.steps ? cliffs.height(x, y) : exactAt(x, y));
/** The grass in a bank's shade, before that shade, and what shows where it has slipped. */
const CALM = [128, 134, 72],
  EARTH = [150, 126, 86],
  EARTH_STONE = [176, 168, 146];
/** What a dry patch of the treads has more than a fresh one of red, green and blue. */
const TREAD_PATCH = [0.13, 0.07, 0.06];
/** How dark the turf of a bank may be before any shade. */
const TURF_LEAST = 112;
/** What short grass by a summit is against the turf below it: straw. */
const PALE_GRASS = [0.3, 0.17, 0.42];
/** The level from which no turf grows on the banks of stony ground. */
const TURF_TILL = 24;
/** How much of the broad light of a slope a grassy bank keeps. */
const BROAD = 0.4;
const river: RiverPoint = { water: 0, still: 0, bank: 0 };
/**
 * Tiles the bottom is painted out from the still water's shore, under the water's own drawing
 * (water/waterMesh.ts); 0 where there is none and the painted water is what shows.
 */
let sink = 0;
const aside: RiverPoint = { water: 0, still: 0, bank: 0 };
/** The point of a stream being painted (hillStream.ts). */
const streamSite = {
  /** the height there, world px */
  z: 0,
  stone(out: number[]) {
    this.rock(3.6, out);
  },
  gravel(out: number[]) {
    this.rock(6.2, out);
  },
  rock(size: number, out: number[]) {
    const wx = this.x + map.originX,
      wy = this.y + map.originY;
    cobble((wx - wy) * 32, (wx + wy) * 16 - this.z, size, out);
  },
  lineAt(dx: number, dy: number) {
    const x = this.x + dx,
      y = this.y + dy,
      at = Math.round(y) * map.w + Math.round(x),
      // over the edge of its tile the next one tells, if the stream runs there
      tile = map.terrain[at] === Terrain.Water && isRiver(map, at) ? at : this.tile;
    riverAt(channels, map, tile, x, y, aside);
    return aside.line!;
  },
  fall(u: number, v: number, out: number[]) {
    wildTexel(sheet, Material.FallLit, u, v, out);
  },
} as StreamSite & { z: number; rock(size: number, out: number[]): void };
const rubbleAt = (out: number[]) => streamSite.gravel(out);
const lay: Lay = { r: 0, g: 0, b: 0, a: 0, dark: 0 };
self.onmessage = async (event: MessageEvent) => {
  const data = event.data;
  try {
    if (data.url) {
      const response = await fetch(data.url);
      if (!response.ok) throw Error(`Terrain surfaces: ${response.status}`);
      const bitmap = await createImageBitmap(await response.blob());
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height),
        ctx = canvas.getContext('2d')!;
      ctx.drawImage(bitmap, 0, 0);
      bitmap.close();
      samples = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      reduced = halve(samples, canvas.width, canvas.height);
      shareSurfaceDetail(samples, reduced);
      await loadWild(data.url);
      await loadLitter(data.url);
      self.postMessage({ loaded: true });
      return;
    }
    if (data.map) {
      relief = data.relief;
      // The painter reads each tile's level to paint a forest on raised ground as grass.
      map = { ...data.map, levels: relief.tiles };
      channels = channelsOf(map, relief.style.step, relief.tiles ?? undefined);
      version = data.version;
      tint = data.tint;
      sink = data.bed ? BED_SINK : 0;
      winter = data.snow ?? 0;
      land = new LandPainter(map, relief.tiles, LANDS, data.season ?? 'summer');
      land.trodden = wornBy(map, relief.tiles);
      cliffs = new MesaRock(map, relief);
      wash = new MesaWash(map, relief.tiles);
      paving = new TownPaving(
        map.w,
        map.h,
        map.originX,
        map.originY,
        data.city,
        data.doorsteps ?? [],
      );
      yards = new BuildingYards(map.w, map.h, map.originX, map.originY, data.yards ?? []);
      const town = paving;
      roads = new RoadPaint(map.w, map.h, map.originX, map.originY, data.roads ?? [], (k) =>
        town.paved(k),
      );
      lanes = new RoadPaint(
        map.w,
        map.h,
        map.originX,
        map.originY,
        data.roads ?? [],
        (k) => !town.paved(k),
      );
      snowLevels = data.snowLevels;
      return;
    }
    const { x, y, w, h, id } = data,
      scale: number = data.scale ?? 1;
    // A job for a map this worker does not have is answered, never dropped: the landscape waits
    // for an answer before it hands the chunk out again.
    if (data.version !== version) {
      self.postMessage({ stale: true, id, scale, version: data.version });
      return;
    }
    const started = performance.now(),
      // Chunks drawn at one pixel per world pixel read a half-size copy, so they stay filtered.
      source = scale > 1 ? samples : reduced;
    sheet = source;
    const left = (x - y - h) * 32 - 4,
      top = (x + y - 1) * 16 - RELIEF_MAX - 5;
    const width = ((w + h) * 32 + 8) * scale,
      height = ((w + h) * 16 + RELIEF_MAX + 12) * scale;
    const canvas = new OffscreenCanvas(width, height),
      ctx = canvas.getContext('2d')!;
    const pixels = new Uint8ClampedArray(width * height * 4),
      color = [0, 0, 0],
      part = [0, 0, 0],
      wet = [0, 0, 0],
      blend = new Array<number>(BLEND_SIZE);
    pooled.begin(data.pools, { left, top, width, height, scale });
    litter.begin(data.litter, { left, top, width, height, scale });
    let hilly = false;
    for (let ty = Math.max(0, y - 2); ty < Math.min(map.h, y + h + 3) && !hilly; ty++)
      for (let tx = Math.max(0, x - 2); tx < Math.min(map.w, x + w + 3); tx++)
        if (relief.centres[ty * map.w + tx] > 0) {
          hilly = true;
          break;
        }
    // tiles the highest ground of the map can lift a point
    const most = hilly ? Math.min(RELIEF_MAX, relief.top) / 32 : 0,
      level = hilly ? levelGround(x - 1, y - 1, w + 2, h + 2) : null;
    cliffs.begin(x, y, w, h, width * height, scale);
    land.begin(
      { x, y, w, h },
      { left, top, width, height, scale },
      hilly ? heightAt : null,
      (tx, ty) => {
        if (!hilly) return true;
        if (!cliffs.steps) return baseShows(map, relief, tx, ty);
        const up = heightAt(tx, ty);
        return cliffs.seen(tx - up / 32, ty - up / 32) - up <= TUFT_HIDDEN;
      },
    );
    // the tiles of open land with one ground all through: nothing has to be blended there
    const plain = new Int16Array((w + 2) * (h + 2));
    for (let ty = 0; ty < h + 2; ty++)
      for (let tx = 0; tx < w + 2; tx++) {
        const own = plainTile(map, x + tx - 1, y + ty - 1);
        plain[ty * (w + 2) + tx] = STONES.has(own) || !land.has(own) ? -1 : own;
      }
    if (hilly && relief.tiles) hill.begin(relief.tiles, map.w, map.h, x, y, w, h);
    verdure.any = false;
    if (hilly && relief.style.crags && relief.style.rockFaces !== false)
      verdure.begin(
        map,
        relief,
        { x, y, w, h },
        { left, top, width, height, scale },
        bareTile,
        (x, y, out) => {
          const known = land.grown(x, y, out);
          // the banks of stony ground are turf, whatever lies on the treads between them
          if (known && grassOf(out) > 0.5) return true;
          if (!STONY.has(map.terrain[Math.round(y) * map.w + Math.round(x)])) return known;
          for (let c = 0; c < 3; c++) out[c] = BANK_GRASS[c];
          return true;
        },
      );
    wash.begin(x, y, w, h);
    for (let py = 0; py < height; py += 1)
      for (let px = 0; px < width; px += 1) {
        const sx = left + (px + 0.5) / scale,
          sy = top + (py + 0.5) / scale,
          bx = sx / 64 + sy / 32,
          by = sy / 32 - sx / 64;
        // no height can bring the point into this chunk
        if (bx >= x + w - 0.43 || by >= y + h - 0.43) continue;
        if (bx + most < x - 0.57 || by + most < y - 0.57) continue;
        // over ground that is level for some tiles round, the height and its light are not read
        const cx = Math.floor(bx) - x + 1,
          cy = Math.floor(by) - y + 1,
          raised = hilly && !(cx >= 0 && cy >= 0 && level![cy * (w + 2) + cx]),
          z = !raised
            ? 0
            : cliffs.steps
              ? cliffs.seen(bx, by)
              : surfaceAlongRay(map, relief, bx, by, 10);
        const tx = bx + z / 32,
          ty = by + z / 32;
        if (tx < -0.5 || ty < -0.5 || tx >= map.w - 0.5 || ty >= map.h - 0.5) continue;
        if (tx < x - 0.57 || ty < y - 0.57 || tx >= x + w - 0.43 || ty >= y + h - 0.43) {
          // a neighbour's ground, and not the next step of this chunk's own: past a crest
          if (Math.max(x - 0.57 - tx, y - 0.57 - ty, tx - x - w + 0.43, ty - y - h + 0.43) > LEAP)
            pixels[(py * width + px) * 4] = PAST_CREST;
          continue;
        }
        const wx = tx + map.originX,
          wy = ty + map.originY;
        const tileIndex = Math.round(ty) * map.w + Math.round(tx),
          terrain = map.terrain[tileIndex],
          paved = paving.paved(tileIndex),
          // How far inside the towns' paving this lies (tiles, townPaving.ts); well inside it the
          // paving alone shows and the ground under it is not painted.
          pave = paving.near(tileIndex) ? paving.distance(tx, ty) : -PAVING_FAR,
          solid = pave >= PAVING_SOLID;
        wallLight = !solid;
        // the mesa's steps have rock and light of their own
        const red = raised && cliffs.steps && !solid ? redShare(relief, map.w, map.h, tx, ty) : 0;
        color[0] = color[1] = color[2] = 0;
        // ice and the moraine that keeps snow off, as much of each as this point holds
        let ice = 0,
          rubble = 0;
        // Water keeps its colours under the season's tint, and so does the paving (below). The
        // water's share is the waterline bridges cut their supports to (paintedWater): none on a
        // town's tile, which is paved over its water too.
        const one = plain[(Math.round(ty) - y + 1) * (w + 2) + Math.round(tx) - x + 1];
        if (one >= 0)
          for (let m = 0; m < SLOTS; m++) {
            blend[m] = one;
            blend[m + SLOT_WEIGHT] = m ? 0 : 1;
            blend[m + SLOT_TILE] = tileIndex;
          }
        const waterWeight = solid || one >= 0 ? 0 : paintedWater(map, tx, ty, paved, blend, sink);
        // how far under the still water the bottom is that is painted here
        const under = sink > 0 && !solid && one < 0 ? shoreOf(map).line(tx, ty) : 0;
        // Tile-face style: rock shows where the slope is steep, not in random islands.
        // how much of it blades and stones of a bank cover
        let veg = 0;
        let steep: number | undefined =
            red > 0 || (hilly && !raised && relief.style.faces) ? 0 : undefined,
          slope = 0,
          // levels the surface climbs per tile here, once read
          levels = -1;
        if (
          !solid &&
          relief.style.faces &&
          relief.style.rockFaces !== false &&
          raised &&
          !(red > 0)
        ) {
          faceGradient(tx, ty);
          levels = Math.hypot(gradient[0], gradient[1]) / relief.style.step;
          if (relief.tiles && !relief.style.everyBankRock) {
            slope = unit((levels - 0.3) / 0.7);
            steep = 0;
            if (nearEdge(tileIndex)) {
              // the rock of a step is laid apart (land/outcrop.ts); without it a wall is plain rock
              if (!relief.style.crags) steep = wallness(tx, ty, levels, terrain);
            }
            const p = py * width + px;
            veg = verdure.turf(p);
          } else
            steep = unit((levels - 1.4 + (surfaceNoise(wx * 3, wy * 3, 617) - 0.5) * 0.6) / 0.4);
        }
        // how much of the point is sand: the beach's and the desert's, less the rock that shows in it
        let sand = 0,
          // and how much is a river's water, which runs over the rock
          // how much of it is the high country's
          stony = 0,
          // how far up a step's face it is there
          up = 0,
          beach = 0,
          // how much of it is ground laid by land/ground.ts, less the rock that shows in it
          open = 0;
        if (!solid) land.at(wx, wy, z);
        for (let m = 0; m < SLOTS && !solid; m++) {
          const weight = blend[m + SLOT_WEIGHT];
          if (!weight) continue;
          let material = blend[m];
          // the sand behind a beach is the beach's own, gone dry (beachPaint.ts)
          if (material === Material.Sand) material = Material.Beach;
          // Under a town's paving its water is its own ground, which worn setts show.
          if (paved && material === Material.Water) material = pavedGround(tx, ty);
          if (z > 2 && terrain === Terrain.Mountain && material === 7) material = Material.HighRock;
          // under the water's own drawing the only still water that shows is at a river's mouth
          if (sink > 0 && m === WATER_SLOT) material = Material.River;
          const tile = blend[m + SLOT_TILE];
          // A river is narrower than its tile: the ground beside it is its neighbours', damp.
          let channel = 0;
          if (material === Material.Water && isRiver(map, tile)) {
            riverAt(channels, map, tile, tx, ty, river);
            channel = river.water;
            material = bankMaterial(map, tile, tx, ty);
          } else if (map.terrain[tile] === Terrain.Ice)
            channel = iceAt(channels, map, tile, tx, ty);
          // the climate's own ground between the stones (desert sand, taiga moss...)
          const own = highGround(
              !STONES.has(material)
                ? material
                : relief.style.biomeTops
                  ? stoneFill(map, tile)
                  : Material.Grass,
              relief.tiles?.[tileIndex] ?? 0,
            ),
            bare = EXPOSED[material]
              ? (steep ?? (STONES.has(material) ? rockExposure(wx, wy) : 0))
              : 0;
          if (land.has(own)) {
            land.colour(source, own, wx, wy, part);
            if (bare > 0) {
              surfaceColor(source, STONES.has(material) ? material : Material.Rock, wx, wy, wet, 1);
              for (let c = 0; c < 3; c++) part[c] += (wet[c] - part[c]) * bare;
            }
            open += weight * (1 - bare);
            sand += weight * land.sandy * (1 - channel) * (1 - bare);
          } else surfaceColor(source, material, wx, wy, part, bare, own);
          if (map.terrain[tile] === Terrain.Ice) {
            for (let c = 0; c < 3; c++) part[c] *= RUBBLE_TONE[c];
            ice += channel * weight;
            rubble += (1 - channel) * weight;
            if (channel > 0) {
              surfaceColor(source, Material.Ice, wx, wy, wet);
              for (let c = 0; c < 3; c++) wet[c] *= ICE_TONE[c];
              glaze(wx, wy, map.seed, wet);
              for (let c = 0; c < 3; c++) part[c] += (wet[c] - part[c]) * channel;
            }
          } else if (blend[m] !== Material.Water && channels.iced[tile]) {
            // loose rubble does not lie on a wall: the rock beside it goes on there
            const bank =
              moraineAt(map, tile, tx, ty) *
              (1 - 0.8 * (steep ?? 0)) *
              (1 - 0.9 * unit((levels - 1) / 0.8)) *
              // on a slope the picture of it would be drawn out
              (relief.style.crags ? 1 - unit((slope - 0.1) / 0.3) : 1);
            rubble += bank * weight;
            if (bank > 0) {
              surfaceColor(source, Material.Moraine, wx, wy, wet);
              for (let c = 0; c < 3; c++) part[c] += (wet[c] * RUBBLE_TONE[c] - part[c]) * bank;
            }
          } else if (blend[m] === Material.Water && isRiver(map, tile) && !paved) {
            if (river.bank > 0 && channel < 1) {
              surfaceColor(source, Material.Bank, wx * 2, wy * 2, wet);
              for (let c = 0; c < 3; c++) {
                const damp = part[c] * 0.74 + (wet[c] - BANK_MEAN[c]) * 0.33;
                part[c] += (damp - part[c]) * 0.8 * river.bank;
              }
            }
            if (channel > 0) {
              surfaceColor(source, Material.River, wx, wy, wet);
              if (river.still > 0 && !sink) {
                const r = wet[0];
                const g = wet[1];
                const b = wet[2];
                surfaceColor(source, Material.Water, wx, wy, wet);
                wet[0] = r + (wet[0] - r) * river.still;
                wet[1] = g + (wet[1] - g) * river.still;
                wet[2] = b + (wet[2] - b) * river.still;
              }
              for (let c = 0; c < 3; c++) part[c] += (wet[c] - part[c]) * channel;
            }
          }
          // no grass grows under water: the ground goes on as gravel
          if (under > 0 && blend[m] !== Material.Water && !SANDS.has(material)) {
            surfaceColor(source, Material.Bank, wx, wy, wet);
            const gravel = unit(under / 0.2);
            for (let c = 0; c < 3; c++) part[c] += (wet[c] - part[c]) * gravel;
          }
          if (SANDS.has(material) && !land.has(own))
            sand += weight * (1 - channel) * (1 - (EXPOSED[material] ? (steep ?? 0) : 0));
          if (material === Material.Beach) beach += weight * (1 - channel);
          if (
            map.terrain[tile] === Terrain.Mountain ||
            map.terrain[tile] === Terrain.Water ||
            (map.biome[tile] === Biome.Mountain && map.terrain[tile] !== Terrain.Ice)
          )
            stony += weight;
          // beside the ice of a glacier too the slope is turf
          else if (map.terrain[tile] === Terrain.Ice) stony += weight * (1 - channel);
          for (let c = 0; c < 3; c++) color[c] += part[c] * weight;
        }
        // a bank of stony ground where no rock breaks out is a slope of turf, not gravel on edge
        if (
          (slope > 0 || rubble > 0) &&
          relief.style.crags &&
          stony > 0 &&
          waterWeight < 1 &&
          (relief.tiles?.[tileIndex] ?? 0) < TURF_TILL
        ) {
          land.turf(source, wx, wy, part);
          // (a steep flank would stretch a dark tuft of it into a hole)
          const plain = lumaOf(part);
          if (plain < TURF_LEAST)
            for (let c = 0; c < 3; c++) part[c] *= 1 + 0.75 * (TURF_LEAST / Math.max(1, plain) - 1);
          // toward the top the treads are short pale grass
          const crown =
            unit((z / relief.style.step - 1.1) / 1.3) * (1 - unit((slope - 0.35) / 0.4));
          for (let c = 0; c < 3; c++) part[c] *= 1 + PALE_GRASS[c] * 0.6 * crown;
          up =
            nearEdge(tileIndex) && relief.tiles
              ? withinStep(relief.tiles, map.w, map.h, tx, ty, z / relief.style.step)
              : 0;
          // (the broad treads keep the ground of the high country, a narrow one is all turf)
          const k = Math.max(
            unit((slope - 0.15) / 0.4) *
              Math.max(unit((up - 0.02) / 0.14), unit((slope - 0.6) / 0.3)) *
              (1 - Math.max(waterWeight, ice)) *
              stony *
              0.95,
            // the rubble beside the ice, whose picture a slope would draw out
            0.97 * Math.min(1, rubble) * (1 - waterWeight),
          );
          // it has the blades and the light of any turf
          open = Math.max(open, k);
          rubble *= 1 - k;
          for (let c = 0; c < 3; c++) color[c] += (part[c] - color[c]) * k;
        }
        // grass, leaves and stones over it, and the light of the ground's form; none in the water
        let blade = 0,
          form = 0;
        open = Math.min(1, open) * (1 - waterWeight);
        if (open > 0) {
          blade = land.strokes(py * width + px, color, open);
          form = land.lit(color, open);
          if (wash.any && z < 1.5) wash.paint(tx, ty, color, open);
        }
        // The green of an island comes over its sand, and any green ground ends on the sand in a rim.
        const shore = shoreOf(map);
        if (!solid && !paved && (beach > 0.004 || shore.beach(tx, ty, 0.5) > 0.01)) {
          const over = shore.green(tx, ty),
            // the land's green here and a step toward the sun; stone and desert have no such rim
            land = SOFT.has(blend[0]) ? 1 : 0,
            bare = shore.beach(tx, ty),
            green = 1 - bare * (1 - over),
            sunward = 1 - shore.beach(tx - RIM_STEP, ty) * (1 - shore.green(tx - RIM_STEP, ty));
          // dry grass between the sand and the ground behind it, whatever that is
          const verge = shore.isle[tileIndex] || !land ? 0 : vergeAt(shore, wx, wy, tx, ty, bare);
          if (over > 0 || verge > 0.01) {
            surfaceColor(source, Material.Grass, wx, wy, wet);
            if (verge > 0.01) layGreen(color, wet, verge * (1 - waterWeight), 1, wx, wy);
            // straw at the rim of an island's green, fresh inside
            if (over > 0)
              layGreen(color, wet, over * beach, 0.35 * (1 - shore.green(tx, ty, 0.3)), wx, wy);
            sand *= 1 - over;
            beach *= 1 - over;
          }
          if (land || over > 0 || sunward > green) paintRim(color, green, sunward);
        }
        // Patches of warmer and cooler ground over about twelve tiles, a few per cent, so a plain is
        // not one carpet (render only: the terrain and biome planes are untouched)
        if (!solid && waterWeight < 1 && (open < 1 || beach > 0)) {
          // value noise stays near the middle, so it is stretched to use the whole range; sand takes a
          // fifth of it, as the whole of it turns a yellow plain to grey
          const takes = (1 - 0.8 * sand) * (1 - open),
            n =
              surfaceNoise(tx / 12, ty / 12, 711) * 0.65 + surfaceNoise(tx / 5, ty / 5, 713) * 0.35,
            k =
              Math.max(-1, Math.min(1, (n - 0.5) * 12)) * (1 - waterWeight) * takes +
              // the sea's sand is one warm, bright strip all along the shore
              BEACH_LIFT * beach,
            // one slower drift of hue over about 24 tiles
            drift =
              Math.max(-1, Math.min(1, (surfaceNoise(tx / 24, ty / 24, 717) - 0.5) * 8)) * takes,
            lift = 1 + 0.14 * k;
          color[0] *= lift + 0.06 * k + 0.04 * drift;
          color[1] *= lift;
          color[2] *= lift - 0.08 * k - 0.05 * drift;
          if (beach > 0) paintSand(shoreOf(map), map.originX, map.originY, tx, ty, color, beach);
        }
        // A building's yard and its door paths are worn into its ground (buildingYard.ts), under
        // the paving; they keep out of the water and off a steep bank, as a yard is level ground.
        if (!solid && yards.near(tileIndex)) {
          yards.weigh(tx, ty, tileIndex);
          if (yards.touched) {
            if (raised && levels < 0) {
              faceGradient(tx, ty);
              levels = Math.hypot(gradient[0], gradient[1]) / relief.style.step;
            }
            const bank = raised ? unit((levels - 0.25) / 0.35) : 0;
            yards.paint(tx, ty, color, (1 - waterWeight) * (1 - bank), tint, source, part);
          }
        }
        // A road is painted over the yards and under the paving (roadPaint.ts), out of the water
        // but over the bank up to a bridge deck's end; it fades out over the paving's fringe,
        // short of its outline.
        let road = 0;
        if (!solid && roads.near(tileIndex) && (road = roads.weigh(tx, ty, tileIndex)) > 0) {
          const wet = waterWeight * (1 - roads.abutment(tx, ty, tileIndex));
          roads.paint(tx, ty, color, (1 - wet) * pavingFade(pave), tint, waterWeight);
        }
        // winter's snow, off the desert, the water, the wet sand of a shore and the roads' wheel
        // tracks; the grass between its patches is pale and dry
        let fallen = 0,
          edge = 0;
        if (winter > 0 && !solid) {
          const dryBeach = beach > 0 ? Math.min(beach, sand) * beachSnow(shore, tx, ty, wx, wy) : 0;
          // it lies in the hollows first, and long blades stand out of it
          const lie = open > 0 ? land.form() * open : 0,
            // its edge breaks up over the grass as every edge of the land does
            torn = open > 0 ? land.breaks() * open : 0,
            // and more of it the higher the ground
            deep = Math.min(1, winter * (1 + (0.07 * z) / relief.style.step)),
            cover = winterSnow(wx, wy, deep, lie, torn),
            own = winterRim,
            frost = winterFrost;
          // it has a thickness: its far edge throws a shade on the ground
          if (cover < 0.99) edge = Math.max(0, winterSnow(wx - 0.08, wy, deep, lie, torn) - cover);
          winterRim = own;
          fallen =
            cover *
            (1 - sand + dryBeach) *
            (1 - 0.7 * road) *
            (1 - 0.6 * unit((blade - 0.35) / 0.5));
          const dry = 0.5 * (1 - Math.max(waterWeight, sand, ice, steep ?? 0)),
            luma = lumaOf(color);
          for (let c = 0; c < 3; c++) color[c] += (luma * WINTER_GRASS[c] - color[c]) * dry;
          // the snow thins out into rime, on the lit tips of the grass first
          const rime =
            2 *
            dry *
            0.3 *
            // (on stony ground alone: other lands have a winter of their own)
            Math.min(1, stony) *
            frost *
            unit((luma - 70) / 80 + 0.7 * (surfaceNoise(wx * 21, wy * 21, 667) - 0.5));
          for (let c = 0; c < 3; c++) color[c] += (RIME[c] - color[c]) * rime;
        }
        let shade = 1,
          // how much of a slope's shade this ground takes (groundShade)
          takes = 1,
          // the light of the ground before a bank's, and what share that left of it
          unshaded = 0,
          banked = 1,
          // how much its levels follow each other closely (land/treads.ts)
          crowd = 0,
          // how much of the blades of its banks (land/verdure.ts) stands
          bladed = 1,
          // how much of a bank's face the winter's snow leaves bare
          faceOpen = 0;
        if (raised && !solid) takes = groundShade(color, terrain === Terrain.Forest, steep ?? 0);
        // a grassy bank has a light of its own (land/bank.ts), and little of the broad one
        const turned = raised && !solid && red < 1 && relief.tiles !== undefined;
        if (turned) {
          if (nearEdge(tileIndex))
            bankAt(map, relief, heightAt, tx, ty, land.breaks(), bank, softAt(tx, ty));
          else bank.on = bank.face = bank.crest = bank.foot = bank.soft = 0;
          unshaded = lumaOf(color);
          // a side that runs up the picture is seen edge on, and all its shade lies on one spot
          const edgeOn = (1 - Math.min(1, Math.abs(bank.near) * 1.5)) * (1 - Math.min(1, sand));
          bank.foot *= 1 - (stony > 0 ? 0.85 : 0.5) * edgeOn;
          bank.on *= 1 - (stony > 0 ? 0.8 : 0.45) * edgeOn;
          if (stony > 0 && relief.style.crags) {
            const much = Math.min(1, stony);
            // the next step begins where the shade of this one would still lie
            bank.foot *= 1 - 0.55 * much;
            if (nearEdge(tileIndex)) {
              const { step } = relief.style,
                here = z / step,
                dry = much * (1 - Math.max(waterWeight, ice, rubble)),
                X = sx + (map.originX - map.originY) * 32,
                Y = sy + (map.originX + map.originY) * 16;
              hill.seen(bx, by, z, step);
              const close = hill.close * much;
              crowd = close;
              let face = 0,
                k = 1,
                bare = 0;
              if (close < 1) {
                face = withinStep(relief.tiles!, map.w, map.h, tx, ty, here);
                const at = (px: number, py: number) => heightAt(px, py) / step,
                  spur = face > 0 ? 0 : spurAt(at, tx, ty, here),
                  // on a spur the light of both its sides would meet: the edge to the camera alone has it
                  edge = face > 0 ? 0 : edgeAt(at, tx, ty, here) ** (1 + 2 * spur),
                  top = Math.ceil(here - 0.01);
                k = stepLight(face, edge, top, wx, wy, between.rise);
                if (k < 1) k += (1 - k) * 0.75 * edgeOn;
                bladed *= 1 - 0.8 * edgeOn * much;
                if (bank.near < 0) {
                  k *= 1 + (farLight(at, tx, ty, here, wx, wy) - 1) * (1 - spur);
                  // (behind a flank of several levels nothing but their edges shows)
                  bank.foot *= 1 - 0.7 * much;
                }
                bladed *= 1 - 0.7 * spur;
                if (winter > 0 && face > 0 && bank.near > 0)
                  faceOpen = openAt(face, top, wx, wy) * unit(bank.near * 2) * dry * (1 - close);
                if (face > 0 && bank.near > 0)
                  bare = face < 0.7 ? earthAt(top, face / 0.68, wx, wy) : 0;
              }
              if (close > 0) {
                let more = 0;
                if (winter > 0) {
                  // the treads carry more of it than level ground, as it slides off the banks
                  const lie = open > 0 ? land.form() * open : 0,
                    torn = open > 0 ? land.breaks() * open : 0;
                  more = winterSnow(wx, wy, Math.min(0.98, winter + 0.5), lie, torn);
                }
                slopeLight(hill, wx, wy, X, Y, onSlope, winter > 0 ? 0.4 : 1, more);
                k += (onSlope.light - k) * close;
                bare += (onSlope.bare - bare) * close;
                // the treads are of drier and of fresher ground, in patches larger than a step
                for (let c = 0; c < 3; c++)
                  color[c] *= 1 + TREAD_PATCH[c] * onSlope.patch * close * dry;
                // no pale tuft stands in the shade of a bank, and none of the tiles' own light is left
                const calm = 0.3 * onSlope.shade * close * dry;
                for (let c = 0; c < 3; c++) color[c] += (CALM[c] - color[c]) * calm;
                if (winter > 0) {
                  fallen +=
                    (Math.max(fallen, more, onSlope.rim) * (1 - ice) * (1 - 0.7 * road) - fallen) *
                    close *
                    dry;
                  faceOpen += (onSlope.open - faceOpen) * close * dry;
                  edge *= 1 - close;
                }
                bank.on *= 1 - close;
                bank.foot *= 1 - close;
                bank.crest *= 1 - close;
                bladed *= 1 - close;
              }
              if (bare > 0) {
                // earth with crumbs and small stones in it
                const grain = surfaceNoise(X * 0.8, Y * 1.1, 661),
                  own = grain > 0.73 ? EARTH_STONE : EARTH,
                  light = 0.84 + 0.36 * surfaceNoise(X * 0.9, Y * 0.9, 663);
                for (let c = 0; c < 3; c++)
                  color[c] += (own[c] * light - color[c]) * 0.85 * bare * dry;
              }
              const kept = 1 + (k - 1) * dry * (1 - 0.25 * bare);
              for (let c = 0; c < 3; c++) color[c] *= kept;
              // a step that falls away is a thin line of grass: it comes and goes
              if (bank.near < 0)
                bladed *=
                  1 -
                  0.85 *
                    much *
                    unit(-bank.near * 2) *
                    (1 - unit((surfaceNoise(wx * 0.8, wy * 0.8, 665) - 0.36) / 0.2));
            }
          }
          if (veg > 0) {
            for (let c = 0; c < 3; c++) turf[c] = color[c];
            // the blades have one colour each, under the light and the season of the ground they stand on
            if (verdure.colour(py * width + px, turf)) {
              land.lit(turf, open);
              if (winter > 0) {
                const luma = lumaOf(turf);
                for (let c = 0; c < 3; c++) turf[c] += (luma * WINTER_GRASS[c] - turf[c]) * 0.5;
              }
            }
          }
          lightBank(
            color,
            bank,
            (1 - red) * (1 - (steep ?? 0)) * (1 - Math.max(waterWeight, ice, rubble)),
            sand,
          );
          // the paving takes the broad light whole, and the ground does toward its edge
          takes *= BROAD + (1 - BROAD) * unit(1 + pave / PAVING_FRINGE);
          banked =
            bank.on > 0 || bank.foot > 0 || bank.soft > 0
              ? lumaOf(color) / Math.max(1, unshaded)
              : 1;
          // blades and stones of the bank; under a winter of its own they lie in the snow
          if (veg > 0) verdure.lay(py * width + px, color, turf, bladed);
        }
        let rock = 0;
        if (red > 0) {
          for (let c = 0; c < 3; c++) stone[c] = color[c];
          rock = cliffs.paint(py * width + px, tx, ty, z, stone, Math.min(1, sand));
        }
        if (red === 1) {
          shade = rock;
          for (let c = 0; c < 3; c++) color[c] = stone[c];
        } else if (raised && relief.style.faces) {
          shade = faceShade(tx, ty);
          // turf that looks to the sun is little brighter than the meadow it lies in
          if (turned && shade > 1 && !(steep! > 0)) shade = 1 + (shade - 1) * (0.1 + 0.9 * sand);
          if (shade < 1) shade = 1 - (1 - shade) * takes;
          // its banks have light enough of their own, one close behind the other
          if (turned && shade < 1)
            shade += (1 - shade) * Math.max(0.75 * Math.min(1, stony), crowd);
        } else if (raised) {
          const dx =
            (reliefHeight(map, relief, tx + 0.65, ty) - reliefHeight(map, relief, tx - 0.65, ty)) /
            1.3;
          const dy =
            (reliefHeight(map, relief, tx, ty + 0.65) - reliefHeight(map, relief, tx, ty - 0.65)) /
            1.3;
          shade = Math.max(0.83, Math.min(1.12, 1 + dx * 0.012 - dy * 0.015));
        }
        snowed = 0;
        // The paving is lit by its level like the ground, the solid middle too, so the line from
        // which the ground under it is not painted shows no step; snow goes on painted ground only.
        if (raised && red < 1 && waterWeight < 1) {
          // Grass on a slope reads a shade apart from grass on the flat.
          const bankGrass = relief.style.bankGrass;
          if (bankGrass && slope > 0 && !turned) {
            // sand has no grass to darken: the cool tone made mud of a dune's side
            const k = slope * (1 - (steep ?? 0)) * takes * bankGrass.amount * (1 - sand),
              tone = BANK_TONES[bankGrass.tone];
            for (let c = 0; c < 3; c++) color[c] *= 1 + (tone[c] - 1) * k;
          }
          const warm = relief.style.faceTint;
          if (warm) {
            // lit faces lean warm, faces turned away lean cool
            const // a turf bank is a lighter green in the sun, not a yellow one
              t =
                Math.max(-1, Math.min(1, (shade - 1) / 0.4)) *
                warm *
                (turned ? 0.3 + 0.7 * sand : 1);
            color[0] *= 1 + 0.07 * t;
            color[2] *= 1 - 0.1 * t;
          }
          shade *= previewLooks(
            tx,
            ty,
            z,
            wx,
            wy,
            snowLine(tx, ty, wx, wy),
            steep ?? 0,
            shade,
            solid || terrain === Terrain.Ice ? null : color,
            // drifts lie over the rubble beside the ice, so it is seated in the snow
            Math.max(waterWeight, 0.35 * ice, 0.25 * rubble),
            source,
            fallen,
            faceOpen > 0.01 ? 1 - faceOpen : -1,
          );
          // the shade of a soft bank is broad: the slope's own, a narrow dark line, is little of it
          if (turned && bank.soft > 0 && shade < 1)
            shade += (1 - shade) * 0.7 * bank.soft * (1 - Math.max(steep ?? 0, sand));
          // the bank's own shade, the slope's and what falls on it from above are one: together they
          // leave the ground readable
          if (turned && banked * shade < 1)
            shade +=
              (bankShade(banked * shade) / banked - shade) *
              (1 - Math.max(steep ?? 0, sand, snowed));
          // the light of a slope lies on the ground in tongues, on sand in streaks, not as a haze
          if (open > 0) shade = 1 + (shade - 1) * (1 + 1.1 * land.breaks() * open);
          shade = duneLight(color, shade, sand * (1 - Math.max(waterWeight, ice, snowed)));
          // water, ice and snow have a light of their own, and paving that of its level
          if (pave <= 0)
            shade +=
              (sunLight(shade, lumaOf(color)) - shade) * (1 - Math.max(waterWeight, ice, snowed));
        } else if (fallen > 0 && waterWeight < 1 && !(red > 0))
          laySnow(fallen, wx, wy, shade, 1, color, waterWeight, source);
        // where the red country ends its rock gives way to the other land's bank
        if (red > 0 && red < 1) {
          for (let c = 0; c < 3; c++)
            color[c] = color[c] * (1 - red) + ((stone[c] * rock) / shade) * red;
        }
        if (pave > -PAVING_FRINGE) {
          // The ground under the season's tint, then the paving, or the packed earth just outside
          // it, over its land: neither reaches into water.
          const land = 1 - waterWeight;
          for (let c = 0; c < 3; c++)
            color[c] *= waterWeight + (land * ((tint >> (16 - c * 8)) & 255)) / 255;
          if (pave > 0) {
            // a road across the square runs on as a lane of setts laid along it
            if (lanes.near(tileIndex)) {
              const lane = lanes.centre(tx, ty, tileIndex);
              paving.paint(tx, ty, pave, color, scale, part, lane, lanes.axis(tx, ty, tileIndex));
            } else paving.paint(tx, ty, pave, color, scale, part);
            for (let c = 0; c < 3; c++) color[c] = (color[c] + (part[c] - color[c]) * land) * shade;
          } else {
            const earth = paving.fringe(tx, ty, pave) * land;
            for (let c = 0; c < 3; c++)
              color[c] = (color[c] + (FRINGE_EARTH[c] - color[c]) * earth) * shade;
          }
        } else
          // Water, ice and snow keep their colours under the season's tint, and a stream on a hill
          // the lowland's: no slope darkens it.
          for (let c = 0; c < 3; c++) {
            const keep = Math.max(waterWeight, ice, snowed);
            color[c] *=
              (shade + (1 - shade) * waterWeight) *
              (keep + ((1 - keep) * ((tint >> (16 - c * 8)) & 255)) / 255);
          }
        // Snow and ice stay under the cursor's white, however high they lie.
        if (ice > 0 || snowed > 0) {
          for (let c = 0; c < 3; c++) color[c] = Math.min(color[c], SNOW_CAP[c]);
          // snow is blue where the ground turns from the light
          if (form < 0) for (let c = 0; c < 3; c++) color[c] *= 1 + SNOW_SHADE[c] * form * snowed;
        }
        // (what is left in summer lies level, clean and white)
        if (turned && snowed > 0) {
          lightSnow(color, bank, snowed * (1 - (steep ?? 0)) * (winter > 0 ? 1 : 0.3));
          if (winter > 0 && crowd > 0) {
            // on a slope of many steps: white along each edge, blue in the face and down to its foot
            const much = snowed * crowd,
              white = 0.6 * onSlope.rim * much;
            for (let c = 0; c < 3; c++) {
              color[c] *= 1 - SNOW_FACE[c] * onSlope.blue * much;
              color[c] += (255 - color[c]) * white;
            }
          }
        }
        if (edge > 0 && sand < 0.5)
          for (let c = 0; c < 3; c++) color[c] *= 1 - EDGE_SHADE[c] * edge * (1 - waterWeight);
        // A fall's cascade and an ice front go over the lit ground: they are water and ice, the
        // light is their own.
        if (channels.any) {
          const falls = channels.falls.get(tileIndex);
          const fronts = channels.fronts.get(tileIndex);
          const flows =
            terrain === Terrain.Water &&
            !paved &&
            isRiver(map, tileIndex) &&
            (falls || channels.course.high[tileIndex] > 0);
          const icy = terrain === Terrain.Ice || channels.iced[tileIndex] > 0;
          if (flows || fronts || icy) {
            lay.a = lay.dark = 0;
            streamSite.x = tx;
            streamSite.y = ty;
            streamSite.z = z;
            if (icy)
              iceSideAt(
                channels,
                map,
                tileIndex,
                tx,
                ty,
                unit((levels - 1.4) / 1.2),
                winter,
                rubbleAt,
                lay,
              );
            if (flows) {
              riverAt(channels, map, tileIndex, tx, ty, river);
              const s = streamSite;
              s.map = map;
              s.course = channels.course;
              s.legs = channels.legs[tileIndex];
              s.tile = tileIndex;
              s.water = river.water;
              s.line = river.line!;
              s.steps = falls;
              s.winter = isArid(map.climate?.[tileIndex] ?? map.biome[tileIndex])
                ? 0
                : Math.min(1, winter * 1.6);
              s.snow = s.winter > 0 ? s.winter * winterSnow(wx, wy, winter) : 0;
              streamAt(s, lay);
            }
            if (fronts) for (const f of fronts) frontAt(f, tx, ty, z, ice, rubbleAt, lay);
            const ground = 1 - lay.dark;
            for (let c = 0; c < 3; c++) color[c] *= ground;
            if (lay.a > 0) {
              color[0] += (lay.r - color[0]) * lay.a;
              color[1] += (lay.g - color[1]) * lay.a;
              color[2] += (lay.b - color[2]) * lay.a;
            }
          }
        }
        if (pooled.any && open > 0) pooled.lay(py * width + px, color, open, land.breaks());
        if (litter.any) litter.lay(py * width + px, color, tint, winter);
        const k = (py * width + px) * 4;
        pixels[k] = color[0];
        pixels[k + 1] = color[1];
        pixels[k + 2] = color[2];
        pixels[k + 3] = 255;
      }
    cliffs.outline(pixels, width, height, scale);
    widen(pixels, width, height);
    ctx.putImageData(new ImageData(pixels, width, height), 0, 0);
    // Identical world-seeded strokes overlap without extending chunk alpha boundaries.
    ctx.globalCompositeOperation = 'source-atop';
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    const tufts: number[] = [];
    const ox = map.originX,
      oy = map.originY;
    const tinted = (r: number, g: number, b: number, a: number) =>
      `rgba(${Math.round((r * ((tint >> 16) & 255)) / 255)},${Math.round((g * ((tint >> 8) & 255)) / 255)},${Math.round((b * (tint & 255)) / 255)},${a})`;
    for (
      let iy = Math.floor((y + oy - 0.7) / 0.18);
      iy <= Math.ceil((y + h + oy + 0.7) / 0.18);
      iy++
    )
      for (
        let ix = Math.floor((x + ox - 0.7) / 0.18);
        ix <= Math.ceil((x + w + ox + 0.7) / 0.18);
        ix++
      ) {
        const tuftRoll = hash2(ix, iy, 238),
          tuftShare = grassDetail(ix * 0.18, iy * 0.18) * 0.34;
        // clumps and gaps (clusters.ts): the cheap test first, the field only for the few that pass
        if (tuftRoll > tuftShare * PEAK) continue;
        // tall grass stands close everywhere: it is what shows a gust run
        if (
          land.long(ix * 0.18 - ox, iy * 0.18 - oy) <= TALL_FROM &&
          tuftRoll > tuftShare * clusterDensity('tuft', ix * 0.18, iy * 0.18, map.seed)
        )
          continue;
        const tx = ix * 0.18 - ox + (hash2(ix, iy, 111) - 0.5) * 0.15,
          ty = iy * 0.18 - oy + (hash2(ix, iy, 114) - 0.5) * 0.15;
        if (tx < -0.5 || ty < -0.5 || tx >= map.w - 0.5 || ty >= map.h - 0.5) continue;
        // none on the paving, nor on the packed earth round it, nor on a building's yard, nor on a
        // road's core (on its soft edge they may grow)
        if (onPaving(tx, ty, -0.1) || onYard(tx, ty) || onRoad(tx, ty)) continue;
        let material = surfaceMaterial(map, tx, ty);
        if (material === Material.Beach && shoreOf(map).green(tx, ty) > 0.7) material = 0;
        if (![0, 1, 3, 4, 7].includes(material)) continue;
        if (land.has(material) && hash2(ix, iy, 241) > land.blades(tx, ty)) continue;
        if (material === 7 && rockExposure(tx + ox, ty + oy) > 0.45) continue;
        // no grass grows through snow
        const tile = Math.round(ty) * map.w + Math.round(tx);
        const line = snowLineAt(map, snowLevels, tile) - 0.25;
        if (reliefHeight(map, relief, tx, ty) / relief.style.step >= line) continue;
        if (winter > 0 && winterSnow(tx + ox, ty + oy, winter) > 0.5) continue;
        // none on a wall, nor on a ledge in it, nor on ground a taller bank hides from the camera
        if (hilly && !tuftShows(map, relief, tx, ty)) continue;
        const sx = (tx - ty) * 32 - left,
          sy = (tx + ty) * 16 - reliefHeight(map, relief, tx, ty) - top;
        const long = land.long(tx, ty),
          length = (1.6 + hash2(ix, iy, 17) * 1.5) * long;
        if (tx >= x - 0.5 && ty >= y - 0.5 && tx < x + w - 0.5 && ty < y + h - 0.5)
          tufts.push(sx, sy, length, long > TALL_FROM ? TALL_GRASS : material);
      }
    // Small stones are baked into the same terrain image, never spawned as objects.
    for (let iy = Math.floor((y + oy - 0.7) / 0.4); iy <= Math.ceil((y + h + oy + 0.7) / 0.4); iy++)
      for (
        let ix = Math.floor((x + ox - 0.7) / 0.4);
        ix <= Math.ceil((x + w + ox + 0.7) / 0.4);
        ix++
      ) {
        const r = hash2(ix, iy, 812);
        if (r > 0.045 * PEAK) continue;
        if (r > 0.045 * clusterDensity('pebble', ix * 0.4, iy * 0.4, map.seed)) continue;
        const tx = ix * 0.4 - ox + (hash2(ix, iy, 819) - 0.5) * 0.3,
          ty = iy * 0.4 - oy + (hash2(ix, iy, 817) - 0.5) * 0.3;
        if (tx < -0.5 || ty < -0.5 || tx >= map.w - 0.5 || ty >= map.h - 0.5) continue;
        // the open land has stones of its own (land/ground.ts)
        const material = surfaceMaterial(map, tx, ty);
        if (material === Material.Water || land.has(material)) continue;
        if (onPaving(tx, ty, -0.05) || onRoad(tx, ty)) continue;
        const sx = (tx - ty) * 32 - left,
          sy = (tx + ty) * 16 - reliefHeight(map, relief, tx, ty) - top;
        const size = 0.8 + hash2(ix, iy, 82) * 1.1;
        ctx.fillStyle = tinted(88, 91, 70, 0.3);
        ctx.beginPath();
        ctx.ellipse(sx, sy + 0.3, size * 1.2, size * 0.45, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = tinted(162, 160, 130, 0.66);
        ctx.beginPath();
        ctx.moveTo(sx - size, sy);
        ctx.lineTo(sx - size * 0.4, sy - size * 0.6);
        ctx.lineTo(sx + size * 0.7, sy - size * 0.45);
        ctx.lineTo(sx + size, sy + 0.2);
        ctx.lineTo(sx, sy + 0.45);
        ctx.closePath();
        ctx.fill();
      }
    if (shoreOf(map).any)
      for (const b of strew(shoreOf(map), map, x - 0.6, y - 0.6, w + 0.2, h + 0.2)) {
        if (b.x < -0.5 || b.y < -0.5 || b.x >= map.w - 0.5 || b.y >= map.h - 0.5) continue;
        if (onPaving(b.x, b.y, -0.05) || onYard(b.x, b.y) || onRoad(b.x, b.y)) continue;
        const up = reliefHeight(map, relief, b.x, b.y);
        drawBit(ctx, b, (b.x - b.y) * 32 - left, (b.x + b.y) * 16 - up - top, tinted);
      }
    const grass = new Float32Array(tufts);
    const output = ctx.getImageData(0, 0, width, height).data;
    self.postMessage(
      {
        id,
        version,
        left,
        top,
        width,
        height,
        scale,
        pixels: output,
        grass,
        tint,
        ms: performance.now() - started,
      },
      { transfer: [output.buffer, grass.buffer] },
    );
  } catch (error) {
    // The stack goes separately: Firefox's does not repeat the message.
    self.postMessage({
      error: String(error),
      stack: error instanceof Error ? error.stack : undefined,
    });
  }
};
/**
 * The wild sheet beside the surface sheet at `url`, and its half-size copy. A painter without it
 * goes on with the plain materials (WILD_FALLBACK).
 */
async function loadWild(url: string) {
  try {
    const response = await fetch(url.replace('terrain-surfaces', 'wild-surfaces'));
    if (!response.ok) return;
    const bitmap = await createImageBitmap(await response.blob());
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height),
      ctx = canvas.getContext('2d')!;
    ctx.drawImage(bitmap, 0, 0);
    bitmap.close();
    const wild = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    shareWildSheet(samples, wild);
    shareWildSheet(reduced, halve(wild, canvas.width, canvas.height));
  } catch {
    // the plain materials stand in
  }
}
/**
 * For the cells between tile centres from (x0, y0), `w` by `h` of them: 1 where all the ground that
 * a point there could show or be lit by lies on level 0, so that it is painted as level land is.
 */
function levelGround(x0: number, y0: number, w: number, h: number) {
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let level = 1;
      for (let dy = -2; dy <= 8 && level; dy++)
        for (let dx = -2; dx <= 8; dx++) {
          const tx = x0 + x + dx,
            ty = y0 + y + dy;
          if (tx < 0 || ty < 0 || tx >= map.w || ty >= map.h) continue;
          const k = ty * map.w + tx;
          // further off, toward the camera, only what is high enough to stand before the point
          if (relief.centres[k] > Math.max(0, (Math.max(dx, dy) - 4) * 32)) level = 0;
          else if (relief.lift?.[k] || relief.rails?.has(k)) level = 0;
        }
      out[y * w + x] = level;
    }
  return out;
}
/** The small stones' pictures beside the surface sheet at `url`; without them none is laid. */
async function loadLitter(url: string) {
  try {
    const at = (kind: string) => url.replace(/terrain-surfaces\.png/, `land_stone.${kind}`),
      [picture, table] = await Promise.all([fetch(at('png')), fetch(at('json'))]);
    if (!picture.ok || !table.ok) return;
    const { frames, resolution } = await table.json(),
      bitmap = await createImageBitmap(await picture.blob()),
      { width, height } = bitmap,
      ctx = new OffscreenCanvas(width, height).getContext('2d')!;
    ctx.drawImage(bitmap, 0, 0);
    bitmap.close();
    litter.load(ctx.getImageData(0, 0, width, height).data, width, frames, resolution ?? 1);
  } catch {
    // the turf stays without them
  }
}
/** 2×2 box reduction of the packed surface sheet. */
function halve(pixels: Uint8ClampedArray, width: number, height: number) {
  const w = width >> 1,
    h = height >> 1,
    out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      for (let c = 0; c < 4; c++) {
        const k = (y * 2 * width + x * 2) * 4 + c;
        out[(y * w + x) * 4 + c] =
          (pixels[k] + pixels[k + 4] + pixels[k + width * 4] + pixels[k + width * 4 + 4] + 2) >> 2;
      }
  return out;
}
/** Does the towns' paving reach map point (x, y) on the map, to within `margin` tiles outside it? */
function onPaving(x: number, y: number, margin: number) {
  return paving.near(Math.round(y) * map.w + Math.round(x)) && paving.distance(x, y) > margin;
}
/** Is map point (x, y) well inside a building's yard or on a door path? */
function onYard(x: number, y: number) {
  const k = Math.round(y) * map.w + Math.round(x);
  return yards.near(k) && yards.weigh(x, y, k) > 0.5;
}
/** Is map point (x, y) on a road's core, inside its soft edge? */
function onRoad(x: number, y: number) {
  return roads.onCore(x, y, Math.round(y) * map.w + Math.round(x));
}
/**
 * The ground under the paving of the town's tile at (x, y) where its blend reads water: the tile's
 * own land (a town's tile is never water; grass if the map says otherwise).
 */
function pavedGround(x: number, y: number) {
  const own = materialAt(map, Math.round(x), Math.round(y));
  return own === Material.Water ? Material.Grass : own;
}
/** Materials whose rock exposure follows the slope (materials 0, 1, 3, 4, 7, 9 and the high rock). */
const EXPOSED = [1, 1, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0];
/** The bank swatch's mean colour: its gravel shows as light and dark about this. */
const BANK_MEAN = [118, 108, 92];
/** How far the beach's sand is lifted toward the warm end of the patches, 0 to 1. */
const BEACH_LIFT = 0.45;
/** The ground that ends on a beach in a rim of its own: grass, forest floor, moss. */
const SOFT: ReadonlySet<number> = new Set([
  Material.Grass,
  Material.Forest,
  Material.Taiga,
  Material.Swamp,
]);
/** The materials that are sand. */
const SANDS: ReadonlySet<number> = new Set([
  Material.Sand,
  Material.Desert,
  Material.Beach,
  Material.Mesa,
]);
/** The materials that are ground between stones. */
const STONES: ReadonlySet<number> = new Set([Material.Rock, Material.Mountain, Material.HighRock]);
const gradient = [0, 0];
/** Level treads inside a wall take the wall's light (off under solid paving, which is level). */
let wallLight = true;
/** Surface slope in world pixels per tile at (x, y): the analytic derivative of its corners. */
function faceGradient(x: number, y: number) {
  const tx = Math.floor(x + 0.5),
    ty = Math.floor(y + 0.5),
    u = x - tx + 0.5,
    v = y - ty + 0.5,
    stride = map.w + 1,
    k = ty * stride + tx,
    c = relief.corners,
    step = relief.style.step;
  gradient[0] = gradient[1] = 0;
  if (tx < 0 || ty < 0 || tx >= map.w || ty >= map.h) return;
  if (relief.tiles) {
    // Terraces: the rounded banks have no corner formula; measure the surface itself.
    // measured over a wide step (and averaged with a narrow one), so a terrace riser grades into its
    // neighbours instead of lighting as a stripe: the normal is smooth where the heights are stepped
    // a level top stays level to the light, whatever stands beside it
    // (solid paving is asked for its own exact height: it is level to the light up to its bank)
    const near = wallLight ? heightAt : exactAt,
      gx = near(x + 0.05, y) - near(x - 0.05, y),
      gy = near(x, y + 0.05) - near(x, y - 0.05);
    // (a level tread inside a wall is not left level: it takes the wall's light, or it shows as a
    // lit or dark tile-shaped patch in the rock)
    // How far the level extends round a flat point: all of it (1) leaves the point level to the
    // light, less of it grades the slope's light in, so a bank's foot starts shading gradually and
    // the edge of the level top shows no ruler-straight crease.
    let level = 1;
    if (gx === 0 && gy === 0 && !(wallLight && ledgeAt(map, relief, x, y) > 0)) {
      // solid paving is level to the light all over
      if (!wallLight) return;
      const h0 = heightAt(x, y);
      level = 0;
      for (const d of LEVEL_REACHES)
        if (
          heightAt(x + d, y) === h0 &&
          heightAt(x - d, y) === h0 &&
          heightAt(x, y + d) === h0 &&
          heightAt(x, y - d) === h0
        )
          level++;
      level /= LEVEL_REACHES.length;
      if (level === 1) {
        gradient[0] = 0;
        gradient[1] = 0;
        return;
      }
    } else level = 0;
    gradient[0] = 0;
    gradient[1] = 0;
    for (const d of FACE_STEPS) {
      gradient[0] += (heightAt(x + d, y) - heightAt(x - d, y)) / (2 * d);
      gradient[1] += (heightAt(x, y + d) - heightAt(x, y - d)) / (2 * d);
    }
    gradient[0] *= (1 - level) / FACE_STEPS.length;
    gradient[1] *= (1 - level) / FACE_STEPS.length;
    return;
  }
  const a = c[k] * step,
    b = c[k + 1] * step,
    d = c[k + stride + 1] * step,
    e = c[k + stride] * step;
  gradient[0] = b - a + (a - b - e + d) * v;
  gradient[1] = e - a + (a - b - e + d) * u;
}
/** The reaches (tiles) a terrace's cast shadow is averaged over: more of them, a softer edge. */
const CAST_REACHES = [0.2, 0.4, 0.6, 0.8, 1.0, 1.2];
/** The steps (tiles) over which the terraced surface's slope is measured and averaged. */
const FACE_STEPS = [0.2, 0.5, 0.9, 1.3];
/** Reaches (tiles) over which a point must be level for the light to treat it as a level top. */
const LEVEL_REACHES = [0.06, 0.09, 0.12, 0.15];
/**
 * Light from the tile's own surface slope, so each elevated tile reads as a face and slopes
 * change visibly at tile edges. Upper-left light.
 */
function faceShade(x: number, y: number) {
  faceGradient(x, y);
  // a stronger light (faceLight) also reaches further down into shade and a little further up
  const k = relief.style.faceLight ?? 1;
  let shade = Math.max(
    k > 1 ? 0.62 : 0.74,
    Math.min(k > 1 ? 1.27 : 1.24, 1 + (gradient[0] * 0.016 - gradient[1] * 0.019) * k),
  );
  // (solid paving is lit by its level alone, the rims' wide reach would shade its edge)
  if (relief.style.rims && wallLight) {
    // Curvature: convex slope tops catch light, concave feet sit in soft shadow.
    // measured over two reaches and averaged: over a short one a bank's top edge is a spike a few
    // pixels wide, which shows as a thin ruler-straight line along the edge of every level top
    const h = heightAt(x, y);
    let curve = 0;
    for (const d of [0.2, 0.35])
      curve +=
        (heightAt(x + d, y) +
          heightAt(x - d, y) +
          heightAt(x, y + d) +
          heightAt(x, y - d) -
          4 * h) /
        (d * d * 2);
    shade *= Math.max(0.94, Math.min(1.06, 1 - curve * 0.0001));
  }
  return shade;
}
/** The most of a slope's shade that open ground takes, and a forest's floor. */
const OPEN_SHADE = 0.62,
  FOREST_SHADE = 0.5;
/**
 * The share of a slope's shade the ground of this colour takes: all of it on rock, less on open
 * ground, where a low bank turned from the light lay on a meadow as a smear of soot, and least on
 * dark ground and a forest's, where it would show as a black band across the wood.
 */
function groundShade(color: readonly number[], forest: boolean, rock: number) {
  const luma = 0.3 * color[0] + 0.59 * color[1] + 0.11 * color[2],
    takes = Math.max(0.3, Math.min(forest ? FOREST_SHADE : OPEN_SHADE, (luma - 50) / 75));
  return takes + (1 - takes) * rock;
}
/**
 * How much of the ground at (x, y), whose surface climbs `levels` a tile, is wall. Terraces: a
 * one-level bank stays grassy; banks stacked two levels within about a tile, or on mountains, are
 * rock, and so is the level tread at a tile's centre inside a stair of banks (`ledgeAt`): it is part
 * of the wall, not a patch of ground floating on it. The faint tail of the blend is dropped: it
 * showed as pale hairlines along a bank.
 */
function wallness(x: number, y: number, levels: number, terrain: number) {
  const bank = unit((levels - 0.8) / 0.6),
    ledge = ledgeAt(map, relief, x, y);
  if (ledge <= 0 && bank <= 0) return 0;
  // on stony land a low bank breaks out in a row of stones here and there
  const stacked =
    terrain === Terrain.Mountain
      ? 1
      : Math.max(terrain === Terrain.Rock ? 0.42 : 0, unit((levelSpan(x, y) - 1.8) / 0.2));
  return unit((Math.max(bank, ledge) * stacked - 0.2) / 0.5);
}
/** The stony country. */
const STONY: ReadonlySet<number> = new Set([Terrain.Rock, Terrain.Mountain]);
/** The grass of its banks, short and going to straw. */
const BANK_GRASS = [140, 144, 76];
/** Whether a level ends, or a rail bed lies, on tile `k` or right beside it: elsewhere is no bank. */
function nearEdge(k: number) {
  const tiles = relief.tiles!,
    { w } = map,
    here = tiles[k];
  for (let row = k - w; row <= k + w; row += w)
    if (tiles[row - 1] !== here || tiles[row] !== here || tiles[row + 1] !== here) return true;
  return !!relief.rails?.size || !!relief.lift;
}
/** How much of the ground at map point (x, y) has soft banks (land/bank.ts), by the four tiles round it. */
function softAt(x: number, y: number) {
  const x0 = Math.max(0, Math.min(map.w - 2, Math.floor(x))),
    y0 = Math.max(0, Math.min(map.h - 2, Math.floor(y))),
    k = y0 * map.w + x0,
    is = (i: number) => (SOFT_BANKS.has(climateAtIndex(map, i)) ? 1 : 0),
    a = is(k),
    b = is(k + 1),
    c = is(k + map.w),
    d = is(k + map.w + 1);
  if (a === b && b === c && c === d) return a;
  const u = Math.max(0, Math.min(1, x - x0)),
    v = Math.max(0, Math.min(1, y - y0));
  return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
}
/** Whether the steps of tile `k` may carry stones: not under a rail, a road or a town. */
const bareTile = (k: number) =>
  !relief.rails?.has(k) && !paving.paved(k) && !roads.near(k) && !yards.near(k);
/** Smoothstep of t clamped to 0..1. */
function unit(t: number) {
  return t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t);
}
/** How many levels the surface spans within three quarters of a tile around (x, y). */
function levelSpan(x: number, y: number) {
  const d = 0.75,
    hs = [
      heightAt(x, y),
      heightAt(x + d, y),
      heightAt(x - d, y),
      heightAt(x, y + d),
      heightAt(x, y - d),
    ];
  return (Math.max(...hs) - Math.min(...hs)) / relief.style.step;
}
/** Colour multipliers for grass on a slope (`ReliefStyle.bankGrass`). */
const BANK_TONES = {
  dry: [1.1, 1.04, 0.84],
  dark: [0.88, 0.92, 0.95],
  lush: [0.9, 1.02, 0.86],
};
const snowColor = [0, 0, 0];
/** The mesa's rock at the point, while it is mixed with another land's ground. */
const stone = [0, 0, 0];
/** Snow where the snow picture is missing. */
const PLAIN_SNOW = [234, 239, 246];
/** How far over its border, in tiles, a point beside a chunk's own ground lies where a crest is between. */
const LEAP = 0.12;
/** What marks such a pixel, in its red, until the chunk is done. */
const PAST_CREST = 1;
/** The alpha of a pixel carried over a crest: as good as whole, and told from the chunk's own. */
const CARRIED = 254;
/**
 * Carries a chunk's edge two pixels on over a crest. On open ground two chunks lie one over the
 * other along their border; where a crest hides the ground behind it they only met, pixel to pixel, and
 * drawn small or off the grid both edges were half clear there: the page showed through as a thin dark
 * line, ruled along the border over grass and ice.
 */
function widen(pixels: Uint8ClampedArray, width: number, height: number) {
  const at: number[] = [];
  for (let p = 0; p < width * height; p++)
    if (!pixels[p * 4 + 3] && pixels[p * 4] === PAST_CREST) {
      pixels[p * 4] = 0;
      at.push(p);
    }
  if (!at.length) return;
  const whole = new Uint32Array(pixels.buffer, pixels.byteOffset, width * height),
    got = new Uint32Array(at.length);
  for (let pass = 0; pass < 2; pass++) {
    for (let k = 0; k < at.length; k++) {
      const p = at[k],
        x = p % width;
      got[k] =
        whole[p] ||
        (x > 0 && whole[p - 1]) ||
        (x + 1 < width && whole[p + 1]) ||
        (p >= width && whole[p - width]) ||
        (p + width < whole.length && whole[p + width]) ||
        0;
    }
    for (let k = 0; k < at.length; k++) whole[at[k]] = got[k];
  }
  // not its own paint: a neighbour that has the point has it right
  for (const p of at) if (pixels[p * 4 + 3]) pixels[p * 4 + 3] = CARRIED;
}
/** How much snow the last point took, and the brightest snow and ice may be: #DCE1E4. */
let snowed = 0;
const SNOW_CAP = [220, 225, 228];
/** The snow line at (tx, ty), asked a little to the side here and there: no tile shows its straight edge. */
function snowLine(tx: number, ty: number, wx: number, wy: number) {
  const x = Math.round(tx + 1.3 * (surfaceNoise(wx * 1.1, wy * 1.1, 661) - 0.5)),
    y = Math.round(ty + 1.3 * (surfaceNoise(wx * 1.1 + 40, wy * 1.1, 661) - 0.5));
  return snowLineAt(
    map,
    snowLevels,
    Math.max(0, Math.min(map.h - 1, y)) * map.w + Math.max(0, Math.min(map.w - 1, x)),
  );
}
/** How much of red, green and blue the snow's own hollows lose, and the ground at its far edge. */
const SNOW_SHADE = [0.2, 0.14, 0.05],
  EDGE_SHADE = [0.4, 0.34, 0.2],
  SNOW_RIM = [0.2, 0.13, 0.03],
  // and the wet ground round what is left in summer
  MELT = [0.36, 0.33, 0.26];
/**
 * Ice lies high, where the height light lifts it by a quarter: its texture keeps under the cap, a
 * cool green-blue, as the art demo has it. Snow takes its light from snowChannelLight instead.
 */
const ICE_TONE = [0.76, 0.82, 0.78];
/** The moraine's rubble: grey, under the same light. */
const RUBBLE_TONE = [0.72, 0.76, 0.74];
/** What the face of a step takes of the light on snow. */
const SNOW_FACE = [0.34, 0.22, 0.08];
/** Rime on grass. */
const RIME = [206, 212, 208];
/** What the grass between patches of snow keeps of its light in red, green and blue: straw. */
const WINTER_GRASS = [1.1, 1.0, 0.72];
/**
 * How much of the ground at world point (wx, wy) winter's snow covers when it covers the share
 * `cover` of all ground: drifts some two tiles wide with ragged, soft edges.
 */
/** How near its edge the snow is that `winterSnow` last looked at, 0 to 1. */
let winterRim = 0;
/** And how near the snow the ground is there: rime lies on the grass round it. */
let winterFrost = 0;
function winterSnow(wx: number, wy: number, cover: number, form = 0, torn = 0) {
  const n =
    surfaceNoise(wx * 0.42, wy * 0.42, 651) * 0.5 +
    surfaceNoise(wx * 1.5, wy * 1.5, 653) * 0.32 +
    surfaceNoise(wx * 7, wy * 7, 655) * 0.18;
  // the noise gathers round its middle
  const deep = (cover - 0.5) * 1.4 + (0.56 - n - 0.13 * form - 0.075 * torn) / 0.07;
  winterRim = cover < 0.99 ? 1 - unit(deep - 0.75) : 0;
  winterFrost = unit((deep + 2.6) / 2.9);
  return unit((deep - 0.3) / 0.4);
}
/** How much of the snow stays on a beach at (tx, ty): none where the water reaches, all inland. */
function beachSnow(shore: Shore, tx: number, ty: number, wx: number, wy: number) {
  const k = unit(
    (shore.inlandAt(tx, ty) - 0.62 + (surfaceNoise(wx * 2.3, wy * 2.3, 659) - 0.5) * 0.7) / 0.3,
  );
  return k * k * (3 - 2 * k);
}
/**
 * Snow over `color`, as much as `amount` says and none on `water`: a river stays open. See
 * `previewLooks` for how it is lit.
 */
function laySnow(
  amount: number,
  wx: number,
  wy: number,
  shade: number,
  factor: number,
  color: number[],
  water: number,
  source: Uint8ClampedArray,
) {
  const snow = amount * (1 - water);
  snowed = snow;
  if (snow <= 0) return;
  // the snow picture's own texture where the wild sheet has it, else the ground's brightness
  const wild = hasWildSheet(source);
  if (wild) surfaceColor(source, Material.Snow, wx, wy, snowColor);
  // clean snow is near white; what is lilac in the picture is its shade
  if (wild) for (let c = 0; c < 3; c++) snowColor[c] += (PLAIN_SNOW[c] - snowColor[c]) * 0.45;
  const texture = wild
    ? 1
    : Math.min(1, 0.88 + (0.12 * (color[0] + color[1] + color[2])) / 3 / 140);
  for (let c = 0; c < 3; c++) {
    const season = ((tint >> (16 - c * 8)) & 255) / 255,
      lit = (texture * snowChannelLight(shade, c)) / (shade * factor),
      kept = snowTint(season) / season;
    color[c] += ((wild ? snowColor[c] : PLAIN_SNOW[c]) * lit * kept - color[c]) * snow;
  }
}
/**
 * Looks from the relief style (the shipped style has the height light and snow): higher levels
 * paint lighter (ground level unchanged), snow patches from the tile's snow line and full snow a
 * level above, and a cast shadow darkens ground that a higher tile hides from the upper-left light.
 * Snow goes on `color`, the ground's colour, which is null where the ground is not painted (under
 * solid paving), lit by snowChannelLight and tinted by snowTint, as the peak pictures' snow is
 * (SurfaceAssets.summit): it is set so that `shade`, the slope's light so far, and the factor
 * returned, which the caller multiplies in, leave it at that. Returns the shading factor.
 */
function previewLooks(
  x: number,
  y: number,
  z: number,
  wx: number,
  wy: number,
  snowLine: number,
  steep: number,
  shade: number,
  color: number[] | null,
  water: number,
  source: Uint8ClampedArray,
  fallen: number,
  /** how much of it stays on rock, or below 0 to go by `steep` */
  holds: number,
) {
  const style = relief.style,
    level = Math.max(0, z / style.step);
  let factor = 1;
  if (style.heightLight) factor *= heightFactor(level, style.heightLight);
  if (color) {
    let amount = fallen * (holds < 0 ? 1 - 0.75 * steep : holds),
      rim = fallen > 0 && holds < 0 ? winterRim : 0;
    if (style.snow) {
      // its lower edge is broken, over more than a level and in rags
      const above =
          level -
          snowLine +
          (surfaceNoise(wx * 0.55, wy * 0.55, 645) - 0.5) * 3 +
          (surfaceNoise(wx * 2.4, wy * 2.4, 647) - 0.5) * 1.6,
        // Half cover (patches) on the snow line's level, full cover from the level above.
        // It thins out into patches downward.
        cover = 0.5 * unit((above + 1.1) / 1.1) + 0.5 * unit((above - 0.5) / 2.4);
      if (cover > 0 && winter === 0) {
        // what is left of it in summer lies in the hollows right below a rise, in the lee; only far
        // above the line is it whole
        const lee = unit(
            (Math.max(heightAt(x - 0.6, y), heightAt(x, y - 0.6), heightAt(x - 0.45, y - 0.45)) -
              z) /
              style.step /
              0.9,
          ),
          whole = unit((above - 5) / 3),
          // none on a face itself
          hangs =
            unit(withinStep(relief.tiles!, map.w, map.h, x, y, z / style.step) / 0.35) *
            (1 - whole),
          left =
            Math.min(cover, 0.2 + 0.3 * lee * lee + whole) * unit((above - 1.6) / 1.4) -
            0.5 * hangs,
          drift = (dx: number, dy: number) =>
            surfaceNoise((wx + dx) * 1.7, (wy + dy) * 1.7, 641) * 0.72 +
            surfaceNoise((wx + dx) * 7, (wy + dy) * 7, 643) * 0.2 +
            surfaceNoise((wx + dx) * 19, (wy + dy) * 19, 649) * 0.08,
          n = drift(0, 0),
          // it ends in grains and not in a cut: thinner and thinner over the turf
          lies = unit(
            (left - n) / 0.17 + 0.9 * (surfaceNoise(wx * 34, wy * 34, 663) - 0.5) * (1 - whole),
          ),
          held = holds >= 0 ? holds : 1;
        if (lies * held > amount) {
          amount = lies * held;
          // it is thickest behind and thins toward the camera, where its edge is in shade
          rim = Math.max(
            0.5 - 0.5 * unit((left - n - 0.02) / 0.04),
            0.75 * unit((drift(0.11, 0.11) - n + 0.02) / 0.09) * (1 - whole),
          );
        }
        // the ground it has melted from is wet
        if (lies < 1) {
          const wet = unit((left - n + 0.12) / 0.12) * (1 - lies) * (1 - water);
          for (let c = 0; c < 3; c++) color[c] *= 1 - MELT[c] * wet;
        }
      } else if (cover > 0) {
        const n =
          surfaceNoise(wx * 1.3, wy * 1.3, 641) * 0.8 +
          surfaceNoise(wx * 6, wy * 6, 643) * 0.2 +
          (surfaceNoise(wx * 15, wy * 15, 649) - 0.5) * 0.09;
        // Patchy snow keeps off steep rock; full snow covers everything.
        const lies = unit((cover - n) / 0.06),
          held = holds >= 0 ? holds : cover < 0.99 ? 1 - 0.6 * steep : 1;
        if (lies * held > amount) {
          amount = lies * held;
          rim = cover < 0.99 ? 1 - unit((cover - n - 0.05) / 0.07) : 0;
        }
        // it has a thickness, which shades the ground along its lower edge
        if (cover < 0.99 && lies < 1 && holds < 0) {
          const back =
            surfaceNoise((wx - 0.06) * 1.3, (wy - 0.06) * 1.3, 641) * 0.8 +
            surfaceNoise((wx - 0.06) * 6, (wy - 0.06) * 6, 643) * 0.2;
          factor *= 1 - 0.32 * Math.max(0, unit((cover - back) / 0.06) - lies);
        }
      }
    }
    // old snow is level: in summer a slope's shade does not turn it blue
    if (amount > 0)
      laySnow(
        amount,
        wx,
        wy,
        winter > 0 ? shade : Math.max(shade, 0.97),
        winter > 0 ? factor : (factor * shade) / Math.max(shade, 0.97),
        color,
        water,
        source,
      );
    // old snow thins to blue along its edge
    if (amount > 0 && rim > 0)
      for (let c = 0; c < 3; c++) color[c] *= 1 - SNOW_RIM[c] * rim * amount * (1 - water);
  }
  if (style.shadows) {
    // three reaches averaged, so a terrace's edge gives a soft penumbra, not a hard black band
    let cast = 0;
    for (const d of CAST_REACHES)
      cast += unit(
        (reliefHeight(map, relief, x - d, y) - z - d * style.step * 0.9) / style.step / 0.9,
      );
    factor *= 1 - 0.14 * (cast / CAST_REACHES.length);
    // a darker stripe along the foot of a cliff: the ground a higher tile stands right beside
    if (cast > 0) {
      const near = 0.3,
        wall = Math.max(
          reliefHeight(map, relief, x - near, y),
          reliefHeight(map, relief, x, y - near),
          reliefHeight(map, relief, x - near, y - near),
        );
      factor *= 1 - 0.26 * unit((wall - z) / style.step / 0.6);
    }
  }
  // the rock's colour drifts over many tiles, up to a tenth, more where it is steep
  if (steep > 0.15)
    factor *= 1 + 0.4 * (surfaceNoise(wx * 0.07, wy * 0.07, 705) - 0.5) * Math.min(1, steep);
  return factor;
}
