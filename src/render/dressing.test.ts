import { describe, it, expect } from 'vitest';
import { Container, Texture } from 'pixi.js';
import { emptyMap } from '../world/mapgen';
import { Terrain } from '../world/tiles';
import { Dir, tileToWorld } from '../engine/iso';
import type { AtlasRegistry } from '../engine/atlas';
import { Dressing, shadedBy, type DressingHost } from './dressing';
import { CHUNK, planSite, type DressingSite, type DynamicEnv } from './dressingRules';

const fakeAtlas = (present: boolean) =>
  ({
    has: () => present,
    get: () => ({ texture: Texture.EMPTY, anchorX: 0.5, anchorY: 1, w: 20, h: 20, image: null }),
  }) as unknown as AtlasRegistry;

function farm(x: number, y: number): DressingSite {
  return {
    key: `farm@${x},${y}`,
    kind: 'farm',
    x,
    y,
    w: 1,
    h: 1,
    street: { reach: { x, y: y - 1 }, side: Dir.N },
    platform: { reach: { x, y: y + 1 }, side: Dir.S },
  };
}

/** A view of `tiles` x `tiles` round tile (cx, cy), in world px. */
function viewAround(cx: number, cy: number, tiles: number) {
  const c = tileToWorld(cx, cy),
    half = tiles * 32;
  return { x: c.x - half, y: c.y - half / 2, w: half * 2, h: half };
}

function rig(
  opts: {
    atlas?: boolean;
    env?: DynamicEnv;
    sites?: DressingSite[];
    host?: Partial<DressingHost>;
  } = {},
) {
  const map = emptyMap(7, 160, 160, Terrain.Grass),
    objects = new Container(),
    ground = new Container();
  const sites = opts.sites ?? [farm(20, 20), farm(130, 130)],
    regrown: string[] = [];
  const host: DressingHost = {
    atlas: fakeAtlas(opts.atlas ?? true),
    map,
    objects,
    ground,
    sites: () => sites,
    env: () => opts.env ?? { revealed: () => true },
    surface: (x, y) => tileToWorld(x, y),
    tints: () => ({ ground: 0xffffff, props: 0xffffff }),
    regrow: (x, y) => regrown.push(`${x},${y}`),
    ...opts.host,
  };
  return { map, objects, ground, sites, regrown, dressing: new Dressing(host) };
}

