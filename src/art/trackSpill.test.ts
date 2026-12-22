import { describe, expect, it } from 'vitest';
import {
  facingSwitch,
  joinSpans,
  unitDef,
  unitRailPaths,
  type SwitchForm,
} from '../world/trackGeom';
import { CLASS_N, type TrackClass } from '../world/track';
import { spillTiles } from './trackIllustrated';

const LINES: TrackClass[] = ['branch', 'main', 'trunk', 'maglev'];
/** Half the bed of each line, from its middle to the outer edge of its shoulder. */
const HALF_BED = { branch: 0.29, main: 0.35, trunk: 0.38, maglev: 0.3 } as Record<
  TrackClass,
  number
>;

/** The tiles the frames of one switch of a pair draw on, in the first switch's coordinates. */
function drawn(cls: TrackClass, rot: number, form: SwitchForm, dx: number, dy: number) {
  const spill = spillTiles('switch', cls, rot, form);
  return unitDef('switch', CLASS_N[cls], rot, form).members.flatMap((m, i) =>
    [{ x: 0, y: 0 }, ...spill[i]].map((d) => `${m.dx + d.x + dx},${m.dy + d.y + dy}`),
  );
}

describe('the bed between two joined switches', () => {
  it('is drawn to its full width on every line, over every span and turn', () => {
    for (const cls of LINES)
      for (const span of joinSpans(CLASS_N[cls]))
        for (let rot = 0; rot < 4; rot++) {
          const form: SwitchForm = `join${span}`;
          const f = facingSwitch(CLASS_N[cls], rot, span);
          const tiles = [...drawn(cls, rot, form, 0, 0), ...drawn(cls, f.rot, form, f.dx, f.dy)];
          const at = `${cls} ${span} apart, turn ${rot}`;
          expect(new Set(tiles).size, `${at}: no tile is drawn twice`).toBe(tiles.length);
          const lane = unitRailPaths('switch', CLASS_N[cls], rot, form)[1];
          for (let i = 1; i < lane.length; i++) {
            const a = lane[i - 1],
              b = lane[i],
              l = Math.hypot(b.x - a.x, b.y - a.y);
            if (l < 1e-9) continue;
            for (const half of [-HALF_BED[cls], HALF_BED[cls]]) {
              const x = (a.x + b.x) / 2 - ((b.y - a.y) / l) * half,
                y = (a.y + b.y) / 2 + ((b.x - a.x) / l) * half;
              expect(tiles, `${at}, point ${i}`).toContain(`${Math.round(x)},${Math.round(y)}`);
            }
          }
        }
  });

  it('leaves the frames of a lone switch on their own tiles', () => {
    for (const cls of LINES)
      for (const form of ['turn', 'parallel'] as const)
        expect(spillTiles('switch', cls, 0, form).flat()).toEqual([]);
  });
});
