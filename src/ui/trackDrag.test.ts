import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Sprite } from 'pixi.js';
import { Builder } from '../sim/build';
import { Economy } from '../sim/economy';
import { DEFAULT_RULES, rules } from '../sim/rules';
import { storeWith } from '../testing/storeFixtures';
import { emptyMap } from '../world/mapgen';
import { RegionState } from '../world/regions';
import { Terrain } from '../world/tiles';
import { CLASS_N, TrackGraph } from '../world/track';
import { facingSwitch, joinSpans, nearAnchor } from '../world/trackGeom';
import { STR } from '../strings';
import { BuildController } from './buildController';

type Tile = { x: number; y: number };
const W = 64;

beforeEach(() => Object.assign(rules, DEFAULT_RULES));
afterEach(() => Object.assign(rules, DEFAULT_RULES));

/**
 * The build controller over a real builder on a grass map whose north-west quarter is owned, with
 * the Track tool's regular straight in hand. The renderer is faked down to the overlay sprites; the
 * input is driven frame by frame, R included.
 */
function harness() {
  const map = emptyMap(7, W, W, Terrain.Grass);
  const regions = new RegionState(map);
  regions.load([true, false, false, false]);
  // a depot in the middle of the owned quarter reaches all of it
  const { stores } = storeWith({ wood: 1000, stone: 1000, iron: 1000 }, { x: 16, y: 16 });
  const track = new TrackGraph(W, W);
  const builder = new Builder(
    map,
    regions,
    track,
    Object.assign(new Economy(), { tier: 2 }),
    stores,
  );
  const keys = new Set<string>();
  const input = {
    wasPressed: (k: string) => keys.has(k),
    isDown: () => false,
    clicks: [] as { button: number }[],
    buttons: new Set<number>(),
    buttonPressed: new Set<number>(),
    buttonReleased: new Set<number>(),
    mouseX: 0,
    mouseY: 0,
    overTips: false,
    mouseInside: true,
  };
  const frames = new Map<Sprite, string>();
  const world = {
    atlas: { has: () => false },
    makeOverlaySprite: (frame: string) => {
      const s = new Sprite();
      frames.set(s, frame);
      return s;
    },
    setSpriteFrame: (s: Sprite, frame: string) => frames.set(s, frame),
    surfacePoint: (x: number, y: number) => ({ x, y }),
    floorPoint: (x: number, y: number) => ({ x, y }),
    root: { x: 0, y: 0, scale: { x: 1, y: 1 } },
    setBridgeGhost: () => false,
    clearBridgeGhost: () => {},
  };
  let pointer: Tile = { x: 0, y: 0 };
  const b = new BuildController(input as never, builder, world as never, () => pointer);
  b.setTool({ kind: 'track', item: { kind: 'straight', cls: 'branch' } });
  const status: string[] = [];
  b.onStatus = (t) => status.push(t);
  /** One frame with the pointer on `t`; `active: false` is the pointer over a panel. */
  const frame = (
    t: Tile,
    o: { press?: boolean; release?: boolean; r?: boolean; escape?: boolean; active?: boolean } = {},
  ) => {
    pointer = t;
    if (o.press) {
      input.buttons.add(0);
      input.buttonPressed.add(0);
    }
    if (o.release) {
      input.buttons.delete(0);
      input.buttonReleased.add(0);
      input.clicks.push({ button: 0 });
    }
    if (o.r) keys.add('KeyR');
    if (o.escape) keys.add('Escape');
    b.update(o.active ?? true);
    input.buttonPressed.clear();
    input.buttonReleased.clear();
    input.clicks.length = 0;
    keys.clear();
  };
  /** A press and release on one tile: a click. */
  const click = (t: Tile) => {
    frame(t, { press: true });
    frame(t, { release: true });
  };
  /** One tile clicked twice: the one straight the tool lays at its turn (a route of one tile). */
  const tap = (t: Tile) => {
    click(t);
    click(t);
  };
  const ground = (x: number, y: number, t: Terrain) => (map.terrain[y * W + x] = t);
  return { b, builder, track, frame, click, tap, status, stores, ground };
}

