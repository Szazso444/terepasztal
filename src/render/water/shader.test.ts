import { describe, expect, it } from 'vitest';
import { NOISE_SIZE, noisePixels } from './noise';
import { WATER_PARTS } from './parts';
import { COMMON, assemble } from './shader';

const none = () => [];

describe("the water's shader", () => {
  it('has every part once, defined before it is called, in the order of the contract', () => {
    const source = assemble(WATER_PARTS, none),
      main = source.slice(source.indexOf('void main()'));
    expect(WATER_PARTS.map((p) => p.name)).toEqual([
      'bottom',
      'depth',
      'shelter',
      'surface',
      'surf',
      'shoreFoam',
      'boats',
      'sky',
    ]);
    let last = -1;
    for (const { name } of WATER_PARTS) {
      expect(source.split(`void ${name}(inout Water w)`).length, name).toBe(2);
      const at = main.indexOf(`${name}(w);`);
      expect(at, name).toBeGreaterThan(last);
      last = at;
    }
  });

  it("gives no two parts a uniform of the same name, nor one of the shader's own", () => {
    const names = [COMMON(), ...WATER_PARTS.map((p) => p.uniforms?.() ?? {})].flatMap((u) =>
      Object.keys(u),
    );
    expect(new Set(names).size).toBe(names.length);
    for (const p of WATER_PARTS)
      for (const name of Object.keys(p.uniforms?.() ?? {}))
        expect(name.toLowerCase().startsWith(`u${p.name.toLowerCase()}`), name).toBe(true);
  });
});

describe('the shared noise', () => {
  it('repeats without a seam and keeps its clouds about the middle', () => {
    const p = noisePixels(),
      n = NOISE_SIZE,
      at = (x: number, y: number, c: number) => p[(y * n + x) * 4 + c];
    for (const c of [0, 1, 2]) {
      let across = 0,
        inside = 0;
      for (let k = 0; k < n; k++) {
        across += Math.abs(at(0, k, c) - at(n - 1, k, c)) + Math.abs(at(k, 0, c) - at(k, n - 1, c));
        inside += Math.abs(at(99, k, c) - at(98, k, c)) + Math.abs(at(k, 99, c) - at(k, 98, c));
      }
      // the step over the seam is as any step inside
      expect(across, `channel ${c}`).toBeLessThan(inside * 1.8);
    }
    let mean = 0;
    for (let k = 0; k < n * n; k++) mean += p[k * 4] / (n * n);
    expect(Math.abs(mean - 127)).toBeLessThan(16);
  });
});
