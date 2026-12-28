// The order things are built in does not matter: a line and what passes over it, a platform under
// a line, a pole beside one. And what is taken up again leaves the rest standing.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Terrain } from '../world/tiles';
import { NO_LEVEL } from '../world/elevation';
import { TRACK_ITEMS, type TrackClass, type TrackItem } from '../world/track';
import { simWorld, station, type SimWorld } from '../testing/simWorld';
import { STR } from '../strings';
import { forAll } from '../testing/property';
import { DEFAULT_RULES, rules } from './rules';
import { tubeLive } from './tube';

vi.mock('../engine/audio', () => ({ sfx: vi.fn() }));
beforeEach(() => Object.assign(rules, DEFAULT_RULES));

const SIZE = 40,
  AT = 20;
type Line = TrackClass | 'road';
const above = (c: Line) => c === 'maglev' || c === 'hyperloop';
const straight = (cls: TrackClass): TrackItem => ({ kind: 'straight', cls });
function world(water = false): SimWorld {
  const w = simWorld({ terrain: 'grass', size: SIZE });
  w.builder.free = true;
  w.map.groundLevel = new Uint8Array(SIZE * SIZE).fill(NO_LEVEL);
  // a river down the column the two meet in, one tile wide
  if (water) w.map.terrain[AT * SIZE + AT] = Terrain.Water;
  return w;
}
/** Lay `line` along x (`dir` 1) or y through (AT, AT), over what is there; what was refused. */
function lay(w: SimWorld, line: Line, dir: 0 | 1): string[] {
  const refused: string[] = [];
  for (let t = 9; t <= 31; t++) {
    const x = dir ? t : AT,
      y = dir ? AT : t;
    if (line === 'road') {
      if (!w.builder.placeRoad(x, y)) refused.push(w.builder.checkRoad(x, y).reason!);
      continue;
    }
    const under = w.track.get(x, y);
    let item = straight(line),
      rot: number = dir;
    if (under) {
      const found = TRACK_ITEMS.find(
        (i) =>
          i.kind === 'crossing' &&
          ((i.cls === line && i.cls2 === under.cls) || (i.cls === under.cls && i.cls2 === line)),
      )!;
      item = found;
      rot = found.cls === line ? dir : 1 - dir;
    }
    const check = w.builder.checkTrack(x, y, item, rot);
    if (!check.ok || !w.builder.placeTrack(x, y, item, rot)) refused.push(check.reason ?? '?');
  }
  return refused;
}
const platform = (w: SimWorld) => !!w.builder.placeBuilding(AT, AT, 'bridge_stone');
/** Everything that stands, in one string. */
function standing(w: SimWorld): string {
  return JSON.stringify({
    track: [...w.track.pieces]
      .sort((a, b) => a[0] - b[0])
      .map(([k, p]) => [
        k,
        p.kind,
        p.links.map((l, i) => [i && p.cls2 ? p.cls2 : p.cls, [...l].sort()]).sort(),
      ]),
    roads: w.builder.roads
      .list()
      .map((t) => t.y * SIZE + t.x)
      .sort(),
    buildings: [...w.builder.buildings.values()].map((b) => [b.id, b.x, b.y]),
    decor: [...w.builder.decor.values()].map((d) => [d.id, d.x, d.y]),
    decks: [...w.builder.overpasses().decks].sort((a, b) => a[0] - b[0]),
  });
}
/** Each line with what can pass over it. */
const PAIRS: [Line, Line][] = [
  ...(['branch', 'narrow', 'road'] as const).flatMap((low): [Line, Line][] => [
    [low, 'maglev'],
    [low, 'hyperloop'],
  ]),
  ['maglev', 'hyperloop'],
];

describe('a line and what passes over it', () => {
  it.each(PAIRS)('%s and %s: the same whichever is laid first, over land and water', (low, top) => {
    for (const [water, deck] of [
      [false, false],
      [false, true],
      [true, true],
      [true, false],
    ]) {
      // rails and roads cross water only on a platform
      if (water && !deck && !above(low)) continue;
      const where = `water ${water}, platform ${deck}`;
      const one = (lowFirst: boolean) => {
        const w = world(water);
        const lower = () => {
          if (deck) expect(platform(w), `${where}: platform`).toBe(true);
          expect(lay(w, low, 0), `${where}: ${low}`).toEqual([]);
        };
        const upper = () => expect(lay(w, top, 1), `${where}: ${top}`).toEqual([]);
        for (const step of lowFirst ? [lower, upper] : [upper, lower]) step();
        return standing(w);
      };
      expect(one(true), where).toBe(one(false));
    }
  });

  it('a platform alone goes under a line, and a line goes over one', () => {
    for (const top of ['maglev', 'hyperloop'] as const)
      for (const water of [false, true]) {
        const a = world(water),
          b = world(water);
        expect(platform(a)).toBe(true);
        expect(lay(a, top, 1)).toEqual([]);
        expect(lay(b, top, 1)).toEqual([]);
        expect(platform(b), `${top} ${water}`).toBe(true);
        expect(standing(a)).toBe(standing(b));
      }
  });

  it('a bridge is raised under a line that passes over it, which rises with it', () => {
    for (const top of ['maglev', 'hyperloop'] as const) {
      const w = world(true);
      platform(w);
      expect(lay(w, 'branch', 0)).toEqual([]);
      expect(lay(w, top, 1)).toEqual([]);
      const before = w.builder.overpasses().decks.get(AT * SIZE + AT)!;
      expect(w.builder.raiseSpan(AT, AT), top).toBe(true);
      expect(w.builder.overpasses().decks.get(AT * SIZE + AT)!).toBeGreaterThan(before);
    }
  });
});

