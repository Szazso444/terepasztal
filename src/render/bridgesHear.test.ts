// A bridge is planned over what lies under it, and a line below through water lights the water round
// it: after any edit beside them they must stand as in a world built afresh as the edit left it.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { Rectangle, Texture, TextureSource, type Graphics } from 'pixi.js';
import type { AtlasRegistry, FrameInfo } from '../engine/atlas';
import { Dir } from '../engine/iso';
import { straightStretch } from '../testing/bores';
import { NO_LEVEL } from '../world/elevation';
import { emptyMap } from '../world/mapgen';
import { RegionState } from '../world/regions';
import { Terrain } from '../world/tiles';
import { TrackGraph } from '../world/track';
import { WorldRenderer } from './worldRenderer';

vi.mock('../engine/audio', () => ({ sfx: vi.fn() }));

const SIDE = 40;
const SOURCE = new TextureSource({ width: 1024, height: 1024 });
const FRAME: FrameInfo = {
  image: undefined as never,
  texture: new Texture({ source: SOURCE, frame: new Rectangle(0, 0, 64, 32) }),
  anchorX: 0.5,
  anchorY: 0.5,
  w: 64,
  h: 32,
};
const ATLAS = { has: () => true, get: () => FRAME } as unknown as AtlasRegistry;

/** The rows the bridge and the line below run along. */
const OVER = 10,
  UNDER = 24;
const BORES = [
  straightStretch(4, OVER, Dir.E, { cls: 'main', high: 7 }),
  straightStretch(4, UNDER, Dir.E, { cls: 'main', way: 'under', high: 7 }),
];
/** A column half way along both stretches. */
const MID = 4 + (BORES[0].path.length >> 1);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Inside = any;

/** What the player has made of the flat land, with water over the line below. */
interface Land {
  roads: Set<number>;
  water: Set<number>;
  levels: Map<number, number>;
}
const at = (x: number, y: number) => y * SIDE + x;
const bare = (): Land => ({
  roads: new Set(),
  water: new Set([-1, 0, 1].flatMap((d) => [0, 1, 2].map((e) => at(MID + d, UNDER + e)))),
  levels: new Map(),
});

/** Write the ground of `land` on the map of `w`. */
function ground(w: WorldRenderer, land: Land) {
  for (let k = 0; k < SIDE * SIDE; k++) {
    w.map.terrain[k] = land.water.has(k) ? Terrain.Water : Terrain.Grass;
    w.map.groundLevel![k] = land.levels.get(k) ?? NO_LEVEL;
  }
}
const list = (roads: Set<number>) =>
  [...roads].map((k) => ({ x: k % SIDE, y: Math.floor(k / SIDE) }));

/** A world as the game loads one. */
function world(land: Land) {
  const map = emptyMap(1, SIDE, SIDE);
  map.groundLevel = new Uint8Array(SIDE * SIDE);
  const w = new WorldRenderer(ATLAS, map, new RegionState(map, 99));
  Object.defineProperty(w.landscape, 'failed', { get: () => false });
  const r = w as Inside;
  const roads = new Set(land.roads);
  w.roadAt = (x, y) => roads.has(at(x, y));
  w.network = new TrackGraph(SIDE, SIDE);
  // the stone of the bridges, which only a browser loads
  r.bridgeSurfaces = {
    stoneTop: FRAME.texture,
    stoneWall: FRAME.texture,
    stoneTrim: FRAME.texture,
  };
  ground(w, land);
  w.setRoads(list(roads));
  w.setBores(BORES);
  w.animate(0.016);
  return { w, r, roads };
}
type World = ReturnType<typeof world>;

const shapes = (g: Graphics | null | undefined) =>
  g?.context.instructions.map((i) => (i as Inside).data.path?.instructions);

/** The bridge and the lit water as they are drawn. */
function drawn({ r }: World) {
  return {
    bridge: (r.spans.standing as Inside[]).map((s) => ({
      pieces: s.pieces.map((p: Inside) => ({
        under: p.piece.under,
        body: p.piece.body,
        parts: [...p.posts, p.whole, p.body, p.front]
          .filter(Boolean)
          .map((q: Inside) => [q.key, q.sprite.x, q.sprite.y, q.sprite.zIndex])
          .sort(),
      })),
      shade: shapes(s.shade),
    })),
    water: (r.bores.standing as Inside[]).map((s) => [
      shapes(s.water?.root.mask),
      shapes(s.water?.glow.mask),
    ]),
  };
}

