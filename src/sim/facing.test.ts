import { describe, expect, it } from 'vitest';
import { simWorld, line } from '../testing/simWorld';
import { STATION_DEFS } from './stations';
import { chooseFacing, facingRotations } from './facing';
import { facedTile } from './build';

/** The corner a test stands a building on, with room all round on a flat grass map. */
const X = 30;
const Y = 20;
const grass = () => {
  const w = simWorld({ terrain: 'grass', size: 64 });
  w.builder.free = true;
  return w;
};
const rail = { kind: 'straight', cls: 'branch', cls2: 'branch' } as const;

describe('the rule by which a building turns to the track beside it', () => {
  it('lists the rotations that touch, in order, and keeps the one it has', () => {
    expect(facingRotations((r) => r === 3 || r === 1)).toEqual([1, 3]);
    expect(chooseFacing([1, 3], 0, false)).toBe(1);
    // stable: a rotation that still faces track is kept, however often it is asked
    for (let i = 0; i < 4; i++) expect(chooseFacing([1, 3], 3, false)).toBe(3);
    // a hand turn (R) steps on among them only
    expect(chooseFacing([1, 3], 3, true)).toBe(1);
    expect(chooseFacing([], 2, true)).toBe(2);
  });

  it('turns a one-tile decor to the side of the track, for each of the four neighbours', () => {
    for (const rot of [0, 1, 2, 3]) {
      const w = grass();
      const f = facedTile(X, Y, rot);
      expect(w.builder.placeTrack(f.x, f.y, rail, f.x !== X ? 0 : 1), `r${rot}`).toBeTruthy();
      expect(w.builder.trackFacingRots(X, Y), `track at the front of r${rot}`).toEqual([rot]);
    }
  });

  it('is stable where two tracks are equally near: both are offered, the one in hand kept', () => {
    const w = grass();
    line(w, 2, Y + 1, 60);
    line(w, 2, Y - 1, 60);
    const rots = w.builder.trackFacingRots(X, Y);
    expect(rots).toEqual([0, 2]);
    expect(chooseFacing(rots, 2, false)).toBe(2);
    expect(chooseFacing(rots, 0, false)).toBe(0);
    expect(chooseFacing(rots, 1, false)).toBe(0);
  });

  it('turns every depot to the track at its gates, and offers nothing where there is none', () => {
    const depots = STATION_DEFS.filter((d) => d.depot);
    expect(depots.length).toBeGreaterThan(0);
    for (const d of depots) {
      const w = grass();
      expect(w.builder.stationFacingRots(d.id, X, Y), d.id).toEqual([]);
      // along x, ending at the depot's west gate (X - 1)
      line(w, 2, Y, X - 1);
      const rots = w.builder.stationFacingRots(d.id, X, Y);
      expect(rots.length, d.id).toBeGreaterThan(0);
      // each offered rotation really touches the track: the placing test says so too
      for (const r of rots)
        expect(w.builder.hasAdjacentTrack(X, Y, d.id, r), `${d.id} r${r}`).toBe(true);
      // the offers are one axis (a rotation and the one opposite it), never both
      expect(new Set(rots.map((r) => r % 2)).size, d.id).toBe(1);
    }
  });
});
