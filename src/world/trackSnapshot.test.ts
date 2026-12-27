import { describe, it, expect } from 'vitest';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import type { Vec2 } from '../engine/iso';
import { TRACK_ITEMS, footprintOf, itemKey, pieceLinks, rotationCount, CLASS_N } from './track';
import { unitDef, type SwitchForm } from './trackGeom';

// Every piece that existed before rectangular blocks, as develop built it: footprints, links and
// routes of TRACK_ITEMS x rotations x forms. The fixture was taken from the square-only code; a
// change that moves a number in it changes every saved layout. Pieces added later are not in it
// (`SNAPSHOT_KINDS`); regenerate with UPDATE_TRACK_SNAPSHOT=1 only when that was the point.

const FIXTURE = new URL('./trackSnapshot.fixture.json', import.meta.url);
const SNAPSHOT_KINDS = new Set(['straight', 'curve', 'switch', 'crossing', 'bridge']);

const r4 = (n: number) => Math.round(n * 1e4) / 1e4;
const hashPts = (pts: Vec2[]) =>
  createHash('sha1')
    .update(JSON.stringify(pts.map((p) => [r4(p.x), r4(p.y)])))
    .digest('hex')
    .slice(0, 12);

function take(): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const it of TRACK_ITEMS) {
    if (!SNAPSHOT_KINDS.has(it.kind) || it.cls === 'maglev' || it.cls2 === 'maglev') continue;
    if (it.cls2 === 'hyperloop') continue;
    const rots = rotationCount(it.kind);
    for (let rot = 0; rot < rots; rot++) {
      const key = `${itemKey(it)}:${rot}`;
      const entry: Record<string, unknown> = {
        links: pieceLinks(it.kind, rot),
        footprint: footprintOf(0, 0, it.kind, rot, it.cls),
      };
      if ((it.kind === 'curve' || it.kind === 'switch') && CLASS_N[it.cls] > 1) {
        const forms: SwitchForm[] = it.kind === 'switch' ? ['turn', 'parallel'] : ['turn'];
        entry.units = forms.map((form) => {
          const def = unitDef(it.kind as 'curve' | 'switch', CLASS_N[it.cls], rot, form);
          return {
            form,
            members: def.members.map((m) => ({
              dx: m.dx,
              dy: m.dy,
              clear: m.clear,
              links: m.links.map((l) => [
                l.in,
                l.out,
                l.route,
                r4(l.len),
                l.radius === null ? null : r4(l.radius),
                hashPts(l.pts),
              ]),
            })),
            routes: def.routes.map((r) => ({
              members: r.members,
              length: r4(r.length),
              diverging: r.diverging,
              pts: hashPts(r.pts),
            })),
          };
        });
      }
      out[key] = entry;
    }
  }
  return out;
}

describe('track pieces against the develop snapshot', () => {
  const now = JSON.parse(JSON.stringify(take())) as Record<string, unknown>;
  if (process.env.UPDATE_TRACK_SNAPSHOT && !existsSync(FIXTURE)) {
    writeFileSync(FIXTURE, JSON.stringify(now, null, 1) + '\n');
  }
  const saved = JSON.parse(readFileSync(FIXTURE, 'utf8')) as Record<string, unknown>;
  it('covers every existing piece', () => {
    expect(Object.keys(now).sort()).toEqual(Object.keys(saved).sort());
  });
  for (const key of Object.keys(saved)) {
    it(`${key}: footprint, links and routes are unchanged`, () => {
      expect(now[key]).toEqual(saved[key]);
    });
  }
});
