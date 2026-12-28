// What each tile of a crossing shows: on the ground what runs there, in the air what stands off it,
// and the bridge under it for what the bridge carries.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Terrain } from '../world/tiles';
import { NO_LEVEL } from '../world/elevation';
import { railProfile, type RailBed } from '../world/railProfile';
import type { TrackClass } from '../world/track';
import { bridgeSpan, onDeck } from '../sim/bridges';
import { DEFAULT_RULES, rules } from '../sim/rules';
import { simWorld } from '../testing/simWorld';
import { overpassAhead } from './overpassGhost';
import { bedAlong, bedBelow } from './raisedRail';

vi.mock('../engine/audio', () => ({ sfx: vi.fn() }));
beforeEach(() => Object.assign(rules, DEFAULT_RULES));

const SIZE = 48,
  AT = 20,
  key = (x: number, y: number) => y * SIZE + x;
function world() {
  const w = simWorld({ terrain: 'grass', size: SIZE });
  w.builder.free = true;
  w.map.groundLevel = new Uint8Array(SIZE * SIZE).fill(NO_LEVEL);
  return w;
}
/** A lower line down column AT and, over it, the upper one along row AT. */
function cross(w: ReturnType<typeof world>, upper: TrackClass, lower?: TrackClass) {
  for (let t = 8; t <= 32; t++) {
    if (t === AT) continue;
    if (lower) w.track.place(AT, t, 'straight', 0, lower);
    w.track.place(t, AT, 'straight', 1, upper);
  }
  if (lower) w.track.place(AT, AT, 'crossing', 1, upper, lower);
  else w.track.place(AT, AT, 'straight', 1, upper);
}
const beds = (w: ReturnType<typeof world>): Map<number, RailBed> =>
  railProfile(
    w.map,
    w.track,
    (x, y) => !!w.builder.bridgeAt(x, y),
    w.builder.underground,
    (x, y) => w.builder.bridgeAt(x, y)?.deck,
    w.builder.overpasses(),
  );

describe('the beds of a crossing', () => {
  it('are told apart by the way they run, and what is on the ground by itself', () => {
    const w = world();
    cross(w, 'maglev', 'maglev');
    const tile = beds(w).get(key(AT, AT))!;
    expect(bedAlong(tile, 'x')?.raised).toBe('maglev');
    expect(bedAlong(tile, 'y')?.raised).toBeUndefined();
    expect(bedBelow(tile)).toBe(bedAlong(tile, 'y'));
    // of a tile with one line that is up, the ground below it
    const ramp = beds(w).get(key(AT + 2, AT))!;
    expect(ramp.raised).toBe('maglev');
    expect(bedBelow(ramp).hump).toBeUndefined();
  });
});

describe('a bridge under a line that passes over it', () => {
  for (const upper of ['maglev', 'hyperloop'] as const)
    it(`carries the rail or the road, not the ${upper}`, () => {
      for (const lower of ['main', undefined] as const) {
        const w = world();
        for (let y = 17; y <= 23; y++) {
          w.map.terrain[key(AT, y)] = Terrain.Water;
          expect(w.builder.placeBuilding(AT, y, 'bridge_stone')).toBeTruthy();
          if (!lower) w.builder.roads.add(AT, y);
        }
        cross(w, upper, lower);
        const carried = onDeck(w.builder, AT, AT);
        expect(carried?.cls).toBe(lower);
        const span = bridgeSpan(w.builder, w.builder.bridgeAt(AT, AT)!);
        expect(span.axis).toBe(0);
        expect(span.length).toBe(7);
      }
    });
});

describe('the ghost of what would rise', () => {
  it('shows a tube over a tube, and a guideway over the road in hand', () => {
    const w = world();
    for (let y = 8; y <= 32; y++) w.track.place(AT, y, 'straight', 0, 'hyperloop');
    const hand = Array.from({ length: 21 }, (_, i) => ({
      x: AT - 10 + i,
      y: AT,
      frame: i === 10 ? 'track/crossing_hyperloop_hyperloop_1' : 'track/straight_hyperloop_1',
    }));
    const up = overpassAhead(w.builder, hand);
    expect(bedAlong(up.get(key(AT, AT)), 'x')?.raised).toBe('hyperloop');
    expect(up.has(key(AT - 10, AT))).toBe(false);

    const v = world();
    cross(v, 'maglev');
    expect(overpassAhead(v.builder, [], [{ x: 5, y: 5 }]).size).toBe(0);
    const lifted = overpassAhead(v.builder, [], [{ x: AT, y: AT }]);
    expect(lifted.get(key(AT, AT))?.raised).toBe('maglev');
  });
});
