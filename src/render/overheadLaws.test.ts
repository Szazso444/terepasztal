/**
 * What a tensioned wire can and cannot do, held against planned overhead lines over many layouts:
 * it bends only where something holds it, it ends on a fitting, it bends no more than a mast can
 * pull it, the carrier stays clear over the contact wire, and it is one colour along its length.
 */
import { describe, expect, it } from 'vitest';
import { tileToWorld, type Vec2 } from '../engine/iso';
import { TrackGraph, type TrackClass } from '../world/track';
import {
  MAX_TURN,
  M_PX,
  planOverhead,
  type OverheadPlan,
  type OverheadSource,
} from './overheadPlan';
import { stripGeometry } from './wireStroke';

const SIZE = 48;
const CLASSES = ['narrow', 'branch', 'main', 'trunk'] as const;

interface Layout {
  name: string;
  track: TrackGraph;
  over?: Partial<OverheadSource>;
}

const graph = () => new TrackGraph(SIZE, SIZE);
/** `n` straight tiles from (x, y) towards `d` (0 north, 1 east, 2 south, 3 west). */
function lay(t: TrackGraph, x: number, y: number, d: number, n: number, cls: TrackClass) {
  for (let k = 0; k < n; k++)
    t.place(x + [0, 1, 0, -1][d] * k, y + [-1, 0, 1, 0][d] * k, 'straight', d % 2, cls);
}
/** Straights of `n` tiles out of every open side of the unit at (x, y). */
function arms(t: TrackGraph, x: number, y: number, n: number, cls: TrackClass) {
  for (const at of t.unitTiles(x, y))
    for (const [a, b] of t.get(at.x, at.y)!.links)
      for (const d of [a, b]) {
        const nx = at.x + [0, 1, 0, -1][d],
          ny = at.y + [-1, 0, 1, 0][d];
        if (!t.has(nx, ny)) lay(t, nx, ny, d, n, cls);
      }
}

/** Is tile (x, y) under no rail? What a layout that takes the free ground takes. */
const off = (t: TrackGraph) => (x: number, y: number) => (t.has(x, y) ? null : ('hard' as const));

function layouts(): Layout[] {
  const out: Layout[] = [];
  const add = (name: string, build: (t: TrackGraph) => void, over?: Layout['over']) => {
    const track = graph();
    build(track);
    if (track.pieces.size) out.push({ name, track, over });
  };
  for (let d = 0; d < 2; d++)
    for (const n of [1, 2, 3, 4, 7, 12])
      add(`straight of ${n}, axis ${d}`, (t) => lay(t, 10, 10, d + 1, n, 'main'));
  for (const cls of CLASSES)
    for (let rot = 0; rot < 4; rot++) {
      for (const n of [1, 4])
        add(`${cls} curve ${rot}, arms of ${n}`, (t) => {
          t.place(20, 20, 'curve', rot, cls);
          arms(t, 20, 20, n, cls);
        });
      add(`${cls} curve ${rot}, bare`, (t) => void t.place(20, 20, 'curve', rot, cls));
    }
  for (const cls of ['narrow', 'branch', 'main'] as const)
    for (let rot = 0; rot < 8; rot++)
      for (const n of [1, 4])
        add(`${cls} switch ${rot}, arms of ${n}`, (t) => {
          if (t.place(20, 20, 'switch', rot, cls)) arms(t, 20, 20, n, cls);
        });
  add('a crossing', (t) => {
    t.place(20, 20, 'crossing', 0, 'branch', 'branch');
    arms(t, 20, 20, 4, 'branch');
  });
  for (const tracks of [2, 3])
    add(`${tracks} parallel tracks`, (t) => {
      for (let i = 0; i < tracks; i++) lay(t, 10, 10 + i, 1, 9, 'main');
    });
  add('rows of track one tile apart end to end', (t) => {
    lay(t, 4, 10, 1, 8, 'main');
    lay(t, 13, 10, 1, 8, 'main');
  });
  for (const n of [2, 6]) {
    const t = graph();
    lay(t, 10, 10, 1, n, 'main');
    out.push({ name: `${n} tiles with all free ground taken`, track: t, over: { ground: off(t) } });
  }
  for (const gap of [1, 2, 4, 8]) {
    add(`${gap} tiles from a line's end to a shed`, (t) => lay(t, 10, 10, 1, gap + 2, 'main'), {
      shed: (x) => x >= 10 + gap,
    });
    add(`a shed to a line's end, ${gap} tiles`, (t) => lay(t, 10, 10, 2, gap + 2, 'main'), {
      shed: (_, y) => y < 12,
    });
    add(
      `a curve ${gap} from a shed`,
      (t) => {
        t.place(20, 20, 'curve', 0, 'main');
        arms(t, 20, 20, gap + 2, 'main');
      },
      { shed: (x, y) => Math.abs(x - 20) + Math.abs(y - 20) > gap + 2 },
    );
  }
  add('a bridge', (t) => lay(t, 10, 10, 1, 10, 'main'), {
    ground: (x, y) => (y !== 10 && x > 11 && x < 18 ? 'water' : null),
  });
  return out;
}

function planned(l: Layout): OverheadPlan {
  return planOverhead({
    track: l.track,
    wired: [...l.track.pieces.keys()].map((k) => ({
      x: k % SIZE,
      y: Math.floor(k / SIZE),
      kind: 'catenary' as const,
    })),
    live: () => true,
    rail: () => 0,
    tunnel: () => false,
    ground: () => null,
    ...l.over,
  });
}

const dist = (a: Vec2, b: Vec2) => Math.hypot(a.x - b.x, a.y - b.y);

