import { describe, expect, it } from 'vitest';
import { tileToWorld } from '../engine/iso';
import { LIGHT } from './groundFit';
import { LEVEL_GROUND } from './slope';
import {
  DECK_HALF,
  SHADE_ALPHA,
  STRIDE,
  THROWN,
  ShadowQuads,
  coverAt,
  layOver,
  reachOf,
  shadeAlpha,
  shadesOf,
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
const light = Math.hypot(LIGHT.x, LIGHT.y);
/** How far the shadow of a body can be followed from its middle along a direction, tiles. */
const follow = (b: ShadowBody, dx: number, dy: number) => {
  const [s] = shadesOf([b]);
  let t = 0;
  while (t < 6 && coverAt(s, b.x + dx * t, b.y + dy * t) > 0.3) t += 0.01;
  return t;
};

describe('a train’s shadow', () => {
  it('is darkest under the body, falls along the light at every heading, and ends softly', () => {
    for (let k = 0; k < 48; k++) {
      const angle = (k / 48) * Math.PI * 2,
        b = body({ angle }),
        [s] = shadesOf([b]);
      expect(coverAt(s, 0, 0)).toBe(1);
      const away = follow(b, LIGHT.x / light, LIGHT.y / light),
        toward = follow(b, -LIGHT.x / light, -LIGHT.y / light);
      expect(away, `heading ${k}`).toBeGreaterThan(toward + 0.4);
      // no step anywhere: from one hundredth of a tile to the next it changes a little
      let last = 1;
      for (let t = 0; t < 3; t += 0.01) {
        const dark = coverAt(s, (LIGHT.x / light) * t, (LIGHT.y / light) * t);
        expect(Math.abs(dark - last)).toBeLessThan(0.17);
        last = dark;
      }
      expect(last).toBe(0);
    }
  });

  it('is nothing outside the quad it is drawn on', () => {
    for (let k = 0; k < 48; k++) {
      const [s] = shadesOf([body({ angle: (k / 48) * Math.PI * 2 })]),
        q = reachOf(s);
      for (let i = 0; i < 4; i++)
        for (let t = 0; t <= 1; t += 0.05) {
          const [ax, ay] = q[i],
            [bx, by] = q[(i + 1) % 4];
          expect(coverAt(s, ax + (bx - ax) * t, ay + (by - ay) * t)).toBe(0);
        }
    }
  });

  it('reaches further from a taller body', () => {
    const far = (height: number) => follow(body({ angle: Math.PI / 2, height }), 1, 0);
    expect(far(0.7)).toBeGreaterThan(far(0.3) + 0.2);
  });

  it('is as wide as the body ahead of a nose that looks along the light, with no spike', () => {
    const angle = Math.atan2(LIGHT.y, LIGHT.x) + 0.02,
      [s] = shadesOf([body({ angle })]),
      at = (along: number, across: number) =>
        coverAt(
          s,
          along * Math.cos(angle) - across * Math.sin(angle),
          along * Math.sin(angle) + across * Math.cos(angle),
        );
    for (const along of [1.1, 1.3, 1.5]) {
      expect(at(along, 0)).toBeGreaterThan(THROWN - 0.01);
      expect(at(along, 0.18)).toBeGreaterThan(0.6);
      expect(at(along, -0.18)).toBeGreaterThan(0.6);
      expect(at(along, 0.4)).toBe(0);
      expect(at(along, -0.4)).toBe(0);
    }
  });

  it('leaves no light between two coupled cars, and all of it between two that stand apart', () => {
    const dark = (gap: number) => {
      const shades = shadesOf([body(), body({ x: -2 - gap, angle: Math.PI })]);
      return Math.max(...shades.map((s) => coverAt(s, -1 - gap / 2, 0)));
    };
    expect(dark(0.12)).toBeGreaterThan(0.6);
    expect(dark(6)).toBe(0);
  });

  it('never darkens the ground twice where two shadows meet', () => {
    // two cars in a tight curve: a grid over both, laid one after the other as the mesh does
    for (let k = 0; k < 12; k++) {
      const angle = (k / 12) * Math.PI * 2,
        turn = angle + 0.7,
        shades = shadesOf([
          body({ angle }),
          body({
            angle: turn,
            height: 0.4,
            x: -Math.cos(angle) - Math.cos(turn),
            y: -Math.sin(angle) - Math.sin(turn),
          }),
        ]);
      for (let x = -4; x < 3; x += 0.15)
        for (let y = -4; y < 3; y += 0.15) {
          const [a, b] = shades.map((s) => coverAt(s, x, y)),
            left = (1 - SHADE_ALPHA * a) * (1 - layOver(a, b, SHADE_ALPHA));
          expect(left).toBeCloseTo(1 - SHADE_ALPHA * Math.max(a, b), 9);
        }
    }
  });

  it('stays on the deck of a bridge', () => {
    for (let k = 0; k < 16; k++) {
      const angle = (k / 16) * Math.PI * 2,
        [s] = shadesOf([body({ angle })], () => true);
      for (const side of [-1, 1])
        for (let along = -1; along <= 1; along += 0.1) {
          const c = side * (DECK_HALF + 0.001);
          expect(
            coverAt(
              s,
              along * Math.cos(angle) - c * Math.sin(angle),
              along * Math.sin(angle) + c * Math.cos(angle),
            ),
          ).toBeLessThan(1e-6);
        }
    }
  });

  it('writes all trains into one buffer, and folds up what is gone', () => {
    const quads = new ShadowQuads(),
      frame = (n: number) => {
        quads.begin();
        for (let i = 0; i < n; i++) quads.add([body({ x: 10 + i * 9 })], [LEVEL_GROUND]);
        const before = quads.geometry,
          old = quads.end();
        expect(old).toBe(quads.geometry === before ? null : before);
        const { data } = quads.geometry.buffers[0];
        let drawn = 0;
        for (let k = 0; k < data.length; k += STRIDE) if (data[k] || data[k + 1]) drawn++;
        expect(quads.count).toBe(n);
        return drawn;
      };
    expect(frame(3)).toBe(3 * 4);
    expect(frame(40)).toBe(40 * 4);
    expect(frame(1)).toBe(4);
    expect(frame(0)).toBe(0);
  });

  it('lies along the rail up a ramp', () => {
    const quads = new ShadowQuads();
    quads.begin();
    quads.add([body({ x: 20, y: 7 })], [{ dz: -12, sgx: -6, sgy: 2 }]);
    quads.end();
    const { data } = quads.geometry.buffers[0];
    for (let k = 0; k < 4 * STRIDE; k += STRIDE) {
      const [u, v] = [data[k + 2], data[k + 3]],
        flat = tileToWorld(20 + u, 7 + v);
      expect(data[k]).toBeCloseTo(flat.x, 3);
      expect(data[k + 1]).toBeCloseTo(flat.y - 12 - 6 * u + 2 * v, 3);
    }
  });

  it('is fainter by night', () => {
    expect(shadeAlpha(0)).toBeCloseTo(SHADE_ALPHA, 6);
    expect(shadeAlpha(1)).toBeLessThan(SHADE_ALPHA / 2);
    expect(shadeAlpha(1)).toBeGreaterThan(0);
  });
});
