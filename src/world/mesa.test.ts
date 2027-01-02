import { describe, expect, it } from 'vitest';
import { buildMap, decodeChunk, type ChunkStore, type MapGenerator } from './chunks';
import { tileLevels } from './elevation';
import { generateMap } from './mapgen';
import {
  FORM_CELL,
  MESA_DRY,
  MESA_STYLES,
  mesaForms,
  mesaSeed,
  washAt,
  type MesaStyle,
} from './mesa';
import { Biome, Terrain, startRegion, type GameMap } from './tiles';

const STYLES = Object.keys(MESA_STYLES) as MesaStyle[];
/** Seeds whose 224 x 224 world has a mesa. */
const SEEDS = [777, 4242, 3, 5];
const SIZE = { w: 224, h: 224, originX: -32, originY: -32 };
const PLANES = [
  'terrain',
  'biome',
  'climate',
  'variant',
  'waterSurface',
  'flow',
  'flowDir',
  'feature',
  'generatedLevel',
] as const;

const made = new Map<string, GameMap>();
function world(seed: number, mesa: MesaStyle | null = 'middle'): GameMap {
  const key = `${seed} ${mesa}`;
  let m = made.get(key);
  if (!m) made.set(key, (m = generateMap(seed, SIZE, undefined, mesa)));
  return m;
}
const isMesa = (m: GameMap, i: number) => m.climate![i] === Biome.Mesa;
const props = (m: GameMap, i: number) => JSON.stringify(m.props.get(i) ?? []);

/** Whether `f` holds on a tile `r` or fewer from tile `i` along either axis, on the map. */
function around(m: GameMap, i: number, r: number, f: (n: number) => boolean) {
  const x = i % m.w;
  const y = (i - x) / m.w;
  for (let yy = Math.max(0, y - r); yy <= Math.min(m.h - 1, y + r); yy++)
    for (let xx = Math.max(0, x - r); xx <= Math.min(m.w - 1, x + r); xx++)
      if (f(yy * m.w + xx)) return true;
  return false;
}

