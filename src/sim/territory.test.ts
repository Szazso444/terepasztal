// Territories (src/sim/territory.ts): every harvested tile has one owner, in the order the stations
// were built. The oracle below shares the ground out the obvious way, one station after another.

import { beforeEach, describe, expect, it } from 'vitest';
import { Rng } from '../engine/rng';
import { DIRS, DIR_DX, DIR_DY } from '../engine/iso';
import { forAll, shrinkArray } from '../testing/property';
import { line, simWorld, station, type SimWorld } from '../testing/simWorld';
import { emptyMap } from '../world/mapgen';
import { Terrain, inBounds, terrainAt, type GameMap } from '../world/tiles';
import { STR } from '../strings';
import { content } from '../data/content';
import { LAST_AGE } from './ages';
import { Commands } from './commands';
import { DEFAULT_RULES, rules } from './rules';
import { parseSave } from './save';
import { Station, resetStationIds, stationDef, stationFootprint } from './stations';
import { setSupplyMode, DEFAULT_SUPPLY } from './supply';
import { Territory, bestGround, freeGround } from './territory';
import { setSeasonOffset } from './weather';

beforeEach(() => {
  Object.assign(rules, DEFAULT_RULES);
  setSupplyMode(DEFAULT_SUPPLY);
  setSeasonOffset(0);
  resetStationIds(1);
});

/** The ground each harvesting kind claims, and the tiles a full territory of it holds. */
const KINDS: Record<string, { ground: readonly Terrain[]; cap: number }> = {
  farm: { ground: [Terrain.Grass], cap: 64 },
  lumber: { ground: [Terrain.Forest], cap: 51 },
  quarry: { ground: [Terrain.Rock, Terrain.Hill, Terrain.Mountain], cap: 38 },
  mine: { ground: [Terrain.Rock, Terrain.Hill, Terrain.Mountain], cap: 38 },
  sand_pit: { ground: [Terrain.Sand], cap: 32 },
  pump: { ground: [Terrain.Water], cap: 38 },
  harbour: { ground: [Terrain.Water], cap: 64 },
};
const IDS = Object.keys(KINDS);
const SIMPLE = ['farm', 'lumber', 'quarry', 'pump', 'harbour'];

interface Yard {
  defId: string;
  x: number;
  y: number;
}
const key = (x: number, y: number) => `${x},${y}`;
const cheb = (a: { x: number; y: number }, b: { x: number; y: number }) =>
  Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));

/** The obvious sharing out: each in turn takes the nearest free tiles of its ground, up to its cap. */
function shareOut(map: GameMap, yards: readonly Yard[]): string[][] {
  const owned = new Set<string>();
  return yards.map(({ defId, x, y }) => {
    const free: { x: number; y: number; far: number }[] = [];
    for (let ty = y - 4; ty <= y + 4; ty++)
      for (let tx = x - 4; tx <= x + 4; tx++)
        if (
          (tx !== x || ty !== y) &&
          inBounds(map, tx, ty) &&
          KINDS[defId].ground.includes(terrainAt(map, tx, ty)) &&
          !owned.has(key(tx, ty))
        )
          free.push({ x: tx, y: ty, far: (tx - x) ** 2 + (ty - y) ** 2 });
    free.sort((a, b) => a.far - b.far || a.y - b.y || a.x - b.x);
    const claim = free.slice(0, KINDS[defId].cap).map((t) => key(t.x, t.y));
    for (const k of claim) owned.add(k);
    return claim.sort();
  });
}

/** What the territory holds for each station, read tile by tile over the whole map. */
function claims(map: GameMap, t: Territory, stations: readonly Station[]): string[][] {
  const out = stations.map(() => [] as string[]);
  for (let y = 0; y < map.h; y++)
    for (let x = 0; x < map.w; x++) {
      const o = t.ownerAt(x, y);
      if (!o) continue;
      const i = stations.indexOf(o);
      expect(i, `${key(x, y)} is owned by a station of the list`).toBeGreaterThanOrEqual(0);
      out[i].push(key(x, y));
    }
  return out.map((c) => c.sort());
}

interface Scene {
  seed: number;
  side: number;
  yards: Yard[];
}

