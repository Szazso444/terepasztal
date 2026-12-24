import { describe, it, expect, afterEach, beforeAll, vi } from 'vitest';
import { packText, unpackText, isPacked, packedNote } from './saveText';
import {
  SAVE_KEY,
  SAVE_VERSION,
  SLOTS_KEY,
  buildSave,
  continueMeta,
  deleteSlot,
  freezeStoredSaves,
  listSlots,
  readSave,
  readSaveText,
  readSlot,
  slotRefusal,
  storedRefusal,
  writeSave,
  writeSlot,
  type SaveGame,
  type SaveParts,
} from './save';
import { Train } from './trains';
import { generatorOf, groundOf } from './ground';
import { findPath, type PathSegment } from '../world/pathfinding';
import type { TrackGraph } from '../world/track';
import type { GameMap } from '../world/tiles';
import { Dir } from '../engine/iso';
import { Rng } from '../engine/rng';
import { content } from '../data/content';
import { mapParams, simWorld } from '../testing/simWorld';

vi.mock('../engine/audio', () => ({ sfx: vi.fn() }));

/** How many packed texts have been unpacked in full. */
const unpacked = vi.hoisted(() => ({ full: 0 }));
vi.mock('./saveText', async (importOriginal) => {
  const real = await importOriginal<typeof import('./saveText')>();
  return {
    ...real,
    unpackText: (stored: string) => {
      if (real.isPacked(stored)) unpacked.full++;
      return real.unpackText(stored);
    },
  };
});

/** An in-memory `localStorage` that counts keys and values against a quota, as a browser does. */
class MemoryStorage {
  items = new Map<string, string>();
  calls = 0;
  /** the `setItem` calls, counted from 0, that throw */
  fails: (call: number) => boolean = () => false;
  constructor(public quota = Infinity) {}
  getItem(k: string) {
    return this.items.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    if (this.fails(this.calls++)) throw new Error('QuotaExceededError');
    let size = k.length + v.length;
    for (const [key, held] of this.items) if (key !== k) size += key.length + held.length;
    if (size > this.quota) throw new Error('QuotaExceededError');
    this.items.set(k, v);
  }
  removeItem(k: string) {
    this.items.delete(k);
  }
  used() {
    let size = 0;
    for (const [k, v] of this.items) size += k.length + v.length;
    return size;
  }
}
function use(store = new MemoryStorage()) {
  vi.stubGlobal('localStorage', store);
  return store;
}
afterEach(() => vi.unstubAllGlobals());

const roundTrip = (text: string, where = '') => {
  const packed = packText(text);
  expect(isPacked(packed)).toBe(true);
  // nothing a store may alter: from a space up to 0x801F, so no surrogate
  for (let i = 0; i < packed.length; i++) {
    const c = packed.charCodeAt(i);
    if (c < 0x20 || c > 0x801f) throw new Error(`${where}: character ${c} at ${i}`);
  }
  // not `toBe`: a failure would print both texts
  expect(unpackText(packed) === text, `${where}: read back differs`).toBe(true);
  return packed;
};