describe('the mesa in a generated world', () => {
  it('has a mesa on the seeds the other tests read', () => {
    for (const seed of SEEDS)
      expect(
        world(seed).climate!.some((c) => c === Biome.Mesa),
        `seed ${seed}`,
      ).toBe(true);
  }, 60_000);

  it('takes desert only, and changes nothing on any tile that is not mesa', () => {
    for (const seed of SEEDS) {
      const before = world(seed, null);
      const after = world(seed);
      const moved: string[] = [];
      for (let i = 0; i < after.w * after.h; i++) {
        if (isMesa(after, i)) {
          if (before.climate![i] !== Biome.Desert) moved.push(`${i}: mesa off the desert`);
          if ((before.terrain[i] === Terrain.Water) !== (after.terrain[i] === Terrain.Water))
            moved.push(`${i}: water moved`);
          continue;
        }
        for (const k of PLANES) if (before[k]![i] !== after[k]![i]) moved.push(`${i}: ${k}`);
        if (props(before, i) !== props(after, i)) moved.push(`${i}: props`);
      }
      expect(moved.slice(0, 5), `seed ${seed}`).toEqual([]);
    }
  }, 60_000);

  it('moves no oil off the mesa in the full production chain', () => {
    // seed 92 has an oil field centred on a mesa tile that reaches past the mesa's edge
    const before = generateMap(92, SIZE, 'full', null);
    const after = generateMap(92, SIZE, 'full');
    let oil = 0;
    for (let i = 0; i < after.w * after.h; i++) {
      if (after.props.get(i)?.some((p) => p.kind === 'oil')) oil++;
      if (!isMesa(after, i)) expect(props(after, i), `tile ${i}`).toBe(props(before, i));
    }
    expect(oil).toBeGreaterThan(0);
  }, 60_000);

  it('keeps the water, its levels and its flow on the mesa too', () => {
    for (const seed of SEEDS) {
      const before = world(seed, null);
      const after = world(seed);
      for (const k of ['waterSurface', 'flow', 'flowDir', 'feature', 'variant'] as const)
        expect(after[k], `seed ${seed} ${k}`).toEqual(before[k]);
    }
  }, 60_000);

  it('lies in patches of 150 tiles and more, clear of the start and the chunks round it', () => {
    for (const seed of SEEDS) {
      const m = world(seed);
      const rs = m.regionSize;
      const { rx, ry } = startRegion(m);
      const seen = new Uint8Array(m.w * m.h);
      for (let i = 0; i < seen.length; i++) {
        if (seen[i] || !isMesa(m, i)) continue;
        const queue = [i];
        seen[i] = 1;
        let cut = false;
        for (let head = 0; head < queue.length; head++) {
          const k = queue[head];
          const x = k % m.w;
          const y = (k - x) / m.w;
          if (x === 0 || y === 0 || x === m.w - 1 || y === m.h - 1) cut = true;
          const nearStart =
            Math.abs(Math.floor(x / rs) - rx) <= 1 && Math.abs(Math.floor(y / rs) - ry) <= 1;
          expect(nearStart, `seed ${seed} tile ${x},${y}`).toBe(false);
          for (const n of [
            x > 0 ? k - 1 : -1,
            x < m.w - 1 ? k + 1 : -1,
            y > 0 ? k - m.w : -1,
            y < m.h - 1 ? k + m.w : -1,
          ])
            if (n >= 0 && !seen[n] && isMesa(m, n)) {
              seen[n] = 1;
              queue.push(n);
            }
        }
        // a patch the map's edge cuts goes on beyond it
        if (!cut) expect(queue.length, `seed ${seed} patch at ${i}`).toBeGreaterThanOrEqual(150);
      }
    }
  }, 60_000);

  it('raises no rock within two tiles of water, and steps at most four levels', () => {
    for (const style of STYLES) {
      const before = world(777, null);
      const after = world(777, style);
      const lv = tileLevels(after);
      let raised = 0;
      for (let i = 0; i < after.w * after.h; i++) {
        const x = i % after.w;
        if (x < after.w - 1) expect(Math.abs(lv[i] - lv[i + 1])).toBeLessThanOrEqual(4);
        if (i + after.w < lv.length)
          expect(Math.abs(lv[i] - lv[i + after.w])).toBeLessThanOrEqual(4);
        if (!isMesa(after, i) || after.generatedLevel![i] <= before.generatedLevel![i]) continue;
        raised++;
        expect(around(after, i, MESA_DRY, (n) => after.terrain[n] === Terrain.Water)).toBe(false);
        expect([Terrain.Rock, Terrain.Sand]).toContain(after.terrain[i]);
      }
      expect(raised).toBeGreaterThan(50);
    }
  }, 60_000);

  it('lays the same mesa in every variant', () => {
    for (const style of STYLES)
      expect(world(777, style).climate, style).toEqual(world(777).climate);
  }, 60_000);

  it('gives a grown map the tiles the smaller one had', () => {
    const small = world(777);
    const big = generateMap(777, { w: 288, h: 288, originX: -64, originY: -64 });
    const moved: string[] = [];
    for (let y = 0; y < small.h; y++)
      for (let x = 0; x < small.w; x++) {
        const i = y * small.w + x;
        const j = (y + 32) * big.w + x + 32;
        for (const k of ['terrain', 'biome', 'climate', 'generatedLevel'] as const)
          if (small[k]![i] !== big[k]![j]) moved.push(`${x},${y}: ${k}`);
        if (props(small, i) !== props(big, j)) moved.push(`${x},${y}: props`);
      }
    expect(moved.slice(0, 5)).toEqual([]);
  }, 60_000);
});