/** A patchwork with one common terrain, so territories are now bare, now full, now fought over. */
function mapOf(seed: number, side: number): GameMap {
  const rng = new Rng(seed);
  const map = emptyMap(1, side, side, Terrain.Grass);
  const common = rng.pick([Terrain.Grass, Terrain.Forest, Terrain.Rock, Terrain.Water]);
  for (let i = 0; i < map.terrain.length; i++)
    map.terrain[i] = rng.chance(0.55) ? common : rng.int(0, 6);
  return map;
}

/** Up to 8 yards of any kind on tiles of their own, close enough to overlap. */
function scene(rng: Rng): Scene {
  const side = rng.int(6, 18);
  const yards: Yard[] = [];
  for (let n = rng.int(1, 8); n > 0; n--) {
    const y = { defId: rng.pick(IDS), x: rng.int(0, side - 1), y: rng.int(0, side - 1) };
    if (!yards.some((o) => o.x === y.x && o.y === y.y)) yards.push(y);
  }
  return { seed: rng.int(1, 1_000_000), side, yards };
}

const simpler = function* (s: Scene): Iterable<Scene> {
  for (const yards of shrinkArray(s.yards)) yield { ...s, yards };
};

function refreshed(map: GameMap, yards: readonly Yard[]) {
  const stations = yards.map((y) => new Station(y.defId, y.x, y.y));
  const t = new Territory();
  t.refresh(map, stations);
  return { t, stations, held: claims(map, t, stations) };
}

describe('the sharing out of the ground', () => {
  it('gives each tile one owner, in build order, and the ground factor of what each holds', () => {
    let contested = 0;
    forAll(
      scene,
      (s) => {
        const map = mapOf(s.seed, s.side);
        const { stations, held } = refreshed(map, s.yards);
        const want = shareOut(map, s.yards);
        expect(held).toEqual(want);
        stations.forEach((st, i) =>
          expect(st.terrainFactor, `${st.def.id} ${i}`).toBeCloseTo(
            (want[i].length / KINDS[st.def.id].cap) * 1.6,
            12,
          ),
        );
        if (s.yards.some((y, i) => shareOut(map, [y])[0].join() !== want[i].join())) contested++;
      },
      { shrink: simpler },
    );
    expect(contested, "yards did stand in each other's way").toBeGreaterThan(20);
  });

  it('never changes an earlier claim for a later station', () => {
    forAll(
      scene,
      (s) => {
        const map = mapOf(s.seed, s.side);
        for (let n = 1; n < s.yards.length; n++)
          expect(refreshed(map, s.yards).held.slice(0, n), `the first ${n}`).toEqual(
            refreshed(map, s.yards.slice(0, n)).held,
          );
      },
      { shrink: simpler },
    );
  });

  it('on a removal leaves the earlier claims alone and takes no tile count from anyone', () => {
    let gained = 0;
    forAll(
      scene,
      (s) => {
        const map = mapOf(s.seed, s.side);
        const before = refreshed(map, s.yards).held;
        s.yards.forEach((_, gone) => {
          const after = refreshed(
            map,
            s.yards.filter((_, i) => i !== gone),
          ).held;
          expect(after.slice(0, gone), `before the ${gone}th`).toEqual(before.slice(0, gone));
          after.slice(gone).forEach((c, k) => {
            const was = before[gone + 1 + k].length;
            expect(c.length, `station ${gone + 1 + k} without ${gone}`).toBeGreaterThanOrEqual(was);
            if (c.length > was) gained++;
          });
        });
      },
      { shrink: simpler },
    );
    expect(gained, 'a neighbour did take freed tiles').toBeGreaterThan(20);
  });
});

