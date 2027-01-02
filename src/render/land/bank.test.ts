import { describe, expect, it } from 'vitest';
import { emptyMap } from '../../world/mapgen';
import { Biome } from '../../world/tiles';
import { buildRelief, reliefHeight } from '../terrainRelief';
import { bankAt, bankShade, bladeOf, lightBank, lightSnow, noBank, type Bank } from './bank';
import { bladeAt, grassOf, Verdure } from './verdure';

/** Level ground with a plateau one level up in the middle of it. */
function plateau() {
  const map = emptyMap(3, 24, 24);
  map.generatedLevel = new Uint8Array(24 * 24);
  for (let y = 8; y < 16; y++) for (let x = 8; x < 16; x++) map.generatedLevel[y * 24 + x] = 1;
  return { map, relief: buildRelief(map, new Set()) };
}
const { map, relief } = plateau();
const at = (x: number, y: number) => {
  const out: Bank = noBank();
  bankAt(map, relief, (p, q) => reliefHeight(map, relief, p, q), x, y, 0, out);
  return out;
};
/** The mean of a reading along a stretch of one side, as its edge wanders. */
const along = (of: (t: number) => number) => {
  let sum = 0;
  for (let n = 0; n < 40; n++) sum += of(9.5 + (n / 40) * 5) / 40;
  return sum;
};

