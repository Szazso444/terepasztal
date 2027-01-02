import { describe, expect, it } from 'vitest';
import { Container, Sprite, Texture } from 'pixi.js';
import type { AtlasRegistry } from '../engine/atlas';
import { depthKey, tileToWorld } from '../engine/iso';
import { TrackGraph } from '../world/track';
import { OVER_VEHICLE, OverheadLines } from './overheadLines';
import { OVERHEAD_DEAD, OVERHEAD_LIVE } from './wireStroke';
import { planOverhead, standsBehind, type OverheadSource } from './overheadPlan';

/** Two parallel straights along x, at y 10 and 11. */
function world(live = () => true): OverheadSource {
  const track = new TrackGraph(40, 40),
    wired = [];
  for (const y of [10, 11])
    for (let x = 2; x <= 20; x++) {
      track.place(x, y, 'straight', 1);
      wired.push({ x, y, kind: 'catenary' as const });
    }
  return { track, wired, live, rail: () => 0, tunnel: () => false, ground: () => null };
}

function hung(src = world()) {
  const layer = new Container(),
    lines = new OverheadLines(layer);
  lines.follow(() => src);
  lines.update(0);
  return { layer, lines, plan: planOverhead(src) };
}
const depths = (layer: Container) => layer.children.map((c) => c.zIndex);
/** The wire pictures over the tiles of a row; straight wire is one picture for every two tiles. */
function wiresAt(lines: OverheadLines, key: (x: number) => string) {
  const items = (lines as unknown as { items: Map<string, { view: Container }> }).items;
  return Array.from({ length: 19 }, (_, i) => items.get(key(i + 2 - ((i + 2) % 2)))!.view);
}

describe('the overhead line on screen', () => {
  it('draws over a long vehicle from end to end, and not over the other line’s', () => {
    const { layer, lines } = hung(),
      own = wiresAt(lines, (x) => `w:${x},10:0`),
      other = wiresAt(lines, (x) => `w:${x},11:0`),
      before = depths(layer),
      // a 4 tile body centred on (10, 10): sorted by its middle, the wire ahead would be under it
      z = depthKey(10, 10, 15);
    lines.begin();
    lines.cover(10, 10, 0, 2, z);
    lines.end();
    for (let x = 8; x <= 12; x++)
      expect(own[x - 2].zIndex).toBeGreaterThanOrEqual(z + OVER_VEHICLE);
    for (const view of other) expect(view.zIndex).toBeLessThan(depthKey(21, 11, 20));
    expect(other.map((v) => v.zIndex)).toEqual(
      wiresAt(lines, (x) => `w:${x},11:0`).map((v) => v.zIndex),
    );
    // the train on the nearer line stays before the wire of this one, where this one has no train
    expect(own[14].zIndex).toBeLessThan(depthKey(16, 11, 15));
    lines.begin();
    lines.end();
    expect(depths(layer)).toEqual(before);
  });

  it('puts a mast behind its track under the vehicle beside it', () => {
    const { lines, plan } = hung(),
      mast = plan.masts.find((m) => m.far && m.over.x > 6 && m.over.x < 14)!,
      items = (lines as unknown as { items: Map<string, { view: Container }> }).items,
      post = items.get(`m:${mast.key}`)!.view,
      own = post.zIndex,
      // the body reaches the mast from behind it, its middle farther off than the mast
      z = depthKey(mast.over.x - 1.5, mast.over.y, 15);
    expect(own).toBeGreaterThan(z);
    lines.begin();
    lines.cover(mast.over.x - 1.5, mast.over.y, 0, 2, z);
    lines.end();
    expect(post.zIndex).toBeLessThan(z);
    lines.begin();
    lines.end();
    expect(post.zIndex).toBe(own);
  });

  it('finds the wire over a collector, and none over bare ground', () => {
    const { lines, plan } = hung();
    const c = lines.wireAt(7.3, 10.1, 1, 0)!;
    expect(c.x).toBeCloseTo(7.3, 6);
    expect(c.y).toBeCloseTo(10, 6);
    expect(c.live).toBe(true);
    expect(plan.wires.filter((w) => !/:[89]$/.test(w.key))).toHaveLength(38);
    expect(lines.wireAt(7, 14, 1, 0)).toBeNull();
  });

  it('greys a dead wire and builds again only what changed', () => {
    let live = true;
    const src = world(() => live),
      { layer, lines } = hung(src),
      first = [...layer.children];
    const wire = () => wiresAt(lines, (x) => `w:${x},10:0`)[0];
    expect(wire().tint).toBe(OVERHEAD_LIVE);
    lines.refresh();
    lines.update(0);
    expect([...layer.children]).toEqual(first);
    live = false;
    lines.refresh();
    lines.update(0);
    expect(wire().tint).toBe(OVERHEAD_DEAD);
    lines.destroy();
    expect(layer.children).toHaveLength(0);
  });

  it('shows the wires of a drag in the overlay and takes them down again', () => {
    const { lines } = hung(),
      overlay = new Container();
    lines.ghost(
      overlay,
      [
        { x: 5, y: 10 },
        { x: 6, y: 10 },
      ],
      'catenary',
    );
    expect(overlay.children).toHaveLength(1);
    lines.ghost(overlay, [], 'catenary');
    expect(overlay.children).toHaveLength(0);
  });
});