/** A game on grass with every chunk owned, the last age and a full stock in reach everywhere. */
function game(supply: 'simple' | 'full' = 'simple', size = 40): SimWorld {
  const w = simWorld({ terrain: 'grass', size, supply });
  for (let i = 0; i < w.regions.unlocked.length; i++) w.regions.own(i);
  w.economy.tier = LAST_AGE;
  w.economy.money = 1e9;
  rules.buildReach = 1000;
  const depot = station(w, 'depot', 0, 0);
  const stock = w.stores.byKey(`st:${depot.id}`)!;
  for (const c of content.cargo) stock.amounts.set(c.id, 1e9);
  return w;
}
/** Every station's claim as the builder holds it, by station id. */
const byId = (w: SimWorld) => {
  const held = claims(w.map, w.builder.territory, w.builder.stations);
  return Object.fromEntries(w.builder.stations.map((s, i) => [s.id, held[i]]));
};
/** Lines of track along rows 5, 11 and 17, and the ground of the other rows painted at random. */
function railed(w: SimWorld, rng: Rng) {
  for (const y of [5, 11, 17]) line(w, 2, y, 30);
  const painted = [1, 2, 7, 8, 9, 13, 14, 15, 19, 20];
  for (const y of painted)
    for (let x = 2; x < 34; x++)
      // the east end stays grass: no ground there for a lumber yard or a quarry
      w.map.terrain[y * w.map.w + x] =
        x > 20 ? Terrain.Grass : rng.pick([Terrain.Grass, Terrain.Forest, Terrain.Rock]);
  w.builder.refreshHarvest();
}
/** The rows beside the lines, left grass, where the yards stand. */
const BESIDE = [4, 6, 10, 12, 16, 18];

describe('territories through building, removing and undo', () => {
  it('follows build order, and an undone removal restores every claim', () => {
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
      resetStationIds(1);
      const w = game();
      const rng = new Rng(seed);
      railed(w, rng);
      const commands = new Commands(w);
      for (let i = 0; i < 12; i++)
        commands.act(() => {
          w.builder.free = true;
          w.builder.placeStation(
            rng.int(3, 28),
            rng.pick(BESIDE),
            rng.pick(['farm', 'lumber', 'quarry']),
          );
          w.builder.free = false;
        });
      const yards = () => w.builder.stations.map((s) => ({ defId: s.def.id, x: s.x, y: s.y }));
      const harvesters = () => w.builder.stations.filter((s) => s.def.terrain);
      expect(harvesters().length, `seed ${seed}`).toBeGreaterThan(4);
      const oracle = () =>
        shareOut(
          w.map,
          yards().filter((y) => KINDS[y.defId]),
        );
      const held = () => claims(w.map, w.builder.territory, w.builder.stations);
      const harvestHeld = () => held().filter((_, i) => w.builder.stations[i].def.terrain);
      expect(harvestHeld(), `seed ${seed}: build order`).toEqual(oracle());

      for (const s of [harvesters()[0], harvesters()[2], harvesters().at(-1)!]) {
        const at = `seed ${seed}, without ${s.id}`;
        const before = byId(w);
        const order = w.builder.stations.map((x) => x.id);
        commands.act(() => w.builder.removeStation(s));
        expect(harvestHeld(), at).toEqual(oracle());
        for (const t of w.builder.stations)
          if (t.def.terrain)
            expect(byId(w)[t.id].length, `${at}: ${t.id}`).toBeGreaterThanOrEqual(
              before[t.id].length,
            );
        expect(commands.history.undo().ok, at).toBe(true);
        expect(
          w.builder.stations.map((x) => x.id),
          `${at}: its place in the order`,
        ).toEqual(order);
        expect(byId(w), `${at}: undone`).toEqual(before);
      }
    }
  });

  it('makes, once placed, exactly what the preview said, and takes nothing from those before', () => {
    let beside = 0;
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
      resetStationIds(1);
      const w = game();
      const rng = new Rng(seed);
      railed(w, rng);
      for (let i = 0; i < 40; i++) {
        const defId = rng.pick(['farm', 'lumber', 'quarry']);
        const x = rng.int(3, 28);
        const y = rng.pick(BESIDE);
        if (!w.builder.checkStation(x, y, defId).ok) continue;
        const before = byId(w);
        const preview = w.builder.harvestAt(x, y, defId)!;
        const perWeek = preview.perWeek;
        if (preview.taken > 0) beside++;
        const s = w.builder.placeStation(x, y, defId)!;
        const label = `seed ${seed}: ${defId} at ${x},${y}`;
        expect(s.productionPerWeek * s.productionMul, label).toBeCloseTo(perWeek, 12);
        expect(byId(w)[s.id].length, label).toBe(preview.tiles);
        for (const [id, c] of Object.entries(before)) expect(byId(w)[+id], label).toEqual(c);
        // and its panel reads the same afterwards
        for (const t of w.builder.stations.filter((t) => t.def.terrain))
          expect(w.builder.harvestAt(t.x, t.y, t.def.id)!.perWeek, `${label}: ${t.id}`).toBeCloseTo(
            t.productionPerWeek * t.productionMul,
            12,
          );
      }
    }
    expect(beside, 'some were placed where ground was already held').toBeGreaterThan(8);
  });
});