describe('R while dragging track', () => {
  it('turns the tool again once a drag was let go over a panel, which lays nothing', () => {
    const h = harness();
    h.frame({ x: 5, y: 5 }, { press: true });
    h.frame({ x: 10, y: 5 });
    h.frame({ x: 10, y: 5 }, { release: true, active: false });
    expect(h.track.pieces.size).toBe(0);
    h.frame({ x: 20, y: 20 }, { r: true });
    h.tap({ x: 20, y: 20 });
    expect(h.track.get(20, 20)).toMatchObject({ kind: 'straight', rot: 1 });
  });

  it('turns the tool while the drag has not left its first tile', () => {
    const h = harness();
    h.frame({ x: 5, y: 5 }, { press: true });
    h.frame({ x: 5, y: 5 }, { r: true });
    h.frame({ x: 5, y: 5 }, { release: true });
    h.click({ x: 5, y: 5 });
    expect(h.track.get(5, 5)).toMatchObject({ kind: 'straight', rot: 1 });
  });

  it('keeps a first-tile wobble from setting the drag off: a long drag down stays straight', () => {
    const h = harness();
    h.frame({ x: 5, y: 5 }, { press: true });
    h.frame({ x: 6, y: 5 });
    h.frame({ x: 6, y: 15 });
    h.frame({ x: 6, y: 15 }, { release: true });
    for (let y = 5; y <= 15; y++) expect(h.track.get(5, y), `5,${y}`).toMatchObject({ rot: 0 });
    expect([...h.track.pieces.values()].some((p) => p.kind === 'curve')).toBe(false);
  });

  it('refuses a line over a curve with its reason, laying nothing', () => {
    const h = harness();
    h.builder.free = true;
    expect(h.builder.placeTrack(5, 10, { kind: 'curve', cls: 'branch' }, 0)).toBe(true);
    h.builder.free = false;
    const before = h.track.pieces.size;
    h.b.setTool({ kind: 'track', item: { kind: 'straight', cls: 'main' } });
    h.frame({ x: 5, y: 8 }, { press: true });
    h.frame({ x: 5, y: 12 });
    const during = h.status[h.status.length - 1];
    expect(during).not.toContain(STR.build.autoCrossings(1));
    h.frame({ x: 5, y: 12 }, { release: true });
    expect(h.track.pieces.size).toBe(before);
    expect(h.track.get(5, 10)?.kind).toBe('curve');
    expect(h.track.get(5, 9)).toBeUndefined();
    // the reason stays in the status bar after the release
    expect(h.status[h.status.length - 1]).not.toBe('');
  });

  it('skips matching track already there, at no price', () => {
    const h = harness();
    h.frame({ x: 3, y: 10 }, { press: true });
    h.frame({ x: 8, y: 10 });
    h.frame({ x: 8, y: 10 }, { release: true });
    const before = h.track.pieces.size;
    h.frame({ x: 4, y: 10 }, { press: true });
    h.frame({ x: 10, y: 10 });
    h.frame({ x: 10, y: 10 }, { release: true });
    expect(h.track.pieces.size).toBe(before + 2);
  });

  it('turns where the cursor turns: down column 5, then east along row 11', () => {
    const h = harness();
    h.frame({ x: 5, y: 5 }, { press: true });
    h.frame({ x: 5, y: 8 });
    h.frame({ x: 5, y: 11 });
    h.frame({ x: 8, y: 11 });
    h.frame({ x: 12, y: 11 });
    h.frame({ x: 12, y: 11 }, { release: true });
    expect(h.track.get(5, 7)).toMatchObject({ kind: 'straight', rot: 0 });
    expect(h.track.get(12, 11)).toMatchObject({ kind: 'straight', rot: 1 });
    expect([...h.track.pieces.values()].some((p) => p.kind === 'curve')).toBe(true);
    expect(h.track.get(8, 5)).toBeUndefined();
  });
});

