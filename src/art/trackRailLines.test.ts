/**
 * The two rails of every drawn line lie one `RAIL_OFFSET` of their class from its centre line
 * (#746): a switch or curve drawn with another class's offset would otherwise go unnoticed.
 */
import { describe, expect, it } from 'vitest';
import type { Vec2 } from '../engine/iso';
import {
  CLASS_N,
  SWITCH3_ITEMS,
  TRACK_CLASSES,
  TRACK_ITEMS,
  isUnitKind,
  rotationCount,
  switchForms,
} from '../world/track';
import { unitDef, unitIconPaths, unitRailPaths, type SwitchForm } from '../world/trackGeom';
import { RAIL_OFFSET, railLines, tilePaths, type RailPath } from './trackIllustrated';

const TOL = 1e-6;

/** Every rail line the track generator draws, with where it came from. */
function everyPath(): { name: string; path: RailPath }[] {
  const out: { name: string; path: RailPath }[] = [];
  for (const it of [...TRACK_ITEMS, ...SWITCH3_ITEMS])
    for (let rotation = 0; rotation < rotationCount(it.kind); rotation++) {
      const name = `${it.kind}/${it.cls}/${it.cls2 ?? ''}/${rotation}`;
      if (isUnitKind(it.kind, it.cls)) {
        const kind = it.kind as 'curve' | 'switch' | 'switch3';
        const forms: SwitchForm[] = kind === 'switch' ? switchForms(CLASS_N[it.cls]) : ['turn'];
        for (const form of forms)
          unitRailPaths(kind, CLASS_N[it.cls], rotation, form).forEach((points, i) =>
            out.push({ name: `${name}/${form}/${i}`, path: { points, cls: it.cls } }),
          );
      } else tilePaths(it, rotation).forEach((path, i) => out.push({ name: `${name}/${i}`, path }));
    }
  return out;
}

const dist = (a: Vec2, b: Vec2) => Math.hypot(a.x - b.x, a.y - b.y);

describe('railLines', () => {
  it('puts both rails one RAIL_OFFSET of the class from the centre line, on opposite sides', () => {
    const all = everyPath();
    expect(all.length).toBeGreaterThan(0);
    for (const { name, path } of all) {
      const { left, right } = railLines(path);
      const want = RAIL_OFFSET[path.cls];
      expect(left.length, name).toBe(path.points.length);
      expect(right.length, name).toBe(path.points.length);
      path.points.forEach((p, i) => {
        // a zero-length chord (a repeated point) has no normal, so the rail stays on the line
        if (dist(left[i], p) === 0) return;
        expect(Math.abs(dist(p, left[i]) - want), `${name} left ${i}`).toBeLessThan(TOL);
        expect(Math.abs(dist(p, right[i]) - want), `${name} right ${i}`).toBeLessThan(TOL);
        // the two rails mirror each other about the centre point
        expect(Math.abs(left[i].x + right[i].x - 2 * p.x), name).toBeLessThan(TOL);
        expect(Math.abs(left[i].y + right[i].y - 2 * p.y), name).toBeLessThan(TOL);
      });
    }
  });

  it('keeps a straight run of any class parallel at the perpendicular distance RAIL_OFFSET', () => {
    for (const cls of TRACK_CLASSES) {
      const points = [0, 1, 2, 3].map((i) => ({ x: 0.3 * i, y: 0.4 * i }));
      const { left, right } = railLines({ points, cls });
      for (const rail of [left, right])
        for (const q of rail) {
          // perpendicular distance from the line through the origin along (0.6, 0.8)
          const d = Math.abs(q.x * 0.8 - q.y * 0.6);
          expect(Math.abs(d - RAIL_OFFSET[cls]), cls).toBeLessThan(TOL);
        }
    }
  });

  it('scales the offset with the path scale', () => {
    const points = [
      { x: 0, y: 0 },
      { x: 1, y: 0 },
    ];
    const { left } = railLines({ points, cls: 'main' }, 0.5);
    expect(Math.abs(Math.abs(left[0].y) - RAIL_OFFSET.main * 0.5)).toBeLessThan(TOL);
  });
});

describe('the three-way switch', () => {
  it('draws every member of its w x h block and fits its icon into one tile', () => {
    for (const it of SWITCH3_ITEMS)
      for (let rotation = 0; rotation < rotationCount(it.kind); rotation++) {
        const n = CLASS_N[it.cls];
        const def = unitDef('switch3', n, rotation);
        expect(def.members.length, `${it.cls}/${rotation}`).toBe(def.w * def.h);
        expect(Math.max(def.w, def.h)).toBe(2 * n - 1);
        for (const pts of unitIconPaths('switch3', n, rotation))
          for (const p of pts) {
            expect(Math.abs(p.x), `${it.cls}/${rotation}`).toBeLessThanOrEqual(0.5 + TOL);
            expect(Math.abs(p.y), `${it.cls}/${rotation}`).toBeLessThanOrEqual(0.5 + TOL);
          }
      }
  });
});
