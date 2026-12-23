import { describe, expect, it } from 'vitest';
import { doorsOf } from './doors';
import { depotTrackTiles, stationDef, stationFootprint, stationGates } from './stations';

/** The Maglev depot: a platform station of 4 x 2 tiles beside a line that runs through one row. */
describe('a depot with track rows', () => {
  const def = stationDef('maglev_depot');
  const key = (t: { x: number; y: number }) => `${t.x},${t.y}`;

  it('covers 4 x 2 tiles, turned 2 x 4', () => {
    expect(stationFootprint('maglev_depot', 10, 20, 0)).toHaveLength(8);
    expect(stationFootprint('maglev_depot', 10, 20, 1).map(key)).toContain('11,23');
  });

  it('carries its track on one row, which turns with the footprint', () => {
    expect(depotTrackTiles(def, 10, 20, 0).map(key)).toEqual(['10,20', '11,20', '12,20', '13,20']);
    expect(depotTrackTiles(def, 10, 20, 1).map(key)).toEqual(['11,20', '11,21', '11,22', '11,23']);
    expect(depotTrackTiles(def, 10, 20, 2).map(key).sort()).toEqual(
      ['10,21', '11,21', '12,21', '13,21'].sort(),
    );
    expect(depotTrackTiles(def, 10, 20, 3).map(key).sort()).toEqual(
      ['10,20', '10,21', '10,22', '10,23'].sort(),
    );
  });

  it('has one gate at each end of that row and none beside the platform', () => {
    expect(stationGates('maglev_depot', 10, 20, 0).map(key)).toEqual(['9,20', '14,20']);
    expect(stationGates('maglev_depot', 10, 20, 1).map(key)).toEqual(['11,19', '11,24']);
    expect(stationGates('maglev_depot', 10, 20, 2).map(key)).toEqual(['9,21', '14,21']);
    expect(stationGates('maglev_depot', 10, 20, 3).map(key)).toEqual(['10,19', '10,24']);
  });

  it('opens its street door on the platform side, away from the line', () => {
    for (let rot = 0; rot < 4; rot++) {
      const door = doorsOf(def, 10, 20, rot)[0];
      const track = depotTrackTiles(def, 10, 20, rot).map(key);
      expect(track).not.toContain(key(door.tile));
      expect(stationFootprint('maglev_depot', 10, 20, rot).map(key)).not.toContain(key(door.reach));
    }
  });

  it('leaves a shed as it was: every row of a long depot carries track', () => {
    const narrow = stationDef('narrow_depot');
    expect(depotTrackTiles(narrow, 3, 4, 0).map(key)).toEqual(['3,4', '4,4']);
    expect(stationGates('narrow_depot', 3, 4, 0).map(key)).toEqual(['2,4', '5,4']);
  });
});