describe('a dragged line lays in one go', () => {
  /** A harness whose builder counts the calls of `placeLine`. */
  function counted() {
    const h = harness();
    const calls: number[] = [];
    const builder = (h.b as unknown as { builder: { placeLine: (p: unknown[]) => boolean } })
      .builder;
    const real = builder.placeLine.bind(builder);
    builder.placeLine = (pieces) => {
      calls.push(pieces.length);
      return real(pieces);
    };
    return { ...h, calls };
  }
  const ghosts = (b: unknown) => (b as { lineGhosts: unknown[] }).lineGhosts;

  it('calls placeLine once for the whole line', () => {
    const h = counted();
    h.frame({ x: 5, y: 5 }, { press: true });
    h.frame({ x: 9, y: 5 });
    h.frame({ x: 9, y: 5 }, { release: true });
    expect(h.calls).toEqual([5]);
    expect(h.track.has(9, 5)).toBe(true);
  });

  it('lays nothing of a line the stock cannot pay', () => {
    const h = counted();
    for (const s of h.stores.all()) s.amounts.clear();
    h.frame({ x: 5, y: 5 }, { press: true });
    h.frame({ x: 40, y: 5 });
    h.frame({ x: 40, y: 5 }, { release: true });
    expect(h.track.pieces.size).toBe(0);
  });

  it('lays nothing of a line the planner refuses', () => {
    const h = counted();
    // a line over a curve has a refused piece
    h.builder.free = true;
    expect(h.builder.placeTrack(5, 10, { kind: 'curve', cls: 'branch' }, 0)).toBe(true);
    h.builder.free = false;
    h.b.setTool({ kind: 'track', item: { kind: 'straight', cls: 'branch' } });
    const before = h.track.pieces.size;
    h.frame({ x: 5, y: 8 }, { press: true });
    h.frame({ x: 5, y: 12 });
    h.frame({ x: 5, y: 12 }, { release: true });
    expect(h.track.pieces.size).toBe(before);
  });

  it('is dropped by Escape, which keeps the tool, and a release after it lays nothing', () => {
    const h = counted();
    h.frame({ x: 5, y: 5 }, { press: true });
    h.frame({ x: 9, y: 5 });
    expect(ghosts(h.b).length).toBeGreaterThan(0);
    h.frame({ x: 9, y: 5 }, { escape: true });
    expect(ghosts(h.b).length).toBe(0);
    expect(h.b.tool.kind).toBe('track');
    h.frame({ x: 9, y: 5 }, { release: true });
    expect(h.track.pieces.size).toBe(0);
    expect(h.calls).toEqual([]);
  });

  it('leaves no line ghosts when the tool is switched mid-drag', () => {
    const h = counted();
    h.frame({ x: 5, y: 5 }, { press: true });
    h.frame({ x: 9, y: 5 });
    expect(ghosts(h.b).length).toBeGreaterThan(0);
    h.b.setTool({ kind: 'none' });
    expect(ghosts(h.b).length).toBe(0);
    h.frame({ x: 9, y: 5 }, { release: true });
    expect(h.track.pieces.size).toBe(0);
  });
});

