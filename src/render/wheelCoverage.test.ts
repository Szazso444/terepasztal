import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import locoFit from '../data/locoFit.json';

/**
 * What the shipped painted models promise about their wheels, read from `locoFit.json` and the
 * atlas files in `public/assets`.
 *
 * A wheel layer holds only the pixels that differ from the body frame, so the packer leaves a
 * frame out when the wheels change nothing the player can see at that heading (hidden behind the
 * body, or a disc that looks the same at every phase). That is why a layer may have gaps, and why
 * the invariant is not "every facing has wheel frames": it is that the body frame is always there
 * to carry what the layer leaves out, and that the layer is not simply missing.
 */
interface Entry {
  sprite?: boolean;
  spriteFacings?: number;
  wheels?: Record<string, { phases?: number; layer?: string; integrated?: boolean }>;
}
const fit = locoFit as unknown as Record<string, Entry>;
const ASSETS = new URL('../../public/assets/', import.meta.url);

function allKeys(): Set<string> {
  const keys = new Set<string>();
  const files = readdirSync(ASSETS).filter(
    (f) => /^rolling(-(loco|wagon)_.+)?\.json$/.test(f) && !f.includes('-lit-'),
  );
  for (const f of files) {
    const json = JSON.parse(readFileSync(new URL(f, ASSETS), 'utf8')) as {
      frames: Record<string, unknown>;
    };
    for (const k of Object.keys(json.frames)) keys.add(k);
  }
  return keys;
}
const KEYS = allKeys();
const models = Object.entries(fit).filter(([id, e]) => {
  const stem = ['loco', 'wagon'].find((k) =>
    [...KEYS].some((x) => x.startsWith(`rolling/${k}_${id}_`)),
  );
  return e.sprite && stem && e.wheels && Object.keys(e.wheels).length > 0;
});
const kindOf = (id: string) =>
  [...KEYS].some((k) => k.startsWith(`rolling/loco_${id}_`)) ? 'loco' : 'wagon';
/** The part a wheel layer belongs to: `body-w` and `body-t0` are the body's, `engine-w` the engine's. */
const partOf = (layer: string) => layer.replace(/-w$|-t\d+$/, '');
/** The frame the renderer falls back on: the mirrored heading (a quarter turn minus the facing). */
const twin = (f: number, n: number) => (((n / 4 - f) % n) + n) % n;

describe('the wheels of painted models', () => {
  it('finds the models that have wheel layers', () => {
    expect(models.length).toBeGreaterThan(20);
  });

  it.each(models.map(([id]) => id))(
    '%s has a body frame at every heading, to carry what its wheel layers leave out',
    (id) => {
      const e = fit[id];
      const kind = kindOf(id);
      const n = e.spriteFacings ?? 48;
      for (const layer of Object.keys(e.wheels!)) {
        const part = partOf(layer);
        const missing: number[] = [];
        for (let f = 0; f < n; f++)
          if (
            !KEYS.has(`rolling/${kind}_${id}_${part}_f${f}`) &&
            !KEYS.has(`rolling/${kind}_${id}_${part}_f${twin(f, n)}`)
          )
            missing.push(f);
        expect(missing, `${id} ${part} body frame`).toEqual([]);
      }
    },
  );

  it.each(models.map(([id]) => id))(
    '%s draws every declared phase of every wheel layer at some heading, and none beyond',
    (id) => {
      const e = fit[id];
      const kind = kindOf(id);
      const n = e.spriteFacings ?? 48;
      for (const [part, w] of Object.entries(e.wheels!)) {
        const layer = w.integrated ? part : (w.layer ?? part);
        const phases = w.phases ?? 8;
        const re = new RegExp(`^rolling/${kind}_${id}_${layer}_w(\\d+)_f(\\d+)$`);
        const seen = new Set<number>();
        for (const k of KEYS) {
          const m = re.exec(k);
          if (!m) continue;
          expect(Number(m[1]), `${k}: phase`).toBeLessThan(phases);
          expect(Number(m[2]), `${k}: facing`).toBeLessThan(n);
          seen.add(Number(m[1]));
        }
        // a layer with no frame at all would leave the wheels standing still in play
        expect(
          [...seen].sort((a, b) => a - b),
          `${id} ${layer}`,
        ).toEqual(Array.from({ length: phases }, (_, k) => k));
      }
    },
  );
});