describe('where a harvester is refused', () => {
  it('is inside the square of its own kind, or with no free tile of its ground in reach', () => {
    const seen = { claimed: 0, noGround: 0, ok: 0 };
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
      resetStationIds(1);
      const w = game();
      const rng = new Rng(seed);
      railed(w, rng);
      for (let i = 0; i < 300; i++) {
        const defId = rng.pick(['farm', 'lumber', 'quarry']);
        const x = rng.int(3, 28);
        const y = rng.pick(BESIDE);
        if (w.builder.stationAt(x, y)) continue;
        const near = w.builder.stations.find((s) => s.def.id === defId && cheb(s, { x, y }) <= 4);
        const free = shareOut(w.map, [
          ...w.builder.stations
            .filter((s) => s.def.terrain)
            .map((s) => ({ defId: s.def.id, x: s.x, y: s.y })),
          { defId, x, y },
        ]).at(-1)!.length;
        const check = w.builder.checkStation(x, y, defId);
        const label = `seed ${seed}: ${defId} at ${x},${y}`;
        const good = stationDef(defId).produces[0].cargo;
        if (near) {
          seen.claimed++;
          expect(check.reason, label).toBe(STR.build.claimed(good, near.name, near.id));
        } else if (free === 0) {
          seen.noGround++;
          expect(check.reason, label).toBe(STR.build.noGround(good));
        } else {
          seen.ok++;
          expect(check.ok, `${label}: ${check.reason}`).toBe(true);
          if (i % 3 === 0) w.builder.placeStation(x, y, defId);
        }
        // the editor places anywhere
        w.builder.free = true;
        const inEditor = w.builder.checkStation(x, y, defId).reason;
        expect([undefined, STR.build.occupied], `${label}: editor`).toContain(inEditor);
        w.builder.free = false;
      }
    }
    for (const [k, n] of Object.entries(seen)) expect(n, k).toBeGreaterThan(8);
  });

  it('is nothing to another kind on the same ground: quarry and mine share no tile', () => {
    const w = game('full');
    line(w, 2, 11, 30);
    // rock beside the row the two stand on; nothing is built on rock itself
    for (let y = 6; y <= 9; y++)
      for (let x = 6; x <= 20; x++) w.map.terrain[y * w.map.w + x] = Terrain.Rock;
    const quarry = w.builder.placeStation(10, 10, 'quarry')!;
    const held = byId(w)[quarry.id];
    expect(w.builder.checkStation(12, 10, 'quarry').ok).toBe(false);
    const mine = w.builder.placeStation(12, 10, 'mine')!;
    expect(mine, "a mine inside the quarry's square").not.toBeNull();
    const now = byId(w);
    expect(now[quarry.id]).toEqual(held);
    expect(now[mine.id].length).toBeGreaterThan(0);
    expect(now[mine.id].filter((k) => held.includes(k))).toEqual([]);
  });
});

/** The factor before territories: nearer tiles counted more, over 12, within 0.6 and 1.6. */
function factorBefore(map: GameMap, y: Yard): number {
  let sum = 0;
  for (let dy = -4; dy <= 4; dy++)
    for (let dx = -4; dx <= 4; dx++)
      if (
        (dx || dy) &&
        inBounds(map, y.x + dx, y.y + dy) &&
        KINDS[y.defId].ground.includes(terrainAt(map, y.x + dx, y.y + dy))
      )
        sum += 1 / (1 + Math.max(Math.abs(dx), Math.abs(dy)));
  return Math.max(0.6, Math.min(1.6, sum / 12));
}

/** A save of `version` holding these yards at level 1, as the builds of that version wrote it. */
function saveOf(version: number, stations: unknown[]): string {
  return JSON.stringify({
    version,
    savedAt: 1700000000000,
    seed: 1,
    clock: { time: 0, speedIndex: 1 },
    economy: { money: 1000, tier: 0 },
    track: [],
    stations,
    trains: [],
    contracts: { contracts: [] },
    inventory: { items: [] },
    camera: { x: 0, y: 0, zoomIndex: 2 },
    lastDay: 0,
  });
}

