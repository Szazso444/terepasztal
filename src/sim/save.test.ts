import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  SAVE_QUIET_VERSION,
  SAVE_VERSION,
  SAVE_MIN_VERSION,
  SAVE_KEY,
  SETTINGS_KEY,
  SLOTS_KEY,
  MIGRATIONS,
  KNOWN_SAVE_KEYS,
  DEFAULT_SETTINGS,
  migrate,
  buildSave,
  readSaveText,
  parseSave,
  readSave,
  storedRefusal,
  slotRefusal,
  writeSave,
  importSave,
  listSlots,
  writeSlot,
  readSlot,
  hasSlot,
  continueMeta,
  migrateSettings,
  readSettings,
  writeSettings,
  contractPolicyFor,
  uniformContractPolicy,
  CONTRACT_POLICY_VERSION,
  convertOneTileRegular,
  CONTRACT_RARITIES,
  GROUND_KEY,
  freezeStoredSaves,
  withGround,
  type SaveGame,
  type SaveParts,
  type SaveRefusal,
  type Settings,
  type WorldSpec,
} from './save';
import { unpackText } from './saveText';
import {
  BRIDGE_MAX_LEVEL,
  buildingFromJSON,
  buildingToJSON,
  type Building,
  type BuildingJSON,
} from './buildings';
import { MAX_LEVEL } from './levels';
import { groupGain, heardVolumes, musicGain } from '../engine/audioGroups';
import { isTrainColour, shownTrainColour } from './trainColours';
import { startSite, type Work } from './upgrade';
import type { HousesJSON } from './houses';
import { simWorld, station } from '../testing/simWorld';
import { TradeDesk } from './trade';
import { Train, DYNAMIC_MODES, resetTrainIds, type RouteMode } from './trains';
import { Station, resetStationIds, type StationJSON } from './stations';
import { Economy } from './economy';
import { rules, DEFAULT_RULES, type Rules } from './rules';
import { locoDef, wagonDef } from '../gacha/items';
import { DEFAULT_MAP_PARAMS, emptyMap, generateMap } from '../world/mapgen';
import { levelFromMap, mapFromLevel } from '../world/level';
import { RegionState } from '../world/regions';
import { TrackGraph, liftLegacyTrack, type TrackTuple } from '../world/track';
import { Terrain, type GameMap, type PropInstance } from '../world/tiles';
import { NO_LEVEL } from '../world/elevation';
import { hash2, type Rng } from '../engine/rng';
import { forAll, shrinkArray, shrinkInt } from '../testing/property';
import { generatorOf, groundOf, type GeneratedWorld } from './ground';
import { expandSave } from './expand';
import { Underground, groundLevelFromJSON, groundLevelToJSON } from './underground';
import { PROP_KINDS, chunkKey, mapChunks, type MapGenerator } from '../world/chunks';

// trains.ts plays sounds; the load-code oracles below build trains under Node
vi.mock('../engine/audio', () => ({ sfx: vi.fn() }));

/** The oldest shape the chain still accepts, with nothing optional filled in. */
function oldestSave(): SaveGame {
  return {
    version: SAVE_MIN_VERSION,
    savedAt: 1700000000000,
    seed: 12345,
    clock: { time: 0, speedIndex: 1 },
    // the fields of a file that old: the step from v23 drops them and the gacha below
    economy: { money: 1000, tickets: 0, tier: 0, granted: [] } as SaveGame['economy'],
    track: [],
    stations: [],
    trains: [],
    contracts: { contracts: [] },
    inventory: { items: [] },
    gacha: {},
    camera: { x: 0, y: 0, zoomIndex: 2 },
    lastDay: 0,
  };
}

/**
 * Every part a save of the current build is written from, each one set. Typed as `SaveParts`, so
 * a new part fails the typecheck here until the fixture carries it too.
 */
function fullParts(): SaveParts {
  return {
    seed: 777,
    clock: { time: 1234.5, speedIndex: 2 },
    economy: { money: 12345, tier: 2, earned: 9000 },
    track: [
      [4, 8, 'straight', 1, 'branch', 'branch'],
      [12, 8, 'crossing', 0, 'narrow', 'branch'],
    ],
    stations: [{ id: 1, defId: 'town', name: 'Alder', x: 3, y: 3, level: 1, storage: {}, rot: 0 }],
    trains: [{ id: 1 }],
    contracts: { contracts: [], rng: 42 },
    inventory: { items: [], nextUid: 1 },
    camera: { x: 10, y: 20, zoomIndex: 3 },
    lastDay: 42,
    decor: [[5, 6, 'signal', 1]],
    wires: [[4, 8, 'electric']],
    weather: { kind: 'clear', intensity: 0, nextChangeAt: 5, rng: 9 },
    world: { kind: 'generated', seed: 777, params: { ...DEFAULT_MAP_PARAMS } },
    rules: { contractOfferCount: 1 },
    stores: [
      { key: 'town:1', amounts: { food: 600 }, famine: false },
      { key: 'grid', amounts: { power: 40 }, famine: false },
    ],
    buildings: [[7, 7, 'sawmill', 0.5, 2]],
    regions: [true, false],
    seasonOffset: 1,
    towns: [{ id: 1, name: 'Alder', stationId: 1, custom: false, color: 0 }],
    trade: { nextAt: 0, driftDay: 0 },
    crafting: { recipes: [], stats: { unlocks: 0, crafts: 0, failures: 0 } },
    houses: { list: [], arrivals: [], visited: [] },
    supply: 'simple',
    mode: 'normal',
    people: { rng: 31337 },
    bores: [],
    roads: [
      [4, 7],
      [4, 8],
    ],
    underground: {
      dug: [
        [6, 5, 0],
        [7, 5, 0],
      ],
      cuts: [
        [8, 5, 0],
        [9, 5, 4],
      ],
      portals: [{ x: 7, y: 5, face: 'E', floor: 0 }],
    },
    groundLevel: [
      [2, 3, 5],
      [3, 3, 4],
    ],
    groundTerrain: [[2, 3, 4]],
    wear: { degraded: true, unusable: false },
    events: { nextCheck: 0, lastFired: {}, lastAny: null, open: null, modifiers: [] },
    situations: {
      nextCheck: 0,
      lastStarted: {},
      lastAny: null,
      nextUid: 1,
      running: [],
      pending: [],
      chained: [],
      lingering: [],
      weatherHold: null,
    },
    research: { fields: {}, done: [], passed: {} },
    council: { list: [{ town: 1, level: 2, on: true, reserve: 100, rank: 1, met: 40 }] },
  };
}

describe('the migration registry', () => {
  it('has a step for every version the chain has to cross', () => {
    // Adding a save format version means adding a step here; without one, `migrate` skips the
    // version with a "defaults apply" note and the save quietly loses whatever it held.
    const froms = MIGRATIONS.map((m) => m.from);
    const wanted = Array.from(
      { length: SAVE_VERSION - SAVE_MIN_VERSION },
      (_, i) => SAVE_MIN_VERSION + i,
    );
    expect(froms).toEqual(wanted);
  });

  it('describes what each step fills in', () => {
    for (const m of MIGRATIONS) expect(m.note.trim().length).toBeGreaterThan(0);
  });

  it('has no step that leaves the file as it found it, unless it is quiet', () => {
    // An empty step tells the player a default was filled in and leaves the load code to keep
    // the promise. Each step meets a file of its own version with nothing optional in it, the
    // offer values the step from v10 rewrites (1.5 days, three offers) and the ones the step from
    // v11 rewrites (six days, two offers), a train with nothing but its id for the steps that
    // fill a train's fields, a station with no turn and no work for the steps that fill a
    // station's, past the step that starts the works list, a works with no level, no work and no
    // rotation for the steps that fill a works', and past the step that builds the world
    // description, a generated world with no ground stored for the step that starts its store, and
    // a wide straight and a transition for the step from v21 that lays the six lines, and the
    // contract counts every game keeps for the step from v33 that starts the streak beside them,
    // and a finished house for the step from v36 that starts its needs as met.
    // A step that leaves the file as it found it must be quiet: the step from v24 fills in nothing,
    // as a file without the underground or the ground levels is a map as generated with nothing
    // dug, so there is nothing to put there.
    for (const m of MIGRATIONS) {
      const file: SaveGame = {
        ...oldestSave(),
        ...(m.from > 2 ? { world: generatedWorldOf(96, 96) } : {}),
        version: m.from,
        rules:
          m.from === 11
            ? { contractRefreshDays: 6, contractOfferCount: 2 }
            : { contractRefreshDays: 1.5, contractOfferCount: 3 },
        trains: [{ id: 1, ...(m.from === 28 ? { tanks: { kind: 'wood', pref: 'coal' } } : {}) }],
        stations: [stationOf('farm', undefined)],
        ...(m.from === 36
          ? {
              houses: {
                list: [{ x: 1, y: 1, level: 1, residents: 8, progress: 1 }],
                arrivals: [],
                visited: [],
              },
            }
          : {}),
        ...(m.from > 3 ? { buildings: [[7, 7, 'kiln', 0] as BuildingJSON] } : {}),
        ...(m.from === 21
          ? {
              track: [
                [3, 3, 'straight', 1, 'regular'],
                [4, 3, 'transition', 1, 'regular'],
              ] as unknown as TrackTuple[],
            }
          : {}),
        ...(m.from === 33
          ? {
              contracts: {
                contracts: [],
                stats: { completed: 4, failed: 1 },
              } as unknown as SaveGame['contracts'],
            }
          : {}),
      };
      const before = asStored(file);
      m.run(file);
      if (JSON.stringify(asStored(file)) === JSON.stringify(before))
        expect.soft(m.quiet, `the step from v${m.from} leaves the file as it was`).toBe(true);
    }
  });

  it('fills every field a step promises, from whichever version the file starts at', () => {
    const list = (v: unknown) => Array.isArray(v);
    const block = (v: unknown) => isObject(v);
    /** The step that fills each field a file may lack, and what the field holds after it. */
    const filled: [from: number, key: keyof SaveParts, holds: (v: unknown) => boolean][] = [
      [1, 'decor', list],
      [2, 'world', block],
      [3, 'buildings', list],
      [4, 'regions', (v) => list(v) && (v as unknown[]).every((o) => typeof o === 'boolean')],
      [5, 'seasonOffset', (v) => typeof v === 'number'],
      [6, 'towns', list],
      [7, 'trade', block],
      [8, 'houses', block],
      [8, 'supply', (v) => typeof v === 'string'],
      [9, 'crafting', block],
      [19, 'roads', list],
      [20, 'stores', list],
      [27, 'landmarks', block],
      [29, 'wear', block],
      [30, 'events', block],
      [34, 'council', block],
    ];
    for (let version = SAVE_MIN_VERSION; version < SAVE_VERSION; version++) {
      const j = migrate({ ...oldestSave(), version });
      for (const [from, key, holds] of filled)
        if (from >= version) expect(holds(j[key]), `from v${version}: ${key}`).toBe(true);
    }
  });

  it('says which defaults are applied on load, where the world they need is built', () => {
    const note = (from: number) => MIGRATIONS.find((m) => m.from === from)!.note;
    expect(note(6)).toMatch(/depot placed at the start \(applied on load\)/);
    expect(note(8)).toMatch(/catenary strung over rails the poles powered \(applied on load\)/);
    expect(note(9)).toMatch(/locomotive modes set by the default rule \([^)]*applied on load\)/);
  });

  it('knows every field a save is written with, and every field the migration leaves', () => {
    // A field written but not known is copied into the extras on load and written back twice.
    for (const key of Object.keys(buildSave(fullParts())))
      expect(KNOWN_SAVE_KEYS.has(key), key).toBe(true);
    for (const key of Object.keys(migrate(oldestSave())))
      expect(KNOWN_SAVE_KEYS.has(key), key).toBe(true);
  });

  it('knows exactly the fields SaveGame declares', () => {
    // A field read on load but missing from KNOWN_SAVE_KEYS is also copied into the extras and
    // written back twice; a known key nobody declares hides an unknown field from the extras.
    expect([...KNOWN_SAVE_KEYS].sort()).toEqual(Object.keys(DECLARED).sort());
  });
});

/** SaveGame's declared fields, without the index signature that carries unknown ones. */
type Declared<T> = {
  [K in keyof T as string extends K ? never : number extends K ? never : K]: T[K];
};
/**
 * Every field SaveGame declares, once. Declaring a field without listing it here, or listing one
 * SaveGame does not declare, fails the typecheck; the test above holds KNOWN_SAVE_KEYS to it.
 */
const DECLARED: Record<keyof Declared<SaveGame>, true> = {
  bores: true,
  version: true,
  savedAt: true,
  seed: true,
  clock: true,
  economy: true,
  track: true,
  stations: true,
  trains: true,
  contracts: true,
  inventory: true,
  camera: true,
  lastDay: true,
  decor: true,
  wires: true,
  weather: true,
  world: true,
  rules: true,
  stores: true,
  buildings: true,
  regions: true,
  seasonOffset: true,
  towns: true,
  settings: true,
  trade: true,
  crafting: true,
  houses: true,
  supply: true,
  mode: true,
  people: true,
  roads: true,
  underground: true,
  groundLevel: true,
  groundTerrain: true,
  wear: true,
  landmarks: true,
  events: true,
  situations: true,
  council: true,
  research: true,
  loadedFrom: true,
  migrationNotes: true,
};

describe("the walkers' stream", () => {
  it('comes through the migration from every version, and is never made up', () => {
    // absent means "seed it from the map": no step may fill in a stream of its own
    forAll(
      (rng) => ({
        version: rng.int(SAVE_MIN_VERSION, SAVE_VERSION),
        rng: rng.chance(0.75) ? rng.int(0, 0xffffffff) : null,
      }),
      ({ version, rng }) => {
        const save: SaveGame = { ...oldestSave(), version };
        if (rng !== null) save.people = { rng };
        const j = parseSave(JSON.stringify(save));
        expect(j?.version).toBe(SAVE_VERSION);
        if (rng === null) expect(j && 'people' in j).toBe(false);
        else expect(j?.people).toEqual({ rng });
      },
    );
  });
});

describe("the contract board's stream", () => {
  it('comes through the migration from every version, and is never made up', () => {
    // absent means "the board's reseeded stream": no step may drop the saved one or make one up
    forAll(
      (rng) => ({
        version: rng.int(SAVE_MIN_VERSION, SAVE_VERSION),
        rng: rng.chance(0.75) ? rng.int(0, 0xffffffff) : null,
        // the steps that rewrite the board's contracts have something to rewrite
        contracts: Array.from({ length: rng.int(0, 4) }, (_, i) => ({
          id: i + 1,
          cargo: rng.pick(['passengers', 'wood', 'grain']),
          status: rng.pick(['offer', 'active', 'done', 'expired']),
        })),
      }),
      ({ version, rng, contracts }) => {
        const board: Record<string, unknown> = { contracts, nextRefresh: 0 };
        if (rng !== null) board.rng = rng;
        const j = parseSave(JSON.stringify({ ...oldestSave(), version, contracts: board }));
        expect(j?.version).toBe(SAVE_VERSION);
        const after = j?.contracts as Record<string, unknown> | undefined;
        expect((after?.contracts as unknown[] | undefined)?.length).toBe(contracts.length);
        if (rng === null) expect(after && 'rng' in after).toBe(false);
        else expect(after?.rng).toBe(rng);
      },
      {
        // fewer contracts, then a newer version: fewer steps to cross
        shrink: function* (c) {
          for (const contracts of shrinkArray(c.contracts)) yield { ...c, contracts };
          for (const version of shrinkInt(c.version, SAVE_VERSION)) yield { ...c, version };
        },
      },
    );
  });
});

describe('migrate', () => {
  it('walks the oldest save all the way to the current version', () => {
    const j = migrate(oldestSave());
    expect(j.version).toBe(SAVE_VERSION);
    expect(j.loadedFrom).toBe(SAVE_MIN_VERSION);
    expect(j.migrationNotes).toHaveLength(MIGRATIONS.filter((m) => !m.quiet).length);
    expect(j.migrationNotes?.[0]).toContain('v1→v2');
    // Nothing may be left undone by the steps that promise a default.
    expect(j.decor).toEqual([]);
    expect(j.buildings).toEqual([]);
    expect(j.world).toEqual({
      kind: 'generated',
      seed: 12345,
      params: expect.any(Object),
      chunks: {},
    });
    expect(j.regions).toEqual(expect.any(Array));
    expect(j.regions!.filter((owned) => owned === true)).toHaveLength(1);
    expect(j.seasonOffset).toBe(0);
    expect(j.towns).toEqual([]);
    expect(j.trade).toEqual(expect.any(Object));
    expect(j.supply).toBe('simple');
    expect(j.roads).toEqual([]);
  });

  it('leaves a current save alone', () => {
    const j = migrate({ ...oldestSave(), version: SAVE_VERSION });
    expect(j.version).toBe(SAVE_VERSION);
    expect(j.loadedFrom).toBeUndefined();
    expect(j.migrationNotes).toBeUndefined();
  });

  it('is idempotent once it has run', () => {
    const once = migrate(oldestSave());
    const notes = once.migrationNotes;
    const twice = migrate(once);
    expect(twice.version).toBe(SAVE_VERSION);
    expect(twice.migrationNotes).toBe(notes);
  });

  it('loads a newer save as it stands and records where it came from', () => {
    const j = migrate({ ...oldestSave(), version: SAVE_VERSION + 3 });
    expect(j.version).toBe(SAVE_VERSION + 3);
    expect(j.loadedFrom).toBe(SAVE_VERSION + 3);
    expect(j.migrationNotes).toEqual([]);
  });

  it('carries fields it does not know through untouched', () => {
    const j = migrate({ ...oldestSave(), somethingNewer: { a: 1, b: [2, 3] } });
    expect(j.somethingNewer).toEqual({ a: 1, b: [2, 3] });
    expect(KNOWN_SAVE_KEYS.has('somethingNewer')).toBe(false);
  });
});

describe('a rules block, through the chain', () => {
  it('arrives with every setting it held, from whichever version the file starts at', () => {
    // Only the steps from v10 and v11 touch the rules, and only the two offer settings. Whatever
    // else the block holds (a setting of this build, one an older build had and this one does not,
    // one a newer build adds) is passed through as it stands, and no step adds a key of its own.
    const offers = ['contractRefreshDays', 'contractOfferCount'];
    const names = [
      ...Object.keys(DEFAULT_RULES).filter((k) => !offers.includes(k)),
      'reputationMul',
      'tradeCycleDays',
      'aSettingFromTheFuture',
    ];
    type Case = { version: number; offers: Record<string, number>; held: Record<string, unknown> };
    const without = <T>(o: Record<string, T>, k: string) =>
      Object.fromEntries(Object.entries(o).filter(([n]) => n !== k));
    forAll(
      (rng): Case => {
        const held: Record<string, unknown> = {};
        for (const k of names)
          if (rng.chance(0.3))
            held[k] = rng.chance(0.2)
              ? rng.pick(['2', null, true, [], { n: 1 }])
              : Math.round(rng.range(-50, 2000) * 100) / 100;
        return {
          version: rng.int(SAVE_MIN_VERSION, SAVE_VERSION - 1),
          offers: rng.chance(0.5)
            ? {
                contractRefreshDays: rng.pick([1.5, 2, 4, 6, 21]),
                contractOfferCount: rng.int(1, 5),
              }
            : {},
          held,
        };
      },
      (c) => {
        const file = { ...oldestSave(), version: c.version, rules: { ...c.offers, ...c.held } };
        const j = migrate(file as SaveGame);
        const rules = j.rules as Record<string, unknown>;
        for (const [k, v] of Object.entries(c.held)) expect(rules[k], k).toEqual(v);
        const added = Object.keys(rules).filter((k) => !(k in c.held) && !(k in c.offers));
        expect(added, 'keys no one put in the block').toEqual([]);
      },
      {
        shrink: function* (c) {
          for (const k of Object.keys(c.held)) yield { ...c, held: without(c.held, k) };
          for (const k of Object.keys(c.offers)) yield { ...c, offers: without(c.offers, k) };
          for (const version of shrinkInt(c.version, SAVE_VERSION - 1)) yield { ...c, version };
        },
      },
    );
  });
});

/** The step from `from` alone, run on `file`. */
function runStep(from: number, file: SaveGame): SaveGame {
  MIGRATIONS.find((m) => m.from === from)!.run(file);
  return file;
}

describe('v35 to v36', () => {
  it('gives every saved works its first recipe, keeping what the tuple already holds', () => {
    const file = {
      ...oldestSave(),
      version: 35,
      buildings: [
        [1, 1, 'kiln', 0.5],
        [2, 2, 'kiln', 0, 3, null, 1, null],
      ] as BuildingJSON[],
    };
    expect(runStep(35, file).buildings).toEqual([
      [1, 1, 'kiln', 0.5, 1, null, 0, null, null],
      [2, 2, 'kiln', 0, 3, null, 1, null, null],
    ]);
  });
});

describe('v4 to v5', () => {
  /** A level of `w` by `h` tiles, as the editor saves one. */
  const levelWorld = (w: number, h: number): WorldSpec => ({
    kind: 'level',
    seed: 5,
    level: levelFromMap(emptyMap(5, w, h), 'Test', 'test'),
  });
  const generatedWorld = (w: number, h: number): WorldSpec => ({
    kind: 'generated',
    seed: 77,
    params: { ...DEFAULT_MAP_PARAMS, w, h },
  });
  /** The map `generatedWorld(w, h)` builds. */
  const generatedMap = (w: number, h: number) => generateMap(77, { ...DEFAULT_MAP_PARAMS, w, h });

  /** A v4 file of `world` whose economy stored `tier`, or no tier at all. */
  const v4 = (world: WorldSpec, tier?: unknown): SaveGame => {
    const economy: Record<string, unknown> = { money: 1000, tickets: 0, granted: [] };
    if (tier !== undefined) economy.tier = tier;
    return { ...oldestSave(), version: 4, world, economy: economy as SaveGame['economy'] };
  };
  /**
   * The chunks the load code owned in a file without `regions`, on the map the world builds: the
   * start chunk (`new RegionState(map, 0)`), then `applyTier` with the tier reached.
   */
  const ownedOnLoad = (map: GameMap, tier: number) => {
    const regions = new RegionState(map, 0);
    regions.applyTier(tier);
    return regions.unlocked;
  };

  // slow because it generates the default map and migrates two saves over it: 0.30 s alone, so a
  // limit of 30 s
  it('owns what the load code gave the tier, on the default map', () => {
    const world = generatedWorld(DEFAULT_MAP_PARAMS.w, DEFAULT_MAP_PARAMS.h);
    const map = generatedMap(DEFAULT_MAP_PARAMS.w, DEFAULT_MAP_PARAMS.h);
    const one = migrate(v4(world, 1)).regions!;
    expect(one).toEqual(ownedOnLoad(map, 1));
    expect(one.filter((owned) => owned)).toHaveLength(9);
    const zero = migrate(v4(world, 0)).regions!;
    expect(zero).toEqual(ownedOnLoad(map, 0));
    expect(zero).toEqual([false, false, false, false, true, false, false, false, false]);
  }, 30_000);

  // four worlds of up to 224 tiles a side, each planning its rivers once (#341): about 0.8 s alone
  it('owns the rings of the tier the file stored, before the step from v8 caps it', () => {
    // On a grid with a middle chunk, regionTierMap's rings are whole chunks from the start, so
    // the load code's result holds for every tier, the ones past the Electric Age included.
    for (const [w, h] of [
      [96, 96],
      [160, 160],
      [224, 96],
      [32, 224],
    ]) {
      const world = generatedWorld(w, h);
      const map = generatedMap(w, h);
      for (const tier of [0, 1, 2, 3, 4])
        expect(migrate(v4(world, tier)).regions, `${w}×${h} tier ${tier}`).toEqual(
          ownedOnLoad(map, tier),
        );
    }
  }, 15_000);

  it('reads a missing or unusable tier as 0', () => {
    const world = generatedWorld(160, 160);
    const startOnly = ownedOnLoad(generatedMap(160, 160), 0);
    for (const tier of [undefined, -2, Number.NaN, '3', null])
      expect(migrate(v4(world, tier)).regions, String(tier)).toEqual(startOnly);
    const noEconomy = { ...v4(world), economy: undefined } as unknown as SaveGame;
    expect(runStep(4, noEconomy).regions).toEqual(startOnly);
  });

  // three generated worlds, each planning its rivers once (#341), and two levels: about 0.7 s alone
  it('owns only the chunk map generation starts in at tier 0, on the grid the world builds', () => {
    for (const world of [
      generatedWorld(96, 96),
      generatedWorld(160, 64),
      generatedWorld(20, 300),
      levelWorld(100, 70),
      levelWorld(20, 20),
    ]) {
      const j = migrate({ ...oldestSave(), version: 4, world });
      const map =
        world.kind === 'level' ? mapFromLevel(world.level) : generateMap(77, world.params);
      const label = `${map.w}×${map.h}`;
      // the game builds this map and loads the chunks into it: a list of another length is ignored
      const regions = new RegionState(map);
      regions.load(j.regions!);
      expect(regions.unlocked, label).toEqual(j.regions);
      expect(regions.ownedCount(), label).toBe(1);
      const startX = (Math.floor((map.regionsX - 1) / 2) + 0.5) * map.regionSize;
      const startY = (Math.floor((map.regionsY - 1) / 2) + 0.5) * map.regionSize;
      expect(regions.isTileUnlocked(startX, startY), label).toBe(true);
    }
  }, 15_000);

  it('keeps the chunks a save already owns', () => {
    const regions = [false, true, true, false];
    expect(runStep(4, { ...oldestSave(), version: 4, regions }).regions).toBe(regions);
  });
});

describe('v5 to v6', () => {
  it('starts day 1 in spring, unless the save says otherwise', () => {
    expect(runStep(5, { ...oldestSave(), version: 5 }).seasonOffset).toBe(0);
    expect(runStep(5, { ...oldestSave(), version: 5, seasonOffset: 2 }).seasonOffset).toBe(2);
  });
});

describe('v6 to v7', () => {
  const station = (id: number, rot?: number) => ({
    id,
    defId: 'farm',
    name: `Farm ${id}`,
    x: id,
    y: id,
    level: 1,
    storage: {},
    ...(rot === undefined ? {} : { rot }),
  });

  it('maps route modes to their new names the way a train loads them', () => {
    const file = (): SaveGame => ({
      ...oldestSave(),
      version: 6,
      trains: [
        { id: 1, mode: 'fixed' },
        { id: 2, mode: 'collect' },
        { id: 3, dynamic: true },
        { id: 4, mode: 'dynamic' },
        { id: 5 },
        { id: 6, dynamic: false },
        // the mode wins over the flag, as it does on load
        { id: 7, mode: 'fixed', dynamic: true },
        // a mode under its new name stays
        { id: 8, mode: 'transport' },
      ],
    });
    const modes = (j: SaveGame) => (j.trains as { mode: unknown }[]).map((t) => t.mode);
    // the step names them as they were named when it was written: production and collection...
    expect(modes(runStep(6, file()))).toEqual([
      'schedule',
      'collection',
      'production',
      'production',
      'schedule',
      'schedule',
      'schedule',
      'transport',
    ]);
    // ...and the steps after it make both freight
    expect(modes(migrate(file()))).toEqual([
      'schedule',
      'freight',
      'freight',
      'freight',
      'schedule',
      'schedule',
      'schedule',
      'transport',
    ]);
  });

  it('turns stations to orientation 0 where they have none, and starts towns empty', () => {
    const j = migrate({ ...oldestSave(), version: 6, stations: [station(1), station(2, 1)] });
    expect(j.stations.map((s) => s.rot)).toEqual([0, 1]);
    expect(j.towns).toEqual([]);
    const towns = [{ id: 1, name: 'Alder', stationId: 1, custom: false, color: 0 }];
    expect(runStep(6, { ...oldestSave(), version: 6, towns }).towns).toBe(towns);
  });
});