describe('mast pictures', () => {
  it('takes the turned picture whose bracket reaches the wire, and draws none of its own', () => {
    const asked: string[] = [],
      atlas = {
        has: () => true,
        get: (key: string) => {
          asked.push(key);
          return { texture: Texture.WHITE, anchorX: 0.5, anchorY: 1, w: 1, h: 1 };
        },
      },
      layer = new Container(),
      lines = new OverheadLines(layer, atlas as unknown as AtlasRegistry);
    lines.follow(() => world());
    lines.update(0);
    // the two tracks' masts stand north of one and south of the other
    expect(asked).toContain('structures/mast_4');
    expect(asked).toContain('structures/mast_12');
    const items = (lines as unknown as { items: Map<string, unknown> }).items;
    expect([...items.keys()].filter((k) => k.startsWith('a:'))).toEqual([]);
  });
});

describe('a wire before a building behind it', () => {
  it('is drawn over it, wherever the building stands behind its own track', () => {
    // the sprite's depth is far before the wire's own, as a long shed's front corner is
    const front = depthKey(30, 30, 13);
    for (const [w, h] of [
      [1, 1],
      [2, 3],
      [3, 2],
      [4, 4],
    ])
      for (let bx = 4; bx <= 12; bx++)
        for (let by = 4; by <= 12; by++) {
          const tiles = Array.from({ length: w * h }, (_, i) => ({
              x: bx + (i % w),
              y: by + Math.floor(i / w),
            })),
            // the two wired rows are 10 and 11: only a building clear of them
            clear = tiles.every((t) => t.y !== 10 && t.y !== 11);
          if (!clear) continue;
          const src = world(),
            floor = (x: number, y: number) => (standsBehind(tiles, x, y) ? front : -Infinity),
            { lines } = hung({ ...src, floor }),
            items = (lines as unknown as { items: Map<string, { view: Container }> }).items;
          for (const piece of planOverhead({ ...src, floor }).wires) {
            const item = items.get(`w:${piece.key}`);
            if (item && standsBehind(tiles, piece.x, piece.y))
              expect(item.view.zIndex, `${w}x${h} at ${bx},${by}: ${piece.key}`).toBeGreaterThan(
                front - 0.001,
              );
          }
        }
  });

  it('tells behind from before', () => {
    const shed = [
      { x: 5, y: 5 },
      { x: 6, y: 5 },
    ];
    // past it towards the camera along y, and beside it along x
    expect(standsBehind(shed, 5, 6)).toBe(true);
    expect(standsBehind(shed, 8, 9)).toBe(true);
    expect(standsBehind(shed, 7, 5)).toBe(true);
    // behind it, and on the side it hides
    expect(standsBehind(shed, 5, 4)).toBe(false);
    expect(standsBehind(shed, 4, 5)).toBe(false);
    expect(standsBehind(shed, 8, 3)).toBe(false);
  });
});