describe('the light of a one-level bank', () => {
  it('leaves level ground alone, high and low', () => {
    for (const [x, y] of [
      [12, 12],
      [3, 3],
      [20, 5],
    ])
      expect(at(x, y)).toMatchObject({ on: 0, crest: 0, foot: 0 });
  });

  it('knows the two sides to the light from the two away from it, all along', () => {
    // the surface climbs along x on the west side, along y on the north side
    expect(along((t) => at(7.5, t).face)).toBeGreaterThan(0.8);
    expect(along((t) => at(t, 15.5).face)).toBeGreaterThan(0.8);
    expect(along((t) => at(15.5, t).face)).toBeLessThan(-0.8);
    expect(along((t) => at(t, 7.5).face)).toBeLessThan(-0.8);
    for (const side of [7.5, 15.5]) expect(along((t) => at(side, t).on)).toBeGreaterThan(0.9);
  });

  it('has its crest on the upper ground and its foot on the lower', () => {
    expect(along((t) => at(15.32, t).crest)).toBeGreaterThan(
      along((t) => at(15.68, t).crest) + 0.2,
    );
    expect(along((t) => at(15.68, t).foot)).toBeGreaterThan(along((t) => at(15.32, t).foot) + 0.2);
  });

  it('parts the bank from the ground beside it, and never makes soot of it', () => {
    const lit = (bank: Bank, sand: number) => {
      const c = [140, 150, 60];
      lightBank(c, bank, 1, sand);
      return (0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2]) / 137.1;
    };
    for (const sand of [0, 1]) {
      const turned = lit({ ...noBank(), on: 1, face: -1, crest: 0, foot: 0 }, sand),
        crest = lit({ ...noBank(), on: 0, face: 0, crest: 1, foot: 0 }, sand);
      expect(turned).toBeLessThan(0.88);
      expect(turned).toBeGreaterThan(0.66);
      // of turf the blades are the lip, below
      expect(crest).toBeGreaterThan(sand ? 1.08 : 1);
    }
  });

  /**
   * The picture of the step at `point`, over the run of one side: per place along it how light the
   * lightest and the darkest point across it are, as shares of the meadow.
   */
  const LEFT = -800,
    TOP = -100;
  const verdure = new Verdure();
  verdure.begin(
    map,
    relief,
    { x: 0, y: 0, w: 24, h: 24 },
    { left: LEFT, top: TOP, width: 1600, height: 900, scale: 1 },
    () => true,
  );
  const luma = (c: number[]) => 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2];
  const across = (
    meadow: number[],
    point: (t: number, d: number) => [number, number],
    green = verdure,
  ) =>
    Array.from({ length: 200 }, (_, n) => {
      let high = 0,
        low = 255;
      for (let d = -0.7; d <= 0.7; d += 0.02) {
        const [x, y] = point(9.5 + n / 40, d),
          p =
            Math.floor((x + y) * 16 - reliefHeight(map, relief, x, y) - TOP) * 1600 +
            Math.floor((x - y) * 32 - LEFT),
          c = [...meadow];
        lightBank(c, at(x, y), 1, 0);
        if (green.turf(p) > 0) green.lay(p, c, meadow, 1);
        high = Math.max(high, luma(c));
        low = Math.min(low, luma(c));
      }
      return [high / luma(meadow), low / luma(meadow)];
    });
  const SIDES = [
    (t: number, d: number): [number, number] => [15.5 + d, t],
    (t: number, d: number): [number, number] => [t, 15.5 + d],
    (t: number, d: number): [number, number] => [7.5 + d, t],
    (t: number, d: number): [number, number] => [t, 7.5 + d],
  ];
  const mean = (list: number[]) => list.reduce((a, b) => a + b, 0) / list.length;

  it('stands out all along, on dark ground, moss and a light meadow', () => {
    for (const meadow of [
      [72, 92, 34],
      [80, 97, 75],
      [104, 122, 44],
      [176, 172, 70],
    ])
      for (const side of SIDES) {
        const run = across(meadow, side),
          rim = mean(run.map((r) => r[0])),
          foot = mean(run.map((r) => r[1]));
        expect(rim).toBeGreaterThan(1.12);
        expect(foot).toBeLessThan(0.82);
        expect(rim / foot).toBeGreaterThan(1.45);
        // and no black line
        expect(foot).toBeGreaterThan(0.45);
        // nor a stretch where it is not told: half a tile together at the least
        for (let n = 0; n + 20 <= run.length; n += 10) {
          const part = run.slice(n, n + 20);
          expect(mean(part.map((r) => r[0])) / mean(part.map((r) => r[1]))).toBeGreaterThan(1.25);
        }
      }
  });

  it('has a lip of blades and no even line of light', () => {
    for (const side of SIDES) {
      const rims = across([104, 122, 44], side).map((r) => r[0] - 1),
        m = mean(rims);
      expect(Math.sqrt(mean(rims.map((r) => (r - m) ** 2))) / m).toBeGreaterThan(0.25);
    }
  });

  it('closes the face of a bank that is seen with turf', () => {
    // between the lip and the foot no point is as light as the meadow
    for (const side of SIDES.slice(0, 2)) {
      let open = 0,
        all = 0;
      for (let t = 9.5; t < 14.5; t += 0.02) {
        const [x, y] = side(t, 0.02),
          p =
            Math.floor((x + y) * 16 - reliefHeight(map, relief, x, y) - TOP) * 1600 +
            Math.floor((x - y) * 32 - LEFT),
          c = [104, 122, 44];
        lightBank(c, at(x, y), 1, 0);
        if (verdure.turf(p) > 0) verdure.lay(p, c, [104, 122, 44], 1);
        all++;
        if (luma(c) > 0.95 * luma([104, 122, 44])) open++;
      }
      expect(open / all).toBeLessThan(0.15);
    }
  });

  describe('the bank of a lawn, in a forest country', () => {
    const wood = emptyMap(3, 24, 24);
    wood.generatedLevel = map.generatedLevel;
    wood.biome!.fill(Biome.Forest);
    const rises = buildRelief(wood, new Set()),
      grass = [124, 138, 52],
      toneAt = (x: number, y: number) => {
        const c = [...grass],
          out = noBank();
        bankAt(wood, rises, (p, q) => reliefHeight(wood, rises, p, q), x, y, 0, out, 1, 1);
        lightBank(c, out, 1, 0);
        return luma(c) / luma(grass);
      };

    it('leaves level ground as it was', () => {
      for (const [x, y] of [
        [12, 12],
        [3, 3],
        [20, 5],
      ])
        expect(toneAt(x, y)).toBe(1);
    });

    it('tells the two levels apart all along: a lit crest and one shade right below it', () => {
      for (const side of SIDES)
        for (let t = 9.5; t < 14.5; t += 0.1) {
          const across = Array.from({ length: 81 }, (_, k) => toneAt(...side(t, k / 40 - 1)));
          expect(Math.max(...across) / Math.min(...across)).toBeGreaterThan(1.5);
          // from light to shade once, and no second band of either
          const turns = across.map((v) => (v > 1.02 ? 1 : v < 0.98 ? -1 : 0)).filter((v) => v),
            changes = turns.filter((v, k) => k && v !== turns[k - 1]).length;
          expect(changes).toBe(1);
        }
    });

    it('has a crest much narrower than its shade', () => {
      let light = 0,
        dark = 0;
      for (const side of SIDES)
        for (let t = 9.5; t < 14.5; t += 0.1)
          for (let d = -1; d <= 1; d += 0.025) {
            const v = toneAt(...side(t, d));
            if (v > 1.05) light++;
            if (v < 0.95) dark++;
          }
      expect(light / dark).toBeLessThan(0.75);
      expect(light / dark).toBeGreaterThan(0.1);
    });
  });

  describe('a soft bank, on low dark ground', () => {
    const cold = emptyMap(3, 24, 24);
    cold.generatedLevel = map.generatedLevel;
    cold.biome!.fill(Biome.Taiga);
    const rises = buildRelief(cold, new Set()),
      moss = [80, 97, 75],
      soft = (x: number, y: number) => {
        const out = noBank();
        bankAt(cold, rises, (p, q) => reliefHeight(cold, rises, p, q), x, y, 0, out, 1);
        return out;
      },
      toneAt = (x: number, y: number) => {
        const c = [...moss];
        lightBank(c, soft(x, y), 1, 0);
        return luma(c) / luma(moss);
      };

    it('leaves the middle of level ground as it was', () => {
      for (const [x, y] of [
        [12, 12],
        [3, 3],
        [20, 5],
      ])
        expect(toneAt(x, y)).toBe(1);
    });

    it('tells the step all along by its lip and its shade together', () => {
      for (const side of SIDES) {
        const run = Array.from({ length: 100 }, (_, n) => {
          let high = 0,
            low = 9;
          for (let d = -0.9; d <= 0.9; d += 0.05) {
            const v = toneAt(...side(9.5 + n / 20, d));
            high = Math.max(high, v);
            low = Math.min(low, v);
          }
          return [high, low];
        });
        const rim = mean(run.map((r) => r[0])),
          foot = mean(run.map((r) => r[1]));
        expect(rim).toBeGreaterThan(1.12);
        expect(foot).toBeLessThan(0.82);
        expect(rim / foot).toBeGreaterThan(1.45);
        expect(foot).toBeGreaterThan(0.45);
        for (const [high, low] of run) expect(high / low).toBeGreaterThan(1.35);
      }
    });

    it('is a broad shade and no line', () => {
      for (const side of SIDES) {
        const wide = Array.from({ length: 50 }, (_, n) => {
          let dark = 0,
            light = 0;
          for (let d = -1; d <= 1; d += 0.02) {
            const v = toneAt(...side(9.5 + n / 10, d));
            if (v < 0.92) dark += 0.02;
            if (v > 1.05) light += 0.02;
          }
          return [dark, light];
        });
        // tiles across: the shade, and the lighter edge above it
        expect(mean(wide.map((w) => w[0]))).toBeGreaterThan(0.4);
        expect(mean(wide.map((w) => w[1]))).toBeGreaterThan(0.4);
      }
    });

    it('has cushions in groups, and for a third of its length at the least nothing', () => {
      const low = new Verdure();
      low.begin(
        cold,
        rises,
        { x: 0, y: 0, w: 24, h: 24 },
        { left: LEFT, top: TOP, width: 1600, height: 900, scale: 1 },
        () => true,
      );
      let bare = 0,
        all = 0;
      for (const side of SIDES)
        for (let t = 8; t < 15.5; t += 0.1) {
          let grown = false;
          for (let d = -0.6; d <= 0.6 && !grown; d += 0.03) {
            const [x, y] = side(t, d),
              p =
                Math.floor((x + y) * 16 - reliefHeight(cold, rises, x, y) - TOP) * 1600 +
                Math.floor((x - y) * 32 - LEFT);
            grown = low.turf(p) > 0.3;
          }
          all++;
          if (!grown) bare++;
        }
      expect(bare / all).toBeGreaterThan(0.33);
      expect(bare / all).toBeLessThan(0.85);
    });
  });

  it('has blades that stand on their foot and end in a point', () => {
    for (const lean of [-4, -1, 0, 2.5])
      for (const high of [1, 3, 8])
        for (const wide of [0.8, 1]) {
          const at = bladeAt(10, 20, high, lean, wide),
            // how wide it is a share `up` of the way from its foot to its tip
            across = (up: number) => {
              const y = 20 - up * high,
                xs: number[] = [];
              at.forEach(([ax, ay], i) => {
                const [bx, by] = at[(i + 1) % at.length];
                if (ay > y !== by > y) xs.push(ax + ((bx - ax) * (y - ay)) / (by - ay));
              });
              return Math.max(...xs) - Math.min(...xs);
            };
          let below = Infinity;
          for (let up = 0.02; up < 1; up += 0.06) {
            expect(across(up)).toBeLessThanOrEqual(below + 1e-9);
            below = across(up);
          }
          expect(across(0.98)).toBeLessThan(0.1 * wide);
          // two texels of a sharp chunk at the most
          expect(across(0.02) * 2).toBeLessThanOrEqual(2);
        }
  });

  it('paints no dark stroke with a broad flat top', () => {
    const sharp = new Verdure(),
      width = 3200,
      dark = (p: number) => {
        const c = [100, 120, 50];
        if (sharp.turf(p) < 0.5) return false;
        sharp.lay(p, c, [100, 120, 50], 1);
        return c[1] < 85;
      };
    sharp.begin(
      map,
      relief,
      { x: 0, y: 0, w: 24, h: 24 },
      { left: LEFT, top: TOP, width, height: 1800, scale: 2 },
      () => true,
    );
    let tops = 0,
      flat = 0;
    for (let y = 1; y < 1800; y++)
      for (let x = 0, run = 0; x < width; x++)
        if (dark(y * width + x) && !(sharp.turf((y - 1) * width + x) > 0.1)) run++;
        else if (run) {
          tops++;
          if (run > 3) flat++;
          run = 0;
        }
    expect(tops).toBeGreaterThan(30);
    expect(flat / tops).toBeLessThan(0.02);
  });

  it('leaves ground without grass as it is, but tells the step there too', () => {
    const litter = [96, 66, 42],
      wood = new Verdure();
    expect(grassOf(litter)).toBe(0);
    expect(grassOf([150, 148, 142])).toBe(0);
    for (const c of [
      [80, 97, 75],
      [104, 122, 44],
      [168, 160, 74],
    ])
      expect(grassOf(c)).toBe(1);
    wood.begin(
      map,
      relief,
      { x: 0, y: 0, w: 24, h: 24 },
      { left: LEFT, top: TOP, width: 1600, height: 900, scale: 1 },
      () => true,
      (_x, _y, out) => {
        for (let c = 0; c < 3; c++) out[c] = litter[c];
        return true;
      },
    );
    let covered = 0,
      grass = 0;
    for (let p = 0; p < 1600 * 900; p++) {
      covered += wood.turf(p);
      grass += verdure.turf(p);
    }
    expect(covered).toBeGreaterThan(0);
    expect(covered).toBeLessThan(0.5 * grass);
    for (const side of SIDES) {
      const run = across(litter, side, wood);
      expect(mean(run.map((r) => r[0])) / mean(run.map((r) => r[1]))).toBeGreaterThan(1.3);
    }
  });

  it('keeps the colour of the ground on its lit side', () => {
    const full = (c: number[]) => 1 - Math.min(...c) / Math.max(...c);
    for (const ground of [
      [72, 92, 34],
      [104, 122, 44],
      [150, 168, 38],
      [176, 172, 70],
      [80, 97, 75],
    ])
      for (const crest of [0.3, 0.7, 1.15])
        for (const on of [0, 0.5, 1]) {
          const c = [...ground];
          lightBank(c, { ...noBank(), on, crest, face: 1 }, 1, 0);
          // no more coloured than it was, and only a little lighter and warmer
          expect(full(c)).toBeLessThan(full(ground) + 0.01);
          expect(luma(c) / luma(ground)).toBeLessThan(1.33);
          expect(c[0] / c[1] / (ground[0] / ground[1])).toBeLessThan(1.09);
        }
    // nor have the blades of its lip
    const c = [0, 0, 0];
    bladeOf([150, 168, 38], 1.5, c);
    expect(full(c)).toBeLessThan(full([150, 168, 38]) + 0.01);
    expect(luma(c) / luma([150, 168, 38])).toBeLessThan(1.4);
  });

  it('shows under snow too, blue and not grey', () => {
    const c = [214, 220, 228];
    lightSnow(c, { ...noBank(), on: 1, face: -1, crest: 0, foot: 0 }, 1);
    expect(c[0]).toBeLessThan(214 * 0.85);
    expect(c[2]).toBeGreaterThan(c[0] + 25);
  });

  it("leaves at least three fifths of the ground's light, however many shades meet", () => {
    let before = 0;
    for (let share = 0; share <= 1; share += 0.01) {
      const left = bankShade(share);
      expect(left).toBeGreaterThan(0.6);
      expect(left).toBeLessThanOrEqual(1);
      // and a darker shade stays darker
      expect(left).toBeGreaterThanOrEqual(before);
      before = left;
    }
  });

  it('gives a bank in snow a white edge above and a blue face', () => {
    const lip = [214, 220, 228],
      side = [214, 220, 228];
    lightSnow(lip, { ...noBank(), crest: 1 }, 1);
    lightSnow(side, { ...noBank(), on: 1, face: 1 }, 1);
    expect(lip[0]).toBeGreaterThan(229);
    expect(side[0]).toBeLessThan(195);
    expect(side[2]).toBeGreaterThan(side[0] + 20);
  });
});
