import { describe, expect, it, vi } from 'vitest';
import { line, simWorld, station } from '../testing/simWorld';
import { rules, DEFAULT_RULES } from './rules';

vi.mock('../engine/audio', () => ({ sfx: vi.fn() }));

describe('a loading train whose way is cut', () => {
  it('is marked as the rails go, and cleared when they are laid again', () => {
    Object.assign(rules, DEFAULT_RULES);
    const w = simWorld({ terrain: 'grass', size: 64 });
    line(w, 10, 40, 50);
    station(w, 'depot', 8, 40);
    const near = station(w, 'farm', 20, 39);
    const far = station(w, 'farm', 30, 39);
    const loco = w.inventory.add('mav375', 0);
    const wagon = w.inventory.add('flatbed', 0);
    const t = w.fleet.create([loco.uid], [wagon.uid], [near.id, far.id]);
    if (typeof t === 'string') throw new Error(t);
    t.coal = t.coalCap;
    t.water = t.waterCap;
    for (let i = 0; i < 4000 && !(t.state === 'loading' && t.atStation === near); i++)
      w.fleet.tick(0.1, i * 0.1);
    expect(t.state).toBe('loading');
    expect(t.lostStop).toBeNull();
    w.builder.free = true;
    expect(w.builder.removeTrack(26, 40)).toBe(true);
    w.fleet.tick(0.1, 500);
    expect(t.lostStop).toBe(far.id);
    line(w, 26, 40, 26);
    w.fleet.tick(0.1, 500.1);
    expect(t.lostStop).toBeNull();
  });
});
