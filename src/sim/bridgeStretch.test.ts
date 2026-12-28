import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Dir } from '../engine/iso';
import { straightBore } from '../testing/bores';
import { simWorld, type SimWorld } from '../testing/simWorld';
import { STR } from '../strings';
import { ABOVE, BELOW, type BorePiece } from '../world/below';
import { minRise, rampLength, structureTop } from '../world/clearance';
import { findPath } from '../world/pathfinding';
import { Terrain } from '../world/tiles';
import { TRACK_CLASSES, type TrackClass } from '../world/track';
import { Commands } from './commands';
import { DEFAULT_RULES, rules } from './rules';

vi.mock('../engine/audio', () => ({ sfx: vi.fn() }));

beforeEach(() => {
  Object.assign(rules, DEFAULT_RULES);
  rules.narrowUnlocked = 1 as never;
});

const ROW = 20;
function world() {
  const w = simWorld({ terrain: 'grass', size: 64 });
  for (let i = 0; i < w.regions.unlocked.length; i++) w.regions.own(i);
  w.economy.tier = 5;
  w.builder.free = true;
  return w;
}
/** A straight path along ROW from x 6 with `high` tiles between the ramps of `rise`. */
const along = (cls: TrackClass, high = 9, rise = minRise(cls), x = 6, y = ROW): BorePiece[] =>
  straightBore(x, y, Dir.E, rampLength(cls, rise) * 2 + high, cls).path;
/** The column in the middle of such a path. */
const middle = (path: BorePiece[]) => path[path.length >> 1][0];
/** A line of `cls` across the column x, from row 4 to row 40. */
function across(w: SimWorld, x: number, cls: TrackClass) {
  for (let y = 4; y <= 40; y++)
    if (!w.builder.placeTrack(x, y, { kind: 'straight', cls }, 0))
      throw new Error(w.builder.checkTrack(x, y, { kind: 'straight', cls }, 0).reason);
}