describe('packText', () => {
  it('gives every string back code unit for code unit', () => {
    const rng = new Rng(7);
    const alphabets: (() => number)[] = [
      () => rng.int(0x30, 0x39),
      () => rng.int(0x20, 0x7e),
      () => rng.int(0, 0xffff),
      () => rng.int(0xd800, 0xdfff),
      () => rng.pick([0x7f, 0x80, 0x7ff, 0x800, 0xd7ff, 0xffff, 0x151, 0x171]),
    ];
    for (let n = 0; n < 300; n++) {
      const own = rng.pick(alphabets);
      const length = rng.int(0, n % 10 === 0 ? 5000 : 60);
      let text = '';
      while (text.length < length) {
        // some of the text repeats earlier text, near and far, so that copies are made
        if (text && rng.chance(0.2)) {
          const from = rng.int(0, text.length - 1);
          text += text.slice(from, from + rng.int(1, 600));
        } else text += String.fromCharCode(rng.chance(0.9) ? own() : rng.int(0, 0xffff));
      }
      roundTrip(text, `case ${n}`);
    }
  });

  it('gives back the empty text, single characters, lone surrogates and names', () => {
    for (const text of [
      '',
      'a',
      'aaaa',
      '\0',
      '\ud800',
      '\udc00x\ud800',
      '🚂 Árvíztűrő tükörfúrógép, 機関車',
      JSON.stringify({ name: 'Győr \ud83d', n: 1 / 3 }),
    ])
      roundTrip(text, JSON.stringify(text));
  });

  it('gives back huge texts: long runs, many blocks, matches at every distance', () => {
    roundTrip('x'.repeat(3_000_000), 'one run');
    const rng = new Rng(11);
    const noise = Array.from({ length: 300_000 }, () => String.fromCharCode(rng.int(0, 0xffff)));
    const block = noise.join('');
    roundTrip(block + block.slice(0, 100_000) + block, 'noise and far copies');
  }, 30_000);

  it('refuses a text cut short or with a bit flipped', () => {
    const text = JSON.stringify({ seed: 1, list: Array.from({ length: 400 }, (_, i) => i / 7) });
    const packed = roundTrip(text);
    for (let length = 4; length < packed.length; length++)
      expect(unpackText(packed.slice(0, length)), `cut to ${length}`).toBeNull();
    expect(unpackText(packed + ' ')).toBeNull();
    for (let i = 4; i < packed.length; i++)
      for (const bit of [0, 7, 15]) {
        const c = String.fromCharCode(packed.charCodeAt(i) ^ (1 << bit));
        const flipped = packed.slice(0, i) + c + packed.slice(i + 1);
        expect(unpackText(flipped), `bit ${bit} of ${i}`).toBeNull();
      }
  });

  it('keeps a note in the head, read without unpacking and covered by the checksum', () => {
    const text = JSON.stringify({ seed: 1 });
    const note = '[38,1,"Győr"]';
    const packed = packText(text, note);
    unpacked.full = 0;
    expect([packedNote(packed), packedNote(packText(text))]).toEqual([note, '']);
    expect(unpacked.full).toBe(0);
    expect(unpackText(packed)).toBe(text);
    for (let i = 4; i < packed.length; i++) {
      const flipped =
        packed.slice(0, i) + String.fromCharCode(packed.charCodeAt(i) ^ 1) + packed.slice(i + 1);
      expect(packedNote(flipped), `note of a flip at ${i}`).toBeNull();
      expect(unpackText(flipped), `text of a flip at ${i}`).toBeNull();
      expect(packedNote(packed.slice(0, i)), `note cut to ${i}`).toBeNull();
    }
    expect(packedNote(text)).toBeNull();
  });

  it('leaves a text it did not pack as it is', () => {
    expect(unpackText('{"seed":1}')).toBe('{"seed":1}');
    expect(unpackText('')).toBe('');
  });
});

// ------------------------------------------------------------------ a late game's save

/** Trains of the late save, each on a line of its own: this many give over a million characters. */
const TRAINS = 22;

/**
 * A late save made by running trains: nested lines that each run east, curve and run south, a
 * diesel and six to ten boxcars on each, stepped at a sixtieth of a second until their trails are
 * laid, with the ground of a generated map.
 */