describe('Dressing', () => {
  it('builds only the chunks near the view, not the whole map', () => {
    const { dressing, objects } = rig();
    dressing.update(viewAround(20, 20, 14));
    // 14 tiles round the first farm: its chunks, never the far farm's
    expect(dressing.stats.chunks).toBeGreaterThan(0);
    expect(dressing.stats.chunks).toBeLessThan(40);
    expect(dressing.stats.sprites).toBeGreaterThan(5);
    expect(objects.children.length).toBeGreaterThan(0);
    for (const s of objects.children) {
      const t = { x: s.x / 64 + s.y / 32, y: s.y / 32 - s.x / 64 };
      expect(t.x).toBeLessThan(60);
      expect(t.y).toBeLessThan(60);
    }
  });

  it('builds nothing at all while the view is on empty ground', () => {
    const { dressing } = rig();
    dressing.update(viewAround(80, 80, 6));
    expect(dressing.stats.sprites).toBe(0);
  });

  it('draws nothing without the kit, and nothing when switched off', () => {
    const none = rig({ atlas: false });
    none.dressing.update(viewAround(20, 20, 14));
    expect(none.dressing.stats.sprites).toBe(0);
    const off = rig();
    off.dressing.enabled = false;
    off.dressing.update(viewAround(20, 20, 14));
    expect(off.dressing.stats.sprites).toBe(0);
    expect(off.objects.children.length).toBe(0);
  });

  it('has the ground under its flat pieces grown again, both when it comes and when it goes', () => {
    const { dressing, map, sites, regrown } = rig();
    dressing.update(viewAround(20, 20, 14));
    const crop = planSite({ map }, sites[0]).find((p) => p.layer === 'ground')!.tiles[0];
    expect(dressing.covers(crop.x, crop.y)).toBe(true);
    expect(regrown).toContain(`${crop.x},${crop.y}`);
    regrown.length = 0;
    dressing.enabled = false;
    expect(dressing.covers(crop.x, crop.y)).toBe(false);
    expect(regrown).toContain(`${crop.x},${crop.y}`);
  });

  it('brings a new piece into sight together with its shadow, never the shadow first', () => {
    const { dressing, objects, ground, sites } = rig({
      sites: [farm(20, 20)],
      host: { shadowOf: () => ({ texture: Texture.EMPTY, anchorX: 0.5, anchorY: 1 }) },
    });
    const view = viewAround(24, 20, 14),
      shadows = () => (ground.children[1] as Container).children;
    dressing.update(view);
    const before = new Set([...objects.children, ...shadows()]);
    sites.push(farm(28, 20));
    for (let k = 0; k < 60; k++) dressing.update(view);
    const news = objects.children.filter((s) => !before.has(s) && s.alpha < 1);
    expect(news.length).toBeGreaterThan(0);
    for (const s of news) {
      const under = shadows().find((q) => q.x === s.x && q.y === s.y && q.alpha < 1);
      expect(under?.alpha).toBeCloseTo(s.alpha, 5);
    }
    for (let k = 0; k < 180; k++) dressing.update(view);
    for (const s of [...objects.children, ...shadows()]) expect(s.alpha).toBe(1);
  });

  it('takes no clicks: nothing it draws is interactive', () => {
    const { dressing, objects, ground } = rig();
    dressing.update(viewAround(20, 20, 14));
    const all = [...objects.children, ...ground.children.flatMap((c) => (c as Container).children)];
    expect(all.length).toBeGreaterThan(5);
    for (const s of all) expect(s.eventMode).toBe('none');
  });

  it('gives way at once when a tile is built on, and returns when the work goes', () => {
    let covered: { x: number; y: number }[] = [];
    const env: DynamicEnv = {
      revealed: () => true,
      track: (x, y) => covered.some((t) => t.x === x && t.y === y),
    };
    const { dressing, map, sites } = rig({ env });
    const view = viewAround(20, 20, 14);
    dressing.update(view);
    const before = dressing.stats.sprites;
    // lay track along a whole row of the yard
    const pieces = planSite({ map }, sites[0]),
      row = pieces.find((p) => p.layer === 'ground')!.tiles[0].y;
    covered = Array.from({ length: 40 }, (_, k) => ({ x: 10 + k, y: row }));
    dressing.touch(20, row, 4);
    dressing.update(view);
    expect(dressing.stats.sprites).toBeLessThan(before);
    covered = [];
    dressing.touch(20, row, 4);
    dressing.update(view);
    expect(dressing.stats.sprites).toBe(before);
  });

  it('gives every standing piece the shadow its own picture casts, under the buildings', () => {
    const texture = Texture.EMPTY;
    const asked: string[] = [];
    const { dressing, objects, ground } = rig({
      host: {
        shadowOf: (frame) => {
          asked.push(frame);
          return { texture, anchorX: 0.1, anchorY: 0.2 };
        },
      },
    });
    dressing.update(viewAround(20, 20, 14));
    const shadows = ground.children.find((c) => c.label === 'dressing-shadows') as Container;
    expect(objects.children.length).toBeGreaterThan(5);
    // one shadow per standing piece, hedges and fences included, at its anchor
    expect(shadows.children.length).toBe(objects.children.length);
    expect(asked.some((f) => /fence_/.test(f))).toBe(true);
    for (const s of shadows.children) {
      expect(s.eventMode).toBe('none');
      expect((s as unknown as { anchor: { x: number; y: number } }).anchor.x).toBeCloseTo(0.1);
    }
    // the shadows sit in the ground group, below every building's cast shadow and the objects
    expect(ground.children.indexOf(shadows)).toBeGreaterThan(0);
  });

  it('tells the renderer where a path crosses a rail, once the rail is there', () => {
    const house = (x: number, y: number, side: Dir): DressingSite => ({
      key: `house@${x},${y}`,
      kind: 'house',
      x,
      y,
      w: 1,
      h: 1,
      street: { reach: { x, y: y + (side === Dir.S ? 1 : -1) }, side },
      platform: null,
    });
    const crossings: ReadonlyMap<number, 'x' | 'y'>[] = [];
    let rail = false;
    const { dressing, map } = rig({
      sites: [house(20, 20, Dir.S), house(20, 25, Dir.N)],
      env: { revealed: () => true, track: (x, y) => rail && y === 22 },
      host: { setCrossings: (t) => crossings.push(t) },
    });
    const view = viewAround(20, 22, 14);
    dressing.update(view);
    expect(crossings.at(-1)?.size ?? 0).toBe(0);
    // laying the rail changes the paths: they are planned again within a second
    rail = true;
    for (let k = 0; k < 40; k++) dressing.update(view);
    const last = crossings.at(-1)!;
    expect([...last]).toEqual([[22 * map.w + 20, 'y']]);
  });

  it('shades what stands in the lee of a place, and nothing else', () => {
    const house = { kind: 'house', x: 20, y: 20, w: 1, h: 1 };
    // the light comes from the upper left: the shadow falls to +x, a little to +y
    expect(shadedBy(house, 20.6, 20.2)).toBe(true);
    expect(shadedBy(house, 20.7, 20.4)).toBe(true);
    expect(shadedBy(house, 19.2, 20)).toBe(false);
    expect(shadedBy(house, 20, 19.2)).toBe(false);
    expect(shadedBy(house, 22.5, 20)).toBe(false);
    expect(shadedBy(house, 20.6, 21.6)).toBe(false);
  });

  it('is the same on a second run: same sprites in the same places', () => {
    const a = rig(),
      b = rig();
    a.dressing.update(viewAround(20, 20, 14));
    b.dressing.update(viewAround(20, 20, 14));
    const where = (o: Container) =>
      o.children.map((c) => `${c.x},${c.y},${c.zIndex}`).sort((p, q) => (p < q ? -1 : 1));
    expect(where(b.objects)).toEqual(where(a.objects));
    expect(CHUNK).toBe(8);
  });
});