describe('a bridge of every line', () => {
  it('goes over every line, a road and water, at the least height that clears', () => {
    for (const cls of TRACK_CLASSES)
      for (const under of [...TRACK_CLASSES, 'road', 'water'] as const) {
        const w = world(),
          x = 30;
        if (under === 'road') for (let y = 4; y <= 40; y++) w.builder.placeRoad(x, y);
        else if (under === 'water') w.map.terrain[ROW * w.map.w + x] = Terrain.Water;
        else across(w, x, under);
        const why = `${cls} over ${under}`;
        // long enough for any rise that may be needed
        let c = w.builder.checkBore(
          along(cls, 9, minRise(cls), 30 - rampLength(cls) - 4),
          cls,
          'over',
        );
        for (let rise = minRise(cls) + 1; !c.ok && rise <= 8; rise++)
          c = w.builder.checkBore(along(cls, 9, rise, 30 - rampLength(cls, rise) - 4), cls, 'over');
        expect(c.reason, why).toBeUndefined();
        // a rail bridge's slab hangs under its bed: over a guideway it rises 5, over a tube 7
        const least =
          cls === 'hyperloop'
            ? under === 'hyperloop' || under === 'maglev'
              ? c.rise
              : 2
            : cls === 'maglev'
              ? under === 'hyperloop'
                ? 6
                : 4
              : under === 'hyperloop'
                ? 7
                : under === 'maglev'
                  ? 5
                  : 4;
        expect(c.rise, why).toBe(least);
        const path = along(cls, 9, c.rise!, 30 - rampLength(cls, c.rise) - 4);
        expect(w.builder.placeBore(path, cls, 'over'), why).toBe(true);
        expect(w.track.get(x, ROW + ABOVE)?.bore, why).toBe('over');
        // nothing of the ground is joined to it
        expect(w.track.connected(x, ROW + ABOVE, Dir.N), why).toBe(false);
        const end = path[path.length - 1][0];
        const way = findPath(
          w.track,
          { x: path[0][0], y: ROW, in: Dir.W },
          (px, py) => px === end && py === ROW,
        );
        expect(way?.length, why).toBe(path.length);
      }
  });

  it('has a second tier over a first, and no third', () => {
    const w = world();
    const first = along('branch', 9, 4, 20);
    expect(w.builder.placeBore(first, 'branch', 'over')).toBe(true);
    const x = middle(first);
    // across it, north to south
    const cross = (rise: number) =>
      straightBore(
        x,
        ROW - rampLength('branch', rise) - 4,
        Dir.S,
        rampLength('branch', rise) * 2 + 9,
        'branch',
      ).path;
    let rise = 4;
    let c = w.builder.checkBore(cross(rise), 'branch', 'over');
    while (!c.ok && rise < 8) c = w.builder.checkBore(cross(++rise), 'branch', 'over');
    expect(c).toMatchObject({ ok: true, tier: 2, rise: 8 });
    expect(w.builder.placeBore(cross(rise), 'branch', 'over')).toBe(true);
    expect(w.track.get(x, ROW + ABOVE)?.bore).toBe('over');
    expect(w.track.get(x, ROW + 2 * ABOVE)?.bore).toBe('over');
    const third = straightBore(x - 16, ROW, Dir.E, 33, 'narrow').path;
    expect(w.builder.checkBore(third, 'narrow', 'over').ok).toBe(false);
  });

  it('says what is missing, and where', () => {
    const w = world();
    across(w, 30, 'branch');
    const short = along('branch', 1, 4, 24).slice(0, 2 * rampLength('branch') - 1);
    expect(w.builder.checkBore(short, 'branch', 'over').reason).toBe(STR.build.bridgeShort(2));
    // the ramp would lie on the line it has to pass over
    const late = straightBore(28, ROW, Dir.E, 2 * rampLength('branch') + 9, 'branch').path;
    expect(w.builder.checkBore(late, 'branch', 'over')).toMatchObject({
      reason: STR.build.boreRampNeeds(
        STR.build.boreRampInWay(STR.build.trackInWay),
        rampLength('branch') - 2,
      ),
      at: { x: 30, y: ROW },
    });
  });

  it('keeps what is built under it later to what fits', () => {
    const w = world();
    const path = along('branch', 9, 4, 10);
    expect(w.builder.placeBore(path, 'branch', 'over')).toBe(true);
    const x = middle(path);
    expect(structureTop('townhouse')).toBeLessThan(1);
    expect(w.builder.canPlaceDecor(x, ROW, 'townhouse')).toBeNull();
    expect(w.builder.checkTrack(x, ROW, { kind: 'straight', cls: 'main' }, 0).ok).toBe(true);
    expect(w.builder.checkRoad(x, ROW).ok).toBe(true);
    expect(w.builder.checkBuilding(x, ROW, 'plastics_works').reason).toBe(STR.build.underBridge);
    expect(w.builder.checkStation(x, ROW, 'station').reason).toBe(STR.build.crossStation);
    expect(w.builder.checkGround([{ x, y: ROW }], 1).ok).toBe(false);
    // a mouth of a tunnel fits, and the tunnel itself is out of its way
    const tunnel = straightBore(x, ROW - 10, Dir.S, 21, 'branch').path;
    expect(w.builder.checkBore(tunnel, 'branch').reason).toBeUndefined();
  });

  it('goes over works and houses that fit, and takes a bare pole with it', () => {
    const w = world();
    expect(w.builder.placeDecor(24, ROW, 'townhouse', 0)).toBeTruthy();
    expect(w.builder.placeDecor(25, ROW, 'power_line', 0)).toBeTruthy();
    const path = along('branch', 15, 4, 14);
    expect(w.builder.placeBore(path, 'branch', 'over')).toBe(true);
    expect(w.builder.decorAt(24, ROW)?.id).toBe('townhouse');
    expect(w.builder.decorAt(25, ROW)).toBeUndefined();
  });

  it('is undone, saved and refunded whole, and never for more than it cost', () => {
    const w = world();
    across(w, 30, 'trunk');
    const commands = new Commands(w);
    const path = along('trunk', 9, 4, 30 - rampLength('trunk') - 4);
    const state = () =>
      [...w.track.pieces].map(([k, p]) => [k, p.cls, p.bore, p.mouth, p.leads]).sort();
    const before = state();
    w.builder.free = false;
    const cost = w.builder.checkBore(path, 'trunk', 'over').cost;
    w.builder.free = true;
    w.builder.placeStation(20, ROW - 6, 'depot', 0);
    w.builder.free = false;
    const stock = w.stores.byKey(`st:${w.builder.stations[0].id}`)!;
    for (const [id, n] of Object.entries(cost)) stock.amounts.set(id, n * 2);
    commands.act(() => w.builder.placeBore(path, 'trunk', 'over'));
    w.builder.free = true;
    const saved = w.builder.boresToJSON();
    expect(saved[0]).toMatchObject({ way: 'over', rise: 4, tier: 1, ramp: rampLength('trunk') });
    w.builder.free = false;
    for (const [id, n] of Object.entries(w.builder.boreRefund(w.builder.bores[0])))
      expect(n).toBeLessThanOrEqual(cost[id]);
    w.builder.free = true;
    const back = world();
    across(back, 30, 'trunk');
    back.builder.loadBores(JSON.parse(JSON.stringify(saved)));
    expect(back.builder.boresToJSON()).toEqual(saved);
    expect(commands.history.undo()).toEqual({ ok: true });
    expect(state()).toEqual(before);
    expect(commands.history.redo()).toEqual({ ok: true });
    expect(w.builder.boresToJSON()).toEqual(saved);
  });

  it('keeps its line, is named for what it is, and is told from a tunnel under it', () => {
    const w = world();
    const commands = new Commands(w);
    const path = along('branch', 9);
    expect(w.builder.placeBore(path, 'branch', 'over')).toBe(true);
    const x = middle(path),
      under = straightBore(x, ROW - 10, Dir.S, 2 * rampLength('branch') + 9, 'main').path;
    expect(w.builder.placeBore(under, 'main', 'under')).toBe(true);
    expect(w.builder.boreAt(x, ROW + ABOVE)?.way).toBe('over');
    expect(w.builder.boreAt(x, ROW + BELOW)?.way).toBe('under');
    expect(w.builder.boreAt(path[0][0], ROW)?.way).toBe('over');
    for (const dir of ['up', 'down'] as const)
      expect(w.builder.checkReclass([{ x: path[0][0], y: ROW }], dir)).toMatchObject({
        ok: false,
        reason: STR.build.reclass.stretch,
      });
    w.builder.free = false;
    commands.act(() => w.builder.removeBore(x, ROW + ABOVE));
    const tiles = path.length;
    expect(commands.history.undoLabel).toBe(
      STR.history.demolishedTiles(tiles, STR.history.bridgeOf(STR.toolbar.trackClass.branch)),
    );
    expect(w.builder.bores.map((b) => b.way)).toEqual(['under']);
  });
});

