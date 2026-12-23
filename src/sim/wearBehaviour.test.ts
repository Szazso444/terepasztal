// Track wear, behaviour the render check could not see (issue #779): a repair made with the game
// paused (no tick afterwards) takes the closure away and bumps `track.version` at once, for a
// curve and a switch as for a straight, through the real `Builder.repairTrack` that the Repair
// tool calls; and a train held at a failed piece goes on after such a repair without a further
// edit. Natural wear rates, the crawl and the reroute are pinned in `wearInvariants.test.ts`.

import { beforeEach, describe, expect, it } from 'vitest';
import { content } from '../data/content';
import { Dir } from '../engine/iso';
import { depotWith } from '../testing/storeFixtures';
import { line, simWorld } from '../testing/simWorld';
import type { TrackClass, TrackKind } from '../world/track';
import { rules, DEFAULT_RULES } from './rules';
import { Station } from './stations';
import { Train, defaultStop } from './trains';
import { stateOf } from './wear';

beforeEach(() => Object.assign(rules, DEFAULT_RULES));

const GOODS = { wood: 1000, stone: 1000, iron: 1000, steel: 1000, coal: 1000 };

describe('a repair with the game paused', () => {
  for (const cls of ['branch', 'main'] as TrackClass[])
    for (const kind of ['straight', 'curve', 'switch'] as TrackKind[])
      it(`${cls} ${kind}: the closure and the failed list go and the version rises, with no tick`, () => {
        const w = simWorld({ terrain: 'grass', size: 96 });
        depotWith(w, GOODS, { x: 4, y: 4 });
        const g = w.track;
        const tiles = g.place(30, 30, kind, 0, cls);
        const unit = g.unitTiles(30, 30);
        const wear = w.builder.wear;
        wear.setHealth(30, 30, 0);
        const key = (t: { x: number; y: number }) => g.key(t.x, t.y);
        for (const t of unit) expect(wear.unusable.has(key(t))).toBe(true);
        expect(wear.failedPieces()).toHaveLength(1);

        const changed: string[] = [];
        wear.onChange = (ts) => changed.push(...ts.map((t) => `${t.x},${t.y}`));
        const version = g.version;
        // the Repair tool may stroke any tile of the piece
        const stroke = tiles[tiles.length - 1];
        expect(w.builder.repairTrack([stroke])).toBe(true);

        expect(g.version, 'the trains and the warning triangle are told at once').toBeGreaterThan(
          version,
        );
        expect(wear.failedPieces()).toEqual([]);
        for (const t of unit) {
          expect(wear.unusable.has(key(t)), `tile ${t.x},${t.y}`).toBe(false);
          expect(g.get(t.x, t.y)!.wear.health).toBe(1);
          expect(stateOf(g.get(t.x, t.y)!)).toBe('healthy');
        }
        // the renderer redraws every tile of the piece, not only the one stroked
        expect(new Set(changed)).toEqual(new Set(unit.map((t) => `${t.x},${t.y}`)));
      });

  it('mending a piece that was only degraded, with no tick, tells no closure and keeps the version', () => {
    const w = simWorld({ terrain: 'grass', size: 96 });
    depotWith(w, GOODS, { x: 4, y: 4 });
    w.track.place(30, 30, 'curve', 0, 'main');
    w.builder.wear.setHealth(30, 30, rules.trackDegradedAt - 0.05);
    const version = w.track.version;
    expect(w.builder.repairTrack([{ x: 30, y: 30 }])).toBe(true);
    expect(w.track.version).toBe(version);
    expect(w.track.get(30, 30)!.wear.health).toBe(1);
  });

  it('a train held at a failed piece goes on after a repair, with nothing else changed', () => {
    const w = simWorld({ terrain: 'grass', size: 96 });
    depotWith(w, GOODS, { x: 4, y: 4 });
    line(w, 40, 30, 70);
    const quarry = new Station('quarry', 60, 29);
    w.builder.stations.push(quarry);
    const def = content.locomotives.find((d) => d.id === 'f7')!;
    const t = new Train([{ uid: 1, level: 0, def }]);
    expect(t.spawnAt(w.track, 44, 30, Dir.E)).toBe(true);
    t.schedule = [{ ...defaultStop(quarry.id), waitFull: false }];
    t.oil = t.oilCap;
    w.fleet.trains.push(t);
    expect(t.dispatch(w.track, w.builder, w.map)).toBe(true);
    t.onPathReady({ builder: w.builder });
    w.builder.wear.setHealth(52, 30, 0);

    let now = 0;
    const run = (done: () => boolean, seconds: number) => {
      for (let i = 0; i < seconds / 0.05 && !done(); i++) w.fleet.tick(0.05, (now += 0.05));
      return done();
    };
    expect(run(() => t.state === 'noRoute', 120)).toBe(true);
    expect(t.headTile!.x).toBeLessThan(52);
    expect(
      run(() => t.state === 'loading', 5),
      'still held while the piece is failed',
    ).toBe(false);

    expect(w.builder.repairTrack([{ x: 52, y: 30 }])).toBe(true);
    expect(run(() => t.state === 'loading', 180)).toBe(true);
  });
});