describe('the mesa forms', () => {
  const SPAN = 220;
  /** The forms over open ground. */
  const open = (style: MesaStyle) => mesaForms(-30, -50, SPAN, SPAN, 12, style, () => true);

  it('stand at most 4, 6 and 9 levels, by steps no more than the variant names', () => {
    const most = { calm: 4, middle: 6, bold: 9 };
    for (const style of STYLES) {
      const lv = open(style);
      expect(Math.max(...lv), style).toBe(most[style]);
      let steepest = 0;
      for (let i = 0; i < lv.length; i++) {
        if ((i + 1) % SPAN) steepest = Math.max(steepest, Math.abs(lv[i] - lv[i + 1]));
        if (i + SPAN < lv.length) steepest = Math.max(steepest, Math.abs(lv[i] - lv[i + SPAN]));
      }
      expect(steepest, style).toBeLessThanOrEqual(MESA_STYLES[style].step);
    }
  });

  it('in tiers, keep five clear tiles between two forms and stand more of them', () => {
    const count = (lv: Uint8Array) => {
      const form = new Int32Array(lv.length);
      let forms = 0;
      for (let i = 0; i < lv.length; i++) {
        if (!lv[i] || form[i]) continue;
        const queue = [i];
        form[i] = ++forms;
        for (let head = 0; head < queue.length; head++) {
          const k = queue[head];
          // by sides or corners: two steps of a lobed outline may meet at a corner
          for (const d of [1, SPAN - 1, SPAN, SPAN + 1])
            for (const n of [k - d, k + d])
              if (lv[n] && !form[n]) {
                form[n] = forms;
                queue.push(n);
              }
        }
      }
      return { form, forms };
    };
    const tiers = count(mesaForms(-30, -50, SPAN, SPAN, 12, 'middle', () => true, undefined, true));
    let close = 0;
    for (let i = 0; i < tiers.form.length; i++) {
      // inside the window: its edge cuts a form into pieces that join outside it
      const x = i % SPAN;
      const y = (i - x) / SPAN;
      if (!tiers.form[i] || Math.min(x, y, SPAN - 1 - x, SPAN - 1 - y) < FORM_CELL) continue;
      for (let dy = -5; dy <= 5; dy++)
        for (let dx = -5; dx <= 5; dx++) {
          const n = tiers.form[i + dy * SPAN + dx];
          if (n && n !== tiers.form[i]) close++;
        }
    }
    expect(close).toBe(0);
    expect(tiers.forms).toBeGreaterThan(count(open('middle')).forms);
  });

  it('in tiers, give a table three levels, a top to build on and a lower tread two wide', () => {
    const lv = mesaForms(-30, -50, SPAN, SPAN, 12, 'middle', () => true, undefined, true);
    const at = (x: number, y: number) =>
      x < 0 || y < 0 || x >= SPAN || y >= SPAN ? 0 : lv[y * SPAN + x];
    const seen = new Uint8Array(lv.length);
    let tables = 0;
    for (let i = 0; i < lv.length; i++) {
      const x = i % SPAN;
      const y = (i - x) / SPAN;
      // the window's edge cuts a form
      if (Math.min(x, y, SPAN - 1 - x, SPAN - 1 - y) < FORM_CELL) continue;
      // a level of four belongs to a table of three levels: steps there are of two, and the
      // level has no spike one tile wide
      if (lv[i] === 4) {
        for (const n of [lv[i - 1], lv[i + 1], lv[i - SPAN], lv[i + SPAN]])
          expect(Math.abs(n - 4), `step at ${x},${y}`).toBeLessThanOrEqual(2);
        const block = [-1, 0].some((b) =>
          [-1, 0].some((a) =>
            [0, 1].every((d) => [0, 1].every((c) => at(x + a + c, y + b + d) >= 4)),
          ),
        );
        expect(block, `thin at ${x},${y}`).toBe(true);
      }
      if (lv[i] !== 6 || seen[i]) continue;
      const top = [i];
      seen[i] = 1;
      for (let head = 0; head < top.length; head++)
        for (const d of [1, -1, SPAN, -SPAN])
          if (lv[top[head] + d] === 6 && !seen[top[head] + d]) {
            seen[top[head] + d] = 1;
            top.push(top[head] + d);
          }
      const ring = top.map((k) => [k % SPAN, Math.floor(k / SPAN)] as const);
      // a butte's core is a level of six too, but its foot is three
      if (!ring.some(([a, b]) => at(a - 1, b) === 4 || at(a - 2, b) === 4)) continue;
      tables++;
      expect(top.length, `top at ${ring[0]}`).toBeGreaterThanOrEqual(9);
      expect(
        ring.some(([a, b]) =>
          [0, 1, 2].every((c) => [0, 1, 2].every((d) => at(a + c, b + d) === 6)),
        ),
        `a 3 x 3 top at ${ring[0]}`,
      ).toBe(true);
    }
    expect(Math.max(...lv)).toBe(6);
    expect(tables).toBeGreaterThan(30);
    // of the steps down to the foot, those with two tiles of tread above them
    let steps = 0;
    let wide = 0;
    for (let y = FORM_CELL; y < SPAN - FORM_CELL; y++)
      for (let x = FORM_CELL; x < SPAN - FORM_CELL; x++) {
        const i = y * SPAN + x;
        if (lv[i] !== 4) continue;
        for (const d of [1, -1, SPAN, -SPAN]) {
          if (lv[i + d] >= 4) continue;
          steps++;
          if (lv[i - d] >= 4) wide++;
        }
      }
    expect(wide / steps).toBeGreaterThan(0.9);
  });

  it('leave a floor at least three tiles wide between two forms', () => {
    const lv = open('middle');
    const form = new Int32Array(lv.length);
    let forms = 0;
    for (let i = 0; i < lv.length; i++) {
      if (!lv[i] || form[i]) continue;
      const queue = [i];
      form[i] = ++forms;
      for (let head = 0; head < queue.length; head++) {
        const k = queue[head];
        for (const n of [k - 1, k + 1, k - SPAN, k + SPAN])
          if (lv[n] && !form[n]) {
            form[n] = forms;
            queue.push(n);
          }
      }
    }
    expect(forms).toBeGreaterThan(40);
    for (let i = 0; i < lv.length; i++) {
      if (!form[i]) continue;
      for (let dy = -3; dy <= 3; dy++)
        for (let dx = -3; dx <= 3; dx++) {
          const n = i + dy * SPAN + dx;
          if (form[n]) expect(form[n]).toBe(form[i]);
        }
    }
  });

  it('read the same from any window', () => {
    const whole = open('bold');
    const part = mesaForms(40, 17, 37, 41, 12, 'bold', () => true);
    for (let y = 0; y < 41; y++)
      for (let x = 0; x < 37; x++)
        expect(part[y * 37 + x]).toBe(whole[(y + 17 + 50) * SPAN + x + 40 + 30]);
    expect(FORM_CELL).toBeGreaterThan(16);
  });
});

