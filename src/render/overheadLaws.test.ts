/**
 * What a tensioned wire can and cannot do, held against planned overhead lines over many layouts:
 * it bends only where something holds it, it ends on a fitting, it bends no more than a mast can
 * pull it, the carrier stays clear over the contact wire, and it is one colour along its length.
 */
import { describe, expect, it } from 'vitest';
import { tileToWorld, type Vec2 } from '../engine/iso';
import { TrackGraph, type TrackClass } from '../world/track';
import {
  COLUMN_PX,
  MAST_M,
  MAX_TURN,
  M_PX,
  planOverhead,
  tileLines,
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

/** Every node of track that no other piece goes on from, and the way out of the line there. */
function deadEnds(track: TrackGraph) {
  const lines = [...track.pieces.keys()].flatMap((k) =>
      tileLines(track, k % SIZE, Math.floor(k / SIZE)),
    ),
    tips = lines.flatMap((l) => [
      [l[0], l[1]],
      [l[l.length - 1], l[l.length - 2]],
    ]);
  return tips
    .filter(([p]) => tips.filter(([q]) => dist(p, q) < 0.05).length === 1)
    .map(([node, inner]) => {
      const d = dist(node, inner);
      return { node, out: { x: (node.x - inner.x) / d, y: (node.y - inner.y) / d } };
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
/** The most a wire turns at a point nothing holds, radians on the screen: an arc's steps. */
const SOFT = 0.3;
const turn = (a: number, b: number) =>
  Math.abs(Math.atan2(Math.sin(b - a - Math.PI), Math.cos(b - a - Math.PI)));

/** The screen points over tile position `at` that are one height above the other. */
const above = (p: Vec2, at: Vec2) => Math.abs(p.x - tileToWorld(at.x, at.y).x);

describe('the laws of a wire', () => {
  const all = layouts().map((l) => ({ l, plan: planned(l) }));

  it('are tried on many layouts', () => expect(all.length).toBeGreaterThan(120));

  // on a curve the contact wire is drawn as an arc, so only a hard corner needs something there
  it('turns hard only where a mast or a wall holds it', () => {
    const wrong: string[] = [];
    for (const { l, plan } of all) {
      const holds = [...plan.masts.map((m) => m.over), ...(plan.anchors ?? []).map((a) => a.at)];
      for (const wire of ['contact', 'carrier'] as const)
        for (const j of joints(stretches(plan, wire))) {
          const [first, ...rest] = j.ways;
          // the carrier sags: only its way over the ground counts, its screen column
          const bent = wire === 'contact' && rest.some((w) => turn(first, w) > SOFT);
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

  it('stands no end mast where a vehicle at another line’s end hangs over', () => {
    const wrong: string[] = [];
    for (const { l, plan } of all) {
      const ends = deadEnds(l.track);
      for (const m of plan.masts.filter((q) => q.end))
        for (const e of ends) {
          const dx = m.foot.x - e.node.x,
            dy = m.foot.y - e.node.y,
            along = dx * e.out.x + dy * e.out.y;
          if (along > -0.05 && along < 1 && Math.abs(dx * e.out.y - dy * e.out.x) < 0.3)
            wrong.push(`${l.name}: ${m.foot.x.toFixed(2)},${m.foot.y.toFixed(2)}`);
        }
    }
    expect(wrong).toEqual([]);
  });

  it('stands no two masts one above the other in a column of the screen', () => {
    const wrong: string[] = [];
    for (const { l, plan } of all) {
      // where two lines' masts meet; a curve that runs up the screen stacks its own, as it must
      if (!/switch|crossing|parallel/.test(l.name)) continue;
      for (const [i, a] of plan.masts.entries())
        for (const b of plan.masts.slice(i + 1))
          if (
            Math.abs(a.base.x - b.base.x) < COLUMN_PX &&
            Math.abs(a.base.y - b.base.y) < MAST_M * M_PX
          )
            wrong.push(`${l.name}: ${a.key} ${b.key}`);
    }
    expect(wrong).toEqual([]);
  });

  it('slides its masts away from a tall pole beside the line', () => {
    const t = graph();
    lay(t, 10, 10, 1, 14, 'main');
    const open = planned({ name: 'open', track: t }),
      mast = open.masts.find((m) => !m.end && !m.anchor && m.over.x > 13 && m.over.x < 20)!,
      pole = { x: mast.foot.x, y: mast.foot.y + 1.4 },
      moved = planned({ name: 'poled', track: t, over: { poles: [pole] } });
    for (const m of moved.masts)
      expect(Math.abs(m.base.x - tileToWorld(pole.x, pole.y).x)).toBeGreaterThanOrEqual(20);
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

  it('is one colour and opacity from end to end by day, the contact wire with its pale edge', () => {
    const pts = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 20, y: 0 },
    ];
    const { uvs } = stripGeometry([{ pts, width: 1, look: 'edged', shade: [0, 0.5, 1] }], 2, 48);
    const columns = uvs.filter((_, i) => i % 2 === 0),
      rows = uvs.filter((_, i) => i % 2 === 1);
    expect(new Set(columns).size).toBe(1);
    expect(new Set(rows).size).toBe(2);
  });
});
