import { describe, it, expect, beforeEach } from 'vitest';
import { simWorld } from '../testing/simWorld';
import { rules, DEFAULT_RULES } from './rules';
import { Junctions } from './junctions';
import { Traffic } from './traffic';
import {
  CLASS_N,
  SWITCH3_ITEMS,
  TrackGraph,
  footprintOf,
  pieceCost,
  type TrackClass,
  type TrackItem,
} from '../world/track';

beforeEach(() => Object.assign(rules, DEFAULT_RULES));

const CLASSES = SWITCH3_ITEMS.map((i) => i.cls);
const world = () => {
  const w = simWorld({ terrain: 'grass', size: 64 });
  w.regions.unlocked.fill(true);
  return w;
};
const item = (cls: TrackClass): TrackItem => ({ kind: 'switch3', cls, cls2: cls });

describe('the three-way switch is priced from track.json', () => {
  it('costs about 1.5x the two-way switch of its class, every resource', () => {
    // a large scale keeps per-piece rounding out of the ratio
    rules.trackCostScale = 100;
    for (const cls of CLASSES) {
      const one = pieceCost('switch', cls);
      const three = pieceCost('switch3', cls);
      expect(Object.keys(three).sort()).toEqual(Object.keys(one).sort());
      for (const k of Object.keys(one)) {
        const ratio = three[k] / one[k];
        expect(ratio, `${cls} ${k}`).toBeGreaterThanOrEqual(1.2);
        expect(ratio, `${cls} ${k}`).toBeLessThanOrEqual(1.8);
      }
    }
  });
});

describe('building a three-way switch', () => {
  it('lays every class, with the cost the check quoted, on its whole footprint', () => {
    for (const cls of CLASSES) {
      const w = world();
      w.builder.free = true;
      const c = w.builder.checkTrack(20, 20, item(cls), 0);
      expect(c.ok, `${cls}: ${c.reason}`).toBe(true);
      expect(w.builder.placeTrack(20, 20, item(cls), 0)).toBe(true);
      for (const f of footprintOf(20, 20, 'switch3', 0, cls)) {
        const p = w.track.get(f.x, f.y);
        expect(p?.kind, `${cls} ${f.x},${f.y}`).toBe('switch3');
        if (CLASS_N[cls] > 1) expect(p?.unit).toMatchObject({ ax: 20, ay: 20 });
      }
    }
  });

  it('refuses a piece laid over a wide one', () => {
    for (const cls of CLASSES.filter((c) => CLASS_N[c] > 1)) {
      const w = world();
      w.builder.free = true;
      expect(w.builder.placeTrack(20, 20, item(cls), 0)).toBe(true);
      const again = w.builder.checkTrack(20, 20, { kind: 'straight', cls, cls2: cls }, 1);
      expect(again.ok).toBe(false);
    }
  });

  it('refuses a block that runs off the map, whichever way it is turned', () => {
    const w = world();
    w.builder.free = true;
    let off = 0;
    for (const rot of [0, 1, 2, 3])
      for (const [x, y] of [
        [0, 0],
        [w.track.w - 1, w.track.h - 1],
      ]) {
        const out = footprintOf(x, y, 'switch3', rot, 'main').some(
          (t) => t.x < 0 || t.y < 0 || t.x >= w.track.w || t.y >= w.track.h,
        );
        if (!out) continue;
        off++;
        expect(w.builder.checkTrack(x, y, item('main'), rot).ok).toBe(false);
      }
    expect(off).toBeGreaterThan(0);
  });

  it('survives the save round trip: anchors in, the same pieces out', () => {
    for (const cls of CLASSES) {
      const w = world();
      w.builder.free = true;
      for (const rot of [0, 1, 2, 3]) w.builder.placeTrack(8 + rot * 12, 20, item(cls), rot);
      const saved: [number, number, string, number, TrackClass, TrackClass | undefined][] = [];
      for (const t of w.track.anchors())
        saved.push([t.x, t.y, t.piece.kind, t.piece.rot, t.piece.cls, t.piece.cls2]);
      expect(saved).toHaveLength(4);
      const g = new TrackGraph(w.track.w, w.track.h);
      for (const [x, y, kind, rot, c, c2] of saved)
        g.place(x, y, kind as 'switch3', rot, c ?? 'branch', c2);
      const dump = (t: TrackGraph) =>
        [...t.tiles()].map((q) => [q.x, q.y, q.piece.kind, q.piece.rot, q.piece.links]);
      expect(dump(g)).toEqual(dump(w.track));
    }
  });
});

describe('traffic control treats it as a junction', () => {
  it('clusters it as a junction seed, and cuts sections at every tile of it', () => {
    for (const cls of CLASSES) {
      const w = world();
      w.builder.free = true;
      w.builder.placeTrack(20, 20, item(cls), 0);
      const j = new Junctions(w.track);
      j.rebuild();
      expect(j.count, cls).toBe(1);
      const t = new Traffic(w.track, {
        stations: [],
        gateTrack: () => undefined,
      } as unknown as ConstructorParameters<typeof Traffic>[1]);
      t.rebuildSections();
      for (const f of footprintOf(20, 20, 'switch3', 0, cls))
        if (w.track.get(f.x, f.y)) expect(t.sectionOf(f.x, f.y), `${cls}`).toBeLessThan(0);
    }
  });
});