describe('a route with two clicks', () => {
  it('the first click lays nothing and waits; the second lays the route whole', () => {
    const h = harness();
    h.click({ x: 4, y: 6 });
    expect(h.track.pieces.size).toBe(0);
    h.frame({ x: 12, y: 14 });
    expect(h.status[h.status.length - 1]).toContain(STR.build.routeGoal);
    h.click({ x: 12, y: 14 });
    expect(h.track.has(4, 6)).toBe(true);
    expect(h.track.has(12, 14)).toBe(true);
    expect([...h.track.pieces.values()].filter((p) => p.kind === 'curve').length).toBeGreaterThan(
      0,
    );
  });
  it('previews the route as the cursor moves, with its price, before anything is laid', () => {
    const h = harness();
    h.click({ x: 4, y: 6 });
    h.frame({ x: 10, y: 6 });
    expect(h.b.run?.steps).toHaveLength(7);
    expect(h.b.run?.cost).toBeTruthy();
    expect(h.track.pieces.size).toBe(0);
  });
  it('bridges water by itself', () => {
    const h = harness();
    for (let y = 0; y < 32; y++) for (const x of [10, 11]) h.ground(x, y, Terrain.Water);
    h.click({ x: 4, y: 6 });
    h.frame({ x: 18, y: 6 });
    expect(h.status[h.status.length - 1]).toContain(STR.build.routeBridges(2));
    h.click({ x: 18, y: 6 });
    for (const x of [10, 11]) {
      expect(h.builder.bridgeAt(x, 6)).toBeTruthy();
      expect(h.track.has(x, 6)).toBe(true);
    }
    expect(h.track.has(18, 6)).toBe(true);
  });
  it('Escape drops the waiting route and keeps the tool: the next click starts another', () => {
    const h = harness();
    h.click({ x: 4, y: 6 });
    h.frame({ x: 9, y: 6 }, { escape: true });
    expect(h.b.tool.kind).toBe('track');
    h.click({ x: 9, y: 6 });
    expect(h.track.pieces.size).toBe(0);
  });
  it('a drag after the first click is a drag: it drops the route and lays its own line', () => {
    const h = harness();
    h.click({ x: 4, y: 20 });
    h.frame({ x: 5, y: 5 }, { press: true });
    h.frame({ x: 9, y: 5 });
    h.frame({ x: 9, y: 5 }, { release: true });
    expect(h.track.has(5, 5)).toBe(true);
    expect(h.track.has(9, 5)).toBe(true);
    expect(h.track.has(4, 20)).toBe(false);
    expect(h.track.has(5, 12)).toBe(false);
  });
  it('says so where no route leads, and lays nothing', () => {
    const h = harness();
    h.click({ x: 4, y: 6 });
    // the south-east quarter is not owned
    h.frame({ x: 50, y: 50 });
    expect(h.status[h.status.length - 1]).toContain(STR.build.routeNone);
    h.click({ x: 50, y: 50 });
    expect(h.track.pieces.size).toBe(0);
  });
});

describe('what the route tells while it is planned', () => {
  const notes = (h: ReturnType<typeof harness>) => {
    const seen: { text: string | null; bad: boolean }[] = [];
    h.b.onNote = (text, bad) => seen.push({ text, bad });
    return seen;
  };
  it('the price stands beside the cursor, and goes when the route is laid', () => {
    const h = harness();
    const seen = notes(h);
    h.click({ x: 4, y: 6 });
    h.frame({ x: 10, y: 6 });
    const last = seen[seen.length - 1];
    expect(last.bad).toBe(false);
    expect(last.text).toMatch(/\d/);
    h.click({ x: 10, y: 6 });
    h.frame({ x: 20, y: 20 });
    expect(seen[seen.length - 1].text).toBeNull();
  });
  it('where no route leads the note says so, in the refusal colour', () => {
    const h = harness();
    const seen = notes(h);
    h.click({ x: 4, y: 6 });
    h.frame({ x: 50, y: 50 });
    expect(seen[seen.length - 1]).toEqual({ text: STR.build.routeNone, bad: true });
  });
  it('a dragged line shows its price beside the cursor too', () => {
    const h = harness();
    const seen = notes(h);
    h.frame({ x: 5, y: 5 }, { press: true });
    h.frame({ x: 9, y: 5 });
    expect(seen[seen.length - 1].bad).toBe(false);
    expect(seen[seen.length - 1].text).toMatch(/\d/);
  });
  it('a route from the end of a line carries that line on, whatever line is in hand', () => {
    const h = harness();
    h.b.setTool({ kind: 'track', item: { kind: 'straight', cls: 'main' } });
    h.click({ x: 4, y: 6 });
    h.click({ x: 8, y: 6 });
    expect(h.track.get(8, 6)?.cls).toBe('main');
    h.b.setTool({ kind: 'track', item: { kind: 'straight', cls: 'branch' } });
    h.click({ x: 8, y: 6 });
    h.click({ x: 12, y: 6 });
    for (let x = 9; x <= 12; x++) expect(h.track.get(x, 6)?.cls, `x ${x}`).toBe('main');
  });
  it('rail over water is shown in the bridge colour', () => {
    const h = harness();
    for (let y = 0; y < 32; y++) h.ground(10, y, Terrain.Water);
    h.click({ x: 6, y: 6 });
    h.frame({ x: 14, y: 6 });
    const ghosts = (h.b as unknown as { lineGhosts: Sprite[] }).lineGhosts.filter((g) => g.visible);
    const wet = ghosts.filter((g) => g.position.x === 10);
    expect(wet).toHaveLength(1);
    expect(ghosts.some((g) => g.tint !== wet[0].tint)).toBe(true);
  });
});