describe('a house under a bridge', () => {
  it('grows no storey the bridge has no room for, and one that stands taller lifts the bridge', () => {
    const w = world(),
      { houses } = w;
    const path = along('branch', 9, 4, 10),
      x = middle(path);
    expect(w.builder.placeBore(path, 'branch', 'over')).toBe(true);
    expect(w.builder.placeDecor(x, ROW, 'townhouse', 0)).toBeTruthy();
    const h = houses.at(x, ROW)!;
    h.progress = 1e9;
    let grown = 1;
    while (houses.upgrade(h)) grown++;
    expect(grown).toBeLessThan(houses.maxLevel);
    expect(houses.canUpgrade(h).reason).toBe(STR.build.underBridge);
    expect(structureTop('townhouse', grown)).toBeLessThan(structureTop('townhouse', grown + 1));
    // the same house over open ground may go on, and the next bridge over it stands higher
    w.builder.removeBore(x, ROW + ABOVE);
    while (houses.upgrade(h)) grown++;
    expect(grown).toBe(houses.maxLevel);
    const r = rampLength('branch', 8);
    const c = w.builder.checkBore(
      straightBore(x - r - 4, ROW, Dir.E, r * 2 + 9, 'branch').path,
      'branch',
      'over',
    );
    expect(c.reason).toBeUndefined();
    expect(c.rise).toBeGreaterThan(4);
  });
});
