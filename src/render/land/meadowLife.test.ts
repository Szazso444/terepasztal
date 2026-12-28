import { Container, Texture } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import type { AtlasRegistry } from '../../engine/atlas';
import { emptyMap } from '../../world/mapgen';
import { Terrain } from '../../world/tiles';
import { MAX_BEASTS, MAX_FLIERS, MeadowLife, herdOf } from './meadowLife';
import { parcelAt, parcelsIn } from './meadows';

const atlas = {
  has: () => true,
  get: () => ({ texture: Texture.EMPTY, anchorX: 0.5, anchorY: 1 }),
} as unknown as AtlasRegistry;
const SEED = 4242;

function life(taken: (x: number, y: number) => boolean = () => false) {
  const map = emptyMap(SEED, 96, 96, Terrain.Grass),
    layer = new Container(),
    inside = (x: number, y: number) => x >= 0 && y >= 0 && x < 96 && y < 96;
  return {
    layer,
    meadow: new MeadowLife(atlas, layer, map, {
      clear: (x, y) => inside(x, y) && !taken(x, y),
      elevation: () => 0,
    }),
  };
}
/** The whole of the map. */
const view = { x: -96 * 32, y: 0, w: 96 * 64, h: 96 * 32 };
const tileOf = (s: { x: number; y: number }) => [
  Math.round(s.x / 64 + s.y / 32),
  Math.round(s.y / 32 - s.x / 64),
];
const run = (meadow: MeadowLife, seconds: number, alpha = 1, night = 0) => {
  for (let t = 0; t < seconds; t += 0.1) meadow.update(0.1, view, alpha, night, 0.3);
};
const herd = (layer: Container) =>
  layer.children.filter((s) => s.visible && Math.abs(s.scale.x) === 1);

describe('the life of the grassland', () => {
  it('has a herd on grazed parcels alone, which stays in its parcel for minutes', () => {
    const { layer, meadow } = life();
    run(meadow, 2);
    expect(herd(layer).length).toBeGreaterThan(4);
    run(meadow, 240);
    for (const s of herd(layer)) {
      const [x, y] = tileOf(s);
      expect(parcelAt(SEED, x, y)?.use, `${x},${y}`).toBe('pasture');
    }
    for (const p of parcelsIn(SEED, 0, 0, 95, 95)) expect(!!herdOf(p)).toBe(p.use === 'pasture');
  });

  it('never has more than its share of sprites, and drops them again', () => {
    const { layer, meadow } = life();
    run(meadow, 60);
    expect(layer.children.length).toBeLessThanOrEqual(MAX_BEASTS + MAX_FLIERS);
    meadow.season = 'winter';
    run(meadow, 3);
    expect(layer.children.filter((s) => s.visible)).toEqual([]);
    meadow.destroy();
    expect(layer.children.length).toBe(0);
  });

  it('shows none in the far view, and no butterfly at night', () => {
    const { layer, meadow } = life();
    run(meadow, 5);
    run(meadow, 0.2, 0);
    expect(layer.children.filter((s) => s.visible)).toEqual([]);
    run(meadow, 5, 1, 1);
    expect(layer.children.filter((s) => s.visible).length).toBe(herd(layer).length);
  });

  it('keeps its herds out from behind the trees of the map', () => {
    const map = emptyMap(SEED, 96, 96, Terrain.Grass),
      layer = new Container();
    for (const p of parcelsIn(SEED, 0, 0, 95, 95)) {
      const x = (p.x0 + p.x1) >> 1,
        y = (p.y0 + p.y1) >> 1;
      map.props.set(y * 96 + x, [{ kind: 'oak', variant: 0, ox: 0, oy: 0 }]);
    }
    // one in two is the picture's own
    const strewn = new Set([...map.props.keys()].filter((_, n) => n % 2)),
      stands = [...map.props.keys()];
    for (const i of strewn) map.props.delete(i);
    const meadow = new MeadowLife(atlas, layer, map, {
      crowns: (x, y) => (strewn.has(y * 96 + x) ? [{ ox: 0, oy: 0 }] : []),
      clear: (x, y) => x >= 0 && y >= 0 && x < 96 && y < 96,
      elevation: () => 0,
    });
    run(meadow, 2);
    expect(herd(layer).length).toBeGreaterThan(4);
    for (const s of herd(layer))
      for (const i of stands) {
        const x = i % 96,
          y = Math.floor(i / 96),
          low = (x + y) * 16 - s.y;
        expect(Math.abs((x - y) * 32 - s.x) < 34 && low > 0 && low < 60).toBe(false);
      }
  });

  it('leaves a tile that is built on', () => {
    let built = false;
    const { layer, meadow } = life(() => built);
    run(meadow, 2);
    built = true;
    run(meadow, 3);
    expect(herd(layer)).toEqual([]);
  });
});