describe('the yards of a save from before territories', () => {
  it('load through the v37 step with every yard making at least what it made', () => {
    let lifted = 0;
    let bettered = 0;
    forAll(
      scene,
      (s) => {
        const map = mapOf(s.seed, s.side);
        const written = s.yards.map((y, i) => ({
          id: i + 1,
          defId: y.defId,
          name: `n${i}`,
          x: y.x,
          y: y.y,
          level: 1,
          storage: {},
          market: {},
          rot: 0,
        }));
        const save = parseSave(saveOf(37, written))!;
        expect(save).not.toBeNull();
        const stations = save.stations.map((j) => Station.fromJSON(j));
        const t = new Territory();
        t.refresh(map, stations);
        const want = shareOut(map, s.yards);
        expect(claims(map, t, stations), "the claims are the same as any yard's").toEqual(want);
        stations.forEach((st, i) => {
          const old = factorBefore(map, s.yards[i]);
          const now = (want[i].length / KINDS[st.def.id].cap) * 1.6;
          expect(st.oldGround).toBe(true);
          expect(st.terrainFactor, `${st.def.id} ${i}`).toBeCloseTo(Math.max(old, now), 12);
          if (old > now) lifted++;
          else if (now > old) bettered++;
        });
        // written again and read again at today's version, the yards keep it
        const again = parseSave(
          saveOf(
            save.version,
            stations.map((st) => st.toJSON()),
          ),
        )!;
        const reread = again.stations.map((j) => Station.fromJSON(j));
        new Territory().refresh(map, reread);
        expect(reread.map((st) => st.terrainFactor)).toEqual(
          stations.map((st) => st.terrainFactor),
        );
      },
      { shrink: simpler },
    );
    expect(lifted, 'the old factor held some up').toBeGreaterThan(20);
    expect(bettered, 'some made more').toBeGreaterThan(20);
  });

  it("marks no station that harvests nothing, and a new save's yard has no floor", () => {
    const depot = { id: 1, defId: 'depot', name: 'd', x: 1, y: 1, level: 1, storage: {} };
    const old = parseSave(saveOf(37, [depot]))!;
    expect(Station.fromJSON(old.stations[0]).oldGround).toBe(false);
    const quarry = { ...depot, defId: 'quarry' };
    const now = parseSave(saveOf(38, [quarry]))!;
    const s = Station.fromJSON(now.stations[0]);
    new Territory().refresh(emptyMap(1, 9, 9, Terrain.Grass), [s]);
    expect([s.oldGround, s.terrainFactor]).toEqual([false, 0]);
  });
});

/** Why this place is refused once track runs beside it, for every side and turn; null where one fits. */
function refusal(w: SimWorld, defId: string, x: number, y: number): string | null {
  const reasons = new Set<string>();
  for (let rot = 0; rot < 4; rot++) {
    const foot = stationFootprint(defId, x, y, rot);
    for (const tile of foot)
      for (const d of DIRS) {
        const tx = tile.x + DIR_DX[d];
        const ty = tile.y + DIR_DY[d];
        if (!inBounds(w.map, tx, ty) || foot.some((f) => f.x === tx && f.y === ty)) continue;
        if (w.track.has(tx, ty) || w.builder.stationAt(tx, ty)) continue;
        w.track.place(tx, ty, 'straight', DIR_DX[d] ? 0 : 1, 'branch');
        const check = w.builder.checkStation(x, y, defId, rot);
        w.track.remove(tx, ty);
        if (check.ok) return null;
        reasons.add(check.reason!);
      }
  }
  return [...reasons].join(' | ');
}

/** Every spot `bestGround` names on twelve generated worlds, with why it is still refused. */
function spots(kinds: readonly string[]) {
  const named: Record<string, number> = {};
  const bad: string[] = [];
  const off: string[] = [];
  for (const seed of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]) {
    for (const defId of kinds) {
      resetStationIds(1);
      const w = simWorld({ seed, size: 64 });
      for (let i = 0; i < w.regions.unlocked.length; i++) w.regions.own(i);
      w.economy.tier = LAST_AGE;
      w.economy.money = 1e9;
      rules.buildReach = 1000;
      const depot = station(w, 'depot', ...openTile(w));
      const stock = w.stores.byKey(`st:${depot.id}`)!;
      for (const c of content.cargo) stock.amounts.set(c.id, 1e9);
      for (const spot of bestGround(w.builder, defId)) {
        named[defId] = (named[defId] ?? 0) + 1;
        const at = `${defId} seed ${seed} at ${spot.x},${spot.y}`;
        const why = refusal(w, defId, spot.x, spot.y);
        if (why) bad.push(`${at}: ${why}`);
        const real = w.builder.harvestFactor(spot.x, spot.y, defId);
        if (Math.abs(spot.factor - real) > 1e-9) off.push(`${at}: ${spot.factor} for ${real}`);
      }
    }
  }
  return { named, bad, off };
}