describe('v7 to v8', () => {
  it('opens the trade desk a fresh game saves, the one a file without a desk loads as', () => {
    const j = runStep(7, { ...oldestSave(), version: 7 });
    expect(j.trade).toEqual(new TradeDesk().toJSON());
    const filled = new TradeDesk();
    filled.load(j.trade as Parameters<TradeDesk['load']>[0]);
    const missing = new TradeDesk();
    missing.load(undefined);
    expect(filled.toJSON()).toEqual(missing.toJSON());
  });

  it('maps every old route-mode name a v7 file can hold, so its train loads with the mode', () => {
    // The modes were renamed while saves were v7: a file written before the renaming holds the
    // old names, and never met the step from v6 that maps them.
    const track = new TrackGraph(8, 8);
    expect([...OLD_MODE_TO_NEW.keys()]).toEqual(['fixed', 'dynamic', 'collect']);
    for (const [old, now] of OLD_MODE_TO_NEW) {
      const file = { ...oldestSave(), version: 7, trains: [withOld(savedTrain(), { mode: old })] };
      // the step maps it to the name of its day, the later steps to the name it has now
      expect((runStep(7, asStored(file) as SaveGame).trains[0] as OldTrain).mode, old).toBe(
        MODE_RENAMED_IN_V7.get(old),
      );
      const train = migrate(file).trains[0];
      expect(Train.fromJSON(asStored(train) as TrainJSON, track).mode, old).toBe(now);
    }
    // a v7 file written after the renaming keeps its modes
    const kept = runStep(7, {
      ...oldestSave(),
      version: 7,
      trains: ROUTE_MODES.map((mode, id) => ({ id, mode })),
    });
    expect(kept.trains.map((t) => (t as OldTrain).mode)).toEqual(ROUTE_MODES);
  });

  it('keeps a desk the save already has, and no longer speaks of settings', () => {
    const trade = { deals: { coal: 5 }, nextAt: 10, fuelMul: 1.2, driftDay: 3 };
    expect(runStep(7, { ...oldestSave(), version: 7, trade }).trade).toBe(trade);
    expect(MIGRATIONS.find((m) => m.from === 7)!.note).not.toMatch(/setting/i);
  });
});

describe('v8 to v9', () => {
  function v8(extra: Partial<SaveGame> = {}): SaveGame {
    return {
      ...oldestSave(),
      version: 8,
      economy: { money: 5, tier: 7, reputation: 300 },
      contracts: { contracts: [{ id: 'c1', reputation: 12 }] },
      decor: [
        [3, 4, 'townhouse', 0],
        [5, 6, 'signal', 1],
        [7, 8, 'townhouse', 2],
      ],
      ...extra,
    };
  }

  it('rates old contracts common, unassigns them and drops reputation', () => {
    const j = migrate(v8());
    const book = j.contracts as { contracts: Record<string, unknown>[] };
    expect(book.contracts[0]).toEqual({ id: 'c1', rarity: 'common', trainId: null });
  });

  it('caps the age at the Electric Age and starts lifetime income at zero', () => {
    const j = migrate(v8());
    expect(j.economy.tier).toBe(2);
    expect(j.economy.earned).toBe(0);
    expect(j.economy.reputation).toBeUndefined();
    expect(migrate(v8({ economy: { money: 0, tier: 1 } })).economy.tier).toBe(1);
  });

  it('turns every townhouse in the decor into a level 1 house', () => {
    const j = migrate(v8());
    // the step to v15 then says no house is being upgraded, the one to v37 that its needs are met
    expect(j.houses?.list).toEqual([
      { x: 3, y: 4, level: 1, residents: 6, progress: 1, work: null, metDays: 1 },
      { x: 7, y: 8, level: 1, residents: 6, progress: 1, work: null, metDays: 1 },
    ]);
    expect(j.houses?.arrivals).toEqual([]);
    expect(j.houses?.visited).toEqual([]);
  });

  it('keeps houses a save already carries', () => {
    const houses = {
      list: [{ x: 1, y: 1, level: 3, residents: 50, progress: 1 }],
      arrivals: [],
      visited: [],
    };
    const j = migrate(v8({ houses }));
    expect(j.houses).toBe(houses);
    // The rest of the step still ran before the early return.
    expect(j.supply).toBe('simple');
    expect(j.economy.tier).toBe(2);
  });
});

describe('v9 to v10', () => {
  it('grants a recipe for every model already owned, once each', () => {
    const j = migrate({
      ...oldestSave(),
      version: 9,
      inventory: {
        items: [{ defId: 'rocket' }, { defId: 'rocket' }, { defId: 'flying_scotsman' }, {}],
      },
    });
    const crafting = j.crafting as { recipes: string[]; stats: Record<string, number> };
    // version 13 adds its new starter models and their recipes on top
    const later = ['john_bull', 'mine_tub', 'narrow_tank', 'narrow_box', 'narrow_coach'];
    expect(crafting.recipes.filter((r) => !later.includes(r)).sort()).toEqual([
      'flying_scotsman',
      'rocket',
    ]);
    expect(crafting.stats).toEqual({ unlocks: 0, crafts: 0, failures: 0 });
  });

  it('keeps crafting a save already carries', () => {
    const crafting = { recipes: ['mallard'], stats: { unlocks: 4, crafts: 9, failures: 2 } };
    const j = migrate({ ...oldestSave(), version: 9, crafting });
    expect(j.crafting).toBe(crafting);
  });

  it('starts battery carts empty, and makes up no tanks for a train without them', () => {
    const trains = () => [
      { id: 1, tanks: { coal: 5, oil: 0, water: 3 } },
      { id: 2, tanks: { coal: 0, oil: 0, water: 0, battery: 4 } },
      { id: 3 },
    ];
    const crafting = { recipes: [], stats: { unlocks: 0, crafts: 0, failures: 0 } };
    // with crafting in the file as well, which the rest of the step leaves alone
    for (const extra of [{}, { crafting }]) {
      const j = runStep(9, { ...oldestSave(), version: 9, trains: trains(), ...extra });
      expect(j.trains).toEqual([
        { id: 1, tanks: { coal: 5, oil: 0, water: 3, battery: 0 } },
        { id: 2, tanks: { coal: 0, oil: 0, water: 0, battery: 4 } },
        { id: 3 },
      ]);
    }
  });
});

describe('v10 to v11', () => {
  it('slows contract offers down only where the old defaults were still in place', () => {
    const tuned = migrate({
      ...oldestSave(),
      version: 10,
      rules: { contractRefreshDays: 1.5, contractOfferCount: 3 },
    });
    expect(tuned.rules).toEqual({ contractRefreshDays: 21, contractOfferCount: 1 });

    const byHand = migrate({
      ...oldestSave(),
      version: 10,
      rules: { contractRefreshDays: 4, contractOfferCount: 5 },
    });
    expect(byHand.rules).toEqual({ contractRefreshDays: 4, contractOfferCount: 5 });
  });

  it('copes with a save that has no rules block', () => {
    expect(() => migrate({ ...oldestSave(), version: 10 })).not.toThrow();
  });
});

describe('v11 to v12', () => {
  it('keeps the civic town identity, retires old passenger contracts without a fine, and converts bridge platforms', () => {
    const j = migrate({
      ...oldestSave(),
      version: 11,
      stations: [
        {
          id: 45,
          defId: 'town',
          name: 'My Town',
          x: 12,
          y: 20,
          level: 3,
          storage: { passengers: 30, wheat: 12 },
        },
      ],
      towns: [{ id: 7, stationId: 45, name: 'My Town', custom: true, color: 2 }],
      track: [[4, 8, 'bridge', 1, 'high_speed']] as unknown as TrackTuple[],
      contracts: {
        contracts: [
          { cargo: 'passengers', status: 'active' },
          { cargo: 'stone', status: 'active' },
        ],
      },
      stockpile: { amounts: { wheat: 200, coal: 50 }, famine: false },
    });
    expect(j.stations[0]).toMatchObject({
      id: 45,
      defId: 'town',
      name: 'My Town',
      level: 3,
      storage: { wheat: 12 },
    });
    expect(j.stations[0].storage.passengers).toBeUndefined();
    expect(j.towns?.[0]).toMatchObject({ stationId: 45, name: 'My Town' });
    expect(j.contracts).toEqual({
      contracts: [
        { cargo: 'passengers', status: 'expired' },
        { cargo: 'stone', status: 'active' },
      ],
    });
    expect(j.track[0]).toEqual([4, 8, 'straight', 1, 'branch']);
    // the step to v15 then says the bridge is not being strengthened, and the step to v16 that it
    // stands at rotation 0
    expect(j.buildings).toContainEqual([4, 8, 'bridge_wood', 0, 1, null, 0, null, null]);
    // the step to v21 then moves the stockpile into the town: it has no depot and no warehouse
    expect(j.stockpile).toBeUndefined();
    expect(j.stores).toContainEqual({
      key: 'town:7',
      amounts: { wheat: 200, coal: 50, food: 1000 },
      famine: false,
    });
    expect(j.economy.money).toBe(1000);
  });

  it('carries rules an older build held and this one has no setting for', () => {
    // A step fills defaults and nothing else; the rules block is passed through as it stands.
    const held = { tradeCycleDays: 2, reputationMul: 3 };
    const j = migrate({
      ...oldestSave(),
      version: 11,
      rules: { contractRefreshDays: 6, contractOfferCount: 2, ...held } as Partial<Rules>,
    });
    expect(j.rules).toEqual({ contractRefreshDays: 21, contractOfferCount: 1, ...held });
  });
});

describe('parseSave', () => {
  it('migrates valid save text', () => {
    const j = parseSave(JSON.stringify(oldestSave()));
    expect(j?.version).toBe(SAVE_VERSION);
  });

  it('treats a save with no version as the oldest one', () => {
    const raw = JSON.stringify({ ...oldestSave(), version: undefined });
    const j = parseSave(raw);
    expect(j?.loadedFrom).toBe(SAVE_MIN_VERSION);
  });

  it('refuses anything that is not a save', () => {
    expect(parseSave('null')).toBeNull();
    expect(parseSave('5')).toBeNull();
    expect(parseSave('"text"')).toBeNull();
    expect(parseSave('{}')).toBeNull();
    expect(parseSave('{"version":11}')).toBeNull();
    expect(parseSave('{"seed":"nope"}')).toBeNull();
  });

  it('refuses text that is not JSON at all, without throwing', () => {
    expect(parseSave('{oops')).toBeNull();
    expect(parseSave('')).toBeNull();
  });

  it('refuses a save that lacks what every version has', () => {
    expect(parseSave('{"seed":1,"version":13}')).toBeNull();
  });
});

describe('buildSave', () => {
  it('writes every part, then the current version and the time it is given', () => {
    const parts = fullParts();
    const j = buildSave(parts, {}, 1700000000123);
    expect(j).toEqual({ ...parts, version: SAVE_VERSION, savedAt: 1700000000123 });
  });

  it('carries the fields the loaded file had and this build does not know', () => {
    const j = buildSave(fullParts(), { somethingNewer: { a: 1 } });
    expect(j.somethingNewer).toEqual({ a: 1 });
    expect(Object.keys(j)[0]).toBe('somethingNewer');
  });

  it('never writes settings, load notes or a stale stamp, even when handed them', () => {
    const j = buildSave(
      fullParts(),
      {
        settings: { ...DEFAULT_SETTINGS, music: 0 },
        loadedFrom: 3,
        migrationNotes: ['v3→v4: x'],
        version: 2,
        savedAt: 1,
        seed: 5,
      },
      99,
    );
    for (const key of ['settings', 'loadedFrom', 'migrationNotes'])
      expect(key in j, key).toBe(false);
    expect(j.version).toBe(SAVE_VERSION);
    expect(j.savedAt).toBe(99);
    expect(j.seed).toBe(fullParts().seed);
  });

  it('writes a save that reads back as it was written', () => {
    const j = buildSave(fullParts());
    const read = readSaveText(JSON.stringify(j));
    expect(read).toEqual({ save: j });
  });
});

describe('the underground and the ground levels', () => {
  const w = 16;
  const h = 12;

  it('round-trips dug tiles, cuts, portals and groundLevel through a written save', () => {
    const parts = fullParts();
    const read = readSaveText(JSON.stringify(buildSave(parts)));
    if (!('save' in read)) throw new Error('refused');
    expect(read.save.underground).toEqual(parts.underground);
    expect(read.save.groundLevel).toEqual(parts.groundLevel);
    expect(read.save.groundTerrain).toEqual(parts.groundTerrain);
    const store = Underground.fromJSON(read.save.underground, w, h);
    expect(store.toJSON()).toEqual(parts.underground);
    const plane = groundLevelFromJSON(read.save.groundLevel, w, h)!;
    expect(groundLevelToJSON(plane, w)).toEqual(parts.groundLevel);
    expect(plane[3 * w + 2]).toBe(5);
    expect(plane[0]).toBe(NO_LEVEL);
  });

  it('a v26 save loads its cuts at floor 0 and leaves any other entry as it was', () => {
    const file = {
      ...oldestSave(),
      version: 26,
      underground: { dug: [[6, 5, 0]], cuts: [[8, 5], [9, 5, 4], null], portals: [] },
    };
    const j = migrate(file as unknown as SaveGame);
    expect(j.underground!.cuts).toEqual([[8, 5, 0], [9, 5, 4], null]);
    const store = Underground.fromJSON(j.underground!, w, h);
    expect(store.cutAt(8, 5)).toBe(0);
    expect(store.cutAt(9, 5)).toBe(4);
  });

  it('a v26 save with no underground, or no cuts in it, gains none', () => {
    expect(migrate({ ...oldestSave(), version: 26 }).underground).toBeUndefined();
    const j = migrate({ ...oldestSave(), version: 26, underground: { dug: [] } } as never);
    expect(j.underground).toEqual({ dug: [] });
  });

  it('a v24 save loads with no plane and an empty store', () => {
    const read = readSaveText(JSON.stringify({ ...oldestSave(), version: 24 }));
    if (!('save' in read)) throw new Error('refused');
    expect(read.save.version).toBe(SAVE_VERSION);
    // the step fills in nothing and the player is told nothing of it
    expect(MIGRATIONS.find((m) => m.from === 24)!.quiet).toBe(true);
    expect(read.save.underground).toBeUndefined();
    expect(read.save.groundLevel).toBeUndefined();
    expect(Underground.fromJSON(read.save.underground, w, h).empty).toBe(true);
    expect(groundLevelFromJSON(read.save.groundLevel, w, h)).toBeUndefined();
  });

  it('loads an older save with no plane and an empty store as well', () => {
    for (const version of [SAVE_MIN_VERSION, 12, 23]) {
      const read = readSaveText(JSON.stringify({ ...oldestSave(), version }));
      if (!('save' in read)) throw new Error('refused');
      expect(read.save.version, `v${version}`).toBe(SAVE_VERSION);
      expect(read.save.underground, `v${version}`).toBeUndefined();
      expect(read.save.groundLevel, `v${version}`).toBeUndefined();
    }
  });
});

/** The fields every version since v1 holds and the loader checks, as paths into the save. */
const CORE_PATHS: { path: string[]; kind: 'number' | 'array' }[] = [
  ...[
    ['clock', 'time'],
    ['clock', 'speedIndex'],
    ['economy', 'money'],
    ['economy', 'tier'],
    ['camera', 'x'],
    ['camera', 'y'],
    ['camera', 'zoomIndex'],
    ['lastDay'],
  ].map((path) => ({ path, kind: 'number' as const })),
  ...[['track'], ['stations'], ['trains']].map((path) => ({ path, kind: 'array' as const })),
];
/** A copy of `save` with the field at `path` replaced (or taken out, for `undefined`). */
function withField(save: object, path: string[], value: unknown): Record<string, unknown> {
  const copy = JSON.parse(JSON.stringify(save)) as Record<string, unknown>;
  let at = copy;
  for (const key of path.slice(0, -1)) at = at[key] as Record<string, unknown>;
  const last = path[path.length - 1];
  if (value === undefined) delete at[last];
  else at[last] = value;
  return copy;
}

describe('readSaveText', () => {
  it('reads a save of every version the chain accepts', () => {
    for (let version = SAVE_MIN_VERSION; version <= SAVE_VERSION; version++) {
      const read = readSaveText(JSON.stringify({ ...oldestSave(), version }));
      expect('save' in read && read.save.version, `v${version}`).toBe(SAVE_VERSION);
    }
  });

  it('refuses text that is not JSON', () => {
    for (const raw of ['{oops', '', 'undefined', '{"seed":1,'])
      expect(readSaveText(raw), raw).toEqual({ error: 'json' });
  });

  it('refuses JSON that is not a save', () => {
    for (const raw of ['null', '5', '"text"', '[]', '[{"seed":1}]', '{}', '{"seed":"1"}'])
      expect(readSaveText(raw), raw).toEqual({ error: 'notSave' });
  });

  it('refuses a seed and a version alone as damaged, whatever the version', () => {
    expect(readSaveText('{"seed":1,"version":13}')).toEqual({ error: 'damaged' });
    expect(readSaveText('{"seed":1,"version":99}')).toEqual({ error: 'damaged' });
    expect(readSaveText('{"seed":1}')).toEqual({ error: 'damaged' });
  });

  it('refuses a save with any one field every version has taken out or retyped', () => {
    for (const valid of [oldestSave(), buildSave(fullParts())]) {
      expect('save' in readSaveText(JSON.stringify(valid))).toBe(true);
      for (const { path, kind } of CORE_PATHS) {
        const wrong = kind === 'number' ? ['1', null, [], {}, true] : [{}, '[]', 0, null];
        for (const value of [undefined, ...wrong]) {
          const raw = JSON.stringify(withField(valid, path, value));
          expect(readSaveText(raw), `${path.join('.')} = ${JSON.stringify(value)}`).toEqual({
            error: 'damaged',
          });
        }
      }
      for (const block of ['clock', 'economy', 'camera'])
        for (const value of [undefined, null, 5, [], 'x'])
          expect(readSaveText(JSON.stringify(withField(valid, [block], value))), block).toEqual({
            error: 'damaged',
          });
    }
  });

  it('reads the save inside a diagnostics bundle', () => {
    const save = buildSave(fullParts());
    const bundle = {
      diagnostics: 1,
      saveVersion: SAVE_VERSION,
      at: '2026-10-09T12:00:00.000Z',
      traffic: { sections: [] },
      save,
    };
    expect(readSaveText(JSON.stringify(bundle))).toEqual({ save });
    expect(parseSave(JSON.stringify(bundle))).toEqual(save);
    // a bundle carrying a damaged save is refused the same as the save alone
    expect(readSaveText(JSON.stringify({ ...bundle, save: { seed: 1 } }))).toEqual({
      error: 'damaged',
    });
  });

  it('refuses a save a migration step cannot read instead of throwing', () => {
    // v11 to v12 reads each station's storage; no version ever wrote a station without one
    const raw = JSON.stringify({ ...oldestSave(), version: 11, stations: [{ defId: 'town' }] });
    expect(readSaveText(raw)).toEqual({ error: 'damaged' });
  });

  it('counts up from the oldest version when the version is no count at all', () => {
    for (const version of [-1e15, 0, 2.5, '13', null]) {
      const read = readSaveText(JSON.stringify({ ...oldestSave(), version }));
      expect('save' in read && read.save.loadedFrom, String(version)).toBe(SAVE_MIN_VERSION);
    }
  });
});

describe('works buildings in a save', () => {
  it('come back as they were saved, idle until their first tick', () => {
    const b: Building = {
      id: 'sawmill',
      x: 4,
      y: 9,
      acc: 0.25,
      level: 3,
      rot: 2,
      active: true,
      rate: 2,
    };
    expect(buildingToJSON(b)).toEqual([4, 9, 'sawmill', 0.25, 3, null, 2, null, null]);
    expect(buildingFromJSON(buildingToJSON(b))).toEqual({
      ...b,
      active: false,
      rate: 0,
    });
  });

  it('take level 1 and rotation 0 where the save has none', () => {
    expect(buildingFromJSON([1, 2, 'mill', 0])).toEqual({
      id: 'mill',
      x: 1,
      y: 2,
      acc: 0,
      level: 1,
      rot: 0,
      active: false,
      rate: 0,
    });
    expect(buildingToJSON({ id: 'mill', x: 1, y: 2, acc: 0, active: false, rate: 0 })).toEqual([
      1,
      2,
      'mill',
      0,
      1,
      null,
      0,
      null,
      null,
    ]);
  });

  it('carry the upgrade under way, and drop one that is no upgrade to the next level', () => {
    const work = { to: 3, left: 40, total: 90 };
    const b: Building = { id: 'kiln', x: 4, y: 9, acc: 0, level: 2, active: false, rate: 0 };
    b.work = { ...work };
    const j = asStored(buildingToJSON(b)) as BuildingJSON;
    expect(j[5]).toEqual(work);
    expect(buildingFromJSON(j).work).toEqual(work);
    // a work to any other level, without a time, or of another shape is none
    for (const odd of [
      { ...work, to: 4 },
      { ...work, total: 0 },
      { ...work, left: Number.NaN },
      { to: 3, left: '40', total: 90 },
      7,
      null,
    ])
      expect(
        buildingFromJSON([4, 9, 'kiln', 0, 2, odd as Work]).work,
        JSON.stringify(odd),
      ).toBeUndefined();
    // time left beyond the work's time is the whole time
    expect(buildingFromJSON([4, 9, 'kiln', 0, 2, { ...work, left: 500 }]).work).toEqual({
      ...work,
      left: 90,
    });
    // a work past the building's top level, or on a building the game does not know, is none
    const past = (id: string, level: number) =>
      buildingFromJSON([4, 9, id, 0, level, { to: level + 1, left: 0, total: 1 }]).work;
    expect(past('substation', MAX_LEVEL), 'works at the top').toBeUndefined();
    expect(past('bridge_wood', BRIDGE_MAX_LEVEL), 'bridge at its top').toBeUndefined();
    expect(past('sawmill', 2), 'unknown building').toBeUndefined();
    expect(past('bridge_wood', BRIDGE_MAX_LEVEL - 1), 'bridge below its top').toEqual({
      to: BRIDGE_MAX_LEVEL,
      left: 0,
      total: 1,
    });
  });
});

describe('v14 to v15', () => {
  function v14(extra: Partial<SaveGame> = {}): SaveGame {
    return {
      ...oldestSave(),
      version: 14,
      stations: [stationOf('farm', 0), stationOf('depot', 1, 1)],
      buildings: [
        [7, 7, 'windmill', 0.5, 2],
        [9, 7, 'kiln', 0],
      ],
      houses: {
        list: [{ x: 3, y: 4, level: 2, residents: 30, progress: 1 }],
        arrivals: [],
        visited: [],
      },
      ...extra,
    };
  }

  it('says that nothing was being upgraded, on every station, works and house', () => {
    const j = migrate(v14());
    expect(j.version).toBe(SAVE_VERSION);
    const step = MIGRATIONS.find((m) => m.from === 14)!;
    expect(j.migrationNotes?.[0]).toBe(`v14→v15: ${step.note}`);
    expect(j.stations.map((s) => s.work)).toEqual([null, null]);
    // a works saved without its level gets the 1 it always meant, so the work has its place (the
    // step to v16 then turns each to rotation 0)
    expect(j.buildings).toEqual([
      [7, 7, 'windmill', 0.5, 2, null, 0, null, null],
      [9, 7, 'kiln', 0, 1, null, 0, null, null],
    ]);
    expect(j.houses?.list[0]).toEqual({
      x: 3,
      y: 4,
      level: 2,
      residents: 30,
      progress: 1,
      work: null,
      // from the step to v37
      metDays: 1,
    });
    // and every one loads as it did: open, at its level
    const s = Station.fromJSON(asStored(j.stations[0]) as StationJSON);
    expect([s.level, s.work, s.closed]).toEqual([1, null, false]);
    expect(j.buildings!.map((b) => buildingFromJSON(b))).toEqual(
      v14().buildings!.map((b) => buildingFromJSON(b)),
    );
  });

  it('keeps a work a file already holds, and copes with a file without works or houses', () => {
    const work = { to: 2, left: 10, total: 60 };
    const station = { ...stationOf('farm', 0), work };
    const j = migrate(
      v14({ stations: [station], buildings: [[1, 1, 'kiln', 0, 1, work]], houses: undefined }),
    );
    expect(j.stations[0].work).toEqual(work);
    expect(j.buildings![0][5]).toEqual(work);
    expect(j.houses).toBeUndefined();
    expect(migrate(v14({ buildings: undefined })).buildings).toBeUndefined();
  });

  /** Tiles of the houses standing in the world the houses load into, and one with none. */
  const HOUSE_TILES = [
    [3, 4],
    [7, 8],
    [12, 5],
    [20, 20],
  ] as const;
  /**
   * A v14 file in any shape a build, an older file's steps or a hand could leave: stations, works
   * and houses with or without a work already, a works with no level (v4 to v11 wrote none) or a
   * level written as null, something newer after the work, and items the step must pass over.
   */
  function genV14(rng: Rng): SaveGame {
    const file: Record<string, unknown> = { ...genOldFile(rng), version: 14 };
    const work = () =>
      rng.pick<unknown>([
        null,
        { to: 2, left: 10, total: 60 },
        { to: 4, left: 0, total: 9 },
        7,
        {},
      ]);
    file.stations = Array.from({ length: rng.int(0, 4) }, (_, i) => {
      if (rng.chance(0.1)) return rng.pick([null, 3, 'station']);
      const defId = rng.pick(['farm', 'town', 'warehouse', 'depot']);
      const s = { ...stationOf(defId, rng.pick(ROT_VALUES), i), level: rng.int(1, 6) };
      return rng.chance(0.3) ? { ...s, work: work() } : s;
    });
    if (rng.chance(0.2)) delete file.buildings;
    else
      file.buildings = Array.from({ length: rng.int(0, 5) }, () => {
        const id = rng.pick(['windmill', 'sawmill', 'bridge_wood']);
        const t: unknown[] = [rng.int(0, 31), rng.int(0, 31), id, rng.next()];
        switch (rng.int(0, 6)) {
          case 0:
            return t;
          case 1:
            return [...t, null];
          case 2:
            return [...t, rng.int(1, 4), work()];
          case 3:
            return [...t, rng.int(1, 4), work(), 'newer'];
          case 4:
            return t.slice(0, rng.int(0, 3));
          case 5:
            return rng.pick([null, 'kiln', {}]);
          default:
            return [...t, rng.int(1, 4)];
        }
      });
    const shape = rng.next();
    if (shape < 0.2) delete file.houses;
    else if (shape < 0.3) file.houses = rng.pick([null, 'houses', { list: 'none' }]);
    else
      file.houses = {
        list: Array.from({ length: rng.int(0, 4) }, () => {
          if (rng.chance(0.1)) return rng.pick([null, 5]);
          const [x, y] = rng.pick(HOUSE_TILES);
          const h: Record<string, unknown> = {
            x,
            y,
            level: rng.int(1, 6),
            residents: rng.int(0, 40),
            progress: rng.pick([1, 0.5]),
          };
          if (rng.chance(0.5)) h.grow = rng.int(0, 3);
          if (rng.chance(0.5)) h.full = rng.int(0, 3);
          if (rng.chance(0.3)) h.work = work();
          return h;
        }),
        arrivals: [],
        visited: [],
      };
    return file as unknown as SaveGame;
  }
  /** Smaller v14 files: what `shrinkOldFile` drops, then shorter works and house lists. */
  function* shrinkV14(file: SaveGame): Iterable<SaveGame> {
    const f = file as unknown as Record<string, unknown>;
    for (const smaller of shrinkOldFile(f)) if (smaller.version === 14) yield smaller as never;
    if (Array.isArray(f.buildings))
      for (const buildings of shrinkArray(f.buildings)) yield { ...f, buildings } as never;
    if (isObject(f.houses) && Array.isArray(f.houses.list))
      for (const list of shrinkArray(f.houses.list))
        yield { ...f, houses: { ...f.houses, list } } as never;
  }
  /**
   * `after` with what the step may add taken out again: a `work: null` on a station or house that
   * had no work, and on a works tuple a null work, after a level where the tuple had none (whether
   * that level means what the missing one did is for the load comparison to judge). Anything else
   * the step changed is left for the comparison with the file before to find.
   */
  function unfilled(after: SaveGame, before: SaveGame): unknown {
    const copy = asStored(after) as Record<string, unknown>;
    const was = asStored(before) as Record<string, unknown>;
    const dropWork = (items: unknown, old: unknown) => {
      if (!Array.isArray(items) || !Array.isArray(old)) return;
      items.forEach((item, i) => {
        const o: unknown = old[i];
        if (isObject(item) && isObject(o) && !('work' in o) && item.work === null) delete item.work;
      });
    };
    dropWork(copy.stations, was.stations);
    if (isObject(copy.houses) && isObject(was.houses)) dropWork(copy.houses.list, was.houses.list);
    if (Array.isArray(copy.buildings) && Array.isArray(was.buildings))
      copy.buildings.forEach((b: unknown, i) => {
        const old: unknown = (was.buildings as unknown[])[i];
        if (!Array.isArray(b) || !Array.isArray(old)) return;
        if ((old.length === 4 || old.length === 5) && b.length === 6 && b[5] === null)
          b.length = old.length;
      });
    return copy;
  }

  it('fills an explicit no-work and nothing else, idempotently, and loads as before', () => {
    // The step only fills defaults: taking out what it may add gives back the file it was given,
    // so a work a file holds and everything newer than v15 survive. Each station and house then
    // says it has no work, and each works tuple has the place for one. Run again it finds
    // nothing to do. And the load code sees no difference: every station, works and house loads
    // from the stepped file as it loaded from the v14 file, the houses onto houses standing in a
    // world as a save's houses do (items the load code cannot read at all are left out of both).
    const w = simWorld({ terrain: 'grass', size: 32 });
    w.builder.free = true;
    for (const [x, y] of HOUSE_TILES.slice(0, 3)) w.builder.spawnDecor(x, y, 'townhouse', 0);
    w.builder.free = false;
    w.houses.finishAll();
    const loadHouses = (j: SaveGame) => {
      const houses = j.houses as HousesJSON;
      w.houses.load({ ...houses, list: houses.list.filter(isObject) as HousesJSON['list'] });
      return w.houses.toJSON().list;
    };
    forAll(
      genV14,
      (file) => {
        const before = asStored(file) as SaveGame;
        const once = asStored(runStep(14, asStored(file) as SaveGame)) as SaveGame;
        expect(asStored(runStep(14, asStored(once) as SaveGame)), 'run again').toEqual(once);
        expect(unfilled(once, before), 'beside the defaults it fills').toEqual(before);

        const houseList = (j: SaveGame) =>
          isObject(j.houses) && Array.isArray(j.houses.list) ? (j.houses.list as unknown[]) : [];
        for (const [what, items] of [
          ['station', once.stations as unknown[]],
          ['house', houseList(once)],
        ] as const)
          items.forEach((item, i) => {
            if (isObject(item))
              expect('work' in item, `${what} ${i} says if it has a work`).toBe(true);
          });
        (once.buildings ?? []).forEach((b: unknown, i) => {
          if (Array.isArray(b) && b.length >= 4)
            expect(b.length, `works ${i} has the place for a work`).toBeGreaterThanOrEqual(6);
        });

        (before.stations as unknown[]).forEach((sj, i) => {
          if (!isObject(sj)) return;
          const load = (j: unknown) => Station.fromJSON(asStored(j) as StationJSON).toJSON();
          expect(load(once.stations[i]), `station ${i} loads as before`).toEqual(load(sj));
        });
        (before.buildings ?? []).forEach((bj: unknown, i) => {
          if (!Array.isArray(bj) || bj.length < 3) return;
          const load = (j: unknown) => buildingFromJSON(asStored(j) as BuildingJSON);
          expect(load(once.buildings![i]), `works ${i} loads as before`).toEqual(load(bj));
        });
        if (houseList(before).length)
          expect(loadHouses(once), 'the houses load as before').toEqual(loadHouses(before));
      },
      { shrink: shrinkV14 },
    );
  });
});