describe('either order, on random ground', () => {
  it('ends the same, or is refused both ways', () => {
    let both = 0;
    forAll(
      (rng) => ({
        pair: rng.int(0, PAIRS.length - 1),
        water: rng.chance(0.4),
        platform: rng.chance(0.5),
        // the ground stands a level higher from this column or row on
        step: rng.chance(0.5) ? { x: rng.int(12, 30), alongX: rng.chance(0.5) } : null,
        pole: rng.chance(0.5) ? rng.int(-5, 5) : null,
      }),
      (c) => {
        const [low, top] = PAIRS[c.pair];
        if (c.water && !c.platform && !above(low)) return;
        const one = (lowFirst: boolean) => {
          const w = world(c.water);
          if (c.step)
            for (let y = 2; y < SIZE - 2; y++)
              for (let x = 2; x < SIZE - 2; x++)
                if ((c.step.alongX ? x : y) >= c.step.x && !(x === AT && y === AT && c.water))
                  w.map.groundLevel![y * SIZE + x] = 1;
          if (c.pole !== null) w.builder.placeDecor(AT + c.pole, AT + 1, 'power_line', 0);
          const refused: string[] = [];
          const lower = () => {
            if (c.platform) platform(w);
            refused.push(...lay(w, low, 0));
          };
          const upper = () => refused.push(...lay(w, top, 1));
          for (const step of lowFirst ? [lower, upper] : [upper, lower]) step();
          return { ok: !refused.length, stands: standing(w) };
        };
        const a = one(true),
          b = one(false);
        expect(a.ok).toBe(b.ok);
        if (a.ok) {
          both++;
          expect(a.stands).toBe(b.stands);
        }
      },
      { seeds: Array.from({ length: 300 }, (_, i) => i + 1) },
    );
    expect(both).toBeGreaterThan(100);
  }, 120_000);
});

describe('a pole where a line comes to stand overhead', () => {
  const poleAt = (w: SimWorld, x: number, y: number) => w.builder.placeDecor(x, y, 'power_line', 0);
  it('goes as a tree does with nothing on it, and is not let back', () => {
    for (const top of ['maglev', 'hyperloop'] as const) {
      const w = world();
      expect(lay(w, 'branch', 0)).toEqual([]);
      // beside the rails, on the way the upper line will take
      expect(poleAt(w, AT + 1, AT)).toBeTruthy();
      expect(lay(w, top, 1), top).toEqual([]);
      expect(w.builder.decorAt(AT + 1, AT), top).toBeUndefined();
      expect(poleAt(w, AT + 1, AT), top).toBeNull();
    }
  });

  it('with wires on it, stands, and the line is refused by name', () => {
    for (const top of ['maglev', 'hyperloop'] as const) {
      const w = world();
      expect(lay(w, 'branch', 0)).toEqual([]);
      expect(poleAt(w, AT + 1, AT)).toBeTruthy();
      expect(poleAt(w, AT + 1, AT + 1)).toBeTruthy();
      expect(lay(w, top, 1), top).toContain(STR.build.atTile(STR.build.poleInWay, AT + 1, AT));
      expect(w.builder.decorAt(AT + 1, AT), top).toBeTruthy();
    }
  });
});

describe('taking one line out of a crossing', () => {
  it.each(PAIRS.filter(([low]) => low !== 'road'))(
    '%s and %s: the line lifted along goes, and the other stays',
    (low, top) => {
      for (const gone of [low, top]) {
        const w = world();
        expect([...lay(w, low, 0), ...lay(w, top, 1)]).toEqual([]);
        const dir = gone === low ? 0 : 1;
        for (let t = 9; t <= 31; t++)
          expect(w.builder.demolishTrack(dir ? t : AT, dir ? AT : t), gone).toBe(true);
        const stays = w.track.get(AT, AT)!;
        expect([stays.kind, stays.cls], gone).toEqual(['straight', gone === low ? top : low]);
        expect(w.track.connected(AT, AT, stays.links[0][0]), gone).toBe(true);
        expect(w.builder.overpasses().decks.size).toBe(0);
      }
    },
  );
});

describe('beside a tunnel', () => {
  it('a guideway whose ramps would run into a cutting is refused by that name', () => {
    const w = world();
    w.builder.underground.cut(AT + 3, AT, 0);
    expect(lay(w, 'branch', 0)).toEqual([]);
    expect(lay(w, 'maglev', 1)).toContain(STR.build.rampIntoCutting);
  });
});

describe('the current of a tube under another', () => {
  it('reaches along both stretches, whichever was laid first', () => {
    for (const first of [0, 1] as const) {
      const w = world();
      station(w, 'tube_terminal', 2, AT);
      station(w, 'tube_terminal', AT - 1, 2, 1);
      for (const dir of [first, 1 - first] as const) {
        for (let t = 2; t <= 31; t++) {
          const x = dir ? t : AT,
            y = dir ? AT : t;
          const item: TrackItem = w.track.get(x, y)
            ? { kind: 'crossing', cls: 'hyperloop', cls2: 'hyperloop' }
            : straight('hyperloop');
          w.builder.placeTrack(x, y, item, dir);
        }
      }
      for (const [x, y] of [
        [30, AT],
        [AT, 30],
      ])
        expect(
          tubeLive(w.track, w.builder.stations, x, y, () => true),
          `${first} ${x},${y}`,
        ).toBe(true);
    }
  });
});