describe('the good places named for a harvester', () => {
  const one = SIMPLE.filter((id) => id !== 'harbour');

  it('are refused for nothing but the missing track, for the one-tile harvesters', () => {
    const { named, bad } = spots(one);
    for (const defId of one) expect(named[defId] ?? 0, defId).toBeGreaterThan(0);
    expect(bad).toEqual([]);
  }, 60_000);

  it('give a quarry, a pump and a harbour the factor a station there would have', () => {
    expect(spots(['quarry', 'pump', 'harbour']).off).toEqual([]);
  }, 60_000);

  // Known fault: bestGround counts the spot's own tile, which no station claims, so a farm or a
  // lumber yard on its own ground is promised one tile too many, e.g. seed 1 at 3,8: 1.6 where
  // the yard has 1.575. Make this a plain `it` when it leaves that tile out.
  it.fails(
    'give a farm and a lumber yard the factor a station there would have',
    () => {
      expect(spots(['farm', 'lumber']).off).toEqual([]);
    },
    60_000,
  );

  // Known fault: bestGround (src/sim/territory.ts) asks only for water beside the tile, not for
  // the harbour's footprint and jetty, so it names places a harbour cannot stand, e.g. seed 1 at
  // 1,4. Make this a plain `it` when it asks.
  it.fails(
    'are refused for nothing but the missing track, for a harbour',
    () => {
      const { named, bad } = spots(['harbour']);
      expect(named.harbour).toBeGreaterThan(0);
      expect(bad).toEqual([]);
    },
    60_000,
  );
});

/** The first tile the editor would let a depot stand on. */
function openTile(w: SimWorld): [number, number] {
  w.builder.free = true;
  try {
    for (let y = 1; y < w.map.h; y++)
      for (let x = 1; x < w.map.w; x++) if (w.builder.checkStation(x, y, 'depot').ok) return [x, y];
    throw new Error('no open tile');
  } finally {
    w.builder.free = false;
  }
}

describe('the free ground of a rectangle', () => {
  const GOOD: Partial<Record<Terrain, string>> = {
    [Terrain.Forest]: 'wood',
    [Terrain.Rock]: 'stone',
    [Terrain.Hill]: 'stone',
    [Terrain.Mountain]: 'stone',
  };

  it('counts the unowned forest and stone tiles inside the map, the most first', () => {
    const w = simWorld({ terrain: 'grass', size: 24, supply: 'simple' });
    forAll(
      (rng) => ({
        seed: rng.int(1, 1_000_000),
        yards: scene(rng).yards.filter((y) => SIMPLE.includes(y.defId)),
        rect: { x: rng.int(-5, 20), y: rng.int(-5, 20), w: rng.int(0, 30), h: rng.int(0, 30) },
      }),
      (c) => {
        const map = mapOf(c.seed, 24);
        w.map.terrain.set(map.terrain);
        w.builder.stations.splice(
          0,
          Infinity,
          ...c.yards.map((y) => new Station(y.defId, y.x, y.y)),
        );
        w.builder.refreshHarvest();
        const owned = new Set(shareOut(w.map, c.yards).flat());
        const want: Record<string, number> = {};
        for (let y = c.rect.y; y < c.rect.y + c.rect.h; y++)
          for (let x = c.rect.x; x < c.rect.x + c.rect.w; x++) {
            if (!inBounds(map, x, y) || owned.has(key(x, y))) continue;
            const good = GOOD[terrainAt(map, x, y)];
            if (good) want[good] = (want[good] ?? 0) + 1;
          }
        const got = freeGround(w.builder, c.rect);
        expect(Object.fromEntries(got.map((g) => [g.good, g.tiles]))).toEqual(want);
        expect(got.map((g) => g.tiles)).toEqual(got.map((g) => g.tiles).sort((a, b) => b - a));
      },
    );
  });
});