function lateSave(): SaveGame {
  const w = simWorld({ size: 160, terrain: 'grass' });
  const locos = ['f7', 'm62', 'sd40'].map((id) => content.locomotives.find((d) => d.id === id)!);
  const wagon = content.wagons.find((d) => d.id === 'boxcar')!;
  /** What a test drives a train with directly, as src/testing/trafficScenario.ts does. */
  type Driven = {
    trackVersion: number;
    setPath(path: PathSegment[], map: GameMap, track: TrackGraph): void;
  };
  for (let k = 0; k < TRAINS; k++) {
    const y = 6 + 3 * k;
    const x = 150 - 3 * k;
    for (let i = 2; i < x; i++) w.track.place(i, y, 'straight', 1);
    w.track.place(x, y, 'curve', 2);
    for (let j = y + 2; j <= 156; j++) w.track.place(x + 1, j, 'straight', 0);
  }
  for (let k = 0; k < TRAINS; k++) {
    const y = 6 + 3 * k;
    const x = 150 - 3 * k;
    const def = locos[k % locos.length];
    const train = new Train([{ uid: 1000 + k, def, level: 0 }], `Vonat ${k + 1}`, k + 1);
    // trains of different lengths and loads pull away differently, so their trails differ
    train.wagons = Array.from({ length: 6 + (k % 5) }, (_, i) => ({
      uid: 2000 + 16 * k + i,
      def: wagon,
      level: 0,
      cargo: null,
      amount: (k * 7 + i) % 11,
      origin: null,
    }));
    // the longer the run to the curve, the earlier: some stand on it, some on either side
    const head = Math.max(14, x - 5 - k);
    if (!train.spawnAt(w.track, head, y, Dir.W)) throw new Error(`no room for train ${k}`);
    const path = findPath(w.track, { x: head, y, in: Dir.W }, (i, j) => i === x + 1 && j === 156);
    if (!path) throw new Error(`no way for train ${k}`);
    train.oil = train.coal = train.water = 1e6;
    (train as unknown as Driven).setPath(path, w.map, w.track);
    (train as unknown as Driven).trackVersion = w.track.version;
    train.state = 'moving';
    w.fleet.trains.push(train);
  }
  for (let i = 0; i < 1500; i++) w.fleet.tick(1 / 60, i / 60);
  const world = { kind: 'generated' as const, seed: w.seed, params: mapParams(160) };
  groundOf(world, generatorOf('simple'));
  const parts = {
    seed: w.seed,
    clock: { time: 25, speedIndex: 1 },
    economy: { money: 1234567, tier: 4, earned: 9876543 },
    track: w.track.tuples(),
    stations: [],
    trains: w.fleet.trains.map((t) => t.toJSON()),
    contracts: w.contracts.toJSON(),
    inventory: w.inventory.toJSON(),
    camera: { x: 640, y: 320, zoomIndex: 2 },
    lastDay: 140,
    world,
  };
  return buildSave(parts as unknown as SaveParts, {}, 1000);
}