describe('track over water brings its bridge', () => {
  const river = (h: ReturnType<typeof harness>, x0: number, x1: number) => {
    for (let y = 0; y < 32; y++) for (let x = x0; x <= x1; x++) h.ground(x, y, Terrain.Water);
  };
  it('a dragged line bridges the water it crosses, and says how many tiles', () => {
    const h = harness();
    river(h, 9, 11);
    h.frame({ x: 6, y: 6 }, { press: true });
    for (let x = 7; x <= 14; x++) h.frame({ x, y: 6 });
    expect(h.status[h.status.length - 1]).toContain(STR.build.routeBridges(3));
    expect(h.b.run?.steps).toHaveLength(9);
    h.frame({ x: 14, y: 6 }, { release: true });
    for (let x = 6; x <= 14; x++) {
      expect(h.track.has(x, 6), `rail at ${x}`).toBe(true);
      expect(!!h.builder.bridgeAt(x, 6), `platform at ${x}`).toBe(x >= 9 && x <= 11);
    }
  });
  it('a line dragged round a corner over water stands on platforms all through its curve', () => {
    const h = harness();
    river(h, 9, 20);
    h.frame({ x: 6, y: 6 }, { press: true });
    for (let x = 7; x <= 14; x++) h.frame({ x, y: 6 });
    for (let y = 7; y <= 14; y++) h.frame({ x: 14, y });
    h.frame({ x: 14, y: 14 }, { release: true });
    const laid = [...h.track.pieces.keys()].map((k) => ({ x: k % W, y: Math.floor(k / W) }));
    expect([...h.track.pieces.values()].some((p) => p.kind === 'curve')).toBe(true);
    for (const t of laid)
      expect(!!h.builder.bridgeAt(t.x, t.y), `platform at ${t.x},${t.y}`).toBe(t.x >= 9);
  });
  it('a curve or a switch clicked on water stands on its own platforms', () => {
    for (const kind of ['curve', 'switch'] as const) {
      const h = harness();
      river(h, 9, 20);
      h.b.setTool({ kind: 'track', item: { kind, cls: 'branch' } });
      h.click({ x: 12, y: 8 });
      expect(h.track.pieces.size, kind).toBeGreaterThan(0);
      for (const k of h.track.pieces.keys())
        expect(h.builder.bridgeAt(k % W, Math.floor(k / W)), kind).toBeTruthy();
    }
  });
  it('two facing switches join over water at every distance, each on its platforms', () => {
    for (const cls of ['branch', 'main'] as const)
      for (const d of joinSpans(CLASS_N[cls])) {
        const h = harness(),
          n = CLASS_N[cls],
          f = facingSwitch(n, 0, d),
          near = d < n,
          first = { x: 12, y: 10 },
          own = near ? nearAnchor(n, 0, d) : { dx: 0, dy: 0 },
          mine = near ? nearAnchor(n, f.rot, d) : { dx: 0, dy: 0 },
          second = {
            x: first.x + own.dx + f.dx - mine.dx,
            y: first.y + own.dy + f.dy - mine.dy,
          },
          where = `${cls} ${d} tiles apart`;
        river(h, 1, 28);
        h.b.setTool({ kind: 'track', item: { kind: 'switch', cls } });
        h.click(first);
        h.b.rot = f.rot;
        h.click(second);
        const pieces = [...h.track.pieces];
        expect(new Set(pieces.map(([, p]) => p.form)), where).toEqual(new Set([`join${d}`]));
        for (const [k] of pieces)
          expect(h.builder.bridgeAt(k % W, Math.floor(k / W)), where).toBeTruthy();
      }
  });
  it('the Drill brings no bridge: its rail stays off the water', () => {
    const h = harness();
    river(h, 9, 11);
    h.b.setTool({ kind: 'track', item: { kind: 'straight', cls: 'branch' } });
    (h.b as unknown as { drilling: boolean }).drilling = true;
    h.frame({ x: 6, y: 6 }, { press: true });
    for (let x = 7; x <= 14; x++) h.frame({ x, y: 6 });
    h.frame({ x: 14, y: 6 }, { release: true });
    expect(h.builder.bridgeAt(10, 6)).toBeUndefined();
  });
});