describe('the light edge of a wire', () => {
  const body = () => {
    const at = tileToWorld(10, 10),
      // a picture right behind the near line's wires: they hang about this high over the rail
      p = { x: at.x, y: at.y - 25 };
    return { a: p, b: p, z: depthKey(10, 10, 15), from: { x: 8, y: 10 }, to: { x: 12, y: 10 } };
  };
  const frame = (lines: OverheadLines, bodies: ReturnType<typeof body>[]) => {
    lines.begin();
    for (const b of bodies) lines.cover(10, 10, 0, 2, b.z);
    lines.end();
    lines.glint(bodies);
  };

  it('shows where a vehicle is behind the wire, and goes when the vehicle does', () => {
    const { layer, lines } = hung(),
      plain = layer.children.length;
    frame(lines, [body()]);
    expect(layer.children.length).toBeGreaterThan(plain);
    frame(lines, []);
    expect(layer.children).toHaveLength(plain);
  });

  it('forgets a vehicle that goes in the frame the edges are found anew', () => {
    const { lines } = hung();
    lines.edgeMs = 1000;
    frame(lines, [body(), body()]);
    lines.setNight(1);
    expect(() => frame(lines, [body()])).not.toThrow();
  });

  it('is not worked out again on a frame where nothing moved', () => {
    const { lines } = hung(),
      b = body();
    lines.edgeMs = 1000;
    frame(lines, [b]);
    const once = lines.glints;
    for (let i = 0; i < 5; i++) frame(lines, [b]);
    expect(lines.glints).toBe(once);
    frame(lines, [{ ...b, a: { x: b.a.x + 4, y: b.a.y } }]);
    expect(lines.glints).toBeGreaterThan(once);
  });

  it('comes to what a full pass gives within a few frames of the trains stopping', () => {
    type Lit = { items: Map<string, { glintFor?: string }> };
    const told = (l: OverheadLines) =>
        [...(l as unknown as Lit).items].flatMap(([k, i]) =>
          i.glintFor ? [`${k} ${i.glintFor}`] : [],
        ),
      /** two vehicles, one on each line, running towards each other */
      at = (step: number) =>
        [
          [4 + step * 0.3, 10],
          [18 - step * 0.3, 11],
        ].map(([x, y]) => {
          const w = tileToWorld(x, y),
            p = { x: w.x, y: w.y - 25 };
          return {
            a: p,
            b: p,
            z: depthKey(x, y, 15),
            from: { x: x - 1, y },
            to: { x: x + 1, y },
          };
        });
    const run = (lines: OverheadLines, step: number) => {
      const bodies = at(step);
      lines.begin();
      for (const b of bodies) lines.cover(b.from.x + 1, b.from.y, 0, 1, b.z);
      lines.end();
      lines.glint(bodies);
    };
    const { lines } = hung();
    // one wire a frame: far behind while they run
    lines.edgeMs = 0;
    for (let step = 0; step <= 40; step++) {
      const before = lines.glints;
      run(lines, step);
      expect(lines.glints - before).toBeLessThanOrEqual(1);
    }
    let frames = 0;
    for (let last = -1; lines.glints !== last; frames++) {
      last = lines.glints;
      run(lines, 40);
    }
    expect(frames).toBeLessThan(30);
    const full = hung().lines;
    full.edgeMs = 1000;
    run(full, 40);
    expect(told(full).length).toBeGreaterThan(2);
    expect(told(lines)).toEqual(told(full));
  });

  it('shows against a building’s picture behind the wire, and not against open ground', () => {
    const { layer, lines } = hung(),
      plain = layer.children.length,
      house = (x: number, y: number) => {
        const s = new Sprite(Texture.WHITE),
          at = tileToWorld(x, y);
        s.anchor.set(0.5, 1);
        s.position.set(at.x, at.y);
        s.width = 60;
        s.height = 60;
        s.zIndex = 1;
        return s;
      };
    lines.buildings = () => [house(30, 3)];
    lines.refresh();
    lines.update(0);
    frame(lines, []);
    expect(layer.children).toHaveLength(plain);
    lines.buildings = () => [house(10, 10)];
    lines.refresh();
    lines.update(0);
    frame(lines, []);
    expect(layer.children.length).toBeGreaterThan(plain);
  });
});