describe('the dry wash', () => {
  it('runs on without a break, joined side to side', () => {
    const seed = mesaSeed(777);
    const rows = (x: number) =>
      Array.from({ length: 48 }, (_, k) => k).filter((y) => washAt(x, y, seed));
    for (let x = -200; x < 200; x++) {
      const here = rows(x);
      const next = rows(x + 1);
      if (here.length && next.length)
        expect(
          here.some((y) => next.includes(y)),
          `column ${x}`,
        ).toBe(true);
    }
    expect(
      Array.from({ length: 400 }, (_, x) => rows(x - 200).length > 0).filter(Boolean).length,
    ).toBeGreaterThan(300);
  });
});

describe('a save from before the mesa', () => {
  /** The generator as it was: the same world with no mesa. */
  const old: MapGenerator = (seed, params) => generateMap(seed, params, undefined, null);
  const small = { w: 160, h: 160 };
  const ring = { w: 224, h: 224, originX: -32, originY: -32 };

  it('loads as it was, and the mesa reaches only the chunks generated after it', () => {
    const first = buildMap(777, small, {}, old);
    const loaded = buildMap(777, small, first.chunks);
    expect(loaded.added).toEqual([]);
    expect(loaded.unreadable).toEqual([]);
    for (const k of PLANES) expect(loaded.map[k], k).toEqual(first.map[k]);
    expect(loaded.map.climate!.includes(Biome.Mesa)).toBe(false);

    const grown = buildMap(777, ring, first.chunks);
    for (const [key, text] of Object.entries(first.chunks)) expect(grown.chunks[key]).toBe(text);
    let mesa = 0;
    for (const key of grown.added) mesa += +decodeChunk(grown.chunks[key])!.climate.includes(10);
    expect(mesa).toBeGreaterThan(0);
    const again = buildMap(777, ring, grown.chunks);
    for (const k of PLANES) expect(again.map[k], k).toEqual(grown.map[k]);
  }, 60_000);

  it('keeps a mesa chunk through its text', () => {
    const first = buildMap(777, ring, {} as ChunkStore);
    const fresh = world(777);
    expect(first.map.climate).toEqual(fresh.climate);
    expect(first.map.biome).toEqual(fresh.biome);
    expect(first.map.generatedLevel).toEqual(fresh.generatedLevel);
  }, 60_000);
});
