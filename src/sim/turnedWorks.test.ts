import { describe, expect, it, vi } from 'vitest';
import { Dir } from '../engine/iso';
import { straightBore } from '../testing/bores';
import { simWorld } from '../testing/simWorld';
import { rampLength } from '../world/clearance';
import {
  buildingDef,
  buildingFootprint,
  buildingFromJSON,
  buildingFromLevel,
  buildingSpan,
  buildingToJSON,
  buildingToLevel,
} from './buildings';
import { Commands } from './commands';

vi.mock('../engine/audio', () => ({ sfx: vi.fn() }));

const WORKS = ['reactor', 'workshop', 'electronics_works', 'fuel_works', 'laboratory'];
const ROTS = [0, 1, 2, 3];
function world() {
  const w = simWorld({ terrain: 'grass', size: 64 });
  for (let i = 0; i < w.regions.unlocked.length; i++) w.regions.own(i);
  w.economy.tier = 5;
  w.builder.free = true;
  return w;
}

describe('a works placed turned', () => {
  it('takes its footprint turned, from every tile of it, and keeps the turn in a save and a level', () => {
    for (const id of WORKS)
      for (const rot of ROTS) {
        const w = world(),
          why = `${id} r${rot}`,
          span = buildingSpan(buildingDef(id), rot),
          flat = buildingSpan(buildingDef(id), 0);
        expect([span.w, span.h], why).toEqual(rot % 2 ? [flat.h, flat.w] : [flat.w, flat.h]);
        const b = w.builder.placeBuilding(20, 20, id, rot)!;
        expect(b.rot ?? 0, why).toBe(rot);
        for (const t of buildingFootprint(id, 20, 20, rot))
          expect(w.builder.buildingAt(t.x, t.y), why).toBe(b);
        expect(w.builder.buildingAt(20 + span.w, 20), why).toBeUndefined();
        expect(buildingFromJSON(JSON.parse(JSON.stringify(buildingToJSON(b)))).rot, why).toBe(rot);
        expect(buildingFromLevel(buildingToLevel(b)).rot, why).toBe(rot);
        const commands = new Commands(w);
        w.builder.free = false;
        commands.act(() => w.builder.removeBuilding(20 + span.w - 1, 20 + span.h - 1));
        expect(w.builder.buildings.size, why).toBe(0);
        expect(commands.history.undo(), why).toEqual({ ok: true });
        expect(w.builder.buildingAt(20, 20)?.rot ?? 0, why).toBe(rot);
      }
  });

  it('keeps every line at its height over it, whichever way it stands', () => {
    for (const id of WORKS) {
      const rises = ROTS.map((rot) => {
        const w = world();
        w.builder.placeBuilding(24, 20, id, rot);
        const path = straightBore(8, 20, Dir.E, 2 * rampLength('branch', 8) + 17, 'branch').path;
        const c = w.builder.checkBore(path, 'branch', 'over');
        return c.ok ? c.rise : c.reason;
      });
      expect(new Set(rises).size, `${id}: ${rises.join(' | ')}`).toBe(1);
    }
  });
});