describe('storing late saves', () => {
  let late: SaveGame;
  let text: string;
  beforeAll(() => {
    late = lateSave();
    text = JSON.stringify(late);
  }, 60_000);

  it('is measured: a save of about a million characters packs to under a quarter', () => {
    const trails = (late.trains as { trail: unknown }[]).map((t) => JSON.stringify(t.trail).length);
    const trail = trails.reduce((a, b) => a + b, 0);
    let started = performance.now();
    const packed = packText(text);
    const packMs = performance.now() - started;
    started = performance.now();
    const back = unpackText(packed);
    const unpackMs = performance.now() - started;
    expect(back === text).toBe(true);
    expect(text.length).toBeGreaterThan(900_000);
    expect(trail / text.length).toBeGreaterThan(0.5);
    expect(packed.length).toBeLessThan(text.length / 4);
    // the worst a late save could be: no trail number like another
    const rng = new Rng(3);
    const noisy = JSON.stringify({
      ...late,
      trains: (late.trains as { trail: (number | string)[][] }[]).map((t) => ({
        ...t,
        trail: t.trail.map(([, , ...rest]) => [rng.next() * 160, rng.next() * 160, ...rest]),
      })),
    });
    const worst = packText(noisy);
    expect(unpackText(worst) === noisy).toBe(true);
    console.info(`random trails: ${noisy.length} characters, packed ${worst.length}`);

    const store = use();
    for (let i = 0; i < 8; i++) expect(writeSlot(`save ${i}`, late)).toBe(true);
    started = performance.now();
    expect(listSlots()).toHaveLength(8);
    const listMs = performance.now() - started;
    console.info(
      `late save: ${text.length} characters (${trail} trail), packed ${packed.length}, ` +
        `pack ${packMs.toFixed(0)} ms, unpack ${unpackMs.toFixed(0)} ms, ` +
        `listing 8 ${listMs.toFixed(0)} ms, 8 slots ${store.items.get(SLOTS_KEY)!.length}`,
    );
  }, 60_000);

  it('lists packed late saves without unpacking one', () => {
    const store = use();
    for (let i = 0; i < 12; i++) expect(writeSlot(`save ${i}`, late)).toBe(true);
    unpacked.full = 0;
    expect(listSlots()).toHaveLength(12);
    expect(listSlots().every((s) => s.day === 140 && s.money === 1234567)).toBe(true);
    expect(unpacked.full).toBe(0);

    const one = (JSON.parse(store.items.get(SLOTS_KEY)!) as Record<string, string>)['save 0'];
    const many = Object.fromEntries(Array.from({ length: 45 }, (_, i) => [`save ${i}`, one]));
    store.items.set(SLOTS_KEY, JSON.stringify(many));
    const started = performance.now();
    expect(listSlots()).toHaveLength(45);
    console.info(`listing 45 late saves: ${(performance.now() - started).toFixed(0)} ms`);
    expect(unpacked.full).toBe(0);
  }, 60_000);

  it('reads it packed as it reads it plain, through every reader', () => {
    const read = (stored: string) => {
      const store = use();
      store.items.set(SAVE_KEY, stored);
      store.items.set(SLOTS_KEY, JSON.stringify({ a: stored }));
      expect([storedRefusal(), slotRefusal('a')]).toEqual([null, null]);
      expect(readSaveText(stored)).toHaveProperty('save');
      return [readSave(), readSlot('a'), continueMeta(), listSlots()];
    };
    expect(read(packText(text))).toEqual(read(text));
  }, 30_000);

  it('refuses a damaged packed save and keeps it stored', () => {
    const packed = packText(text);
    const half = packed.length >> 1;
    const flipped =
      packed.slice(0, half) +
      String.fromCharCode(packed.charCodeAt(half) ^ 4) +
      packed.slice(half + 1);
    for (const bad of [packed.slice(0, half), flipped]) {
      const store = use();
      store.items.set(SAVE_KEY, bad);
      store.items.set(SLOTS_KEY, JSON.stringify({ bad }));
      expect(readSaveText(bad)).toEqual({ error: 'damaged' });
      expect([readSave(), readSlot('bad'), continueMeta()]).toEqual([null, null, null]);
      expect([storedRefusal(), slotRefusal('bad')]).toEqual(['damaged', 'damaged']);
      // listed, so that it can be deleted
      expect(listSlots().map((s) => s.name)).toEqual(['bad']);
      freezeStoredSaves();
      expect(store.items.get(SAVE_KEY)).toBe(bad);
      expect(JSON.parse(store.items.get(SLOTS_KEY)!)).toEqual({ bad });
      expect(writeSlot('good', late)).toBe(true);
      expect((JSON.parse(store.items.get(SLOTS_KEY)!) as Record<string, string>).bad).toBe(bad);
      expect(deleteSlot('bad')).toBe(true);
      expect(listSlots().map((s) => s.name)).toEqual(['good']);
    }
  }, 30_000);

  it.each([5_100_000, 2_500_000])(
    'keeps twelve named saves and the autosave under a quota of %i characters',
    (quota) => {
      use(new MemoryStorage(quota));
      for (let i = 0; i < 12; i++) {
        expect(writeSave(late), `autosave before ${i}`).toBe(true);
        expect(writeSlot(`save ${i}`, late), `save ${i}`).toBe(true);
      }
      expect(writeSave(late)).toBe(true);
      expect(listSlots()).toHaveLength(12);
      for (let i = 0; i < 12; i++) expect(readSlot(`save ${i}`)?.lastDay).toBe(140);
      expect(readSave()?.lastDay).toBe(140);
    },
    120_000,
  );

  it('keeps the autosave plain while storage takes it, and packs it when it does not', () => {
    const store = use();
    expect(writeSave(late)).toBe(true);
    expect(store.items.get(SAVE_KEY)).toBe(text);
    // room for the packed text only
    store.items.clear();
    store.quota = text.length / 2;
    expect(writeSave(late)).toBe(true);
    expect(isPacked(store.items.get(SAVE_KEY)!)).toBe(true);
    expect(unpackText(store.items.get(SAVE_KEY)!)).toBe(text);
  });

  it('makes room for the autosave by packing named saves stored plain', () => {
    const store = use();
    const table = { a: text, b: text };
    store.items.set(SLOTS_KEY, JSON.stringify(table));
    store.quota = store.used() + 1000;
    expect(writeSave(late)).toBe(true);
    const after = JSON.parse(store.items.get(SLOTS_KEY)!) as Record<string, string>;
    expect(Object.values(after).map((raw) => unpackText(raw) === text)).toEqual([true, true]);
    expect(unpackText(store.items.get(SAVE_KEY)!) === text).toBe(true);
  }, 30_000);

  it('makes room for a named save by packing the autosave stored plain', () => {
    const store = use();
    store.items.set(SAVE_KEY, text);
    store.quota = store.used() + 1000;
    expect(writeSlot('a', late)).toBe(true);
    expect(unpackText(store.items.get(SAVE_KEY)!) === text).toBe(true);
    expect(readSlot('a')?.lastDay).toBe(140);
  }, 30_000);
});

