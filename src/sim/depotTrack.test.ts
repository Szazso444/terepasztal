import { beforeEach, describe, expect, it, vi } from 'vitest';
import { emptyMap } from '../world/mapgen';
import { Terrain } from '../world/tiles';
import { RegionState } from '../world/regions';
import { LINES, networkOf, TrackGraph, type TrackClass } from '../world/track';
import { Builder } from './build';
import { Economy } from './economy';
import { depotTrackTiles, STATION_DEFS } from './stations';
import { DEFAULT_RULES, rules } from './rules';
import { STR } from '../strings';
import { storeWith } from '../testing/storeFixtures';

// the build rules play a sound when a piece goes down
vi.mock('../engine/audio', () => ({ sfx: vi.fn() }));
beforeEach(() => Object.assign(rules, DEFAULT_RULES));

const SIZE = 24;
const X = 10;
const Y = 10;

/** A builder in editor mode on level grass with one depot at (X, Y). */
function withDepot(id: string, rot: number) {
  const map = emptyMap(7, SIZE, SIZE, Terrain.Grass);
  const regions = new RegionState(map);
  for (let i = 0; i < regions.unlocked.length; i++) regions.own(i);
  const track = new TrackGraph(SIZE, SIZE);
  const builder = new Builder(map, regions, track, new Economy(), storeWith({}).stores);
  builder.free = true;
  builder.groundCheck = () => true;
  expect(builder.placeStation(X, Y, id, rot)).toBeTruthy();
  return builder;
}
const CLASSES = Object.keys(LINES) as TrackClass[];
const DEPOTS = STATION_DEFS.filter((d) => d.depot);
const gaugeOfLine = (cls: TrackClass) => {
  const net = networkOf(cls);
  return net === 'standard' ? 'regular' : net;
};

describe('track through a depot', () => {
  it('is a straight of its own gauge that runs from gate to gate, and nothing else', () => {
    for (const def of DEPOTS)
      for (let rot = 0; rot < 4; rot++) {
        const b = withDepot(def.id, rot);
        for (const cls of CLASSES)
          for (let r = 0; r < 4; r++)
            for (const t of depotTrackTiles(def, X, Y, rot)) {
              const c = b.checkTrack(t.x, t.y, { kind: 'straight', cls }, r);
              // at rotation 0 the rows run east to west, as a straight does at rotation 1
              const along = r % 2 !== rot % 2;
              const own = gaugeOfLine(cls) === (def.gauge ?? 'regular');
              expect(c.ok, `${cls} turned ${r} through ${def.id} turned ${rot}`).toBe(along && own);
            }
      }
  });

  it('says why a line of another gauge, or one across the shed, is refused', () => {
    const b = withDepot('narrow_depot', 0);
    for (const [cls, rot] of [
      ['maglev', 1],
      ['narrow', 0],
    ] as const)
      expect(b.checkTrack(X, Y, { kind: 'straight', cls }, rot).reason).toBe(
        STR.build.depotThrough,
      );
  });

  it('is no curve and no crossing', () => {
    const b = withDepot('narrow_depot', 0);
    for (const kind of ['curve', 'crossing'] as const)
      for (let r = 0; r < 4; r++)
        expect(b.checkTrack(X, Y, { kind, cls: 'narrow', cls2: 'narrow' }, r).ok).toBe(false);
  });
});
