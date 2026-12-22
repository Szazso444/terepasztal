import { describe, expect, it } from 'vitest';
import { LIGHT } from './groundFit';
import {
  COLUMNS,
  DECK_HALF,
  ROWS,
  SHADE_ALPHA,
  TrainShadows,
  shadowStrips,
  type ShadowBody,
} from './trainShadow';

const body = (part: Partial<ShadowBody> = {}): ShadowBody => ({
  x: 0,
  y: 0,
  angle: 0,
  length: 2,
  width: 0.48,
  height: 0.6,
  strength: 1,
  ...part,
});
/** How far a point lies across the heading, away from the light (+) or toward it (-). */
const across = (b: ShadowBody, x: number, y: number) => {
  const n = { x: -Math.sin(b.angle), y: Math.cos(b.angle) },
    away = n.x * LIGHT.x + n.y * LIGHT.y >= 0 ? 1 : -1;
  return ((x - b.x) * n.x + (y - b.y) * n.y) * away;
};

describe('a train’s shadow', () => {
  it('falls away from the light at every heading, and fades to nothing at each edge', () => {
    for (let k = 0; k < 48; k++) {
      const b = body({ angle: (k / 48) * Math.PI * 2 }),
        [strip] = shadowStrips([b]);
      expect(strip).toHaveLength(ROWS * COLUMNS);
      const off = strip.map(([x, y]) => across(b, x, y));
      expect(Math.max(...off)).toBeGreaterThanOrEqual(-Math.min(...off) - 1e-9);
      strip.forEach(([, , dark], i) => {
        const row = i % ROWS,
          column = Math.floor(i / ROWS);
        if (!row || row === ROWS - 1 || !column || column === COLUMNS - 1) expect(dark).toBe(0);
        else expect(dark).toBeGreaterThan(0.5);
      });
    }
  });

  it('reaches further from a taller body, across the light', () => {
    const far = (height: number) => {
      const b = body({ angle: Math.PI / 2, height });
      return Math.max(...shadowStrips([b])[0].map(([x, y]) => across(b, x, y)));
    };
    expect(far(0.7)).toBeGreaterThan(far(0.3) + 0.2);
  });

  it('runs on from one coupled car to the next, whichever way the bodies face', () => {
    const a = body(),
      b = body({ x: -2.2, angle: Math.PI }),
      apart = body({ x: -8 }),
      [p, q, r] = shadowStrips([a, b, apart]);
    // the rear of the first and, since the second faces back, its rear too meet in the gap
    const rear = p.slice(0, ROWS),
      meets = q.slice(0, ROWS);
    for (let row = 0; row < 3; row++) {
      expect(rear[row][0]).toBeCloseTo(-1.1, 6);
      expect(meets[row][0]).toBeCloseTo(-1.1, 6);
    }
    expect(rear[1][2]).toBeGreaterThan(0.4);
    expect(rear[1][2]).toBeLessThan(1);
    // a body too far away is an end of its own
    expect(Math.max(...r.slice(0, ROWS).map((v) => v[2]))).toBe(0);
    expect(Math.max(...r.slice(-ROWS).map((v) => v[2]))).toBe(0);
  });

  it('stays on the deck of a bridge', () => {
    for (let k = 0; k < 16; k++) {
      const b = body({ angle: (k / 16) * Math.PI * 2 });
      for (const [x, y] of shadowStrips([b], () => true)[0])
        expect(across(b, x, y)).toBeLessThanOrEqual(DECK_HALF + 1e-9);
    }
  });

  it('draws all trains in one mesh, and folds up what is gone', () => {
    const shadows = new TrainShadows(),
      frame = (n: number) => {
        shadows.begin();
        for (let i = 0; i < n; i++) shadows.add([body({ x: 10 + i * 9 })], [0]);
        shadows.end();
        const { uvs } = shadows.mesh.geometry;
        let most = 0,
          reach = 0;
        const { positions } = shadows.mesh.geometry;
        for (let k = 0; k < positions.length; k += 2)
          if (positions[k] || positions[k + 1]) {
            most = Math.max(most, uvs[k]);
            reach++;
          }
        return { most, reach };
      };
    expect(frame(3)).toEqual({ most: 1, reach: 3 * ROWS * COLUMNS });
    expect(frame(40).reach).toBe(40 * ROWS * COLUMNS);
    expect(frame(1).reach).toBe(ROWS * COLUMNS);
    frame(0);
    expect(shadows.mesh.visible).toBe(false);
  });

  it('is fainter by night', () => {
    const shadows = new TrainShadows();
    expect(shadows.mesh.alpha).toBeCloseTo(SHADE_ALPHA, 6);
    shadows.setNight(1);
    expect(shadows.mesh.alpha).toBeLessThan(SHADE_ALPHA / 2);
    expect(shadows.mesh.alpha).toBeGreaterThan(0);
  });
});