/** The straight stretches of one of the wires, screen px, without what has no length. */
function stretches(plan: OverheadPlan, wire: 'contact' | 'carrier'): [Vec2, Vec2][] {
  const out: [Vec2, Vec2][] = [];
  for (const w of plan.wires) {
    const pts = wire === 'contact' ? w.contact.map((p) => ({ x: p.sx, y: p.sy })) : w.carrier;
    for (let i = 1; i < pts.length; i++)
      if (dist(pts[i - 1], pts[i]) > 1e-6) out.push([pts[i - 1], pts[i]]);
  }
  return out;
}

/** The ground plan's direction of a screen stretch at one height. */
const heading = (a: Vec2, b: Vec2) =>
  Math.atan2((b.y - a.y) / 16 - (b.x - a.x) / 32, (b.y - a.y) / 16 + (b.x - a.x) / 32);

/** Every point stretches meet at or end at, with the directions they leave it in. */
function joints(segments: [Vec2, Vec2][]) {
  const out: { p: Vec2; ways: number[] }[] = [];
  for (const [a, b] of segments)
    for (const [p, q] of [
      [a, b],
      [b, a],
    ]) {
      let j = out.find((o) => dist(o.p, p) < 0.5);
      if (!j) out.push((j = { p, ways: [] }));
      j.ways.push(heading(p, q));
    }
  return out;
}

/** How far a wire turns going on from the way `a` to the way `b`. */
const turn = (a: number, b: number) =>
  Math.abs(Math.atan2(Math.sin(b - a - Math.PI), Math.cos(b - a - Math.PI)));

/** The screen points over tile position `at` that are one height above the other. */
const above = (p: Vec2, at: Vec2) => Math.abs(p.x - tileToWorld(at.x, at.y).x);

describe('the laws of a wire', () => {
  const all = layouts().map((l) => ({ l, plan: planned(l) }));

  it('are tried on many layouts', () => expect(all.length).toBeGreaterThan(120));

  it('turns only where a mast or a wall holds it', () => {
    const wrong: string[] = [];
    for (const { l, plan } of all) {
      const holds = [...plan.masts.map((m) => m.over), ...(plan.anchors ?? []).map((a) => a.at)];
      for (const wire of ['contact', 'carrier'] as const)
        for (const j of joints(stretches(plan, wire))) {
          const [first, ...rest] = j.ways;
          // the carrier sags: only its way over the ground counts, its screen column
          const bent = wire === 'contact' && rest.some((w) => turn(first, w) > 0.02);
          // the height of a wall or a tunnel does not move a point across the screen
          if (bent && !holds.some((h) => above(j.p, h) < 0.6))
            wrong.push(`${l.name}: ${wire} at ${j.p.x.toFixed(0)},${j.p.y.toFixed(0)}`);
        }
    }
    expect(wrong).toEqual([]);
  });

  it('ends on a strain insulator or a wall, both wires', () => {
    const wrong: string[] = [];
    for (const { l, plan } of all) {
      const fittings = {
        contact: [...plan.ends!.map((e) => e.contact), ...plan.anchors!.map((a) => a.contact)],
        carrier: [...plan.ends!.map((e) => e.carrier), ...plan.anchors!.map((a) => a.carrier)],
      };
      for (const wire of ['contact', 'carrier'] as const)
        for (const j of joints(stretches(plan, wire)))
          if (j.ways.length === 1 && !fittings[wire].some((f) => dist(f, j.p) < 0.6))
            wrong.push(`${l.name}: ${wire} ends at ${j.p.x.toFixed(0)},${j.p.y.toFixed(0)}`);
    }
    expect(wrong).toEqual([]);
  });

  it('gives two lines that end facing each other one mast between them', () => {
    const { plan } = all.find((x) => x.l.name === 'rows of track one tile apart end to end')!,
      middle = plan.masts.filter((m) => m.end && Math.abs(m.foot.x - 12) < 1e-6);
    expect(middle).toHaveLength(2);
    for (const m of middle) expect(m.stay).toBeNull();
    expect(plan.masts.filter((m) => m.end)).toHaveLength(4);
  });

  it(`turns no more than ${Math.round((MAX_TURN * 180) / Math.PI)} degrees at a support`, () => {
    const wrong: string[] = [];
    for (const { l, plan } of all)
      for (const j of joints(stretches(plan, 'contact'))) {
        if (j.ways.length < 2) continue;
        // at a meeting of lines each wire has one that carries it on
        for (const [i, a] of j.ways.entries()) {
          const least = Math.min(...j.ways.filter((_, k) => k !== i).map((b) => turn(a, b)));
          if (least > MAX_TURN + 0.02)
            wrong.push(`${l.name}: ${((least * 180) / Math.PI).toFixed(0)} degrees`);
        }
      }
    expect(wrong).toEqual([]);
  });

  it('keeps its carrier clear over it, from whichever side it is seen', () => {
    // one over the other: the gap is a height, the same in all four views
    for (const { l, plan } of all)
      for (const w of plan.wires) {
        if (!w.carrier.length) continue;
        expect(w.carrier.length, l.name).toBe(w.contact.length);
        w.carrier.forEach((c, i) => {
          expect(c.x, l.name).toBeCloseTo(w.contact[i].sx, 6);
          expect((w.contact[i].sy - c.y) / M_PX, l.name).toBeGreaterThan(0.35);
        });
      }
  });

  it('is one colour and opacity from end to end by day', () => {
    const pts = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 20, y: 0 },
    ];
    const { uvs } = stripGeometry([{ pts, width: 1, flat: true, shade: [0, 0.5, 1] }], 2, 32);
    const columns = uvs.filter((_, i) => i % 2 === 0),
      rows = uvs.filter((_, i) => i % 2 === 1);
    expect(new Set(columns).size).toBe(1);
    expect(new Set(rows).size).toBe(2);
  });
});
