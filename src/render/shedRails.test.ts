import { describe, expect, it } from 'vitest';
import { stationDef } from '../sim/stations';
import { TrackGraph, type TrackClass } from '../world/track';
import { shedRails } from './shedRails';

const shed = (id: string, rot: number) => ({ def: stationDef(id), x: 10, y: 10, rot });
const lay = (t: TrackGraph, x: number, y: number, cls: TrackClass, rot: number) =>
  t.place(x, y, 'straight', rot, cls);
const frames = (id: string, rot: number, t = new TrackGraph(32, 32)) =>
  shedRails(shed(id, rot), t).map((r) => `${r.x},${r.y} ${r.frame}`);

describe('the rails on a depot floor', () => {
  it('run the length of the shed in its own gauge, with nothing on its gates yet', () => {
    expect(frames('narrow_depot', 0)).toEqual([
      '10,10 track/straight_narrow_1',
      '11,10 track/straight_narrow_1',
    ]);
    expect(frames('narrow_depot', 3).sort()).toEqual([
      '10,10 track/straight_narrow_0',
      '10,11 track/straight_narrow_0',
    ]);
    expect(new Set(frames('depot', 1).map((f) => f.split(' ')[1]))).toEqual(
      new Set(['track/straight_branch_0']),
    );
  });

  it('take the line of the gate they lead to, and of the other end where a gate is bare', () => {
    const t = new TrackGraph(32, 32);
    lay(t, 9, 10, 'main', 1);
    lay(t, 12, 10, 'trunk', 1);
    lay(t, 12, 11, 'main', 1);
    expect(frames('depot', 0, t)).toEqual([
      '10,10 track/straight_main_1',
      '11,10 track/straight_trunk_1',
      '10,11 track/straight_main_1',
      '11,11 track/straight_main_1',
    ]);
  });

  it('leave out track that does not run in: across the gate, or of another gauge', () => {
    const t = new TrackGraph(32, 32);
    lay(t, 9, 10, 'main', 0);
    lay(t, 12, 10, 'narrow', 1);
    expect(frames('depot', 0, t).slice(0, 2)).toEqual([
      '10,10 track/straight_branch_1',
      '11,10 track/straight_branch_1',
    ]);
  });

  it('leave the tiles alone where the player ran real track through', () => {
    const t = new TrackGraph(32, 32);
    lay(t, 10, 10, 'narrow', 1);
    expect(frames('narrow_depot', 0, t)).toEqual(['11,10 track/straight_narrow_1']);
  });

  it('keep to the track row of a platform depot', () => {
    expect(frames('maglev_depot', 0)).toEqual(
      [10, 11, 12, 13].map((x) => `${x},10 track/straight_maglev_1`),
    );
    expect(frames('maglev_depot', 1)).toEqual(
      [10, 11, 12, 13].map((y) => `11,${y} track/straight_maglev_0`),
    );
  });

  it('are none for a station that is no depot', () => {
    expect(frames('station', 0)).toEqual([]);
  });
});