// ------------------------------------------------------------------ the list of saves

/** A small stored game of the format `version`, with what a row shows. */
const rowSave = (day: number, version = SAVE_VERSION, more: object = {}) =>
  JSON.stringify({
    version,
    savedAt: 1000 + day,
    seed: 40 + day,
    clock: { time: 0, speedIndex: 1 },
    economy: { money: 100 * day, tier: 5, reputation: 1 },
    track: [],
    stations: [],
    trains: [],
    contracts: { contracts: [] },
    inventory: { items: [] },
    camera: { x: 0, y: 0, zoomIndex: 0 },
    lastDay: day,
    ...more,
  });

describe('the list of saves', () => {
  /** Stored texts of every kind a row can come from: current, older, refused, a bundle. */
  const kinds: Record<string, string> = {
    current: rowSave(1),
    // the step from v8 caps the tier at 2, so the row differs from the file
    old: rowSave(2, 8),
    ancient: rowSave(3, 1),
    newer: rowSave(4, SAVE_VERSION + 3),
    bundle: JSON.stringify({ diagnostics: 1, save: JSON.parse(rowSave(5, 8)) as unknown }),
    // no `lastDay`: refused by a load, and listed as it stands
    refused: rowSave(6, 8, { lastDay: undefined }),
    nothing: '{"hello":1}',
    broken: '{oops',
  };
  const table = () => JSON.parse(localStorage.getItem(SLOTS_KEY)!) as Record<string, string>;

  it('shows a packed save as it shows the plain one, without unpacking it', () => {
    for (const [name, text] of Object.entries(kinds)) {
      const store = use();
      store.items.set(SLOTS_KEY, JSON.stringify({ [name]: text }));
      store.items.set(SAVE_KEY, text);
      const plain = [listSlots(), continueMeta()];
      // any write of the table packs what it held
      expect(deleteSlot('no such save')).toBe(true);
      store.items.set(SAVE_KEY, table()[name]);
      expect(isPacked(table()[name])).toBe(true);
      unpacked.full = 0;
      expect([listSlots(), continueMeta()], name).toEqual(plain);
      // a text that holds no save has no row to keep
      if (name !== 'nothing' && name !== 'broken') expect(unpacked.full, name).toBe(0);
    }
    expect(Object.keys(kinds)).toContain('old');
  });

  it('reads a save in full when its row was kept by another format version', () => {
    const text = rowSave(2, 8);
    const store = use();
    store.items.set(SLOTS_KEY, JSON.stringify({ a: text }));
    const want = listSlots();
    for (const note of ['', JSON.stringify([SAVE_VERSION - 1, 1, 9, 9, 9, 9, 9, 9])]) {
      store.items.set(SLOTS_KEY, JSON.stringify({ a: packText(text, note) }));
      unpacked.full = 0;
      expect(listSlots(), note).toEqual(want);
      expect(unpacked.full, note).toBe(1);
    }
  });

  it('lists a damaged packed save with nothing to show, without unpacking it', () => {
    const store = use();
    expect(writeSlot('a', JSON.parse(rowSave(1)) as SaveGame)).toBe(true);
    const packed = table().a;
    const half = packed.length >> 1;
    const flipped =
      packed.slice(0, half) +
      String.fromCharCode(packed.charCodeAt(half) ^ 2) +
      packed.slice(half + 1);
    for (const bad of [flipped, packed.slice(0, half), packed.slice(0, 10)]) {
      store.items.set(SLOTS_KEY, JSON.stringify({ a: bad }));
      store.items.set(SAVE_KEY, bad);
      unpacked.full = 0;
      expect(listSlots()).toEqual([
        { name: 'a', savedAt: 0, version: 0, seed: 0, day: 0, age: 0, money: 0 },
      ]);
      expect(continueMeta()).toBeNull();
      expect(unpacked.full).toBe(0);
    }
  });
});