describe('v15 to v16', () => {
  beforeEach(() => {
    resetTrainIds(1);
    resetStationIds(1);
    Object.assign(rules, DEFAULT_RULES);
  });

  /** A turn a works tuple could hold: the four, null, and values no build wrote. */
  const TURN_VALUES: unknown[] = [0, 1, 2, 3, null, 5, -1, 2.5, '1'];
  /**
   * A works tuple in any shape a build, an older file's steps or a hand could leave: no level, a
   * level written as null, no work, a turn already there (or null, or one no build wrote),
   * something newer after the turn, too short to be a works, or (unless `tuples`) no tuple at all.
   */
  function genWorks(rng: Rng, tuples = false): unknown {
    const id = rng.pick(['windmill', 'kiln', 'colliery', 'bridge_wood', 'sawmill']);
    const t: unknown[] = [rng.int(0, 31), rng.int(0, 31), id, rng.pick([0, 0.5, rng.next()])];
    const level = () => rng.pick<unknown>([1, 2, 4, 6, null]);
    const work = () => rng.pick<unknown>([null, { to: 2, left: 10, total: 60 }, 7, {}]);
    switch (rng.int(0, tuples ? 5 : 6)) {
      case 0:
        return t;
      case 1:
        return [...t, level()];
      case 2:
        return [...t, level(), work()];
      case 3:
        return [...t, level(), work(), rng.pick(TURN_VALUES)];
      case 4:
        return [...t, level(), work(), rng.pick(TURN_VALUES), 'newer'];
      case 5:
        return t.slice(0, rng.int(0, 3));
      default:
        return rng.pick([null, 'kiln', {}, 7]);
    }
  }
  /** A v15 file, as it reads from disk, with a works list of any shapes or none at all. */
  function genV15(rng: Rng): SaveGame {
    const file: Record<string, unknown> = { ...genOldFile(rng), version: 15 };
    if (rng.chance(0.15)) delete file.buildings;
    else file.buildings = Array.from({ length: rng.int(0, 6) }, () => genWorks(rng));
    return asStored(file) as SaveGame;
  }
  /** Smaller v15 files: what `shrinkOldFile` drops, then a shorter works list. */
  function* shrinkV15(file: SaveGame): Iterable<SaveGame> {
    const f = file as unknown as Record<string, unknown>;
    for (const smaller of shrinkOldFile(f)) if (smaller.version === 15) yield smaller as never;
    if (Array.isArray(f.buildings))
      for (const buildings of shrinkArray(f.buildings)) yield { ...f, buildings } as never;
  }
  /**
   * The step as the brief states it, for one works item: a tuple of at least four places is
   * padded to seven with what a missing place always meant (level 1, no work, turn 0), and a turn
   * written as null is 0; anything else, and every place the tuple had, is as it was.
   */
  function turned(item: unknown): unknown {
    if (!Array.isArray(item) || item.length < 4) return item;
    const t = [...item];
    const defaults = [1, null, 0];
    for (let i = t.length; i < 7; i++) t.push(defaults[i - 4]);
    if (t[6] === null) t[6] = 0;
    return t;
  }

  it('gives each works a turn, fills nothing else, finds nothing to do again, and loads as before', () => {
    forAll(
      genV15,
      (file) => {
        const before = asStored(file) as SaveGame;
        const once = asStored(runStep(15, asStored(file) as SaveGame)) as SaveGame;
        expect(asStored(runStep(15, asStored(once) as SaveGame)), 'run again').toEqual(once);
        // everything but the works list is untouched, and the works are as the brief says
        const { buildings: worksAfter, ...restAfter } = once;
        const { buildings: worksBefore, ...restBefore } = before;
        expect(restAfter, 'beside the works').toEqual(restBefore);
        expect(worksAfter, 'the works list').toEqual(worksBefore?.map(turned));
        // and the load code sees no difference: a missing turn always loaded as r0
        (worksBefore ?? []).forEach((bj: unknown, i) => {
          if (!Array.isArray(bj) || bj.length < 3) return;
          const load = (j: unknown) => buildingFromJSON(asStored(j) as BuildingJSON);
          expect(load(worksAfter![i]), `works ${i} loads as before`).toEqual(load(bj));
        });
      },
      { shrink: shrinkV15 },
    );
  });

  it('leaves every works of a file of any older version with a turn, and a v16 file on as it was', () => {
    // Tuples only: the step from v11 reads each works item as a tuple where the file has old
    // bridge track, and refuses the file as damaged when one is not.
    forAll(
      (rng) => {
        const file = genOldFile(rng);
        file.version = rng.int(SAVE_MIN_VERSION, SAVE_VERSION);
        file.buildings = Array.from({ length: rng.int(1, 5) }, () => genWorks(rng, true));
        return asStored(file) as Record<string, unknown>;
      },
      (file) => {
        const read = readSaveText(JSON.stringify(file));
        if (!('save' in read)) throw new Error(`the file was refused as ${read.error}`);
        const works = (read.save.buildings ?? []) as unknown[];
        if ((file.version as number) >= 16) {
          // what a file held comes through; the step from v25 only adds the deck's place after it
          const held = file.buildings as unknown[][],
            kept = works.map((b, i) => (Array.isArray(b) ? b.slice(0, held[i].length) : b));
          expect(kept, `a file of v${String(file.version)}`).toEqual(held);
          return;
        }
        works.forEach((b, i) => {
          if (!Array.isArray(b) || b.length < 4) return;
          expect(b.length, `works ${i}: the place for its turn`).toBeGreaterThanOrEqual(7);
          expect(b[6] ?? 'none', `works ${i}: its turn`).not.toBe('none');
          expect(TURN_VALUES, `works ${i}: its turn`).toContain(b[6]);
        });
      },
      {
        shrink: function* (file) {
          for (const smaller of shrinkOldFile(file)) yield smaller;
          if (Array.isArray(file.buildings))
            for (const buildings of shrinkArray(file.buildings)) yield { ...file, buildings };
        },
      },
    );
  });
});

describe('v16 to v17', () => {
  beforeEach(() => {
    resetTrainIds(1);
    resetStationIds(1);
    Object.assign(rules, DEFAULT_RULES);
  });

  /**
   * A v16 file, as it reads from disk: trains of the shapes old builds wrote, some holding a
   * field the step fills already (a field is carried through whatever wrote it), and now and then
   * an item no build wrote in the train list.
   */
  function genV16(rng: Rng): SaveGame {
    const file: Record<string, unknown> = { ...genOldFile(rng), version: 16 };
    const trains = file.trains as unknown[];
    if (rng.chance(0.2)) trains.splice(rng.int(0, trains.length), 0, rng.pick([null, 3, 'x', []]));
    return asStored(file) as SaveGame;
  }
  /** Smaller v16 files: what `shrinkOldFile` drops, the train list included. */
  function* shrinkV16(file: SaveGame): Iterable<SaveGame> {
    for (const smaller of shrinkOldFile(file as unknown as Record<string, unknown>))
      if (smaller.version === 16) yield smaller as unknown as SaveGame;
  }
  /**
   * The step as stated: every train says it is not making way, runs no way of its own, waits for
   * nothing, shows no note and may try a way aside or out of a jam at once, unless it says
   * otherwise.
   */
  const unmade = (t: unknown) => {
    if (!isObject(t)) return t;
    const out: Record<string, unknown> = { ...t };
    for (const [key, value] of Object.entries(V17_DEFAULTS)) if (!(key in t)) out[key] = value;
    return out;
  };

  it('fills what a load before v17 left in each train, nothing else, and nothing again', () => {
    forAll(
      genV16,
      (file) => {
        const before = asStored(file) as SaveGame;
        const once = asStored(runStep(16, asStored(file) as SaveGame)) as SaveGame;
        expect(asStored(runStep(16, asStored(once) as SaveGame)), 'run again').toEqual(once);
        const { trains: after, ...restAfter } = once;
        const { trains: was, ...restBefore } = before;
        expect(restAfter, 'beside the trains').toEqual(restBefore);
        expect(after, 'the trains').toEqual(was.map(unmade));
      },
      { shrink: shrinkV16 },
    );
  });

  it('records its note, and leaves a v17 file as it was', () => {
    const step = MIGRATIONS.find((m) => m.from === 16)!;
    const v16 = migrate({ ...oldestSave(), version: 16, trains: [{ id: 1 }] });
    expect(v16.migrationNotes?.[0]).toBe(`v16→v17: ${step.note}`);
    expect(v16.trains).toEqual([{ id: 1, ...V17_DEFAULTS, ...V18_DEFAULTS, ...V23_DEFAULTS }]);
    // a v17 file is only given what the later steps fill, and keeps the train making way
    const v17 = { ...oldestSave(), version: 17, trains: [{ id: 1 }, { id: 2, aside: true }] };
    expect(migrate(asStored(v17) as SaveGame).trains).toEqual(
      v17.trains.map((t) => ({ ...t, ...V18_DEFAULTS, ...V23_DEFAULTS })),
    );
  });

  it('loads every train as a load before v17 did, and keeps a train making way from now on', () => {
    // Before v17 a load never set the flag: every train came back not making way. A v16 train,
    // stepped, loads that way and is written back with the flag the step gave it; a v17 train
    // keeps the flag it was saved with, through a load and a save again.
    const track = new TrackGraph(8, 8);
    const base = savedTrain();
    expect(base.aside, 'a train written by this build says whether it makes way').toBe(false);
    for (const holding of [false, true])
      for (const state of ['moving', 'idle', 'loading']) {
        const label = `${state}${holding ? ', backing off' : ''}`;
        const v16: Record<string, unknown> = { ...base, state, holding };
        for (const key in V17_DEFAULTS) delete v16[key];
        const j = migrate({ ...oldestSave(), version: 16, trains: [asStored(v16)] });
        const t = Train.fromJSON(asStored(j.trains[0]) as TrainJSON, track);
        expect(t.makingWay, label).toBe(false);
        expect(asStored(t.toJSON()), label).toEqual({ ...v16, ...V17_DEFAULTS });
        for (const aside of [false, true]) {
          const v17 = { ...v16, ...V17_DEFAULTS, aside };
          const read = readSaveText(
            JSON.stringify({ ...oldestSave(), version: SAVE_VERSION, trains: [v17] }),
          );
          if (!('save' in read)) throw new Error(`the file was refused as ${read.error}`);
          const back = Train.fromJSON(asStored(read.save.trains[0]) as TrainJSON, track);
          expect(back.makingWay, `${label}, making way ${aside}`).toBe(aside);
          expect(asStored(back.toJSON()), `${label}, making way ${aside}`).toEqual(v17);
        }
      }
  });
});

describe('v17 to v18', () => {
  beforeEach(() => {
    resetTrainIds(1);
    resetStationIds(1);
    Object.assign(rules, DEFAULT_RULES);
  });

  /**
   * A v17 file, as it reads from disk: trains of the shapes old builds wrote, with every mode a
   * file could hold, some holding the field the step fills already, and now and then an item no
   * build wrote in the train list.
   */
  function genV17(rng: Rng): SaveGame {
    const file: Record<string, unknown> = { ...genOldFile(rng), version: 17 };
    const trains = file.trains as unknown[];
    if (rng.chance(0.2)) trains.splice(rng.int(0, trains.length), 0, rng.pick([null, 3, 'x', []]));
    return asStored(file) as SaveGame;
  }
  /** Smaller v17 files: what `shrinkOldFile` drops, the train list included. */
  function* shrinkV17(file: SaveGame): Iterable<SaveGame> {
    for (const smaller of shrinkOldFile(file as unknown as Record<string, unknown>))
      if (smaller.version === 17) yield smaller as unknown as SaveGame;
  }
  /**
   * The step as stated: a train in production or collection mode is in freight mode, any other
   * mode (or none) stays as the file has it, and a train has put no goods down at its stop unless
   * it says it has.
   */
  const stepped = (t: unknown) => {
    if (!isObject(t)) return t;
    const out: Record<string, unknown> = { ...t };
    if (RETIRED_MODES.includes(t.mode)) out.mode = 'freight';
    for (const [key, value] of Object.entries(V18_DEFAULTS)) if (!(key in t)) out[key] = value;
    return out;
  };

  it('makes production and collection freight, fills what a load before v18 left, nothing else', () => {
    forAll(
      genV17,
      (file) => {
        const before = asStored(file) as SaveGame;
        const once = asStored(runStep(17, asStored(file) as SaveGame)) as SaveGame;
        expect(asStored(runStep(17, asStored(once) as SaveGame)), 'run again').toEqual(once);
        const { trains: after, ...restAfter } = once;
        const { trains: was, ...restBefore } = before;
        expect(restAfter, 'beside the trains').toEqual(restBefore);
        expect(after, 'the trains').toEqual(was.map(stepped));
      },
      { shrink: shrinkV17 },
    );
  });

  it('leaves every other mode as the file has it', () => {
    // schedule, transport, contract and freight itself stay, and so does a value no build wrote;
    // a train without a mode is still without one for the load code to read
    const kept: unknown[] = [
      'schedule',
      'transport',
      'contract',
      'freight',
      'fixed',
      'dynamic',
      'collect',
      'bogus',
      7,
      null,
      '',
    ];
    const trains = [...kept.map((mode, id) => ({ id, mode })), { id: 99 }];
    const j = runStep(17, { ...oldestSave(), version: 17, trains: asStored(trains) as unknown[] });
    expect(j.trains.map((t) => (t as { mode?: unknown }).mode)).toEqual([...kept, undefined]);
    expect('mode' in (j.trains.at(-1) as object)).toBe(false);
    const retired = runStep(17, {
      ...oldestSave(),
      version: 17,
      trains: RETIRED_MODES.map((mode, id) => ({ id, mode })),
    });
    expect(retired.trains.map((t) => (t as { mode?: unknown }).mode)).toEqual([
      'freight',
      'freight',
    ]);
  });

  it('records its note, and leaves a v18 file as it was', () => {
    const step = MIGRATIONS.find((m) => m.from === 17)!;
    const v17 = migrate({
      ...oldestSave(),
      version: 17,
      trains: [{ id: 1, mode: 'collection' }, { id: 2, mode: 'transport' }, { id: 3 }],
    });
    expect(v17.migrationNotes?.[0]).toBe(`v17→v18: ${step.note}`);
    expect(v17.trains).toEqual([
      { id: 1, mode: 'freight', ...V18_DEFAULTS, ...V23_DEFAULTS },
      { id: 2, mode: 'transport', ...V18_DEFAULTS, ...V23_DEFAULTS },
      { id: 3, ...V18_DEFAULTS, ...V23_DEFAULTS },
    ]);
    // a file of the current version is not stepped: it holds what it holds
    const v18 = { ...oldestSave(), version: SAVE_VERSION, trains: [{ id: 1, mode: 'production' }] };
    expect(migrate(asStored(v18) as SaveGame).trains).toEqual(v18.trains);
  });

  it('loads a train saved in production or collection as a roaming freight train', () => {
    // Train.fromJSON turns a mode it does not know into a schedule, so without the step a train
    // saved in either mode would stop roaming on the first load.
    const track = new TrackGraph(8, 8);
    for (const mode of RETIRED_MODES) {
      const saved: Record<string, unknown> = { ...savedTrain(), mode };
      delete saved.dropped;
      const j = migrate({ ...oldestSave(), version: 17, trains: [asStored(saved)] });
      const t = Train.fromJSON(asStored(j.trains[0]) as TrainJSON, track);
      expect(t.mode, String(mode)).toBe('freight');
      expect(t.dynamic, String(mode)).toBe(true);
      expect(t.toJSON().dropped, String(mode)).toBe(false);
    }
  });

  it('keeps that a freight train has put goods down at its stop, through a save and a load', () => {
    const track = new TrackGraph(8, 8);
    const base = savedTrain();
    expect(base.dropped, 'a train written by this build says whether it has').toBe(false);
    for (const dropped of [false, true]) {
      const saved = { ...base, mode: 'freight', dropped };
      const read = readSaveText(
        JSON.stringify({ ...oldestSave(), version: SAVE_VERSION, trains: [saved] }),
      );
      if (!('save' in read)) throw new Error(`the file was refused as ${read.error}`);
      const back = Train.fromJSON(asStored(read.save.trains[0]) as TrainJSON, track);
      expect(asStored(back.toJSON()), `dropped ${dropped}`).toEqual(saved);
    }
  });
});

describe('v20 to v21', () => {
  /** A v20 station of `defId` holding `storage`. */
  const st = (id: number, defId: string, storage: Record<string, number> = {}): StationJSON => ({
    id,
    defId,
    name: `S ${id}`,
    x: id * 4,
    y: 2,
    level: 1,
    storage,
    rot: 0,
    work: null,
  });
  /** A v20 file of `stations` whose global stockpile holds wood 400 and power 50, in famine. */
  const v20 = (stations: StationJSON[], extra: Partial<SaveGame> = {}): SaveGame => ({
    ...oldestSave(),
    version: 20,
    stations,
    stockpile: { amounts: { wood: 400, power: 50 }, famine: true },
    ...extra,
  });
  const grid = { key: 'grid', amounts: { power: 50 }, famine: false };

  it('a v20 save keeps its stockpile in the start depot and its warehouse goods', () => {
    const j = runStep(
      20,
      v20([
        st(4, 'depot'),
        st(2, 'narrow_depot'),
        st(3, 'warehouse', { stone: 80 }),
        st(5, 'farm', { wheat: 9 }),
      ]),
    );
    expect(j.stockpile).toBeUndefined();
    // the depot of the lowest id is the start depot; power goes to the grid. The stockpile's
    // famine is not carried: those who went hungry eat at their own stores now, whose next meals
    // declare a famine again (one carried to a depot nobody eats at would only be told as ended)
    expect(j.stores).toEqual([
      { key: 'st:2', amounts: { wood: 400 }, famine: false },
      grid,
      { key: 'st:3', amounts: { stone: 80 }, famine: false },
    ]);
    expect(j.stations.find((s) => s.id === 3)!.storage).toEqual({});
    // a station that is no warehouse keeps what it holds
    expect(j.stations.find((s) => s.id === 5)!.storage).toEqual({ wheat: 9 });
  });

  it('puts the stockpile of a save with no depot in its first warehouse, else its first town', () => {
    const toWarehouse = runStep(
      20,
      v20([st(1, 'farm'), st(3, 'warehouse', { wood: 5, stone: 80 }), st(2, 'warehouse')]),
    );
    expect(toWarehouse.stores).toEqual([
      { key: 'st:3', amounts: { wood: 405, stone: 80 }, famine: false },
      grid,
      { key: 'st:2', amounts: {}, famine: false },
    ]);
    const toTown = runStep(
      20,
      v20([st(1, 'farm'), st(6, 'town')], {
        towns: [{ id: 9, name: 'Alder', stationId: 6, custom: false, color: 0 }],
      }),
    );
    expect(toTown.stores).toEqual([{ key: 'town:9', amounts: { wood: 400 }, famine: false }, grid]);
    // with no place at all, the goods wait for the depot a load grants (`StoreRegistry.load`)
    const nowhere = runStep(20, v20([st(1, 'farm')]));
    expect(nowhere.stores).toEqual([
      { key: 'unplaced', amounts: { wood: 400 }, famine: false },
      grid,
    ]);
  });

  it('moves no goods it does not find, and copes with what no version wrote', () => {
    const none = runStep(20, v20([st(3, 'warehouse', { stone: 80 })], { stockpile: undefined }));
    expect(none.stores).toEqual([{ key: 'st:3', amounts: { stone: 80 }, famine: false }]);
    const odd = v20([st(3, 'warehouse')], { stockpile: { amounts: 'none' } });
    (odd.stations[0] as { storage: unknown }).storage = null;
    expect(runStep(20, odd).stores).toEqual([{ key: 'st:3', amounts: {}, famine: false }]);
    expect(odd.stockpile).toBeUndefined();
  });

  it('records its note', () => {
    const j = migrate(v20([st(2, 'depot')]));
    expect(j.migrationNotes?.[0]).toBe(
      'v20→v21: the global stockpile moved into the start depot; each warehouse keeps its own goods',
    );
  });
});

/** An in-memory `localStorage` that counts its writes, so a test can see nothing was written. */
class MemoryStorage {
  items = new Map<string, string>();
  writes = 0;
  getItem(k: string) {
    return this.items.has(k) ? this.items.get(k)! : null;
  }
  setItem(k: string, v: string) {
    this.writes++;
    this.items.set(k, String(v));
  }
  removeItem(k: string) {
    this.writes++;
    this.items.delete(k);
  }
}