beforeAll(() => {
  const pixels = (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) });
  const context: unknown = new Proxy(
    {},
    {
      get: (_, k) =>
        k === 'createImageData'
          ? pixels
          : k === 'getImageData'
            ? (_x: number, _y: number, w: number, h: number) => pixels(w, h)
            : () => context,
      set: () => true,
    },
  );
  vi.stubGlobal('document', {
    createElement: () => ({ width: 0, height: 0, getContext: () => context }),
  });
  vi.stubGlobal('Path2D', class {});
  vi.stubGlobal('DOMMatrix', class {});
  vi.spyOn(Texture, 'from').mockImplementation(
    () => new Texture({ source: new TextureSource({ width: 4, height: 4 }) }),
  );
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterAll(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** A road on or off, told as the game tells it. */
function road(w: World, x: number, y: number, on: boolean) {
  if (on) w.roads.add(at(x, y));
  else w.roads.delete(at(x, y));
  w.w.roadChanged(x, y);
}
/** The ground edited, as the game follows it (`onGroundChanged`, then `refreshRails`). */
function reground(w: World, land: Land, x: number, y: number) {
  ground(w.w, land);
  const ring = [-1, 0, 1].flatMap((dy) => [-1, 0, 1].map((dx) => ({ x: x + dx, y: y + dy })));
  w.w.retileMany(ring);
  w.w.setBores(BORES);
}

type Edit = (w: World, land: Land) => void;
/** Each edit, on a world with a road already under the bridge when it takes one away. */
const EDITS: Record<string, { before?: number[]; edit: Edit }> = {
  'a road laid under the bridge': {
    edit: (w, land) => {
      land.roads.add(at(MID, OVER));
      road(w, MID, OVER, true);
    },
  },
  'a road taken from under it': {
    before: [at(MID, OVER)],
    edit: (w, land) => {
      land.roads.delete(at(MID, OVER));
      road(w, MID, OVER, false);
    },
  },
  'a road of many tiles': {
    edit: (w, land) => {
      for (let y = OVER - 3; y <= OVER + 3; y++) {
        land.roads.add(at(MID, y));
        road(w, MID, y, true);
      }
    },
  },
  'the roads of a save': {
    edit: (w, land) => {
      for (let y = OVER - 2; y <= OVER + 2; y++) land.roads.add(at(MID, y));
      for (const k of land.roads) w.roads.add(k);
      w.w.setRoads(list(w.roads));
    },
  },
  'the roads of a save gone': {
    before: [at(MID, OVER - 1), at(MID, OVER), at(MID, OVER + 1)],
    edit: (w, land) => {
      land.roads.clear();
      w.roads.clear();
      w.w.setRoads([]);
    },
  },
  'a road over the water beside the line below': {
    edit: (w, land) => {
      land.roads.add(at(MID, UNDER + 1));
      road(w, MID, UNDER + 1, true);
    },
  },
  // the water shows two tiles past the line, and what roofs it stands one further
  'a road three tiles off the line below, by the water it lights': {
    edit: (w, land) => {
      land.roads.add(at(MID, UNDER + 3));
      road(w, MID, UNDER + 3, true);
    },
  },
  'ground raised under the bridge': {
    edit: (w, land) => {
      for (const y of [OVER - 1, OVER, OVER + 1])
        for (let x = MID - 2; x <= MID + 2; x++) land.levels.set(at(x, y), 1);
      reground(w, land, MID, OVER);
    },
  },
  'water dug under the bridge': {
    edit: (w, land) => {
      land.water.add(at(MID, OVER));
      reground(w, land, MID, OVER);
    },
  },
  'water dug beside the line below': {
    edit: (w, land) => {
      land.water.add(at(MID, UNDER - 2));
      reground(w, land, MID, UNDER - 2);
    },
  },
  'water filled beside the line below': {
    edit: (w, land) => {
      land.water.delete(at(MID, UNDER + 1));
      reground(w, land, MID, UNDER + 1);
    },
  },
};

describe('a bridge and a line below after an edit beside them', () => {
  it.each(Object.entries(EDITS))('stand as built afresh: %s', (_name, { before, edit }) => {
    const land = bare();
    for (const k of before ?? []) land.roads.add(k);
    const live = world(land),
      was = drawn(live);
    edit(live, land);
    live.w.animate(0.016);
    const fresh = drawn(world(land));
    expect(drawn(live)).toEqual(fresh);
    // the edit does change what is drawn, or it proves nothing
    expect(fresh).not.toEqual(was);
  });

  it('are asked again once for a road of many tiles, and not at all for one far away', () => {
    const w = world(bare()),
      sync = vi.spyOn(w.r.spans, 'sync');
    for (let x = 2; x < 30; x++) road(w, x, 35, true);
    w.w.setRoads(list(w.roads));
    w.w.animate(0.016);
    expect(sync).not.toHaveBeenCalled();
    for (let y = OVER - 3; y <= OVER + 3; y++) road(w, MID, y, true);
    w.w.animate(0.016);
    w.w.animate(0.016);
    expect(sync).toHaveBeenCalledTimes(1);
  });
});
