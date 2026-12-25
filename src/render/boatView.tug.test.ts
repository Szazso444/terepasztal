import { Container, Texture } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import type { AtlasRegistry } from '../engine/atlas';
import { harboursOf, type Harbour } from '../sim/harbour';
import { stationDef } from '../sim/stations';
import { Biome, Terrain, type GameMap } from '../world/tiles';
import { generateMap } from '../world/mapgen';
import { Floaters } from './boatView';
import { writeLane } from './water/ice';
import { LANE_TILE } from './water/lane';

// A level 2 harbour that is frozen in keeps a tug: its boats sail on, along a way through the ice.

const SIZE = 40;
/** Land above row 10, open water from there on; a harbour on the shore with its back to the sea. */
function shore(): { map: GameMap; harbour: Harbour } {
  const map = generateMap(7, { w: SIZE, h: SIZE });
  map.terrain.fill(Terrain.Water);
  map.terrain.fill(Terrain.Grass, 0, 10 * SIZE);
  map.generatedLevel?.fill(0);
  map.groundLevel?.fill(0);
  map.biome?.fill(Biome.Plains);
  map.flowDir?.fill(0);
  const [harbour] = harboursOf([{ x: 20, y: 9, w: 2, h: 1, rot: 2, def: stationDef('harbour') }]);
  return { map, harbour };
}

/** Three minutes by the harbour in a frost: the most boats under way at once, and the way. */
function winter(tug: boolean, frozen = true) {
  const { map, harbour } = shore();
  const floaters = new Floaters({
    atlas: {
      has: () => true,
      get: () => ({ texture: Texture.EMPTY, anchorX: 0.5, anchorY: 0.5, w: 1, h: 1 }),
    } as unknown as AtlasRegistry,
    map,
    objects: new Container(),
    ground: new Container(),
    lights: new Container(),
    surface: (x, y) => ({ x: (x - y) * 32, y: (x + y) * 16 }),
    tint: () => 0xffffff,
    clear: () => true,
    shaded: () => null,
    iced: (x, y) => frozen && map.terrain[y * map.w + x] === Terrain.Water,
    frost: () => (frozen ? 1 : 0),
    tug: () => tug,
    free: () => true,
    lies: () => null,
  });
  floaters.setHarbours([harbour]);
  let sailing = 0;
  for (let s = 0; s < 360; s++) {
    floaters.update(0.5, 0.5, s / 2, true, true, null);
    // `afloat` leaves out what lies in the ice
    let under = 0;
    for (let k = 0; k < floaters.afloatCount; k++) if (floaters.afloat[k].speed !== 0) under++;
    sailing = Math.max(sailing, under);
  }
  return { floaters, sailing, harbour, map };
}

describe("a harbour's tug", () => {
  it('keeps the boats of a level 2 harbour sailing in the ice', () => {
    expect(winter(true).sailing).toBeGreaterThan(0);
  });

  it('is what a level 1 harbour lacks: its boats stay moored', () => {
    const { floaters, sailing } = winter(false);
    expect(sailing).toBe(0);
    expect(floaters.lane).toBeNull();
  });

  it('keeps its way open from the jetty out, and nowhere else', () => {
    const { floaters, harbour, map } = winter(true),
      lane = floaters.lane!,
      open = [...lane.keys()].filter((i) => lane[i] > LANE_TILE);
    expect(open.length).toBeGreaterThan(8);
    const jetty = harbour.water[harbour.water.length - 1];
    expect(lane[jetty.y * map.w + jetty.x]).toBeGreaterThan(LANE_TILE);
    expect(lane[(map.h - 1) * map.w]).toBe(0);
  });

  it('writes the way into the alpha of the picture of the ice, and takes it out again', () => {
    const pixels = new Uint8Array([1, 2, 3, 0, 4, 5, 6, 0]);
    writeLane(pixels, new Uint8Array([0, 200]));
    expect([...pixels]).toEqual([1, 2, 3, 0, 4, 5, 6, 200]);
    writeLane(pixels, null);
    expect([...pixels]).toEqual([1, 2, 3, 0, 4, 5, 6, 0]);
  });
});