describe("the seed of a save's world (#470)", () => {
  const params = { ...DEFAULT_MAP_PARAMS, w: 32, h: 32 };
  const generated = (seed: unknown) => ({ kind: 'generated', seed, params });
  /** The text of a save of the full fixture whose top-level seed and world are as given. */
  const textOf = (top: unknown, world: unknown) =>
    JSON.stringify({ ...buildSave(fullParts()), seed: top, world });
  /** Why a text is refused, or 'save' when it loads. */
  const verdict = (raw: string) => {
    const read = readSaveText(raw);
    return 'save' in read ? 'save' : read.error;
  };
  const worldOf = (raw: string) => {
    const read = readSaveText(raw);
    if (!('save' in read)) throw new Error(`refused as ${read.error}`);
    return read.save.world as GeneratedWorld;
  };

  it('loads a good save unchanged, a generated world and a level alike', () => {
    for (const world of [generated(777), levelWorldOf(32, 32, 777)]) {
      const save = { ...buildSave(fullParts()), world: world as WorldSpec };
      expect(readSaveText(JSON.stringify(save))).toEqual({ save });
    }
    const save = buildSave(fullParts());
    expect(readSaveText(JSON.stringify(save))).toEqual({ save });
    expect(save.world).toEqual({ kind: 'generated', seed: 777, params: DEFAULT_MAP_PARAMS });
  });

  it('reads a seed held as text as the number it names, and the world of that number', () => {
    for (const held of ['777', ' 777 ', '0777']) {
      const world = worldOf(textOf(777, generated(held)));
      expect(world.seed, JSON.stringify(held)).toBe(777);
      // nothing else of the world changes
      expect(world, JSON.stringify(held)).toEqual(generated(777));
    }
    // the point of it: map generation adds to the seed ('777' + 5 is '7775', not 782), so ground
    // generated for the text would be another world's, at the edges and where the map grows
    const generate = generatorOf('simple');
    const fromText = groundOf(worldOf(textOf(777, generated('777'))), generate);
    const fromNumber = groundOf(generated(777) as GeneratedWorld, generate);
    expect(fromText.chunks).toEqual(fromNumber.chunks);
    expect(fromText.map.seed).toBe(777);
    expect(fromText.map.terrain).toEqual(fromNumber.map.terrain);
  });

  it('reads the seed of a level the same way', () => {
    const level = levelWorldOf(32, 32, 777);
    expect(worldOf(textOf(777, { ...level, seed: '777' })).seed).toBe(777);
    expect(verdict(textOf(777, { ...level, seed: '778' }))).toBe('damaged');
    expect(verdict(textOf(777, { ...level, seed: 'x' }))).toBe('damaged');
  });

  it('refuses a seed that is not an integer: a fraction, NaN, an infinity, text', () => {
    // the top-level seed agrees in each, so the rule alone refuses
    const agreeing: [number, unknown][] = [
      [777.5, 777.5],
      [777.5, '777.5'],
      [-0.25, -0.25],
    ];
    for (const [top, seed] of agreeing)
      expect(verdict(textOf(top, generated(seed))), JSON.stringify(seed)).toBe('damaged');
    // the rest cannot agree with the number at the top
    for (const seed of ['x', 'NaN', 'Infinity', '777 777', '1,5', '0x', '7e'])
      expect(verdict(textOf(777, generated(seed))), JSON.stringify(seed)).toBe('damaged');
    // NaN and Infinity are written as null by JSON.stringify, and a literal past the range of a
    // number reads back as Infinity
    expect(verdict(textOf(777, generated(Number.NaN)))).toBe('damaged');
    expect(verdict(textOf(777, generated(Infinity)))).toBe('damaged');
    expect(verdict(textOf(777, generated('__BIG__')).replace('"__BIG__"', '1e999'))).toBe(
      'damaged',
    );
    expect(verdict(textOf(777, generated('__NAN__')).replace('"__NAN__"', 'NaN'))).toBe('json');
  });

  it('refuses a seed that is not an integer when no world says otherwise', () => {
    // the world of a save with none is made from its seed (by the step from v2, or when the game
    // starts), and a save the game then writes would be refused on its next load
    for (const top of [777.5, -0.25, 1e-9])
      for (const world of [undefined, null]) {
        expect(verdict(textOf(top, world)), `${top} and ${String(world)}`).toBe('damaged');
        expect(verdict(JSON.stringify({ ...oldestSave(), seed: top, world }))).toBe('damaged');
      }
    // an integer past 2^53 - 1 is a seed a player types as digits: the world of it is made as any
    for (const top of [0, -1, 777, 2 ** 53 - 1, 2 ** 53, 1e20, 1e21])
      for (const world of [undefined, null]) {
        expect(verdict(textOf(top, world)), `${top} and ${String(world)}`).toBe('save');
        expect(verdict(JSON.stringify({ ...oldestSave(), seed: top, world }))).toBe('save');
      }
  });

  it('refuses a world with no seed, and a seed that is not a number or text', () => {
    const noSeed = { kind: 'generated', params };
    expect(verdict(textOf(777, noSeed))).toBe('damaged');
    expect(verdict(textOf(777, { ...noSeed, seed: undefined }))).toBe('damaged');
    // Number() reads each of these as a seed (0, 1, 777) that the file never named
    for (const seed of [null, true, false, '', '  ', [], [777], {}])
      for (const top of [0, 1, 777])
        expect(verdict(textOf(top, generated(seed))), `${top} and ${JSON.stringify(seed)}`).toBe(
          'damaged',
        );
  });

  it('refuses a save whose two seeds disagree, whichever of them looks right', () => {
    // neither wins: the save cannot say which world it is
    for (const [top, world] of [
      [777, 778],
      [777, '778'],
      [778, 777],
      [778, '777'],
      [0, 777],
      [-777, 777],
      [777, -777],
    ])
      expect(verdict(textOf(top, generated(world))), `${top} and ${String(world)}`).toBe('damaged');
    // the top-level seed is not made to follow the world's, or the other way round
    expect(verdict(textOf(777, generated('777')))).toBe('save');
  });

  it('refuses a world that is no description, and loads a save with none', () => {
    for (const world of [5, 'world', true, [], [generated(777)]])
      expect(verdict(textOf(777, world)), JSON.stringify(world)).toBe('damaged');
    // no world: it is made from the seed (by the step from v2) or taken from it when the game
    // starts, and null is none
    expect(verdict(JSON.stringify(oldestSave()))).toBe('save');
    expect(verdict(textOf(777, null))).toBe('save');
    const bare = JSON.parse(textOf(777, null)) as Record<string, unknown>;
    delete bare.world;
    expect(verdict(JSON.stringify(bare))).toBe('save');
  });

  it('refuses the same text in every way a save is read, and keeps what is stored', () => {
    const store = new MemoryStorage();
    vi.stubGlobal('localStorage', store);
    try {
      const held = textOf(777, generated('777'));
      const refused = textOf(777, generated('778'));
      // an import of the text held as text stores the number
      const imported = importSave(held);
      expect(imported.ok).toBe(true);
      expect(JSON.parse(store.items.get(SAVE_KEY)!).world.seed).toBe(777);
      expect(readSave()?.world?.seed).toBe(777);
      // a refused one stores nothing, and the save stored before it stays
      const before = store.items.get(SAVE_KEY);
      const writes = store.writes;
      expect(importSave(refused)).toEqual({ ok: false, error: 'damaged' });
      expect(store.writes).toBe(writes);
      expect(store.items.get(SAVE_KEY)).toBe(before);
      // a stored text that is refused is not Continue's, and a named one is listed to delete
      store.items.set(SAVE_KEY, refused);
      expect(readSave()).toBeNull();
      expect(continueMeta()).toBeNull();
      store.items.set(SLOTS_KEY, JSON.stringify({ held, refused }));
      expect(readSlot('held')?.world?.seed).toBe(777);
      expect(readSlot('refused')).toBeNull();
      expect(
        listSlots()
          .map((m) => m.name)
          .sort(),
      ).toEqual(['held', 'refused']);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("holds for any file: a world that loads is of the save's seed, as a number", () => {
    // the property tests below make the same claim of every generated text; this one varies
    // only the world's seed over the kinds a file may hold it as
    forAll(
      (rng) => {
        const top = rng.int(-1e6, 1e6);
        const kinds: unknown[] = [
          top,
          String(top),
          ` ${top}`,
          top + 1,
          String(top + 1),
          top + 0.5,
          null,
          '',
          [top],
        ];
        return { top, seed: rng.pick(kinds) };
      },
      ({ top, seed }) => {
        const raw = textOf(top, generated(seed));
        const agrees = seed === top || seed === String(top) || seed === ` ${top}`;
        const read = readSaveText(raw);
        expect('save' in read, JSON.stringify(seed)).toBe(agrees);
        if ('save' in read) expect(read.save.world?.seed).toBe(top);
      },
    );
  });
});

// The same rule checked from the other side: each claim is the issue's (#470), stated over a
// domain small enough to walk whole, and the ground a loaded world builds is compared with the
// ground of the number it names, which is the harm the issue describes.
describe("a save's world seed, from the outside (#470)", () => {
  const small = { ...DEFAULT_MAP_PARAMS, w: 32, h: 32 };
  const gen = generatorOf('simple');
  /** The text of the full fixture whose own seed is `top` and whose generated world holds `held`. */
  const withSeeds = (top: number, held: unknown) =>
    JSON.stringify({
      ...buildSave(fullParts()),
      seed: top,
      world: { kind: 'generated', seed: held, params: small },
    });
  const verdictOfText = (raw: string) => {
    const read = readSaveText(raw);
    return 'save' in read ? 'save' : read.error;
  };
  const loadedSeed = (raw: string) => {
    const read = readSaveText(raw);
    return 'save' in read ? read.save.world?.seed : undefined;
  };

  it('loads a world seed that reads as the file seed and refuses every other, at 777', () => {
    // written by hand, not worked out: what names world 777, and what names another or none
    const names: unknown[] = [777, '777', ' 777', '777 ', '\t777\n', '0777', '+777', '777.0'];
    const others: unknown[] = [
      ...[776, 778, -777, 0, 7770, 77, 777.5, 776.5, 777.25, 777.0000001],
      ...['776', '778', '-777', '0', '7770', '77', '777.5', '777x', 'x777', '7 77', '77 7'],
      ...['777,0', '', ' ', '\n', 'NaN', 'Infinity', '-Infinity', 'null', 'true', '1e999'],
      ...[null, true, false, undefined, [], [777], ['777'], {}, { seed: 777 }],
    ];
    for (const held of names) {
      expect(verdictOfText(withSeeds(777, held)), JSON.stringify(held)).toBe('save');
      expect(loadedSeed(withSeeds(777, held)), JSON.stringify(held)).toBe(777);
    }
    for (const held of others)
      expect(verdictOfText(withSeeds(777, held)), String(JSON.stringify(held))).toBe('damaged');
  });

  it('does the same at the seeds a game reaches, zero and the ends of the safe integers', () => {
    const edge = 2 ** 53 - 1;
    for (const top of [0, 1, -1, 65536, 2 ** 31 - 1, 2 ** 32, 2 ** 40 + 1, edge, -edge]) {
      const cases: [unknown, boolean][] = [
        [top, true],
        [String(top), true],
        [` ${top}\n`, true],
        [top + 1, false],
        [top - 1, false],
        [String(top + 1), false],
        [String(top - 1), false],
        [top + 0.5, false],
        [String(top + 0.5), false],
        [null, false],
        ['', false],
        [[top], false],
        [{}, false],
        ...(top === 0
          ? []
          : ([
              [-top, false],
              [String(-top), false],
            ] as [unknown, boolean][])),
      ];
      for (const [held, names] of cases) {
        const raw = withSeeds(top, held);
        expect(verdictOfText(raw), `${top} and ${JSON.stringify(held)}`).toBe(
          names ? 'save' : 'damaged',
        );
        if (names) expect(loadedSeed(raw), `${top} and ${JSON.stringify(held)}`).toBe(top);
      }
    }
  });

  it('refuses a fraction as the world seed even where rounding it would give the file seed', () => {
    // a rule that rounded, or cut a fraction off, would take each of these for the file's seed
    for (const top of [-3, 0, 1, 777, 2 ** 31, 2 ** 40])
      for (const d of [-0.75, -0.5, -0.25, -0.01, -1e-9, 1e-9, 0.01, 0.25, 0.5, 0.75]) {
        const fraction = top + d;
        if (fraction === top) continue; // too small for a double at this size
        for (const held of [fraction, String(fraction)])
          expect(verdictOfText(withSeeds(top, held)), `${top} and ${JSON.stringify(held)}`).toBe(
            'damaged',
          );
      }
  });

  it('refuses a file seed that is not an integer, with a world or without one', () => {
    for (const top of [0.5, -0.5, 777.25, 1e-9, -(2 ** 40) - 0.5]) {
      const file = { ...buildSave(fullParts()), seed: top };
      const worlds: unknown[] = [undefined, null, { kind: 'generated', params: small }];
      for (const seed of [top, String(top)])
        worlds.push({ kind: 'generated', seed, params: small });
      for (const world of worlds)
        expect(
          verdictOfText(JSON.stringify({ ...file, world })),
          `${top} with ${JSON.stringify(world)}`,
        ).toBe('damaged');
    }
  });

  // The game plays any seed a player types as digits (parseSeed makes Number of them, with no
  // limit but Infinity, which the game does not store) and writes the save: past 2^53 - 1 that is
  // an integer no more than the double it is, and the save must load again (found by the first
  // version of this rule, which kept only the safe integers).
  const typed = (digits: string) => Number(digits);
  const past = [
    typed('9007199254740991'), // the largest safe integer
    typed('9007199254740992'), // 16 digits: the smallest past it
    typed('9007199254740993'), // no double of its own; it is 2^53
    typed('9007199254740994'),
    typed('12345678901234567890'),
    typed('100000000000000000000'),
    typed('1'.padEnd(22, '0')),
    typed('9'.repeat(30)),
    typed('1'.padEnd(301, '0')),
    typed('1'.padEnd(309, '0')), // 1e308, the last power of ten a double holds
    2 ** 53 + 2,
    2 ** 60,
    Number.MAX_VALUE,
  ];

  it('loads the save of a seed typed as digits past 2^53 - 1, whatever world it holds', () => {
    for (const seed of [...past, ...past.map((n) => -n)]) {
      const level = levelWorldOf(32, 32, seed);
      const worlds: unknown[] = [
        undefined,
        null,
        { kind: 'generated', seed, params: small },
        { kind: 'generated', seed: String(seed), params: small },
        { kind: 'generated', seed: ` ${seed}\n`, params: small },
        level,
        { ...level, seed: String(seed) },
      ];
      for (const world of worlds) {
        const raw = JSON.stringify({ ...buildSave(fullParts()), seed, world });
        const read = readSaveText(raw);
        const at = `${seed} with ${JSON.stringify(world)?.slice(0, 60)}`;
        if (!('save' in read)) throw new Error(`${at}: refused as ${read.error}`);
        expect(read.save.seed, at).toBe(seed);
        // a world that was there is of the seed as a number; none given stays none
        if (world) expect(read.save.world?.seed, at).toBe(seed);
      }
    }
  });

  it('reads the save the game wrote for such a seed back as the game wrote it', () => {
    for (const seed of past) {
      for (const world of [generatedWorldOf(32, 32, seed), levelWorldOf(32, 32, seed)]) {
        const save = buildSave({ ...fullParts(), seed, world });
        expect(readSaveText(JSON.stringify(save)), `${seed} in a ${world.kind}`).toEqual({ save });
      }
    }
  });

  it('still refuses a seed past 2^53 - 1 that is no integer or is not the seed of its world', () => {
    for (const seed of past) {
      // a double further up is another seed (the one after MAX_VALUE is Infinity, no seed), and so
      // are zero and the seed's sign, as text as well as a number
      const up = seed * (1 + Number.EPSILON);
      expect(up).not.toBe(seed);
      const numbers = [up, 0, -seed];
      for (const held of [...numbers, ...numbers.map(String), null, 'x', '', [seed]]) {
        expect(verdictOfText(withSeeds(seed, held)), `${seed} and ${JSON.stringify(held)}`).toBe(
          'damaged',
        );
      }
    }
    // a number no save can store, or text of one that overflows, is no seed at all
    for (const held of [Infinity, -Infinity, 'Infinity', '1e309', '-1e309', '1'.padEnd(310, '0')])
      expect(verdictOfText(withSeeds(Number.MAX_VALUE, held)), String(held)).toBe('damaged');
  });

  it('holds a level to the same rule, and a file with no world to the file seed alone', () => {
    const level = (top: number, held: unknown) =>
      JSON.stringify({
        ...buildSave(fullParts()),
        seed: top,
        world: { ...levelWorldOf(32, 32, top), seed: held },
      });
    for (const top of [0, 777, -42, 2 ** 40 + 1, 2 ** 53 - 1]) {
      for (const held of [top, String(top), ` ${top} `]) {
        expect(loadedSeed(level(top, held)), `level ${top} and ${JSON.stringify(held)}`).toBe(top);
      }
      for (const held of [top + 1, String(top - 1), top + 0.5, 'x', '', null, [top], undefined])
        expect(verdictOfText(level(top, held)), `level ${top} and ${JSON.stringify(held)}`).toBe(
          'damaged',
        );
      // no world, or none given: whole as long as the file's seed names a world, and the step
      // from v2 then makes the world of that seed
      const file = (world: unknown) => JSON.stringify({ ...oldestSave(), seed: top, world });
      for (const world of [undefined, null])
        expect(verdictOfText(file(world)), `${top} and ${String(world)}`).toBe('save');
      expect(loadedSeed(file(undefined)), String(top)).toBe(top);
      const current = { ...buildSave(fullParts()), seed: top, world: undefined };
      expect(verdictOfText(JSON.stringify(current)), String(top)).toBe('save');
      expect(verdictOfText(JSON.stringify({ ...current, world: null })), String(top)).toBe('save');
    }
  });

  // 11 seeds, a map generated for each of 3 forms of it: 2 s alone
  it('builds the ground of the number a text seed names, for seeds a game reaches', () => {
    // the map generator adds to the seed ('777' + 5 is '7775'): ground made for the text is
    // another world's, so the loaded world must give the very chunks the number gives; the last
    // two are seeds a player types as digits, past 2^53 - 1
    const seeds = [-5, 0, 1, 777, 123456, 2 ** 31 - 1, 2 ** 32 - 1, 2 ** 40 + 3, 2 ** 53 - 1];
    seeds.push(2 ** 53 + 2, 1e20);
    for (const seed of seeds) {
      const world = (raw: string) => {
        const read = readSaveText(raw);
        if (!('save' in read)) throw new Error(`seed ${seed}: refused as ${read.error}`);
        return read.save.world as GeneratedWorld;
      };
      const want = groundOf(world(withSeeds(seed, seed)), gen);
      for (const held of [String(seed), ` ${seed} `]) {
        const built = groundOf(world(withSeeds(seed, held)), gen);
        expect(built.chunks, `seed ${seed} held as ${JSON.stringify(held)}`).toEqual(want.chunks);
        expect(built.map.seed, `seed ${seed}`).toBe(seed);
        expect(Buffer.from(built.map.terrain).equals(Buffer.from(want.map.terrain))).toBe(true);
        expect(Buffer.from(built.map.variant).equals(Buffer.from(want.map.variant))).toBe(true);
      }
    }
    // zero written as minus zero is zero's world, though not the same double
    const zero = groundOf(
      (readSaveText(withSeeds(0, '-0')) as { save: SaveGame }).save.world as GeneratedWorld,
      gen,
    );
    expect(zero.chunks).toEqual(
      groundOf(generatedWorldOf(32, 32, 0) as GeneratedWorld, gen).chunks,
    );
  }, 30_000);

  // three seeds, each stored and grown by a ring twice: about 0.4 s alone, so a limit of 30 s
  it('grows a world of a text seed with the very ring a number gives, from stored ground', () => {
    // the issue's own case: ground stored for the seed is read back, and the chunks generated
    // when the map grows are made from the seed as the loaded world holds it
    for (const seed of [0, 777, 2 ** 32 - 1]) {
      const stored = (held: unknown) => {
        const world: GeneratedWorld = { kind: 'generated', seed, params: { ...small } };
        groundOf(world, gen);
        const raw = JSON.stringify({
          ...buildSave(fullParts()),
          seed,
          world: { ...world, seed: held },
        });
        const read = readSaveText(raw);
        if (!('save' in read)) throw new Error(`seed ${seed}: refused as ${read.error}`);
        return read.save;
      };
      const grow = (save: SaveGame) => {
        const world = save.world as GeneratedWorld;
        const before = groundOf(world, gen);
        expect(before.added, `seed ${seed}: a load of stored ground`).toEqual([]);
        expect(before.unreadable).toEqual([]);
        expandSave(save);
        return groundOf(save.world as GeneratedWorld, gen);
      };
      const want = grow(stored(seed));
      expect(want.added, `seed ${seed}`).toHaveLength(8);
      const got = grow(stored(String(seed)));
      expect(got.added, `seed ${seed}`).toEqual(want.added);
      expect(got.chunks, `seed ${seed}`).toEqual(want.chunks);
      expect(got.map.seed).toBe(seed);
    }
  }, 30_000);

  it('reads the world seed of a file of every version the same way', () => {
    // the oldest shape the chain takes up to versions this build does not know yet
    for (let version = SAVE_MIN_VERSION; version <= SAVE_VERSION + 3; version++) {
      const file = (held: unknown) =>
        JSON.stringify({
          ...oldestSave(),
          version,
          seed: 12345,
          world: { kind: 'generated', seed: held, params: small },
        });
      expect(loadedSeed(file('12345')), `v${version}`).toBe(12345);
      expect(loadedSeed(file(12345)), `v${version}`).toBe(12345);
      for (const held of ['12346', 12346, 12345.5, 'x', null])
        expect(verdictOfText(file(held)), `v${version} and ${JSON.stringify(held)}`).toBe(
          'damaged',
        );
    }
  });

  it('reads the seed of a save in a diagnostics bundle as it does in a plain one', () => {
    const save = (top: number, held: unknown) => ({
      ...buildSave(fullParts()),
      seed: top,
      world: { kind: 'generated', seed: held, params: small },
    });
    const bundle = (top: number, held: unknown) => JSON.stringify(bundled(save(top, held)));
    expect(loadedSeed(bundle(777, '777'))).toBe(777);
    for (const [top, held] of [
      [777, '778'],
      [777, 'x'],
      [777, 777.5],
      [777.5, 777.5],
      [777, null],
    ] as [number, unknown][]) {
      expect(verdictOfText(bundle(top, held)), `${top} and ${JSON.stringify(held)}`).toBe(
        'damaged',
      );
      expect(verdictOfText(JSON.stringify(save(top, held)))).toBe('damaged');
    }
  });

  it('is read the same however often and in whatever order a text is read', () => {
    const texts = [
      withSeeds(777, '777'),
      withSeeds(777, '778'),
      withSeeds(777, 777),
      withSeeds(-1, ' -1'),
      withSeeds(777, 777.5),
    ];
    const first = texts.map((t) => readSaveText(t));
    for (const t of [...texts].reverse()) readSaveText(t);
    expect(texts.map((t) => readSaveText(t))).toEqual(first);
    // and what loads is stable: written and read again it is the same save
    for (const read of first)
      if ('save' in read) expect(readSaveText(JSON.stringify(read.save))).toEqual(read);
  });

  it('reads back every save the game writes, for any seed it draws or a player types', () => {
    // the seeds of a new game: a draw below 2^31 (Math.random), a hash below 2^32 (hashSeed), or
    // the digits a player types (parseSeed makes Number of them), of any length up to the 308
    // digits a double holds, so past the largest safe integer as well; a generated world or a
    // level, as game.ts takes spec.seed for the game's seed
    type Case = { seed: number; level: boolean };
    forAll<Case>(
      (rng) => {
        const kind = rng.int(0, 4);
        const typedDigits = (length: number) =>
          Number(`${rng.int(1, 9)}${Array.from({ length }, () => rng.int(0, 9)).join('')}`);
        const seed =
          kind === 0
            ? rng.int(0, 2 ** 31 - 1)
            : kind === 1
              ? rng.int(0, 2 ** 32 - 1)
              : kind === 2
                ? typedDigits(rng.int(0, 14))
                : kind === 3
                  ? typedDigits(rng.int(15, 307))
                  : 2 ** 53 - 1;
        return { seed, level: rng.chance(0.3) };
      },
      ({ seed, level }) => {
        const world = level ? levelWorldOf(32, 32, seed) : generatedWorldOf(32, 32, seed);
        const save = buildSave({ ...fullParts(), seed, world });
        const read = readSaveText(JSON.stringify(save));
        expect(read).toEqual({ save });
      },
      { shrink: ({ seed, level }) => [...shrinkInt(seed)].map((s) => ({ seed: s, level })) },
    );
  });

  // Left for a decision (see the report): a level world carries the seed its map is built from a
  // second time, in `world.level.seed` (`mapFromLevel` reads that one, not `world.seed`), and the
  // rule does not look at it. A text, a number other than the world's, a fraction or none there
  // loads, and the level's props are then another world's.
  it.todo("holds a level's own seed (world.level.seed) to the seed of its world");
});

// The rule of #470 checked once more, for what the two blocks above leave open: the digits a
// player types held as text, the ground every path that builds a world gives a text seed, the
// refusal the screens name, text read as Number() reads it (the conversion the issue names), a
// file of any version read with a text seed as it is read with the number, and no new version.
describe("a save's world seed: typed digits, the ground made from it, the version (#470)", () => {
  beforeEach(() => {
    Object.assign(rules, DEFAULT_RULES);
  });
  const small = { ...DEFAULT_MAP_PARAMS, w: 32, h: 32 };
  const gen = generatorOf('simple');
  const generated = (seed: unknown) => ({ kind: 'generated', seed, params: small });
  /** The text of the full fixture whose own seed is `top` and whose world is `world`. */
  const textOf = (top: unknown, world: unknown) =>
    JSON.stringify({ ...buildSave(fullParts()), seed: top, world });
  const verdict = (raw: string) => {
    const read = readSaveText(raw);
    return 'save' in read ? 'save' : read.error;
  };
  const loaded = (raw: string): SaveGame => {
    const read = readSaveText(raw);
    if (!('save' in read)) throw new Error(`refused as ${read.error}`);
    return read.save;
  };

  /** Prefixes of a digit text, the shortest first, then the text without its last digit. */
  function* shorterDigits(digits: string): Iterable<string> {
    for (let n = 1; n < digits.length; n *= 2) yield digits.slice(0, n);
    if (digits.length > 1) yield digits.slice(0, -1);
  }

  it('reads the digits a player typed, held as text, as the number the game made of them', () => {
    // parseSeed makes Number of digits, however many, and the game saves that number; 1 to 308
    // digits are always a finite one
    forAll<string>(
      (rng) => {
        const count = rng.chance(0.4) ? rng.int(1, 15) : rng.int(16, 308);
        const rest = Array.from({ length: count - 1 }, () => rng.int(0, 9)).join('');
        return `${rng.int(1, 9)}${rest}`;
      },
      (digits) => {
        const seed = Number(digits);
        const save = loaded(textOf(seed, generated(digits)));
        expect(save.seed).toBe(seed);
        expect(save.world?.seed).toBe(seed);
        // it is the number the game writes: read again, it is the same save
        expect(readSaveText(JSON.stringify(save))).toEqual({ save });
      },
      { shrink: shorterDigits },
    );
  });

  it('takes two digit texts that make one number for one world, and too many digits for none', () => {
    // 2^53 + 1 has no double of its own: typed as digits it is played, and saved, as 2^53
    const texts = ['9007199254740992', '9007199254740993'];
    const seed = Number(texts[0]);
    expect(texts.map(Number), 'the two texts make one number').toEqual([seed, seed]);
    for (const digits of texts)
      expect(loaded(textOf(seed, generated(digits))).world?.seed, digits).toBe(seed);
    expect(verdict(textOf(seed, generated('9007199254740994')))).toBe('damaged');
    // 1e308 has 309 digits and is a number; nine 309 times over is more than a double holds, and
    // Infinity is no seed whatever the file's seed is
    expect(loaded(textOf(1e308, generated(`1${'0'.repeat(308)}`))).world?.seed).toBe(1e308);
    for (const count of [309, 310, 400])
      for (const top of [Number.MAX_VALUE, 1e308, 0])
        expect(verdict(textOf(top, generated('9'.repeat(count)))), `${count} nines, ${top}`).toBe(
          'damaged',
        );
  });

  it('reads text as Number() reads it, the conversion the issue names, and no more leniently', () => {
    for (const v of [0, 7, 255, 777, 65536, 2 ** 31]) {
      const forms = [
        `${v}`,
        `+${v}`,
        `${v}.0`,
        `${v}.`,
        `${v}e0`,
        `${v}E+0`,
        `${v}000e-3`,
        `00${v}`,
        ` \t${v}\n`,
        `0x${v.toString(16)}`,
        `0b${v.toString(2)}`,
        `0o${v.toString(8)}`,
      ];
      for (const held of forms)
        expect(loaded(textOf(v, generated(held))).world?.seed, `${v} as ${held}`).toBe(v);
      // the sign is part of the number
      if (v !== 0) {
        expect(verdict(textOf(v, generated(`-${v}`))), `-${v} for ${v}`).toBe('damaged');
        expect(verdict(textOf(-v, generated(`${v}`))), `${v} for -${v}`).toBe('damaged');
        expect(loaded(textOf(-v, generated(`-${v}`))).world?.seed, `-${v}`).toBe(-v);
      }
    }
    // each is no number to Number(), though a parse that cuts the text short reads the seed at the
    // top out of it
    const notNumbers: [number, string][] = [
      [1, '1_000'],
      [1, '1,000'],
      [1, '1 000'],
      [12, '12px'],
      [1, '1e'],
      [0, '0x'],
      [0, '0b2'],
      [0, '0o8'],
      [0, '.'],
      [0, '+'],
      [0, '-'],
      [0, '-0x10'],
      [1, '１'],
      [1, '١'],
    ];
    for (const [top, held] of notNumbers)
      expect(verdict(textOf(top, generated(held))), `${top} and ${JSON.stringify(held)}`).toBe(
        'damaged',
      );
  });

  it('refuses any value in place of a world that is no description, falsy or not', () => {
    for (const world of [0, 1, -1, '', ' ', 'world', false, true, [], [0], [generated(777)]])
      expect(verdict(textOf(777, world)), JSON.stringify(world)).toBe('damaged');
    // a description with no seed to name a world, whatever else it holds
    for (const world of [{}, { kind: 'generated' }, { params: small }])
      expect(verdict(textOf(777, world)), JSON.stringify(world)).toBe('damaged');
    // nothing and null are no world: the game makes it from the seed
    for (const world of [null, undefined]) expect(verdict(textOf(777, world))).toBe('save');
  });

  it('does not read the seed of the file itself as text: that is no save at all', () => {
    // the world cannot be asked which seed wins when the file's own is no number
    for (const top of ['777', ' 777 ', '0', '', null, true, [], [777], {}])
      for (const world of [generated(777), generated('777'), generated(top), null, undefined]) {
        const at = `${JSON.stringify(top)} and ${JSON.stringify(world)}`;
        expect(verdict(textOf(top, world)), at).toBe('notSave');
        expect(verdict(JSON.stringify(bundled(JSON.parse(textOf(top, world))))), at).toBe(
          'notSave',
        );
      }
  });

  it('adds no format version and no load note: a text seed reads as the file it is', () => {
    const raw = textOf(777, generated('777'));
    const save = loaded(raw);
    expect(save.version).toBe(SAVE_VERSION);
    expect(save.loadedFrom).toBeUndefined();
    expect(save.migrationNotes).toBeUndefined();
    // and no key the file did not have
    expect(Object.keys(save).sort()).toEqual(Object.keys(JSON.parse(raw)).sort());
    expect(KNOWN_SAVE_KEYS.has('seed')).toBe(true);
    for (const key of Object.keys(save)) expect(KNOWN_SAVE_KEYS.has(key), key).toBe(true);
  });

  // 100 files of every version: about 0.2 s alone
  it('loads a file of any version with its world seed as text as it loads with the number', () => {
    let varied = 0;
    forAll<Record<string, unknown>>(
      genOldFile,
      (file) => {
        if (!isObject(file.world)) return;
        varied++;
        const seed = file.world.seed as number;
        const want = readSaveText(JSON.stringify(file));
        // the files are generated whole, so the comparison is of two saves and not of two refusals
        if (file.seed === seed) expect('save' in want, 'the file loads').toBe(true);
        for (const held of [String(seed), ` ${seed}\n`, `${seed}.0`, `${seed}e0`]) {
          const got = readSaveText(
            JSON.stringify({ ...file, world: { ...file.world, seed: held } }),
          );
          expect(got, `world seed ${JSON.stringify(held)}`).toEqual(want);
        }
      },
      { shrink: shrinkOldFile, shrinkBudget: 300 },
    );
    expect(varied).toBeGreaterThan(0);
  });

  // 6 seeds, a map of 32 x 32 generated once each and read back from 3 texts: about 1 s alone
  it('reads the ground stored for a seed past 2^53 - 1 back as stored, from any text of it', () => {
    // the chunk heads hold such a seed as its float64 (chunks.ts); the world loaded from a text of
    // it must be of that very number, or its stored ground is read under another seed
    const seeds = [2 ** 53, 2 ** 53 + 2, Number('12345678901234567890'), 1e20, 2 ** 60, 1e100];
    for (const seed of seeds) {
      const world: GeneratedWorld = { kind: 'generated', seed, params: { ...small } };
      const made = groundOf(world, gen);
      expect(made.added.length, `seed ${seed}: ground made`).toBeGreaterThan(0);
      for (const held of [seed, String(seed), ` ${seed}\n`]) {
        const save = loaded(textOf(seed, { ...world, seed: held }));
        const built = groundOf(save.world as GeneratedWorld, noGround);
        const at = `seed ${seed} held as ${JSON.stringify(held)}`;
        expect(built.added, at).toEqual([]);
        expect(built.unreadable, at).toEqual([]);
        expect(built.chunks, at).toEqual(made.chunks);
        const where = firstPlaneDifference(built.map, made.map);
        if (where) throw new Error(`${at}: ${where}`);
      }
    }
  }, 30_000);

  // 4 seeds, the ground of each made for the number and for the text, twice over: about 0.5 s alone
  it('gives a stored save with a text seed the ground of the number, in the start-up pass', () => {
    const store = new MemoryStorage();
    vi.stubGlobal('localStorage', store);
    try {
      for (const seed of [0, 777, 2 ** 32 - 1, 2 ** 53 + 2]) {
        const want = groundOf({ kind: 'generated', seed, params: { ...small } }, gen);
        const raw = textOf(seed, generated(String(seed)));
        const readsAsNumber = (world: unknown, at: string) => {
          const built = groundOf(world as GeneratedWorld, noGround);
          expect(built.added, at).toEqual([]);
          expect(built.chunks, at).toEqual(want.chunks);
          expect(built.map.seed, at).toBe(seed);
        };
        const out = withGround(raw, () => gen);
        expect(out, `seed ${seed}: ground to add`).not.toBeNull();
        readsAsNumber(loaded(out!).world, `seed ${seed}, withGround`);
        store.items.clear();
        store.items.set(SAVE_KEY, raw);
        store.items.set(SLOTS_KEY, JSON.stringify({ a: raw }));
        expect(
          freezeStoredSaves(() => gen),
          `seed ${seed}`,
        ).toEqual({
          ran: true,
          frozen: 2,
          refused: 0,
          tooLarge: 0,
        });
        readsAsNumber(readSave()?.world, `seed ${seed}, Continue`);
        readsAsNumber(readSlot('a')?.world, `seed ${seed}, a named save`);
      }
    } finally {
      vi.unstubAllGlobals();
    }
  }, 30_000);

  it('is refused as damaged where the screens ask why, and kept stored to be deleted', () => {
    const store = new MemoryStorage();
    vi.stubGlobal('localStorage', store);
    try {
      const good = textOf(777, generated('777'));
      const refused = {
        disagreeing: textOf(777, generated('778')),
        fraction: textOf(777.5, generated(777.5)),
        notNumber: textOf(777, generated('x')),
        missing: textOf(777, { kind: 'generated', params: small }),
      };
      store.items.set(SAVE_KEY, good);
      expect(storedRefusal()).toBeNull();
      expect(readSave()?.world?.seed).toBe(777);
      for (const [name, bad] of Object.entries(refused)) {
        store.items.set(SAVE_KEY, bad);
        expect(storedRefusal(), name).toBe('damaged');
        expect(readSave(), name).toBeNull();
        expect(continueMeta(), name).toBeNull();
        expect(store.items.get(SAVE_KEY), `${name} stays stored`).toBe(bad);
      }
      const slots = { good, ...refused };
      store.items.set(SLOTS_KEY, JSON.stringify(slots));
      expect(slotRefusal('good')).toBeNull();
      for (const name of Object.keys(refused)) expect(slotRefusal(name), name).toBe('damaged');
      expect(JSON.parse(store.items.get(SLOTS_KEY)!)).toEqual(slots);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('storage', () => {
  let store: MemoryStorage;
  beforeEach(() => {
    store = new MemoryStorage();
    vi.stubGlobal('localStorage', store);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const playerSettings = JSON.stringify({ ...DEFAULT_SETTINGS, music: 0.7 });
  const refused = ['{oops', 'null', '{}', '{"seed":1,"version":13}', '{"seed":1,"version":99}'];

  it('imports nothing from a refused text', () => {
    store.items.set(SAVE_KEY, JSON.stringify(buildSave(fullParts())));
    store.items.set(SETTINGS_KEY, playerSettings);
    const before = new Map(store.items);
    for (const raw of refused) {
      const r = importSave(raw);
      expect(r.ok, raw).toBe(false);
    }
    expect(importSave('{oops')).toEqual({ ok: false, error: 'json' });
    expect(importSave('[]')).toEqual({ ok: false, error: 'notSave' });
    expect(importSave('{"seed":1,"version":13}')).toEqual({ ok: false, error: 'damaged' });
    expect(store.writes).toBe(0);
    expect(store.items).toEqual(before);
  });

  it("stores an imported save and leaves the player's settings alone", () => {
    store.items.set(SETTINGS_KEY, playerSettings);
    const save = { ...buildSave(fullParts()), settings: { ...DEFAULT_SETTINGS, music: 0 } };
    const r = importSave(JSON.stringify(save));
    expect(r.ok).toBe(true);
    expect(JSON.parse(store.items.get(SAVE_KEY)!)).toEqual(save);
    expect(store.items.get(SETTINGS_KEY)).toBe(playerSettings);
    // with no settings stored, the import does not store any either
    store.items.delete(SETTINGS_KEY);
    expect(importSave(JSON.stringify(save)).ok).toBe(true);
    expect(store.items.has(SETTINGS_KEY)).toBe(false);
  });

  it('stores the save inside an imported diagnostics bundle', () => {
    const save = buildSave(fullParts());
    const r = importSave(JSON.stringify({ diagnostics: 1, saveVersion: SAVE_VERSION, save }));
    expect(r).toEqual({ ok: true, save });
    expect(JSON.parse(store.items.get(SAVE_KEY)!)).toEqual(save);
  });

  it('refuses an import storage will not keep, and Continue still loads the game it held', () => {
    // storage that is full or blocked throws on every write and keeps what it held
    store.setItem = () => {
      store.writes++;
      throw new Error('QuotaExceededError');
    };
    const held = JSON.stringify(buildSave({ ...fullParts(), lastDay: 3 }, {}, 1000));
    store.items.set(SAVE_KEY, held);
    store.items.set(SETTINGS_KEY, playerSettings);
    const before = new Map(store.items);
    const save = buildSave(fullParts(), {}, 2000);
    const taken = [
      JSON.stringify(save),
      JSON.stringify({ diagnostics: 1, saveVersion: SAVE_VERSION, save }),
    ];
    for (const raw of taken) {
      expect(importSave(raw), raw).toEqual({ ok: false, error: 'storage' });
    }
    const asked = store.writes;
    expect(asked).toBeGreaterThanOrEqual(taken.length);
    // a refused text is refused for what it is; storage is not asked
    for (const raw of refused) {
      const read = readSaveText(raw);
      expect(importSave(raw), raw).toEqual({ ok: false, error: 'error' in read ? read.error : '' });
    }
    expect(store.writes).toBe(asked);
    expect(store.items).toEqual(before);
    expect(readSave()?.lastDay).toBe(3);
  });

  it('reads no game from a refused stored save, and leaves it stored', () => {
    for (const raw of refused) {
      store.items.set(SAVE_KEY, raw);
      expect(readSave(), raw).toBeNull();
      expect(continueMeta(), raw).toBeNull();
      expect(store.items.get(SAVE_KEY)).toBe(raw);
    }
    expect(store.writes).toBe(0);
  });

  it('describes the save Continue loads by day, age and money', () => {
    expect(continueMeta()).toBeNull();
    writeSave(buildSave(fullParts(), {}, 5000));
    expect(continueMeta()).toEqual({
      name: '',
      savedAt: 5000,
      version: SAVE_VERSION,
      seed: 777,
      day: 42,
      age: 2,
      money: 12345,
    });
  });

  it('lists named saves by day, age and money, newest first', () => {
    writeSlot('first', buildSave({ ...fullParts(), lastDay: 3 }, {}, 1000));
    writeSlot('second', buildSave(fullParts(), {}, 2000));
    expect(listSlots()).toEqual([
      {
        name: 'second',
        savedAt: 2000,
        version: SAVE_VERSION,
        seed: 777,
        day: 42,
        age: 2,
        money: 12345,
      },
      {
        name: 'first',
        savedAt: 1000,
        version: SAVE_VERSION,
        seed: 777,
        day: 3,
        age: 2,
        money: 12345,
      },
    ]);
  });

  it('reads an old file the way it loads: the tier it had is the age it became', () => {
    const v8 = {
      ...oldestSave(),
      version: 8,
      economy: { money: 50, tier: 7 },
    };
    store.items.set(SLOTS_KEY, JSON.stringify({ old: JSON.stringify(v8) }));
    expect(listSlots()[0]).toMatchObject({ name: 'old', version: 8, age: 2, money: 50 });
    expect(readSlot('old')?.economy.tier).toBe(2);
  });

  it('lists a damaged named save so it can be deleted, with 0 for what it lacks', () => {
    store.items.set(
      SLOTS_KEY,
      JSON.stringify({ broken: '{"seed":5,"economy":{"money":7}}', junk: '{oops', none: '[]' }),
    );
    expect(listSlots()).toEqual([
      { name: 'broken', savedAt: 0, version: 0, seed: 5, day: 0, age: 0, money: 7 },
    ]);
    expect(readSlot('broken')).toBeNull();
    expect(readSlot('junk')).toBeNull();
  });

  it('copes with a slot store that is not a table of saves', () => {
    for (const raw of ['null', '[]', '5', '{oops']) {
      store.items.set(SLOTS_KEY, raw);
      expect(listSlots(), raw).toEqual([]);
      expect(hasSlot('x'), raw).toBe(false);
      expect(readSlot('x'), raw).toBeNull();
    }
  });

  it('tells whether a named save would be replaced', () => {
    expect(hasSlot('My game')).toBe(false);
    writeSlot('  My game  ', buildSave(fullParts()));
    expect(hasSlot('My game')).toBe(true);
    expect(hasSlot(' My game ')).toBe(true);
    expect(hasSlot('Other')).toBe(false);
    expect(hasSlot('toString')).toBe(false);
    const long = 'x'.repeat(31) + ' tail';
    writeSlot(long, buildSave(fullParts()));
    expect(hasSlot(long)).toBe(true);
    for (const { name } of listSlots()) expect(hasSlot(name), name).toBe(true);
  });
});

describe('the volumes of a settings file', () => {
  /** What a settings file made a sound play at before the groups: its own arithmetic. */
  const was = (s: { master: number; sfx: number; music: number; ambient: number }) => ({
    event: s.master * s.sfx,
    ambience: s.master * s.ambient,
    music: s.master * s.music,
  });
  /** What the same file plays at now. */
  const now = (s: Partial<Settings>) => {
    const heard = heardVolumes(s as Settings);
    return {
      event: groupGain(heard, 'trains'),
      ambience: groupGain(heard, 'weather'),
      music: musicGain(heard),
    };
  };
  const old = (over: Record<string, number> = {}) => ({
    master: 0.8,
    sfx: 0.8,
    music: 0.5,
    ambient: 0.35,
    ...over,
  });
  const moved = (over: Record<string, number> = {}) =>
    migrateSettings<Partial<Settings>>(old(over));

  it.each([
    ['the defaults', {}],
    ['a quiet Effects under the ambience', { sfx: 0.2 }],
    ['no Effects, the ambience on', { sfx: 0 }],
    ['no ambience', { ambient: 0 }],
    ['a loud ambience', { sfx: 0.5, ambient: 1 }],
    ['everything down', { master: 0.1, sfx: 0.1, music: 0.1, ambient: 0.1 }],
    ['master off', { master: 0 }],
  ])('keeps the loudness of every sound: %s', (_, over) => {
    const file = old(over);
    const heard = now(migrateSettings({ soundOff: {}, ...file }));
    const before = was(file);
    expect(heard.event).toBeCloseTo(before.event, 12);
    expect(heard.ambience).toBeCloseTo(before.ambience, 12);
    expect(heard.music).toBeCloseTo(before.music, 12);
  });

  it('makes sfx Effects and sets Weather and Environment from ambient', () => {
    const m = moved({ sfx: 0.6, ambient: 0.3 });
    expect(m.sfx).toBe(0.6);
    expect(m.soundGroups).toEqual({
      weather: 0.5,
      environment: 0.5,
      ui: 1,
      building: 1,
      trains: 1,
      money: 1,
      events: 1,
    });
    expect(m.ambient).toBeUndefined();
  });

  it('keeps every level one a slider can show, whatever the file held', () => {
    for (const sfx of [0, 0.1, 0.35, 0.8, 1])
      for (const ambient of [0, 0.1, 0.35, 0.8, 1]) {
        const m = moved({ sfx, ambient });
        const label = JSON.stringify({ sfx, ambient });
        for (const level of [m.sfx!, ...Object.values(m.soundGroups!)]) {
          expect(level, label).toBeGreaterThanOrEqual(0);
          expect(level, label).toBeLessThanOrEqual(1);
        }
      }
  });

  it('leaves the groups at their defaults when both old volumes were 0, for Effects to raise', () => {
    const m = moved({ sfx: 0, ambient: 0 });
    expect(m.sfx).toBe(0);
    expect(m.soundGroups).toEqual(DEFAULT_SETTINGS.soundGroups);
  });

  it('runs once: a file with groups keeps what the player set', () => {
    const once = moved();
    const set = { ...once, soundGroups: { ...once.soundGroups!, weather: 0.9 }, sfx: 0.2 };
    const twice = migrateSettings(JSON.parse(JSON.stringify(set)) as Partial<Settings>);
    expect(twice.soundGroups).toEqual(set.soundGroups);
    expect(twice.sfx).toBe(0.2);
  });

  it('reads an old settings file through the store, and writes it back without ambient', () => {
    const items = new Map([[SETTINGS_KEY, JSON.stringify(old({ sfx: 0.5, ambient: 0.25 }))]]);
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => items.get(k) ?? null,
      setItem: (k: string, v: string) => void items.set(k, v),
    });
    const read = readSettings();
    expect(read.sfx).toBe(0.5);
    expect(read.soundGroups.weather).toBe(0.5);
    expect(read.soundOff).toEqual({});
    writeSettings(read);
    expect(JSON.parse(items.get(SETTINGS_KEY)!)).not.toHaveProperty('ambient');
    vi.unstubAllGlobals();
  });

  it('fills in a group a stored file does not have, and shares nothing with the defaults', () => {
    const stored = { ...DEFAULT_SETTINGS, soundGroups: { ui: 0.5 }, soundOff: { ui: true } };
    const items = new Map([[SETTINGS_KEY, JSON.stringify(stored)]]);
    vi.stubGlobal('localStorage', { getItem: (k: string) => items.get(k) ?? null });
    const read = readSettings();
    expect(read.soundGroups).toEqual({ ...DEFAULT_SETTINGS.soundGroups, ui: 0.5 });
    expect(read.soundOff).toEqual({ ui: true });
    read.soundGroups.trains = 0;
    read.soundOff.trains = true;
    expect(DEFAULT_SETTINGS.soundGroups.trains).toBe(1);
    expect(DEFAULT_SETTINGS.soundOff).toEqual({});
    vi.unstubAllGlobals();
  });
});

describe('settings', () => {
  const prompt = uniformContractPolicy('prompt');
  const accept = uniformContractPolicy('accept');

  it('ships defaults that leave every offer waiting for the player', () => {
    for (const r of CONTRACT_RARITIES)
      expect(contractPolicyFor(DEFAULT_SETTINGS, r)).toBe('prompt');
    // and fresh defaults, once stored, are not moved again
    const fresh = JSON.parse(JSON.stringify(DEFAULT_SETTINGS)) as Partial<Settings>;
    expect(migrateSettings(fresh)).toEqual(DEFAULT_SETTINGS);
  });

  it('moves settings stored under the old default to the new one', () => {
    const old: Partial<Settings>[] = [
      { music: 0.3 },
      { autoContracts: true },
      { contractPolicy: accept },
      // a missing entry read as accept under the old default
      { contractPolicy: { common: 'accept' } as Settings['contractPolicy'] },
      { contractPolicy: null as unknown as Settings['contractPolicy'] },
    ];
    for (const s of old) {
      const label = JSON.stringify(s);
      const m = migrateSettings(s);
      expect(m.contractPolicy, label).toEqual(prompt);
      expect(m.contractPolicyVersion, label).toBe(CONTRACT_POLICY_VERSION);
      expect(m.autoContracts, label).toBeUndefined();
    }
    expect(migrateSettings({ music: 0.3 }).music).toBe(0.3);
  });

  it('keeps a policy chosen under the old default, filling what it left out with accept', () => {
    const off: Partial<Settings> = { autoContracts: false };
    expect(migrateSettings(off).contractPolicy).toEqual(prompt);
    expect(
      migrateSettings({ autoContracts: true, contractPolicy: uniformContractPolicy('deny') }),
    ).toEqual({
      contractPolicy: uniformContractPolicy('deny'),
      contractPolicyVersion: CONTRACT_POLICY_VERSION,
    });
    const mixed = { ...accept, legendary: 'prompt' as const };
    expect(migrateSettings({ contractPolicy: { ...mixed } }).contractPolicy).toEqual(mixed);
    const partial = { epic: 'deny' } as Settings['contractPolicy'];
    expect(migrateSettings({ contractPolicy: partial }).contractPolicy).toEqual({
      ...accept,
      epic: 'deny',
    });
  });

  it('moves the old default once: accept chosen afterwards stays', () => {
    const moved = migrateSettings({ contractPolicy: uniformContractPolicy('accept') });
    expect(moved.contractPolicy).toEqual(prompt);
    const chosen = JSON.parse(JSON.stringify({ ...moved, contractPolicy: accept })) as Settings;
    for (let n = 0; n < 3; n++) expect(migrateSettings(chosen).contractPolicy).toEqual(accept);
    // so does a version a later build wrote
    const later = { contractPolicy: accept, contractPolicyVersion: CONTRACT_POLICY_VERSION + 1 };
    expect(migrateSettings(later).contractPolicy).toEqual(accept);
  });

  it('reads a rarity the policy leaves out as the default, whatever the retired switch says', () => {
    const old = { ...DEFAULT_SETTINGS, contractPolicy: undefined } as Settings;
    for (const r of CONTRACT_RARITIES) {
      expect(contractPolicyFor(old, r)).toBe('prompt');
      expect(contractPolicyFor({ ...old, autoContracts: true }, r)).toBe('prompt');
      expect(contractPolicyFor({ ...old, autoContracts: false }, r)).toBe('prompt');
    }
  });

  it('reads the stored policy where there is one', () => {
    const s: Settings = { ...DEFAULT_SETTINGS, contractPolicy: uniformContractPolicy('deny') };
    expect(contractPolicyFor(s, 'legendary')).toBe('deny');
    expect(
      contractPolicyFor({ ...s, contractPolicy: { ...s.contractPolicy!, epic: 'prompt' } }, 'epic'),
    ).toBe('prompt');
  });

  describe('in storage', () => {
    let store: MemoryStorage;
    beforeEach(() => {
      store = new MemoryStorage();
      vi.stubGlobal('localStorage', store);
    });
    afterEach(() => {
      vi.unstubAllGlobals();
    });

    it('moves stored settings once, and keeps accept chosen after the move', () => {
      // as a build before the change stored them: every rarity accepted, no version
      const { contractPolicyVersion: _v, ...before } = {
        ...DEFAULT_SETTINGS,
        contractPolicy: accept,
      };
      void _v;
      store.items.set(SETTINGS_KEY, JSON.stringify({ ...before, music: 0.2 }));
      const read = readSettings();
      expect(read.contractPolicy).toEqual(prompt);
      expect(read.music).toBe(0.2);
      for (const r of CONTRACT_RARITIES) expect(contractPolicyFor(read, r)).toBe('prompt');
      writeSettings(read);
      expect(readSettings().contractPolicy).toEqual(prompt);
      // the player turns auto-accept back on
      writeSettings({ ...read, contractPolicy: accept });
      expect(readSettings().contractPolicy).toEqual(accept);
      expect(readSettings().contractPolicy).toEqual(accept);
    });

    it('keeps Building life with the settings, off by default for reduced motion', () => {
      expect(DEFAULT_SETTINGS.buildingLife).toBe(true);
      expect(readSettings().buildingLife).toBe(true);
      writeSettings({ ...readSettings(), buildingLife: false });
      expect(readSettings().buildingLife).toBe(false);
      // what is stored is the player's; anything else is the default
      store.items.set(SETTINGS_KEY, JSON.stringify({ buildingLife: 'maybe' }));
      expect(readSettings().buildingLife).toBe(true);
      const matchMedia = vi.fn(() => ({ matches: true }));
      vi.stubGlobal('matchMedia', matchMedia);
      try {
        expect(readSettings().buildingLife).toBe(false);
        expect(matchMedia).toHaveBeenCalledWith('(prefers-reduced-motion: reduce)');
        store.items.set(SETTINGS_KEY, JSON.stringify({ buildingLife: true }));
        expect(readSettings().buildingLife).toBe(true);
      } finally {
        vi.unstubAllGlobals();
        vi.stubGlobal('localStorage', store);
      }
    });

    it('hands out settings that share no policy with the defaults', () => {
      const a = readSettings();
      a.contractPolicy!.common = 'accept';
      expect(DEFAULT_SETTINGS.contractPolicy).toEqual(prompt);
      expect(readSettings().contractPolicy).toEqual(prompt);
      // stored since the move, with no policy of its own: the default's is merged in
      const since = { music: 0, contractPolicyVersion: CONTRACT_POLICY_VERSION };
      store.items.set(SETTINGS_KEY, JSON.stringify(since));
      const b = readSettings();
      expect(b.contractPolicy).toEqual(prompt);
      b.contractPolicy!.rare = 'deny';
      expect(DEFAULT_SETTINGS.contractPolicy).toEqual(prompt);
    });
  });
});

describe('v12 to v13', () => {
  it('migrates 1x1 regular curves and switches to narrow', () => {
    const j = migrate({
      ...oldestSave(),
      version: 12,
      track: [
        [4, 8, 'curve', 1, 'regular'],
        [6, 8, 'switch', 5],
        [8, 8, 'straight', 1, 'regular'],
        [10, 8, 'curve', 0, 'high_speed'],
        [12, 8, 'crossing', 0, 'regular', 'high_speed'],
      ] as unknown as TrackTuple[],
    });
    expect(j.version).toBe(SAVE_VERSION);
    expect(j.track).toEqual([
      [4, 8, 'curve', 1, 'narrow'],
      [6, 8, 'switch', 5, 'narrow'],
      [8, 8, 'straight', 1, 'branch'],
      [10, 8, 'curve', 0, 'branch'],
      [12, 8, 'crossing', 0, 'branch', 'branch'],
    ]);
  });

  it('hands an old save the starter models that are new, once', () => {
    const rocket = {
      uid: 7,
      defId: 'rocket',
      kind: 'loco',
      level: 1,
      assigned: null,
      dupes: 0,
      obtainedAt: 0,
    };
    const tub = { ...rocket, uid: 9, defId: 'mine_tub', kind: 'wagon' };
    const j = migrate({
      ...oldestSave(),
      version: 12,
      inventory: { items: [rocket, tub], nextUid: 10 },
    });
    const items = (j.inventory as { items: { uid: number; defId: string }[] }).items;
    const count = (id: string) => items.filter((i) => i.defId === id).length;
    expect(count('john_bull')).toBe(1);
    for (const id of ['narrow_tank', 'narrow_box', 'narrow_coach'])
      expect(count(id), id).toBeGreaterThan(0);
    // already owned: left as it is
    expect(count('mine_tub')).toBe(1);
    expect(count('rocket')).toBe(1);
    expect(new Set(items.map((i) => i.uid)).size).toBe(items.length);
    expect((j.inventory as { nextUid: number }).nextUid).toBeGreaterThan(
      Math.max(...items.map((i) => i.uid)),
    );
    expect(MIGRATIONS.find((m) => m.from === 12)!.note).toMatch(/Rocket/);
  });

  it('converts a level drawn before 2x2 regular curves the same way', () => {
    expect(
      convertOneTileRegular([
        [1, 1, 'curve', 2, 'regular'],
        [2, 1, 'straight', 0],
      ] as unknown as TrackTuple[]),
    ).toEqual([
      [1, 1, 'curve', 2, 'narrow', undefined],
      [2, 1, 'straight', 0, undefined, undefined],
    ]);
  });
});

describe('v21 to v22', () => {
  it('turns wide and high-speed track into Branch Line, and a transition into a straight on its axis', () => {
    const j = migrate({
      ...oldestSave(),
      version: 21,
      track: [
        [2, 4, 'straight', 1, 'regular'],
        [3, 4, 'transition', 3, 'regular'],
        [4, 4, 'straight', 1, 'high_speed'],
        [6, 2, 'transition', 2],
        [6, 6, 'curve', 1, 'high_speed'],
        [9, 4, 'crossing', 0, 'narrow', 'regular'],
        [11, 4, 'crossing', 1, 'regular', 'high_speed'],
        [13, 4, 'switch', 5, 'narrow'],
      ] as unknown as TrackTuple[],
    });
    expect(j.version).toBe(SAVE_VERSION);
    expect(j.track).toEqual([
      [2, 4, 'straight', 1, 'branch'],
      // turns 3 and 2 lie along the axes of straights 1 and 0
      [3, 4, 'straight', 1, 'branch'],
      [4, 4, 'straight', 1, 'branch'],
      [6, 2, 'straight', 0, 'branch'],
      [6, 6, 'curve', 1, 'branch'],
      [9, 4, 'crossing', 0, 'narrow', 'branch'],
      [11, 4, 'crossing', 1, 'branch', 'branch'],
      [13, 4, 'switch', 5, 'narrow'],
    ]);
    expect(MIGRATIONS.find((m) => m.from === 21)!.note).toMatch(/Branch Line/);
  });
});

// ------------------------------------------------------------------ properties over every file

/** Stand-ins of the wrong type where a file must hold a number, a list or a block. */
const NOT_NUMBERS: unknown[] = ['1', '', null, true, false, [], [1], {}, { n: 1 }];
const NOT_LISTS: unknown[] = [{}, { 0: 1, length: 1 }, '[]', '', 0, 3, null, true];
const NOT_BLOCKS: unknown[] = [null, 0, 'x', true, [], [1, 2, 3], {}];
/** What makes a file a save (its seed) and what the loader holds every version to. */
const V1_CHECKED = new Set([
  'seed',
  'clock',
  'economy',
  'camera',
  'track',
  'stations',
  'trains',
  'lastDay',
]);
/** Versions no build wrote that a file could still hold. */
const ODD_VERSIONS: unknown[] = [0, -3, 2.5, '13', null, true];
const TRACK_KINDS = ['straight', 'curve', 'switch', 'crossing', 'bridge', 'transition'];
const TRACK_CLASSES = ['regular', 'high_speed', 'narrow'];

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
/** A value as it reads back from JSON: a list's undefined items become null. */
const asStored = (v: unknown): unknown => JSON.parse(JSON.stringify(v));
/** The version a file is migrated from: its own when the chain can count up from it, else v1. */
const fromVersion = (v: unknown) =>
  typeof v === 'number' && Number.isInteger(v) && v >= SAVE_MIN_VERSION ? v : SAVE_MIN_VERSION;

/** A number where a file keeps one: zero, whole, negative, fractional or past 2^32. */
function anyNumber(rng: Rng): number {
  switch (rng.int(0, 4)) {
    case 0:
      return 0;
    case 1:
      return rng.int(1, 500);
    case 2:
      return -rng.int(1, 500);
    case 3:
      return rng.range(-1e6, 1e6);
    default:
      return rng.int(0, 2 ** 31) * 4096;
  }
}

/** A seed where a file keeps one: zero, whole, negative or past 2^32; a fraction names no world. */
function anySeed(rng: Rng): number {
  switch (rng.int(0, 3)) {
    case 0:
      return 0;
    case 1:
      return rng.int(1, 500);
    case 2:
      return -rng.int(1, 500);
    default:
      return rng.int(0, 2 ** 31) * 4096;
  }
}

/**
 * A file some build could have written: every v1 field well formed, deeper data included so no
 * migration step trips on it; each later field there or not; a version from the oldest to a newer
 * build's, none at all, or one no build wrote.
 */
function genFile(rng: Rng): Record<string, unknown> {
  const list = <T>(max: number, item: (i: number) => T) =>
    Array.from({ length: rng.int(0, max) }, (_, i) => item(i));
  const tile = () => rng.int(0, 63);
  const file: Record<string, unknown> = {
    seed: anySeed(rng),
    savedAt: rng.int(0, 2 ** 41),
    clock: { time: Math.abs(anyNumber(rng)), speedIndex: rng.int(0, 4) },
    economy: {
      money: anyNumber(rng),
      tickets: rng.int(0, 50),
      tier: rng.int(0, 9),
      granted: list(3, (i) => i),
    },
    track: list(4, () => {
      const t: unknown[] = [tile(), tile(), rng.pick(TRACK_KINDS), rng.int(0, 7)];
      if (rng.chance(0.5)) t.push(rng.pick(TRACK_CLASSES));
      return t;
    }),
    stations: list(3, (i) => ({
      id: i + 1,
      defId: rng.pick(['town', 'farm', 'mine']),
      name: rng.pick(['Town Station 2', 'Alder']),
      x: tile(),
      y: tile(),
      level: rng.int(1, 3),
      storage: { passengers: rng.int(0, 40), wheat: rng.int(0, 40) },
    })),
    trains: list(3, (i) => ({ id: i + 1 })),
    contracts: {
      contracts: list(3, (i) => ({
        id: i + 1,
        cargo: rng.pick(['passengers', 'wood']),
        status: rng.pick(['offer', 'active', 'done']),
      })),
    },
    inventory: {
      items: list(3, (i) => ({ uid: i + 1, defId: rng.pick(['rocket', 'mine_tub', 'mallard']) })),
      nextUid: 4,
    },
    gacha: {},
    camera: { x: anyNumber(rng), y: anyNumber(rng), zoomIndex: rng.int(0, 5) },
    lastDay: rng.int(0, 5000),
  };
  const v = rng.next();
  if (v < 0.75) file.version = rng.int(SAVE_MIN_VERSION, SAVE_VERSION);
  else if (v < 0.85) file.version = SAVE_VERSION + rng.int(1, 4);
  else if (v < 0.95) file.version = rng.pick(ODD_VERSIONS);
  // else no version at all, which reads as the oldest
  const later: Record<string, () => unknown> = {
    decor: () => list(3, () => [tile(), tile(), rng.pick(['signal', 'townhouse']), rng.int(0, 3)]),
    wires: () => list(2, () => [tile(), tile(), 'electric']),
    weather: () => ({ kind: 'clear', intensity: 0, nextChangeAt: 5, rng: rng.int(0, 1e9) }),
    world: () => ({ kind: 'generated', seed: rng.int(0, 1e9), params: { ...DEFAULT_MAP_PARAMS } }),
    rules: () =>
      rng.pick([
        {},
        { contractRefreshDays: 1.5, contractOfferCount: 3 },
        { contractRefreshDays: 6 },
      ]),
    stockpile: () => ({ amounts: { wheat: rng.int(0, 300), coal: rng.int(0, 99) }, famine: false }),
    buildings: () =>
      list(2, () => [
        tile(),
        tile(),
        rng.pick(['sawmill', 'bridge_wood']),
        rng.next(),
        rng.int(1, 4),
      ]),
    regions: () => list(4, () => rng.chance(0.5)),
    seasonOffset: () => rng.int(0, 3),
    towns: () =>
      list(2, (i) => ({ id: i + 1, name: 'Alder', stationId: i + 1, custom: false, color: 0 })),
    trade: () => ({ nextAt: rng.int(0, 99), driftDay: rng.int(0, 99) }),
    crafting: () => ({ recipes: ['rocket'], stats: { unlocks: 0, crafts: 0, failures: 0 } }),
    houses: () => ({ list: [], arrivals: [], visited: [] }),
    supply: () => rng.pick(['simple', 'full']),
    people: () => ({ rng: rng.int(0, 0xffffffff) }),
    roads: () => list(3, () => [tile(), tile()]),
    settings: () => ({ ...DEFAULT_SETTINGS, music: rng.next() }),
    somethingNewer: () => ({ a: rng.int(0, 9) }),
  };
  for (const [key, make] of Object.entries(later)) if (rng.chance(0.5)) file[key] = make();
  // a world is of the seed its file is of
  if (isObject(file.world)) file.world.seed = file.seed;
  return file;
}

/** Smaller files that stay whole: later fields dropped, lists emptied, no steps to cross. */
function* shrinkFile(file: Record<string, unknown>): Iterable<Record<string, unknown>> {
  // the version only ever moves to the current one, or dropping it and setting it would cycle
  for (const key of Object.keys(file))
    if (!V1_CHECKED.has(key) && key !== 'version')
      yield Object.fromEntries(Object.entries(file).filter(([k]) => k !== key));
  for (const key of ['track', 'stations', 'trains'])
    if ((file[key] as unknown[]).length > 0) yield { ...file, [key]: [] };
  if (file.version !== SAVE_VERSION) yield { ...file, version: SAVE_VERSION };
}

/** One change to a file: the field at `path` set to `to`, or taken out when there is no `to`. */
interface Edit {
  path: string[];
  to?: unknown;
}
/** A copy of `file` with `edit` made; unchanged when the path runs through something else. */
function edited(file: unknown, edit: Edit): unknown {
  const copy = asStored(file);
  let at = copy;
  for (const key of edit.path.slice(0, -1)) at = isObject(at) ? at[key] : undefined;
  if (!isObject(at)) return copy;
  const last = edit.path[edit.path.length - 1];
  if ('to' in edit) at[last] = edit.to;
  else delete at[last];
  return copy;
}
/** One field every version has, taken out or given a value of another type. */
function genCoreEdit(rng: Rng): Edit {
  if (rng.chance(0.2)) {
    const path = [rng.pick(['clock', 'economy', 'camera'])];
    return rng.chance(0.25) ? { path } : { path, to: rng.pick(NOT_BLOCKS) };
  }
  const { path, kind } = rng.pick(CORE_PATHS);
  if (rng.chance(0.25)) return { path };
  return { path, to: rng.pick(kind === 'number' ? NOT_NUMBERS : NOT_LISTS) };
}

/**
 * The seed of a file's world taken out, or given the file's own seed as text, another number or
 * text, a fraction or a number past 2^53, or a value that is neither a number nor text. A file
 * with no world is left as it is.
 */
function genWorldSeedEdit(rng: Rng, seed: unknown): Edit {
  const path = ['world', 'seed'];
  if (rng.chance(0.2)) return { path };
  const n = typeof seed === 'number' ? seed : 0;
  const to = rng.pick<unknown>([
    String(n),
    ` ${n} `,
    n + 1,
    String(n + 1),
    n + 0.5,
    String(n + 0.5),
    2 ** 53,
    '',
    ' ',
    'x',
    'NaN',
    null,
    true,
    [],
    [n],
    {},
  ]);
  return { path, to };
}

/** A diagnostics bundle as the game exports it, carrying `save`. */
const bundled = (save: unknown) => ({
  diagnostics: 1,
  saveVersion: SAVE_VERSION,
  at: '2026-10-09T12:00:00.000Z',
  traffic: { sections: [] },
  save,
});

/**
 * What a text is by the rules of issue #78, written from the issue and apart from the loader: not
 * JSON; not a save (no object with a numeric seed, once a diagnostics bundle is opened); damaged
 * (a field every version since v1 has is missing or of another type, the seed is not an
 * integer, or the world it describes is not of that seed: #470); else a save.
 */
function verdictOf(raw: string): SaveRefusal | 'save' {
  let j: unknown;
  try {
    j = JSON.parse(raw);
  } catch {
    return 'json';
  }
  if (isObject(j) && j.diagnostics === 1 && isObject(j.save)) j = j.save;
  if (!isObject(j) || typeof j.seed !== 'number') return 'notSave';
  const numbers = (block: unknown, keys: string[]) =>
    isObject(block) && keys.every((k) => typeof block[k] === 'number');
  const whole =
    numbers(j.clock, ['time', 'speedIndex']) &&
    numbers(j.economy, ['money', 'tier']) &&
    numbers(j.camera, ['x', 'y', 'zoomIndex']) &&
    Array.isArray(j.track) &&
    Array.isArray(j.stations) &&
    Array.isArray(j.trains) &&
    typeof j.lastDay === 'number';
  // the save's seed names a world (a whole number), and a world that is there is of that seed,
  // held as a number or as text that reads as one
  const world = j.world;
  const named = isObject(world) ? world.seed : undefined;
  const readable =
    typeof named === 'number' || (typeof named === 'string' && named.trim() !== '')
      ? Number(named)
      : NaN;
  const worldOk =
    Number.isInteger(j.seed) &&
    (world === undefined || world === null || (Number.isInteger(readable) && readable === j.seed));
  return whole && worldOk ? 'save' : 'damaged';
}
/** The file in a text the way `verdictOf` finds it; only for a text it finds a file in. */
function fileIn(raw: string): Record<string, unknown> {
  let j = JSON.parse(raw) as unknown;
  if (isObject(j) && j.diagnostics === 1 && isObject(j.save)) j = j.save;
  return j as Record<string, unknown>;
}

/** A text for the loader: a JSON value, cut short at `cut` when it is set. */
interface TextCase {
  value: unknown;
  cut?: number;
}
const textOf = ({ value, cut }: TextCase) => {
  const raw = JSON.stringify(value);
  return cut === undefined ? raw : raw.slice(0, cut);
};
/** Any JSON value a save text could hold: files whole or damaged, other JSON, and bundles of each. */
function genValue(rng: Rng, depth = 0): unknown {
  switch (rng.int(0, depth > 0 ? 3 : 4)) {
    case 0:
      return genFile(rng);
    case 1: {
      // a file with a field or two taken out or retyped, its seed among them
      let file: unknown = genFile(rng);
      for (let n = rng.int(1, 2); n > 0; n--) {
        const r = rng.next();
        const edit: Edit =
          r < 0.35
            ? genCoreEdit(rng)
            : r < 0.7
              ? { path: [rng.pick(Object.keys(file as object))] }
              : r < 0.85
                ? { path: ['seed'], to: rng.pick(['1', null, [], {}]) }
                : genWorldSeedEdit(rng, (file as Record<string, unknown>).seed);
        file = edited(file, edit);
      }
      return file;
    }
    case 2: {
      // what a broken writer could leave of a file
      const file = genFile(rng);
      return Object.fromEntries(Object.entries(file).filter(() => rng.chance(0.7)));
    }
    case 3:
      return rng.pick([null, 0, 7, -1, 'text', '', true, [], {}, [genFile(rng)], { seed: 4 }]);
    default: {
      const save = genValue(rng, depth + 1);
      const r = rng.next();
      if (r < 0.7) return bundled(save);
      // something that only looks like a bundle
      if (r < 0.85) return { ...bundled(save), diagnostics: rng.pick(['1', 2, true, 0]) };
      // a file that carries a bundle's fields beside its own
      return { ...genFile(rng), diagnostics: 1, save: rng.pick([save, 5, null, []]) };
    }
  }
}
function genTextCase(rng: Rng): TextCase {
  const value = genValue(rng);
  if (!rng.chance(0.1)) return { value };
  return { value, cut: rng.int(0, JSON.stringify(value).length - 1) };
}
/** Fewer top-level fields, or shorter top-level lists; never anything deeper, so it stays sound. */
function* shrinkTop(v: unknown): Iterable<unknown> {
  if (Array.isArray(v)) yield* shrinkArray(v);
  if (!isObject(v)) return;
  for (const key of Object.keys(v))
    yield Object.fromEntries(Object.entries(v).filter(([k]) => k !== key));
  for (const [key, x] of Object.entries(v))
    if (Array.isArray(x)) for (const shorter of shrinkArray(x)) yield { ...v, [key]: shorter };
  if (typeof v.version === 'number' && v.version !== SAVE_VERSION)
    yield { ...v, version: SAVE_VERSION };
}
/** The whole text first, then smaller values, inside a bundle's save too. */
function* shrinkTextCase(c: TextCase): Iterable<TextCase> {
  if (c.cut !== undefined) yield { value: c.value };
  for (const value of shrinkTop(c.value)) yield { ...c, value };
  if (isObject(c.value) && isObject(c.value.save))
    for (const save of shrinkTop(c.value.save)) yield { ...c, value: { ...c.value, save } };
}

describe('a file with one field every version has taken out or retyped', () => {
  it('is refused as damaged, while the whole file loads with what that field held', () => {
    // The loader must hold every version to the same v1 fields, before any step fills anything
    // in, and a bundle must not let a damaged save past it.
    forAll(
      (rng) => ({ file: genFile(rng), edit: genCoreEdit(rng), inBundle: rng.chance(0.3) }),
      ({ file, edit, inBundle }) => {
        const text = (f: unknown) => JSON.stringify(inBundle ? bundled(f) : f);
        const whole = readSaveText(text(file));
        if (!('save' in whole)) throw new Error(`the whole file was refused as ${whole.error}`);
        const { save } = whole;
        const from = fromVersion(file.version);
        const economy = file.economy as SaveGame['economy'];
        expect(save.version).toBe(Math.max(from, SAVE_VERSION));
        expect(save.seed).toBe(file.seed);
        expect(save.clock).toEqual(file.clock);
        expect(save.camera).toEqual(file.camera);
        expect(save.lastDay).toBe(file.lastDay);
        // before v9 the tier was a reputation tier, and becomes the age it reached (at most 2)
        expect(save.economy).toMatchObject({
          money: economy.money,
          tier: from < 9 ? Math.min(2, economy.tier) : economy.tier,
        });
        // what the file held of tickets is gone, whatever the version it came from before v24
        // (the step from v23 drops them; a file of v24 or later is not touched by it)
        if (from < 24) expect(save.economy).not.toHaveProperty('tickets');
        for (const key of ['track', 'stations', 'trains'] as const)
          expect(save[key], key).toHaveLength((file[key] as unknown[]).length);

        expect(readSaveText(text(edited(file, edit)))).toEqual({ error: 'damaged' });
      },
      {
        shrink: function* (c) {
          if (c.inBundle) yield { ...c, inBundle: false };
          for (const file of shrinkFile(c.file)) yield { ...c, file };
        },
      },
    );
  });
});

describe('readSaveText, for any text', () => {
  it('refuses exactly what the rules refuse, for the reason they give, and loads the rest', () => {
    // The oracle is the issue's own list of reasons. The loader may be neither stricter (a file
    // missing only later fields loads) nor looser (a seed with no clock is damaged).
    forAll(
      genTextCase,
      (c) => {
        const raw = textOf(c);
        const read = readSaveText(raw);
        const verdict = verdictOf(raw);
        expect('save' in read ? 'save' : read.error).toBe(verdict);
        expect(parseSave(raw) === null).toBe(verdict !== 'save');
      },
      { shrink: shrinkTextCase },
    );
  });

  it('brings a save it takes through every step to this version, and invents no field', () => {
    // A version the chain cannot count up from would skip every step ("defaults apply") or never
    // end; a step that writes a field the build does not know would carry it forever.
    forAll(
      genTextCase,
      (c) => {
        const raw = textOf(c);
        const read = readSaveText(raw);
        if (!('save' in read)) return;
        const { save } = read;
        const file = fileIn(raw);
        const from = fromVersion(file.version);
        expect(save.version).toBe(Math.max(from, SAVE_VERSION));
        // only a file some step has something to tell about says where it came from
        const told = from < SAVE_QUIET_VERSION || from > SAVE_VERSION;
        expect(save.loadedFrom).toBe(told ? from : undefined);
        // the world a save describes is of the save's own seed, and the seed is a number
        if (save.world) expect(save.world.seed).toBe(save.seed);
        if (told && from < SAVE_VERSION) {
          const steps = MIGRATIONS.filter((m) => m.from >= from && !m.quiet);
          expect(save.migrationNotes).toHaveLength(steps.length);
          save.migrationNotes!.forEach((note, i) =>
            expect(note.startsWith(`v${steps[i].from}→v${steps[i].from + 1}: `), note).toBe(true),
          );
        }
        for (const key of Object.keys(save))
          expect(KNOWN_SAVE_KEYS.has(key) || key in file, key).toBe(true);
        // written back as it was read, it reads the same
        const again = readSaveText(JSON.stringify(save));
        expect('save' in again && asStored(again.save)).toEqual(asStored(save));
      },
      { shrink: shrinkTextCase },
    );
  });

  it('reads a diagnostics bundle exactly as the save it carries', () => {
    forAll(
      (rng) => genValue(rng, 1),
      (value) => {
        const inBundle = readSaveText(JSON.stringify(bundled(value)));
        if (!isObject(value)) expect(inBundle).toEqual({ error: 'notSave' });
        else expect(inBundle).toEqual(readSaveText(JSON.stringify(value)));
      },
      { shrink: shrinkTop },
    );
  });
});

/**
 * Parts a game could save: a generated file's fields over the full fixture's, each station turned
 * to one of the four as `Station.toJSON` writes it.
 */
function genParts(rng: Rng): SaveParts {
  const file = genFile(rng);
  const parts = fullParts() as unknown as Record<string, unknown>;
  for (const key of Object.keys(parts)) if (key in file) parts[key] = file[key];
  parts.stations = (parts.stations as StationJSON[]).map((s) => ({ ...s, rot: rng.int(0, 3) }));
  // a game's world is of the game's seed
  parts.world = { ...(parts.world as object), seed: parts.seed };
  return parts as unknown as SaveParts;
}
const FULL_PARTS = JSON.stringify(fullParts());
const EXTRA_NAMES = ['somethingNewer', 'modData', 'zz', '7', 'Seed', 'settingsV2'];
/** What a loaded file could hand back to be written: known names and unknown ones, any value. */
function genExtra(rng: Rng): Record<string, unknown> {
  const extra: Record<string, unknown> = {};
  for (let n = rng.int(0, 6); n > 0; n--) {
    const key = rng.chance(0.5) ? rng.pick([...KNOWN_SAVE_KEYS]) : rng.pick(EXTRA_NAMES);
    extra[key] = rng.pick([rng.int(0, 9), 'x', null, { a: 1 }, [1, 2], { ...DEFAULT_SETTINGS }]);
  }
  return extra;
}

describe('buildSave, for any parts and extras', () => {
  it('writes the unknown extras, then every part, then the stamps, and nothing else', () => {
    // Every key written is known or was unknown in the loaded file; a known name in the extras
    // (settings, the load notes, a stale stamp) is never written over the parts or beside them.
    forAll(
      (rng) => ({ parts: genParts(rng), extra: genExtra(rng), now: rng.int(0, 2 ** 41) }),
      ({ parts, extra, now }) => {
        const j = buildSave(parts, extra, now);
        const unknown = Object.keys(extra).filter((k) => !KNOWN_SAVE_KEYS.has(k));
        expect(Object.keys(j)).toEqual([...unknown, ...Object.keys(parts), 'version', 'savedAt']);
        for (const key of Object.keys(j))
          expect(KNOWN_SAVE_KEYS.has(key) || unknown.includes(key), key).toBe(true);
        for (const key of Object.keys(parts) as (keyof SaveParts)[])
          expect(j[key], key).toBe(parts[key]);
        for (const key of unknown) expect(j[key], key).toBe(extra[key]);
        expect(j.version).toBe(SAVE_VERSION);
        expect(j.savedAt).toBe(now);
        expect(readSaveText(JSON.stringify(j))).toEqual({ save: asStored(j) });
      },
      {
        shrink: function* (c) {
          if (JSON.stringify(c.parts) !== FULL_PARTS) yield { ...c, parts: fullParts() };
          for (const key of Object.keys(c.extra))
            yield {
              ...c,
              extra: Object.fromEntries(Object.entries(c.extra).filter(([k]) => k !== key)),
            };
        },
        format: (c) =>
          JSON.stringify({
            ...c,
            parts: JSON.stringify(c.parts) === FULL_PARTS ? 'fullParts()' : c.parts,
          }),
      },
    );
  });
});

const NAME_CHARS = ['a', 'b', 'Z', ' ', ' ', '\t', ' ', 'é', '😀'];
/** A slot name a player could type: short or around the 32-character cut, spaces anywhere. */
function genName(rng: Rng): string {
  if (rng.chance(0.15))
    return rng.pick(['toString', 'constructor', 'hasOwnProperty', 'valueOf', '']);
  const length = rng.chance(0.5) ? rng.int(0, 6) : rng.int(28, 40);
  return Array.from({ length }, () => rng.pick(NAME_CHARS)).join('');
}
/** A name close to `name`: padded, run on, upper-cased or cut. */
function variantOf(rng: Rng, name: string): string {
  switch (rng.int(0, 3)) {
    case 0:
      return ' '.repeat(rng.int(0, 2)) + name + '\t'.repeat(rng.int(0, 2));
    case 1:
      return name + genName(rng);
    case 2:
      return name.toUpperCase();
    default:
      return name.slice(0, rng.int(0, name.length));
  }
}
function* shrinkName(name: string): Iterable<string> {
  for (const chars of shrinkArray(name.split(''))) yield chars.join('');
}
/** A slot table as storage could hold it: names to texts of any kind, or not a table at all. */
function genSlotsText(rng: Rng): string {
  if (rng.chance(0.15)) return rng.pick(['null', '[]', '5', '"x"', '{oops', '']);
  const table: Record<string, unknown> = {};
  for (let n = rng.int(0, 4); n > 0; n--)
    table[genName(rng)] = rng.chance(0.9) ? textOf(genTextCase(rng)) : rng.pick([5, null, {}, []]);
  return JSON.stringify(table);
}
/** What storage could hold: a stored game, the settings and a slot table, each there or not. */
function genStored(rng: Rng): Record<string, string> {
  const items: Record<string, string> = {};
  if (rng.chance(0.6)) items[SAVE_KEY] = textOf(genTextCase(rng));
  if (rng.chance(0.6))
    items[SETTINGS_KEY] = rng.pick([
      JSON.stringify({ ...DEFAULT_SETTINGS, music: 0.7 }),
      '{"music":0}',
      '{oops',
      'null',
    ]);
  if (rng.chance(0.7)) items[SLOTS_KEY] = genSlotsText(rng);
  if (rng.chance(0.2)) items['terepasztal.levels'] = '[]';
  return items;
}
/** Smaller stored texts: the JSON in `raw` shrunk as a loader's text is, when it is JSON. */
function* shrinkStoredText(raw: string): Iterable<string> {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return;
  }
  for (const c of shrinkTextCase({ value })) yield textOf(c);
}
/** Fewer stored keys, then fewer named saves, then smaller texts in the slots and the game. */
function* shrinkStored(items: Record<string, string>): Iterable<Record<string, string>> {
  for (const key of Object.keys(items))
    yield Object.fromEntries(Object.entries(items).filter(([k]) => k !== key));
  const table = slotTable(items[SLOTS_KEY]);
  for (const name of Object.keys(table)) {
    const fewer = Object.fromEntries(Object.entries(table).filter(([k]) => k !== name));
    yield { ...items, [SLOTS_KEY]: JSON.stringify(fewer) };
  }
  for (const [name, text] of Object.entries(table))
    if (typeof text === 'string')
      for (const smaller of shrinkStoredText(text))
        yield { ...items, [SLOTS_KEY]: JSON.stringify({ ...table, [name]: smaller }) };
  if (items[SAVE_KEY] !== undefined)
    for (const smaller of shrinkStoredText(items[SAVE_KEY]))
      yield { ...items, [SAVE_KEY]: smaller };
}
/** The slot table in a stored text, read apart from the module: a JSON object, else none. */
function slotTable(raw: string | undefined): Record<string, unknown> {
  try {
    const t: unknown = JSON.parse(raw ?? '{}');
    return isObject(t) ? t : {};
  } catch {
    return {};
  }
}
/** What a list shows of a stored text: its stamps as written, the rest read from `s`, 0 if absent. */
function shownAs(name: string, raw: string, s: Record<string, unknown>) {
  const file = fileIn(raw);
  const n = (v: unknown) => (typeof v === 'number' ? v : 0);
  const economy = isObject(s.economy) ? s.economy : {};
  return {
    name,
    savedAt: n(file.savedAt),
    version: n(file.version),
    seed: file.seed,
    day: n(s.lastDay),
    age: n(economy.tier),
    money: n(economy.money),
  };
}

describe('storage, from any state it is in', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });
  /** A fresh in-memory localStorage holding `items`, in place of the real one. */
  function stubStorage(items: Record<string, string>) {
    const store = new MemoryStorage();
    for (const [k, v] of Object.entries(items)) store.items.set(k, v);
    vi.stubGlobal('localStorage', store);
    return store;
  }

  it('imports a text only when it is taken, in one write, and never touches the settings', () => {
    forAll(
      (rng) => ({ items: genStored(rng), text: genTextCase(rng) }),
      ({ items, text }) => {
        const raw = textOf(text);
        const store = stubStorage(items);
        const before = new Map(store.items);
        const read = readSaveText(raw);
        const r = importSave(raw);
        if ('error' in read) {
          expect(r).toEqual({ ok: false, error: read.error });
          expect(store.writes).toBe(0);
          expect(store.items).toEqual(before);
          return;
        }
        expect(r).toEqual({ ok: true, save: read.save });
        expect(store.writes).toBe(1);
        // the settings, the slots and the rest are as they were, there or not
        const others = (m: Map<string, string>) => [...m].filter(([k]) => k !== SAVE_KEY);
        expect(others(store.items)).toEqual(others(before));
        expect(JSON.parse(store.items.get(SAVE_KEY)!)).toEqual(asStored(read.save));
        // Continue now loads the imported game and describes it
        expect(asStored(readSave())).toEqual(asStored(read.save));
        expect(continueMeta()).toMatchObject({
          seed: read.save.seed,
          day: read.save.lastDay,
          age: read.save.economy.tier,
          money: read.save.economy.money,
        });
      },
      {
        shrink: function* (c) {
          for (const text of shrinkTextCase(c.text)) yield { ...c, text };
          for (const items of shrinkStored(c.items)) yield { ...c, items };
        },
      },
    );
  });

  it('reads without writing, and Continue and the slot list show exactly what loads', () => {
    // Continue is offered exactly when there is a game to load; a slot that loads is listed by
    // what loading gives (an old tier as its age), a damaged one by what it holds, 0 for the rest.
    forAll(
      (rng) => ({ items: genStored(rng), probe: genName(rng) }),
      ({ items, probe }) => {
        const store = stubStorage(items);
        const before = new Map(store.items);

        const game = readSave();
        const meta = continueMeta();
        const stored = items[SAVE_KEY];
        expect(game === null).toBe(stored === undefined || verdictOf(stored) !== 'save');
        expect(meta === null).toBe(game === null);
        if (game) expect(meta).toEqual(shownAs('', stored, game));

        const listed = listSlots();
        let shown = 0;
        for (const [name, text] of Object.entries(slotTable(items[SLOTS_KEY]))) {
          const verdict = typeof text === 'string' ? verdictOf(text) : 'notSave';
          const slot = readSlot(name);
          const metas = listed.filter((m) => m.name === name);
          expect(slot === null, name).toBe(verdict !== 'save');
          if (verdict === 'notSave' || verdict === 'json') expect(metas, name).toEqual([]);
          else {
            shown++;
            const s = slot ?? fileIn(text as string);
            expect(metas, name).toEqual([shownAs(name, text as string, s)]);
          }
        }
        expect(listed).toHaveLength(shown);
        for (let i = 1; i < listed.length; i++)
          expect(listed[i - 1].savedAt).toBeGreaterThanOrEqual(listed[i].savedAt);

        hasSlot(probe);
        readSlot(probe);
        expect(store.writes).toBe(0);
        expect(store.items).toEqual(before);
      },
      {
        shrink: function* (c) {
          for (const items of shrinkStored(c.items)) yield { ...c, items };
          for (const probe of shrinkName(c.probe)) yield { ...c, probe };
        },
      },
    );
  });

  it('finds a named save exactly when writing that name would replace one', () => {
    const save = buildSave(fullParts(), {}, 1);
    forAll(
      (rng) => {
        const names = Array.from({ length: rng.int(0, 4) }, () => genName(rng));
        const near = names.length > 0 && rng.chance(0.6);
        return { names, query: near ? variantOf(rng, rng.pick(names)) : genName(rng) };
      },
      ({ names, query }) => {
        const store = stubStorage({});
        for (const name of names) writeSlot(name, save);
        const count = () => Object.keys(slotTable(store.items.get(SLOTS_KEY))).length;
        const before = count();
        const found = hasSlot(query);
        writeSlot(query, save);
        expect(found).toBe(count() === before);
        expect(hasSlot(query)).toBe(true);
        for (const { name } of listSlots()) expect(hasSlot(name), name).toBe(true);
      },
      {
        shrink: function* (c) {
          for (const names of shrinkArray(c.names, shrinkName)) yield { ...c, names };
          for (const query of shrinkName(c.query)) yield { ...c, query };
        },
      },
    );
  });
});

// ------------------------------------------------------------------ the defaults the steps fill

/** Every route mode a train has today. */
const ROUTE_MODES: readonly unknown[] = ['schedule', ...DYNAMIC_MODES];
/**
 * The names route modes had before the renaming in v7, and the names the steps from v6 and v7 gave
 * them: `production` and `collection`, which the step from v17 made `freight`.
 */
const MODE_RENAMED_IN_V7: ReadonlyMap<string, string> = new Map([
  ['fixed', 'schedule'],
  ['dynamic', 'production'],
  ['collect', 'collection'],
]);
/** The names route modes had before the renaming in v7, and the names they have now. */
const OLD_MODE_TO_NEW: ReadonlyMap<string, RouteMode> = new Map([
  ['fixed', 'schedule'],
  ['dynamic', 'freight'],
  ['collect', 'freight'],
]);
/** Modes of v6 to v17 that Freight replaced: the step from v17 makes them `freight`. */
const RETIRED_MODES: readonly unknown[] = ['production', 'collection'];
/** The names route modes had before the renaming in v7. */
const OLD_MODE_NAMES: readonly unknown[] = [...OLD_MODE_TO_NEW.keys()];
/** Modes no build wrote: the step keeps them, and the load code turns them into a schedule. */
const ODD_MODES: readonly unknown[] = ['bogus', 7];
/** What a train's mode could be in a file: none, an old name, today's, and values no build wrote. */
const MODE_VALUES: unknown[] = [
  undefined,
  null,
  '',
  ...OLD_MODE_NAMES,
  ...RETIRED_MODES,
  ...ROUTE_MODES,
  ...ODD_MODES,
];
/**
 * The fields the step from v13 gives every train, with what a load before v14 left in them: it
 * stands without a route, at no station, with no escape to back off along, free to be asked to
 * back off again, no stop ruled out and no service to head for, and looks for a route and for
 * fuel or water on its first tick.
 */
const RESUME_DEFAULTS: Readonly<Record<string, unknown>> = {
  state: 'noRoute',
  stateTime: 10,
  speed: 0,
  station: null,
  holding: false,
  retreat: null,
  blockedTime: 0,
  yieldCount: 0,
  yieldUntil: 0,
  badTargets: [],
  serviceStop: null,
  nextFuelCheck: 0,
};
/**
 * Values a file may already hold in a field the step from v13 fills, none of them the step's
 * default: unknown fields are carried through, and a step only fills what is absent.
 */
const RESUME_HELD: Readonly<Record<string, readonly unknown[]>> = {
  state: ['moving', 'loading', 'waiting', 'idle'],
  stateTime: [0, 3.5],
  speed: [0.7, 1.4],
  station: [1, 7],
  holding: [true],
  retreat: [{ path: [{ x: 3, y: 4, in: 0, out: 2 }], group: [1, 2] }],
  blockedTime: [2.5],
  yieldCount: [1, 3],
  yieldUntil: [34, 1250.5],
  badTargets: [
    [[2, 240]],
    [
      [1, 60.5],
      [4, 300],
    ],
  ],
  serviceStop: [{ x: 5, y: 6, fuel: true, water: false }],
  nextFuelCheck: [5.05, 812],
};
/**
 * The fields the step from v16 gives every train, with what a load before v17 left in each: no
 * escape is an idle train making way, so one saved on its way aside waits to go on at its end;
 * a train under way has no way kept, so it plans its path again; a waiting train has not found
 * what is in its way nor which way it wants until it looks again; no note was kept; and an idle
 * train in the way may look for a way aside, and a jam it is in be searched, at once.
 */
const V17_DEFAULTS: Readonly<Record<string, unknown>> = {
  aside: false,
  way: null,
  blockedBy: null,
  want: null,
  note: '',
  asideRetry: 0,
  recoveryRetry: 0,
};
/** Values a file may already hold in the fields the step from v16 fills, none the default. */
const V17_HELD: Readonly<Record<string, readonly unknown[]>> = {
  aside: [true],
  way: [{ path: [{ x: 3, y: 4, in: 0, out: 2 }], left: 0.5 }],
  blockedBy: [2],
  want: [
    [
      [3, 4],
      [4, 4],
    ],
  ],
  note: ['Parked out of the way'],
  asideRetry: [2, 42.3],
  recoveryRetry: [4, 97.15],
};
/**
 * The field the step from v17 gives every train, with what a load before v18 left in it: a train
 * had put no goods down at the stop it stands at.
 */
const V18_DEFAULTS: Readonly<Record<string, unknown>> = { dropped: false };
/** The field the step from v22 gives every train: its colour code, the first. */
const V23_DEFAULTS: Readonly<Record<string, unknown>> = { colour: 0 };
/** Values a file may already hold in the field the step from v17 fills, none the default. */
const V18_HELD: Readonly<Record<string, readonly unknown[]>> = { dropped: [true] };
/** The fields a step fills on every train, by the version the step upgrades from. */
const TRAIN_DEFAULTS: readonly [from: number, defaults: Readonly<Record<string, unknown>>][] = [
  [13, RESUME_DEFAULTS],
  [16, V17_DEFAULTS],
  [17, V18_DEFAULTS],
  [22, V23_DEFAULTS],
];
/** A station's turn in a file: none, one of the four, or null. */
const ROT_VALUES: unknown[] = [undefined, 0, 1, 2, 3, null];
/** A tier a file could hold: whole ones past the Electric Age too, and values no build wrote. */
const TIER_VALUES: unknown[] = [undefined, null, '3', -2, Number.NaN, 1.5, 0, 1, 2, 3, 4, 6, 9];

/** The tier a v4 file stored, uncapped: a number above 0, else 0 (the rule for the v4 step). */
const tierStored = (tier: unknown) => (typeof tier === 'number' && tier > 0 ? tier : 0);

/** A train's mode, battery and the flag older trains had instead of a mode, as a file holds them. */
interface OldTrain {
  mode?: unknown;
  dynamic?: boolean;
  battery?: number;
  /** some of the fields the steps from v13, v16 and v17 fill, already held (RESUME_HELD, ...) */
  held?: Record<string, unknown>;
}
function genOldTrain(rng: Rng): OldTrain {
  const t: OldTrain = {};
  const mode = rng.pick(MODE_VALUES);
  if (mode !== undefined) t.mode = mode;
  if (rng.chance(0.5)) t.dynamic = rng.chance(0.5);
  if (rng.chance(0.6)) t.battery = rng.pick([0, rng.int(1, 60), rng.range(0, 60), 90]);
  if (rng.chance(0.3)) {
    t.held = {};
    for (const [key, values] of Object.entries({ ...RESUME_HELD, ...V17_HELD, ...V18_HELD }))
      if (rng.chance(0.5)) t.held[key] = rng.pick(values);
  }
  return t;
}
/**
 * `base` (a saved train) with the old train's mode, flag, battery and held fields, and no tanks
 * unless `tanks`.
 */
function withOld(base: object, t: OldTrain, tanks = true): Record<string, unknown> {
  const train = asStored(base) as Record<string, unknown> & { tanks?: Record<string, unknown> };
  delete train.mode;
  if ('mode' in t) train.mode = t.mode;
  if ('dynamic' in t) train.dynamic = t.dynamic;
  if (t.held) Object.assign(train, t.held);
  if (!tanks) delete train.tanks;
  else {
    train.tanks = train.tanks ?? { coal: 0, oil: 0, water: 0 };
    delete train.tanks.battery;
    if ('battery' in t) train.tanks.battery = t.battery;
  }
  return train;
}
/** An electric as the game saves it, with a battery cart, so the battery it loads with shows. */
function savedTrain(): Record<string, unknown> {
  const t = new Train([{ uid: 1, level: 1, def: locoDef('kando_v40') }], undefined, 1);
  t.wagons = [
    { uid: 2, def: wagonDef('battery_cart'), level: 1, cargo: null, amount: 0, origin: null },
  ];
  return asStored(t.toJSON()) as Record<string, unknown>;
}
type TrainJSON = ReturnType<Train['toJSON']>;

/** A station of `defId` with `rot` as its turn, or none. */
function stationOf(defId: string, rot: unknown, i = 0): StationJSON {
  const s: Record<string, unknown> = { id: i + 1, defId, name: `S ${i}`, x: i, y: i, level: 1 };
  s.storage = {};
  if (rot !== undefined) s.rot = rot;
  return s as unknown as StationJSON;
}

/** A level of `w` by `h` tiles as the editor saves one, stamped at 0 so nothing reads the clock. */
function levelWorldOf(w: number, h: number, seed = 5): WorldSpec {
  const level = {
    ...levelFromMap(emptyMap(seed, w, h), 'Test', 'test'),
    createdAt: 0,
    updatedAt: 0,
  };
  return { kind: 'level', seed, level };
}
const generatedWorldOf = (w: number, h: number, seed = 77): WorldSpec => ({
  kind: 'generated',
  seed,
  params: { ...DEFAULT_MAP_PARAMS, w, h },
});
/** A world of any size: generated, or a level no larger than a v4 build drew. */
function genWorld(rng: Rng): WorldSpec {
  const side = (max: number) => (rng.chance(0.5) ? 32 * rng.int(1, max / 32) : rng.int(1, max));
  if (rng.chance(0.75)) return generatedWorldOf(side(416), side(416), rng.int(0, 1e6));
  return levelWorldOf(side(160), side(160), rng.int(0, 1e6));
}
/**
 * The chunk grid of the map the game builds for `world`: a level's own map, and for a generated
 * world `emptyMap` of its size, which is how `generateMap` lays its grid (terrain is not needed).
 */
function gridOf(world: WorldSpec | undefined, seed: number): GameMap {
  if (world?.kind === 'level') return mapFromLevel(world.level);
  const p = { ...DEFAULT_MAP_PARAMS, ...world?.params };
  return emptyMap(world?.seed ?? seed, p.w, p.h);
}
/**
 * The chunks `tier` owns, found by growing rather than by measuring: the chunk holding the middle
 * of the start basin (`generateMap`'s start), then once per whole tier every chunk touching an
 * owned one, corners included.
 */
function ownedByGrowth(map: GameMap, tier: number): boolean[] {
  const regions = new RegionState(map);
  const rs = map.regionSize;
  const start = regions.regionIndex(
    (Math.floor((map.regionsX - 1) / 2) + 0.5) * rs,
    (Math.floor((map.regionsY - 1) / 2) + 0.5) * rs,
  );
  let owned = new Array<boolean>(map.regionsX * map.regionsY).fill(false);
  owned[start] = true;
  for (let ring = 1; ring <= tier && owned.includes(false); ring++) {
    const next = [...owned];
    owned.forEach((o, i) => {
      if (o) for (const n of regions.neighbours(i)) next[n] = true;
    });
    owned = next;
  }
  return owned;
}
/** A v4 file of `world` whose economy stored `tier`, or no tier at all. */
function v4File(world: WorldSpec, tier: unknown): SaveGame {
  const economy: Record<string, unknown> = { money: 1000, tickets: 0, granted: [] };
  if (tier !== undefined) economy.tier = tier;
  const seed = world.seed;
  return { ...oldestSave(), seed, version: 4, world, economy: economy as SaveGame['economy'] };
}
/** What a trade desk holds once it has loaded `trade`. */
function deskOf(trade: unknown) {
  const desk = new TradeDesk();
  desk.load(trade as Parameters<TradeDesk['load']>[0]);
  return desk.toJSON();
}

/**
 * A file of any version whose trains and stations have the shapes old builds wrote (old mode
 * names, the flag, no battery, no turn) and whose world is of any size.
 */
function genOldFile(rng: Rng): Record<string, unknown> {
  const file = genFile(rng);
  file.version = rng.int(SAVE_MIN_VERSION, SAVE_VERSION);
  file.trains = (file.trains as unknown[]).map((_, i) =>
    withOld({ id: i + 1 }, genOldTrain(rng), rng.chance(0.8)),
  );
  for (const s of file.stations as Record<string, unknown>[]) {
    const rot = rng.pick(ROT_VALUES);
    if (rot !== undefined) s.rot = rot;
  }
  if (rng.chance(0.5)) {
    const world = genWorld(rng);
    file.world = world;
    file.seed = world.seed;
  }
  return file;
}
/** Smaller old files: fewer fields and items, as `shrinkFile`, then shorter train and station lists. */
function* shrinkOldFile(file: Record<string, unknown>): Iterable<Record<string, unknown>> {
  yield* shrinkFile(file);
  for (const key of ['trains', 'stations'])
    for (const shorter of shrinkArray(file[key] as unknown[])) yield { ...file, [key]: shorter };
}

/** The fields each step fills, taken out of a copy of `file`; the rest is what the step must keep. */
function withoutFilled(from: number, file: unknown): unknown {
  const copy = asStored(file) as Record<string, unknown>;
  const trains = (copy.trains as unknown[]).filter(isObject);
  const top: Record<number, string[]> = {
    1: ['decor'],
    2: ['world'],
    3: ['buildings'],
    4: ['regions'],
    5: ['seasonOffset'],
    6: ['towns'],
    7: ['trade'],
    9: ['crafting'],
    19: ['roads'],
  };
  for (const key of top[from] ?? []) delete copy[key];
  if (from === 6) for (const s of (copy.stations as unknown[]).filter(isObject)) delete s.rot;
  // the modes were renamed while saves were v7: the steps from v6 and v7 both map them; the step
  // from v17 makes production and collection freight
  if (from === 6 || from === 7 || from === 17) for (const t of trains) delete t.mode;
  if (from === 9) for (const t of trains) if (isObject(t.tanks)) delete t.tanks.battery;
  for (const [step, defaults] of TRAIN_DEFAULTS)
    if (from === step) for (const t of trains) for (const key in defaults) delete t[key];
  if (from === 14) {
    for (const s of (copy.stations as unknown[]).filter(isObject)) delete s.work;
    for (const b of Array.isArray(copy.buildings) ? copy.buildings : [])
      if (Array.isArray(b)) b.length = Math.min(b.length, 5);
    const list = isObject(copy.houses) ? copy.houses.list : undefined;
    if (Array.isArray(list)) for (const h of list.filter(isObject)) delete h.work;
  }
  // the step from v18 starts a generated world's store of ground
  if (from === 18 && isObject(copy.world)) delete copy.world.chunks;
  if (from === 15)
    for (const b of Array.isArray(copy.buildings) ? copy.buildings : []) {
      if (!Array.isArray(b) || b.length < 4) continue;
      // what the step may add, taken off the end: rotation 0 in place of none, then the no-work
      // and level 1 it put before it; a value the file held is kept, and must be the same
      if (b.length >= 7 && b[6] === null) b[6] = 0;
      if (b.length === 7 && b[6] === 0) b.length = 6;
      if (b.length === 6 && b[5] === null) b.length = 5;
      if (b.length === 5 && b[4] === 1) b.length = 4;
    }
  return copy;
}

describe('the defaults the steps fill', () => {
  beforeEach(() => {
    resetTrainIds(1);
    resetStationIds(1);
    Object.assign(rules, DEFAULT_RULES);
  });

  it('load every train and station as they loaded before a step filled them', () => {
    // Before the steps filled them, no step touched a train or a station: Train.fromJSON mapped
    // the old route modes and filled the battery, Station.fromJSON the turn. Moving the defaults
    // into the steps may not change what loads. Train.fromJSON no longer maps or fills, so what
    // it did is written out here (`loadedBefore`) and every shape a build of a version wrote is
    // held to it: old mode names and a missing mode up to v7, where the modes were renamed, the
    // production and collection modes up to v17, where Freight replaced them, and a missing
    // battery up to v9, before the battery came. Station.fromJSON still fills the turn and is its
    // own oracle. The shapes are few, so every one is tried from every version, each failure
    // naming the one train or station.
    const track = new TrackGraph(8, 8);
    const base = savedTrain();
    const cap = Train.fromJSON(asStored(base) as TrainJSON, track).batteryCap;
    /** The mode and battery a stored train loads with once the steps have filled them. */
    const loadedBefore = (t: OldTrain) => {
      const m = t.mode;
      const old = typeof m === 'string' ? OLD_MODE_TO_NEW.get(m) : undefined;
      const mode = m
        ? (old ??
          (RETIRED_MODES.includes(m) ? 'freight' : ROUTE_MODES.includes(m) ? m : 'schedule'))
        : t.dynamic
          ? 'freight'
          : 'schedule';
      return { mode, battery: Math.min(cap, t.battery ?? 0) };
    };
    /** Could a build of `version` have written the train: modes and battery as it named them. */
    const wrote = (version: number, t: OldTrain) =>
      (version <= 7 ||
        ROUTE_MODES.includes(t.mode) ||
        (version <= 17 && RETIRED_MODES.includes(t.mode)) ||
        ODD_MODES.includes(t.mode)) &&
      (version <= 9 || t.battery !== undefined);
    const trains: OldTrain[] = [];
    for (const mode of MODE_VALUES)
      for (const dynamic of [undefined, true, false])
        for (const battery of [undefined, 0, 45, 90]) {
          const t: OldTrain = {};
          if (mode !== undefined) t.mode = mode;
          if (dynamic !== undefined) t.dynamic = dynamic;
          if (battery !== undefined) t.battery = battery;
          trains.push(t);
        }
    const stations = ROT_VALUES.flatMap((rot) =>
      ['farm', 'town', 'depot', 'lumber'].map((defId) => ({ defId, rot })),
    );
    for (let version = SAVE_MIN_VERSION; version <= SAVE_VERSION; version++) {
      const written = trains.filter((t) => wrote(version, t));
      const file: SaveGame = {
        ...oldestSave(),
        version,
        trains: written.map((t) => withOld(base, t)),
        stations: stations.map((s, i) => stationOf(s.defId, s.rot, i)),
      };
      const before = asStored(file) as SaveGame;
      const j = migrate(file);
      j.trains.forEach((after, i) => {
        const label = `v${version} train ${JSON.stringify(written[i])}`;
        const was = loadedBefore(written[i]);
        const now = Train.fromJSON(asStored(after) as TrainJSON, track);
        expect(now.mode, `${label}: the mode it loads with`).toBe(was.mode);
        expect(now.battery, `${label}: the battery it loads with`).toBe(was.battery);
        const stored = after as { mode?: unknown; tanks: { battery?: unknown } };
        if (
          (version <= 7 && !ODD_MODES.includes(written[i].mode)) ||
          RETIRED_MODES.includes(written[i].mode)
        )
          expect(stored.mode, `${label}: the mode the file now holds`).toBe(was.mode);
        if (version <= 9) expect(typeof stored.tanks.battery, label).toBe('number');
      });
      j.stations.forEach((after, i) => {
        const label = `v${version} station ${JSON.stringify(stations[i])}`;
        const was = Station.fromJSON(asStored(before.stations[i]) as StationJSON);
        expect(Station.fromJSON(asStored(after) as StationJSON).rot, label).toBe(was.rot);
        if (version <= 6) expect(after.rot, `${label}: the turn the file holds`).toBe(was.rot);
      });
    }
    // the battery comparison means something only when the train can hold a charge
    expect(
      Train.fromJSON(asStored(withOld(base, { battery: 45 })) as TrainJSON, track).battery,
    ).toBe(45);
  });

  it('bring a file of any version to this one with every default present, and keep what it had', () => {
    // Each field a step fills: kept where the file has it, the step's default where the file is
    // older than the step, and left out where the file is newer (only its own steps run).
    forAll(
      genOldFile,
      (file) => {
        const before = asStored(file) as Record<string, unknown>;
        const from = fromVersion(before.version);
        const read = readSaveText(JSON.stringify(file));
        if (!('save' in read)) throw new Error(`the file was refused as ${read.error}`);
        const save = read.save;
        expect(save.version).toBe(SAVE_VERSION);
        /** The field as the file had it, or as the step from `step` fills it, or still absent. */
        const field = (key: string, step: number, filled: (v: unknown) => void) => {
          if (key in before) expect(asStored(save[key]), key).toEqual(before[key]);
          else if (from <= step) filled(save[key]);
          else expect(key in save, `${key} from v${from}`).toBe(false);
        };
        const tier = tierStored((before.economy as Record<string, unknown>).tier);
        const owned = ownedByGrowth(gridOf(save.world, save.seed), tier);
        field('regions', 4, (v) => expect(v, 'regions').toEqual(owned));
        field('seasonOffset', 5, (v) => expect(v, 'seasonOffset').toBe(0));
        field('towns', 6, (v) => expect(v, 'towns').toEqual([]));
        field('roads', 19, (v) => expect(v, 'roads').toEqual([]));
        // the step to v12 restarts a desk's cycle: the rest of a desk the file had is kept
        const besideCycle = (desk: unknown) =>
          Object.entries(desk as object).filter(([k]) => k !== 'nextAt' && k !== 'driftDay');
        if ('trade' in before)
          expect(besideCycle(save.trade), 'trade').toEqual(besideCycle(before.trade));
        else field('trade', 7, (v) => expect(deskOf(v), 'trade').toEqual(deskOf(undefined)));

        // a file of any version comes back with each station at the turn it loads at, the one
        // Station.fromJSON gave what the file held (issue #227)
        const stations = before.stations as StationJSON[];
        save.stations.forEach((s, i) => {
          const rot = 'rot' in s ? s.rot : 'absent';
          expect(rot, `station ${i}`).toBe(
            Station.fromJSON(asStored(stations[i]) as StationJSON).rot,
          );
        });
        const trains = before.trains as Record<string, unknown>[];
        (save.trains as Record<string, unknown>[]).forEach((t, i) => {
          const was = trains[i];
          const mode = 'mode' in t ? t.mode : 'absent';
          const wasMode = 'mode' in was ? was.mode : 'absent';
          if (RETIRED_MODES.includes(was.mode) && from <= 17)
            expect(mode, `train ${i}: mode`).toBe('freight');
          else if (from > 7 || ROUTE_MODES.includes(was.mode) || ODD_MODES.includes(was.mode))
            expect(mode, `train ${i}: mode`).toBe(wasMode);
          else expect(ROUTE_MODES, `train ${i}: mode`).toContain(mode);
          for (const [step, defaults] of TRAIN_DEFAULTS)
            for (const [key, value] of Object.entries(defaults)) {
              if (key in was) expect(t[key], `train ${i}: ${key}`).toEqual(was[key]);
              else if (from <= step) expect(t[key], `train ${i}: ${key}`).toEqual(value);
              else expect(key in t, `train ${i}: ${key} from v${from}`).toBe(false);
            }
          expect(isObject(t.tanks), `train ${i}: tanks`).toBe(isObject(was.tanks));
          if (!isObject(t.tanks) || !isObject(was.tanks)) return;
          const battery = 'battery' in t.tanks ? t.tanks.battery : 'absent';
          const wasBattery = 'battery' in was.tanks ? was.tanks.battery : 'absent';
          if (from <= 9 && wasBattery === 'absent') expect(battery, `train ${i}: battery`).toBe(0);
          else expect(battery, `train ${i}: battery`).toBe(wasBattery);
        });

        // migrating again changes nothing: written back, the save reads as it was
        const again = readSaveText(JSON.stringify(save));
        expect('save' in again && asStored(again.save), 'read back').toEqual(asStored(save));
      },
      { shrink: shrinkOldFile },
    );
  });

  it('have each step fill only its own fields, and change nothing the second time', () => {
    // A step that only fills defaults leaves every other field alone, and finds nothing left to
    // fill when it runs again; a step that rewrote a value it should keep would not.
    forAll(
      (rng) => {
        const from = rng.pick([1, 2, 3, 4, 5, 6, 7, 9, 13, 14, 15, 16, 17, 18, 19]);
        const file: Record<string, unknown> = { ...genOldFile(rng), version: from };
        return { from, file };
      },
      ({ from, file }) => {
        const once = asStored(runStep(from, asStored(file) as SaveGame));
        const twice = asStored(runStep(from, asStored(once) as SaveGame));
        expect(twice, `the step from v${from}, run again`).toEqual(once);
        expect(withoutFilled(from, once), `the step from v${from}, beside its own fields`).toEqual(
          withoutFilled(from, file),
        );
      },
      {
        shrink: function* (c) {
          for (const file of shrinkOldFile(c.file))
            if (file.version === c.from) yield { ...c, file };
        },
      },
    );
  });

  // five generated maps of up to 160 tiles a side, their start chunk in three places, so three
  // river plans (#341), and five levels: about 0.8 s alone
  it('own, on every map a v4 build made, what the load code owned for the tier the file stored', () => {
    // v4 builds made square maps of 32 to 160 tiles in steps of 32 (`rules.mapSize`), generated or
    // drawn as a level, so a v4 file meets rings 0 to 2 only. Before the step filled the chunks,
    // applySave built `new RegionState(map, 0)` and called `applyTier` with the tier the economy
    // loaded. That is the oracle on odd grids, for every file the loader takes (a tier that is no
    // number is refused before any step runs); on even grids regionTierMap rounds the start chunk
    // away (issue #58), and there the step owns the start chunk's rings, as on every grid.
    for (const size of [32, 64, 96, 128, 160])
      for (const world of [generatedWorldOf(size, size), levelWorldOf(size, size)]) {
        const map =
          world.kind === 'level' ? mapFromLevel(world.level) : generateMap(77, world.params);
        for (const tier of TIER_VALUES) {
          const label = `${world.kind} ${size}×${size}, tier ${String(tier)}`;
          const j = migrate(v4File(world, tier));
          expect(j.regions, label).toEqual(ownedByGrowth(map, tierStored(tier)));
          const regions = new RegionState(map);
          regions.load(j.regions!);
          expect(regions.unlocked, `${label}: the list the map takes`).toEqual(j.regions);
          const read = readSaveText(JSON.stringify(v4File(world, tier)));
          expect('save' in read, `${label}: loads`).toBe(typeof tier === 'number' && !isNaN(tier));
          if (!('save' in read) || map.regionsX % 2 === 0) continue;
          expect(read.save.regions, `${label}: as read`).toEqual(j.regions);
          const economy = new Economy();
          economy.load(read.save.economy);
          const onLoad = new RegionState(map, 0);
          onLoad.applyTier(economy.tier);
          expect(j.regions, `${label}: what applySave owned`).toEqual(onLoad.unlocked);
        }
      }
  }, 15_000);

  it('own the start chunk and the rings of the stored tier, on a world of any size', () => {
    // Past the sizes v4 builds made, the step follows its own rule: the tier the file stored,
    // uncapped, in whole Chebyshev rings around the chunk map generation starts in, on the grid
    // of the map the world builds, so the map takes the list on load.
    forAll(
      (rng) => ({ world: genWorld(rng), tier: rng.pick(TIER_VALUES) }),
      ({ world, tier }) => {
        const j = migrate(v4File(world, tier));
        const map = gridOf(world, 0);
        expect(j.regions).toEqual(ownedByGrowth(map, tierStored(tier)));
        const regions = new RegionState(map);
        regions.load(j.regions!);
        expect(regions.unlocked, 'the list the map takes').toEqual(j.regions);
      },
      {
        shrink: function* (c) {
          if (typeof c.tier === 'number' && Number.isInteger(c.tier))
            for (const tier of shrinkInt(c.tier)) yield { ...c, tier };
          if (c.world.kind !== 'generated') return;
          const { w, h } = c.world.params;
          for (const n of shrinkInt(w, 32)) yield { ...c, world: generatedWorldOf(n, h) };
          for (const n of shrinkInt(h, 32)) yield { ...c, world: generatedWorldOf(w, n) };
        },
      },
    );
  });
});

// ------------------------------------------------------------------ the ground a save stores
/**
 * A generator unlike generateMap and unlike every other salt: each plane is hashed from the world
 * tile, terrain and biome in patches of 8 tiles a side. Prop offsets are whole 256ths of a tile,
 * so a chunk stores them exactly.
 */
function hashedGround(salt: number): MapGenerator {
  return (seed, params) => {
    const p = { ...DEFAULT_MAP_PARAMS, ...params };
    const m = emptyMap(seed, p.w, p.h, Terrain.Grass, p.originX ?? 0, p.originY ?? 0);
    for (let y = 0; y < m.h; y++)
      for (let x = 0; x < m.w; x++) {
        const wx = x + m.originX;
        const wy = y + m.originY;
        const at = (k: number) => hash2(wx, wy, salt * 8 + k);
        const i = y * m.w + x;
        m.terrain[i] = Math.floor(hash2(wx >> 3, wy >> 3, salt * 8) * 16);
        m.biome[i] = Math.floor(hash2(wx >> 3, wy >> 3, salt * 8 + 1) * 16);
        m.variant[i] = Math.floor(at(2) * 4);
        if (at(3) < 0.05)
          m.props.set(i, [
            {
              kind: PROP_KINDS[Math.floor(at(4) * PROP_KINDS.length)],
              variant: Math.floor(at(5) * 8),
              ox: Math.floor(at(6) * 200 - 100) / 256,
              oy: Math.floor(at(7) * 200 - 100) / 256,
            },
          ]);
      }
    return m;
  };
}
/** A generator that must not run: every chunk the map covers is stored. */
const noGround: MapGenerator = () => {
  throw new Error('generated a chunk that is stored');
};
/** The keys of every chunk a generated world's map covers, in rows. */
const groundKeys = (w: GeneratedWorld) =>
  mapChunks({ ...DEFAULT_MAP_PARAMS, ...w.params }).map(({ cx, cy }) => chunkKey(cx, cy));
/** Where two maps of one frame first differ, every plane exactly; null when they do not. */
function firstPlaneDifference(a: GameMap, b: GameMap): string | null {
  const frame = (m: GameMap) => [m.w, m.h, m.originX, m.originY].join(' ');
  if (frame(a) !== frame(b)) return `frame ${frame(a)} against ${frame(b)}`;
  const same = (p: PropInstance, q: PropInstance) =>
    p.kind === q.kind && p.variant === q.variant && p.ox === q.ox && p.oy === q.oy;
  for (let i = 0; i < a.w * a.h; i++) {
    const where = () => `tile (${i % a.w}, ${Math.floor(i / a.w)})`;
    if (a.terrain[i] !== b.terrain[i]) return `terrain at ${where()}`;
    if (a.biome[i] !== b.biome[i]) return `biome at ${where()}`;
    if (a.variant[i] !== b.variant[i]) return `variant at ${where()}`;
    const pa = a.props.get(i) ?? [];
    const pb = b.props.get(i) ?? [];
    if (pa.length !== pb.length || pa.some((p, k) => !same(p, pb[k])))
      return `props at ${where()}: ${JSON.stringify(pa)} against ${JSON.stringify(pb)}`;
  }
  return null;
}
/** The save text the game writes from a loaded save: its parts at this version, no load notes. */
function writtenBack(save: SaveGame): string {
  const parts: Partial<SaveGame> = { ...save };
  delete parts.loadedFrom;
  delete parts.migrationNotes;
  return JSON.stringify(buildSave(parts as SaveParts, {}, 0));
}
/** A value as stored, with a generated world's ground taken out. */
function withoutGround(v: unknown): unknown {
  const copy = asStored(v) as Record<string, unknown>;
  if (isObject(copy.world)) delete copy.world.chunks;
  return copy;
}
/**
 * What the start-up pass may make of a stored text: the file as it was, its ground added; a file
 * from before world descriptions given the world its load builds.
 */
function fileWithWorld(raw: string): unknown {
  const was = JSON.parse(raw) as Record<string, unknown>;
  return { ...was, world: isObject(was.world) ? was.world : parseSave(raw)!.world };
}

describe('the ground of a file of any version', () => {
  let store: MemoryStorage;
  beforeEach(() => {
    Object.assign(rules, DEFAULT_RULES);
    store = new MemoryStorage();
    vi.stubGlobal('localStorage', store);
  });
  afterEach(() => vi.unstubAllGlobals());

  // 100 files of every version, maps up to 416 tiles a side built twice: about 1.1 s alone
  it('is generated once on its first load, and read from the store alone once the save is written', () => {
    let generated = 0;
    forAll(
      genOldFile,
      (file) => {
        const from = fromVersion(file.version);
        const save = parseSave(JSON.stringify(file))!;
        const world = save.world;
        if (world?.kind !== 'generated') {
          expect(world && 'chunks' in world, 'a level stores no chunks').toBeFalsy();
          return;
        }
        // the step from v18 starts the store empty; a file of a later version without one has none
        if (from <= 18) expect(world.chunks, `from v${from}`).toEqual({});
        const calls: unknown[] = [];
        const first = groundOf(world, (s, p) => {
          calls.push(p);
          return hashedGround(1)(s, p);
        });
        expect(calls).toHaveLength(1);
        expect(first.added).toEqual(groundKeys(world));
        expect(first.unreadable).toEqual([]);
        generated++;
        // the game writes the save at once; its next load reads the same texts and nothing else
        const again = parseSave(writtenBack(save))!;
        expect(again.loadedFrom).toBeUndefined();
        const stored = again.world as GeneratedWorld;
        expect(JSON.stringify(stored.chunks)).toBe(JSON.stringify(world.chunks));
        const second = groundOf(stored, noGround);
        expect(second.added).toEqual([]);
        expect(second.unreadable).toEqual([]);
        const where = firstPlaneDifference(second.map, first.map);
        if (where) throw new Error(`the second load differs: ${where}`);
      },
      { shrink: shrinkOldFile, shrinkBudget: 300 },
    );
    expect(generated).toBeGreaterThan(0);
  }, 25_000);

  // 100 files of every version, maps up to 416 tiles a side given their ground and read back:
  // about 1.2 s alone
  it('is added by the start-up pass to a stored file of any version, and nothing else of it changes', () => {
    let grounded = 0;
    forAll(
      genOldFile,
      (file) => {
        const raw = JSON.stringify(file);
        const save = parseSave(raw)!;
        const chains: unknown[] = [];
        const out = withGround(raw, (s) => {
          chains.push(s.supply);
          return hashedGround(2);
        });
        const world = save.world;
        if (world?.kind !== 'generated') {
          expect(out).toBeNull();
          expect(chains).toEqual([]);
          return;
        }
        expect(out, 'a generated world with no ground stored is given it').not.toBeNull();
        grounded++;
        // the generator is the one of the save's own chain
        expect(chains).toEqual([save.supply]);
        // only the ground is new: the version, the time stamp and every other field stay
        const now = JSON.parse(out!) as { world?: GeneratedWorld };
        expect(withoutGround(now)).toEqual(withoutGround(fileWithWorld(raw)));
        expect(isObject(now.world?.chunks), 'the file holds its ground').toBe(true);
        const ground = now.world!.chunks!;
        expect(Object.keys(ground)).toEqual(groundKeys(world));
        // run again, the pass finds nothing to add and generates nothing
        expect(withGround(out!, () => noGround)).toBeNull();
        // the file loads as it did, from the same version with the same notes, now with its ground
        const loaded = parseSave(out!)!;
        expect(withoutGround(loaded)).toEqual(withoutGround(save));
        expect((loaded.world as GeneratedWorld).chunks).toEqual(ground);
        // read from the store alone, as the generator the pass was given made it
        const built = groundOf(loaded.world as GeneratedWorld, noGround);
        expect(built.added).toEqual([]);
        const made = hashedGround(2)(world.seed, { ...DEFAULT_MAP_PARAMS, ...world.params });
        const where = firstPlaneDifference(built.map, made);
        if (where) throw new Error(`the stored ground differs: ${where}`);
        // and the lists of saves show it as they showed the file before
        const listed = () => [continueMeta(), listSlots()];
        store.items.set(SAVE_KEY, raw);
        store.items.set(SLOTS_KEY, JSON.stringify({ a: raw }));
        const shown = listed();
        store.items.set(SAVE_KEY, out!);
        store.items.set(SLOTS_KEY, JSON.stringify({ a: out }));
        expect(listed()).toEqual(shown);
      },
      { shrink: shrinkOldFile, shrinkBudget: 300 },
    );
    expect(grounded).toBeGreaterThan(0);
  }, 25_000);

  // 40 storages of up to four saves of every version: about 0.6 s alone
  it('is given at start-up to Continue and every named save that lacks it, each once', () => {
    let frozenAll = 0;
    forAll(
      (rng) => ({
        continued: rng.chance(0.7) ? genOldFile(rng) : null,
        slots: Array.from({ length: rng.int(0, 3) }, () => genOldFile(rng)),
        junk: rng.chance(0.3),
      }),
      (c) => {
        store.items.clear();
        const slots: Record<string, string> = {};
        c.slots.forEach((f, i) => (slots[`save ${i + 1}`] = JSON.stringify(f)));
        if (c.junk) slots.junk = '{oops';
        store.items.set(SLOTS_KEY, JSON.stringify(slots));
        const continued = c.continued ? JSON.stringify(c.continued) : null;
        if (continued !== null) store.items.set(SAVE_KEY, continued);
        /** whether the pass has ground to add to a stored text: a whole save of a generated world */
        const lacking = (raw: string) => parseSave(raw)?.world?.kind === 'generated';
        const texts = [...(continued === null ? [] : [continued]), ...Object.values(slots)];
        const frozen = texts.filter(lacking).length;
        expect(freezeStoredSaves(() => hashedGround(3))).toEqual({
          ran: true,
          frozen,
          refused: 0,
          tooLarge: 0,
        });
        frozenAll += frozen;
        expect(store.items.get(GROUND_KEY)).toBe(String(SAVE_VERSION));
        // each text the pass had ground for holds it now and nothing else new; the rest as they were
        // the table as the pass left it: packed when the pass wrote it
        const after = Object.fromEntries(
          Object.entries(JSON.parse(store.items.get(SLOTS_KEY)!) as Record<string, string>).map(
            ([n, v]) => [n, unpackText(v)!],
          ),
        );
        expect(Object.keys(after)).toEqual(Object.keys(slots));
        const pairs: [string, string, string][] = Object.entries(slots).map(([n, raw]) => [
          n,
          raw,
          after[n],
        ]);
        if (continued !== null) pairs.push(['Continue', continued, store.items.get(SAVE_KEY)!]);
        for (const [name, raw, now] of pairs) {
          if (!lacking(raw)) {
            expect(now, name).toBe(raw);
            continue;
          }
          expect(withoutGround(JSON.parse(now)), name).toEqual(withoutGround(fileWithWorld(raw)));
          const world = parseSave(now)!.world as GeneratedWorld;
          expect(Object.keys(world.chunks!), name).toEqual(groundKeys(world));
        }
        // once only: the next start generates nothing and writes nothing
        const writes = store.writes;
        expect(freezeStoredSaves(() => noGround)).toEqual({
          ran: false,
          frozen: 0,
          refused: 0,
          tooLarge: 0,
        });
        expect(store.writes).toBe(writes);
      },
      { seeds: Array.from({ length: 40 }, (_, i) => i + 1) },
    );
    expect(frozenAll).toBeGreaterThan(0);
  }, 15_000);
});

describe('v22 to v23', () => {
  it('gives every train of an older save the first colour, and no more than that', () => {
    const file = {
      ...oldestSave(),
      version: 22,
      trains: [{ id: 3, name: 'Rocket 3' }, 'not a train'],
    } as SaveGame;
    const j = runStep(22, file);
    expect(j.trains).toEqual([{ id: 3, name: 'Rocket 3', colour: 0 }, 'not a train']);
  });

  it('keeps a colour a file already holds', () => {
    const file = { ...oldestSave(), version: 22, trains: [{ id: 3, colour: 4 }] } as SaveGame;
    expect(runStep(22, file).trains).toEqual([{ id: 3, colour: 4 }]);
  });

  it("a train keeps its colour through a save, a later build's too; what is none is the first", () => {
    const track = new TrackGraph(8, 8);
    const t = new Train([{ uid: 1, level: 1, def: locoDef('f7') }]);
    t.colour = 3;
    const json = JSON.parse(JSON.stringify(t.toJSON()));
    const load = (colour: unknown) =>
      Train.fromJSON({ ...json, colour: colour as number }, track).colour;
    expect(load(3)).toBe(3);
    expect(load(99)).toBe(99);
    expect(shownTrainColour(load(99))).toBe(0);
    for (const none of [undefined, null, -1, 1.5, 'red']) expect(load(none), String(none)).toBe(0);
  });

  it('reaches a train of the oldest save, through the whole chain', () => {
    const file = { ...oldestSave(), trains: [{ id: 3, name: 'Rocket 3' }] };
    const [train] = migrate(file as SaveGame).trains as { colour: number }[];
    expect(train.colour).toBe(0);
    expect(isTrainColour(train.colour)).toBe(true);
  });
});

describe('v31 to v32', () => {
  it('makes an older game Normal, and keeps its production chain', () => {
    const file = { ...oldestSave(), version: 31, supply: 'simple' } as SaveGame;
    delete (file as Partial<SaveGame>).mode;
    const j = runStep(31, file);
    expect(j.mode).toBe('normal');
    expect(j.supply).toBe('simple');
  });

  it('keeps a mode a file already holds', () => {
    const file = { ...oldestSave(), version: 31, mode: 'hard' } as SaveGame;
    expect(runStep(31, file).mode).toBe('hard');
  });

  it('reaches a game of the oldest save, through the whole chain', () => {
    const file = { ...oldestSave() } as Partial<SaveGame>;
    delete file.mode;
    const j = migrate(file as SaveGame);
    expect(j.mode).toBe('normal');
    expect(j.supply).toBe('simple');
  });
});

describe('a half-built construction site', () => {
  it('keeps its delivered goods through a save: station, works and house', () => {
    const w = simWorld({ terrain: 'grass', size: 64, sites: true });
    w.regions.unlocked.fill(true);
    w.economy.tier = 5;
    const d = station(w, 'depot', 30, 30);
    const store = w.stores.byKey(`st:${d.id}`)!;
    store.amounts.set('wood', 999);
    store.amounts.set('stone', 999);
    const b = w.builder.placeBuilding(34, 36, 'windmill', 1)!;
    const h = w.builder.placeDecor(40, 36, 'townhouse', 0)!;
    w.builder.tickWorks(rules.daySeconds / 4);
    w.houses.tickWorks(rules.daySeconds / 4);
    const house = w.houses.at(h.x, h.y)!;
    expect(b.work?.site?.got).not.toEqual({});

    const back = buildingFromJSON(buildingToJSON(b));
    expect(back.work?.site?.got).toEqual(b.work!.site!.got);
    expect(back.work?.site?.need).toEqual(b.work!.site!.need);

    const j = JSON.parse(JSON.stringify(w.houses.toJSON())) as HousesJSON;
    const was = structuredClone(house.work);
    delete house.work;
    w.houses.load(j);
    expect(w.houses.at(h.x, h.y)?.work).toEqual(was);
  });

  it('keeps a depot waiting on its site', () => {
    const w = simWorld({ terrain: 'grass', size: 64, sites: true });
    w.regions.unlocked.fill(true);
    const s = station(w, 'depot', 30, 30);
    s.work = startSite(1, { wood: 10 });
    s.work.site!.got.wood = 4;
    const back = Station.fromJSON(JSON.parse(JSON.stringify(s.toJSON())));
    expect(back.work?.site?.got).toEqual({ wood: 4 });
  });
});

describe('v27 to v28', () => {
  it('starts the landmarks empty, with the mark that the first load rolls none', () => {
    const j = runStep(27, { ...oldestSave(), version: 27 });
    expect(j.landmarks).toEqual({ nextId: 1, items: [], skipRoll: true });
  });

  it('keeps landmarks a file already holds', () => {
    const landmarks = { nextId: 3, items: [] };
    const file = { ...oldestSave(), version: 27, landmarks } as SaveGame;
    expect(runStep(27, file).landmarks).toBe(landmarks);
  });

  it('reaches every version before it, the oldest included, with the mark', () => {
    for (let version = SAVE_MIN_VERSION; version <= 27; version++) {
      const j = migrate({ ...oldestSave(), version });
      expect(j.landmarks, `from v${version}`).toEqual({ nextId: 1, items: [], skipRoll: true });
      expect(j.version).toBe(SAVE_VERSION);
    }
  });

  it('writes a file of the current version with what it holds, and reads it back as it was', () => {
    const items = [
      {
        id: 4,
        def: 'inverted_manor',
        x: 9,
        y: 11,
        region: [0, 1] as [number, number],
        stage: 'salvaged' as const,
        path: 'salvage' as const,
        paid: true as const,
      },
    ];
    const parts = { ...fullParts(), landmarks: { nextId: 5, items } };
    const text = JSON.stringify(buildSave(parts));
    const back = parseSave(text)!;
    expect(back.version).toBe(SAVE_VERSION);
    expect(back.landmarks).toEqual({ nextId: 5, items });
  });
});

describe('v28 to v29', () => {
  it('turns a wood burner into a coal burner with the same energy, and no more than that', () => {
    const tanks = { coal: 12.5, oil: 0, water: 30, battery: 0, kind: 'wood', pref: 'wood' };
    const file = {
      ...oldestSave(),
      version: 28,
      trains: [{ id: 3, tanks }, 'not a train'],
    } as SaveGame;
    expect(runStep(28, file).trains).toEqual([
      { id: 3, tanks: { coal: 12.5, oil: 0, water: 30, battery: 0 } },
      'not a train',
    ]);
  });

  it('tells the player so', () => {
    const step = MIGRATIONS.find((m) => m.from === 28)!;
    expect(step.note).toContain('wood');
    expect(step.quiet).toBeFalsy();
  });

  it('a train loaded from such a file burns coal', () => {
    const track = new TrackGraph(8, 8);
    const t = new Train([{ uid: 1, level: 1, def: locoDef('general') }]);
    t.coal = 7;
    const json = JSON.parse(JSON.stringify(t.toJSON()));
    expect(json.tanks).not.toHaveProperty('kind');
    expect(json.tanks).not.toHaveProperty('pref');
    expect(Train.fromJSON(json, track).coal).toBe(7);
  });
});

describe('v29 to v30', () => {
  /** A save of v29: track without health, and no wear block. */
  const v29 = (): SaveGame => ({
    ...oldestSave(),
    version: 29,
    track: [
      [4, 8, 'straight', 1, 'branch'],
      [12, 8, 'crossing', 0, 'narrow', 'branch'],
    ],
  });

  it('loads a v29 save with full track and clear flags', () => {
    const j = migrate(v29());
    expect(j.version).toBe(SAVE_VERSION);
    expect(j.wear).toEqual({ degraded: false, unusable: false });
    // no piece has a health to keep: all come back full
    const g = new TrackGraph(32, 32);
    for (const t of j.track) g.placeTuple(t);
    for (const t of g.tiles()) expect(t.piece.wear.health).toBe(1);
  });

  it('records its note', () => {
    expect(MIGRATIONS.find((m) => m.from === 29)!.note).toMatch(/full health/);
  });

  it('keeps a wear block a v30 file already has', () => {
    const j = migrate({ ...v29(), version: 30, wear: { degraded: true, unusable: true } });
    expect(j.wear).toEqual({ degraded: true, unusable: true });
  });

  it('keeps health and the flags through a round trip', () => {
    const g = new TrackGraph(32, 32);
    g.place(4, 8, 'straight', 1, 'branch');
    g.place(8, 8, 'curve', 0, 'main');
    // a crossing whose second line is its first: its 7th element must stay in place
    g.place(12, 8, 'crossing', 0, 'branch');
    g.get(8, 8)!.wear.health = 0.5;
    g.get(12, 8)!.wear.health = 0.125;
    const parts = { ...fullParts(), track: g.tuples(), wear: { degraded: true, unusable: false } };
    const read = readSaveText(JSON.stringify(buildSave(parts)));
    if (!('save' in read)) throw new Error(read.error);
    expect(read.save.wear).toEqual({ degraded: true, unusable: false });
    const back = new TrackGraph(32, 32);
    for (const t of read.save.track) back.placeTuple(t);
    expect(back.get(4, 8)!.wear.health).toBe(1);
    expect(back.get(8, 8)!.wear.health).toBe(0.5);
    expect(back.get(12, 8)!.wear.health).toBe(0.125);
    expect(back.get(12, 8)!.cls2).toBe('branch');
  });

  it('keeps the health of a stored piece through the steps that rewrite track', () => {
    const worn: TrackTuple[] = [
      [2, 2, 'straight', 1, 'branch', null, 0.3],
      [5, 5, 'crossing', 0, 'regular' as never, 'regular' as never, 0.6],
      [7, 7, 'curve', 0, 'regular' as never, null, 0.9],
    ];
    expect(convertOneTileRegular(worn).map((t) => t[6])).toEqual([0.3, 0.6, 0.9]);
    expect(liftLegacyTrack(worn).map((t) => t[6])).toEqual([0.3, 0.6, 0.9]);
  });
});

describe('v32 to v33', () => {
  it('adds only the fresh situations part', () => {
    const file = { ...oldestSave(), version: 32 } as SaveGame;
    const before = { ...file };
    const j = runStep(32, file);
    expect(j.situations).toEqual({
      nextCheck: 0,
      lastStarted: {},
      lastAny: null,
      nextUid: 1,
      running: [],
      pending: [],
      chained: [],
      lingering: [],
      weatherHold: null,
    });
    for (const k of Object.keys(before)) expect(j[k]).toBe((before as SaveGame)[k]);
  });

  it('keeps a situations block a file already has, and knows the key', () => {
    const situations = { nextCheck: 3 };
    const file = { ...oldestSave(), version: 32, situations } as unknown as SaveGame;
    expect(runStep(32, file).situations).toBe(situations);
    expect(KNOWN_SAVE_KEYS.has('situations')).toBe(true);
  });
});

describe('v30 to v31', () => {
  it('adds only the events defaults', () => {
    const file = { ...oldestSave(), version: 30 } as SaveGame;
    const before = { ...file };
    const j = runStep(30, file);
    expect(j.events).toEqual({
      nextCheck: 0,
      lastFired: {},
      lastAny: null,
      open: null,
      modifiers: [],
    });
    for (const k of Object.keys(before)) expect(j[k]).toBe((before as SaveGame)[k]);
  });

  it('keeps an events block a file already has', () => {
    const events = { nextCheck: 3, lastFired: {}, lastAny: null, open: null, modifiers: [] };
    const file = { ...oldestSave(), version: 30, events } as SaveGame;
    expect(runStep(30, file).events).toBe(events);
  });

  it('knows the events key', () => {
    expect(KNOWN_SAVE_KEYS.has('events')).toBe(true);
  });
});

describe('v33 to v34', () => {
  it('adds only the contract streak, as 0', () => {
    const file = {
      ...oldestSave(),
      version: 33,
      contracts: { contracts: [], stats: { completed: 4, failed: 1 } },
    } as unknown as SaveGame;
    const j = runStep(33, file);
    expect(j.contracts).toEqual({ contracts: [], stats: { completed: 4, failed: 1, streak: 0 } });
    expect(MIGRATIONS.find((m) => m.from === 33)).toBeDefined();
  });

  it('keeps a streak a file already has, and a file with no contracts block as it is', () => {
    const had = {
      ...oldestSave(),
      version: 33,
      contracts: { contracts: [], stats: { completed: 9, failed: 0, streak: 7 } },
    } as unknown as SaveGame;
    expect((runStep(33, had).contracts as { stats: { streak: number } }).stats.streak).toBe(7);
    const bare = { ...oldestSave(), version: 33 } as SaveGame;
    expect(runStep(33, bare).contracts).toEqual(bare.contracts);
  });

  it('tells the player: the fines it brings hold for the contracts the file has active', () => {
    const j = migrate({ ...oldestSave(), version: 33 } as SaveGame);
    expect(j.loadedFrom).toBe(33);
    expect(j.migrationNotes?.[0]).toMatch(/deadline costs far more.*already taken/);
  });
});
