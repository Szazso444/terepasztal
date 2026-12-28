// The current of a tube that goes below, under another tube that crosses it on the surface.
import { describe, expect, it, vi } from 'vitest';
import { Dir } from '../engine/iso';
import { layStraightBore } from '../testing/bores';
import { simWorld, station } from '../testing/simWorld';
import { BELOW } from '../world/below';
import { tubeLive } from './tube';

vi.mock('../engine/audio', () => ({ sfx: vi.fn() }));

const ROW = 20;

describe('the current of a tube under another that goes below', () => {
  it('reaches past the crossing, down the ramp, under the ground and up again', () => {
    const w = simWorld({ terrain: 'grass', size: 64 });
    w.builder.free = true;
    station(w, 'tube_terminal', 2, ROW);
    // the lower line runs on the surface under a second tube, then below
    for (let x = 2; x <= 20; x++) if (x !== 12) w.track.place(x, ROW, 'straight', 1, 'hyperloop');
    for (let y = ROW - 4; y <= ROW + 4; y++)
      if (y !== ROW) w.track.place(12, y, 'straight', 0, 'hyperloop');
    w.track.place(12, ROW, 'crossing', 0, 'hyperloop', 'hyperloop');
    layStraightBore(w.track, 21, ROW, Dir.E, 15);
    for (let x = 36; x <= 44; x++) w.track.place(x, ROW, 'straight', 1, 'hyperloop');
    const live = (x: number, y: number) => tubeLive(w.track, w.builder.stations, x, y, () => true);
    expect([live(18, ROW), live(28, ROW + BELOW), live(42, ROW)]).toEqual([true, true, true]);
    // the line on top has no terminal of its own
    expect(live(12, ROW - 3)).toBe(false);
  });
});