describe('the Bridge tool', () => {
  const tool = (h: ReturnType<typeof harness>, defId = 'bridge_wood') =>
    h.b.setTool({ kind: 'building', defId });
  const drag = (h: ReturnType<typeof harness>, a: Tile, b: Tile) => {
    h.frame(a, { press: true });
    h.frame(b);
    h.frame(b, { release: true });
  };
  const lake = (h: ReturnType<typeof harness>) => {
    for (let y = 4; y <= 20; y++) for (let x = 9; x <= 12; x++) h.ground(x, y, Terrain.Water);
  };
  it('R lays more tracks side by side, up to four and back to one', () => {
    for (const [presses, lanes] of [
      [0, 1],
      [1, 2],
      [3, 4],
      [4, 1],
    ]) {
      const h = harness();
      lake(h);
      tool(h);
      h.frame({ x: 7, y: 8 });
      for (let i = 0; i < presses; i++) h.frame({ x: 7, y: 8 }, { r: true });
      expect(h.status[h.status.length - 1]).toContain(STR.build.bridgeDragHint(lanes));
      drag(h, { x: 7, y: 8 }, { x: 14, y: 8 });
      for (let k = 0; k < 5; k++)
        for (let x = 7; x <= 14; x++) {
          expect(h.track.has(x, 8 + k), `${lanes} tracks: rail ${x},${8 + k}`).toBe(k < lanes);
          expect(!!h.builder.bridgeAt(x, 8 + k)).toBe(k < lanes && x >= 9 && x <= 12);
        }
    }
  });
  it('a click with a stronger bridge in hand rebuilds the whole bridge under its rail', () => {
    const h = harness();
    lake(h);
    tool(h);
    h.frame({ x: 7, y: 8 }, { r: true });
    drag(h, { x: 7, y: 8 }, { x: 14, y: 8 });
    const rails = h.track.pieces.size;
    tool(h, 'bridge_stone');
    h.frame({ x: 10, y: 8 });
    expect(h.status[h.status.length - 1]).toContain(
      STR.build.rebuildHint('Stone Bridge', '').slice(0, 20),
    );
    h.click({ x: 10, y: 8 });
    for (const y of [8, 9])
      for (let x = 9; x <= 12; x++) expect(h.builder.bridgeAt(x, y)?.id).toBe('bridge_stone');
    expect(h.track.pieces.size).toBe(rails);
    // and the weaker one in hand leaves it as it is
    tool(h);
    h.click({ x: 10, y: 8 });
    expect(h.builder.bridgeAt(10, 8)?.id).toBe('bridge_stone');
  });
});

describe('two clicks on one tile', () => {
  it('exchange the rail that lies there for the one in hand, and start no route', () => {
    const h = harness();
    h.b.setTool({ kind: 'track', item: { kind: 'straight', cls: 'branch' } });
    h.click({ x: 4, y: 6 });
    h.click({ x: 8, y: 6 });
    expect(h.track.get(6, 6)?.cls).toBe('branch');
    h.b.setTool({ kind: 'track', item: { kind: 'straight', cls: 'main' } });
    h.tap({ x: 6, y: 6 });
    expect(h.track.get(6, 6)?.cls).toBe('main');
    expect(h.track.get(5, 6)?.cls).toBe('branch');
    // nothing is pending: the next click chooses a start again and lays nothing
    const before = h.track.version;
    h.click({ x: 20, y: 20 });
    expect(h.track.version).toBe(before);
  });
});