// ------------------------------------------------------------------ storage that throws

/** A small save told apart by its day. */
const dayText = (day: number) =>
  JSON.stringify(
    buildSave(
      {
        seed: 1,
        clock: { time: 0, speedIndex: 1 },
        economy: { money: 1, tier: 0 },
        track: [],
        stations: [],
        trains: [],
        camera: { x: 0, y: 0, zoomIndex: 0 },
        lastDay: day,
      } as unknown as SaveParts,
      {},
      day,
    ),
  );

describe('storing when setItem throws', () => {
  const operations: [string, () => unknown, (days: Record<string, number>) => void][] = [
    ['the autosave', () => writeSave(JSON.parse(dayText(9)) as SaveGame), (d) => (d.continue = 9)],
    [
      'a new named save',
      () => writeSlot('c', JSON.parse(dayText(9)) as SaveGame),
      (d) => (d.c = 9),
    ],
    [
      'a named save replaced',
      () => writeSlot('a', JSON.parse(dayText(9)) as SaveGame),
      (d) => (d.a = 9),
    ],
    ['a named save deleted', () => deleteSlot('a'), (d) => delete d.a],
  ];
  /** The day of every stored save. */
  const daysIn = (store: MemoryStorage) => {
    const day = (raw: string) => (JSON.parse(unpackText(raw)!) as SaveGame).lastDay!;
    const slots = JSON.parse(store.items.get(SLOTS_KEY)!) as Record<string, string>;
    return Object.fromEntries([
      ['continue', day(store.items.get(SAVE_KEY)!)],
      ...Object.entries(slots).map(([n, raw]) => [n, day(raw)]),
    ]);
  };

  it.each(operations)('loses no stored save: %s', (_, run, change) => {
    const before = { continue: 1, a: 2, b: 3 };
    const after: Record<string, number> = { ...before };
    change(after);
    // every set of the first five calls that may throw, and the calls after them alike
    for (let mask = 0; mask < 64; mask++) {
      const store = use();
      store.items.set(SAVE_KEY, dayText(1));
      store.items.set(SLOTS_KEY, JSON.stringify({ a: dayText(2), b: dayText(3) }));
      store.fails = (call) => !!(mask & (1 << Math.min(call, 5)));
      const done = run() !== false;
      expect(daysIn(store), `calls refused ${mask.toString(2)}`).toEqual(done ? after : before);
    }
  });
});
