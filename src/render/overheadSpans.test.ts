import { Container } from 'pixi.js';
import { describe, expect, it, vi } from 'vitest';
import { Dir, tileToWorld } from '../engine/iso';
import { straightStretch, type StretchOptions } from '../testing/bores';
import { LEVEL_TILES, WIRE_UNDER_DECK } from '../world/clearance';
import { TrackGraph } from '../world/track';
import { BoreView } from './boreView';
import { M_PX, planOverhead, WIRE_M, type OverheadSource } from './overheadPlan';
import { SpanView } from './spanView';
import { VIADUCT } from './viaductArt';
import { UP_TILE_PX } from '../sim/body';

vi.mock('../engine/audio', () => ({ sfx: vi.fn() }));

const PX = LEVEL_TILES * UP_TILE_PX,
  ROW = 20,
  AT = 25;

/** A wired main line along ROW on a stretch about AT, over or under a wired one along y at AT. */
function world(o: StretchOptions, from = 5) {
  const track = new TrackGraph(64, 64),
    probe = straightStretch(0, ROW, Dir.E, { cls: 'main', high: 5, ...o }),
    first = AT - (probe.path.length >> 1),
    bore = straightStretch(first, ROW, Dir.E, { cls: 'main', high: 5, ...o }),
    last = bore.path.at(-1)![0];
  for (let x = first - 6; x < first; x++) track.place(x, ROW, 'straight', 1, 'main');
  for (let x = last + 1; x <= last + 6; x++) track.place(x, ROW, 'straight', 1, 'main');
  for (let y = from; y < 36; y++) track.place(AT, y, 'straight', 0, 'main');
  track.layBore(bore);
  const objects = new Container(),
    host = {
      objects,
      shade: new Container(),
      levelAt: () => 0,
      levelPx: () => PX,
      water: () => false,
      tint: () => 0xffffff,
      stone: () => null,
      track: () => null,
      under: () => 'open' as const,
      lines: () => [],
    },
    spans = new SpanView(host),
    bores = new BoreView(host);
  spans.sync([bore]);
  bores.sync([bore]);
  const rail = (x: number, y: number, level = 0) =>
    -(spans.bedAt(x, y, level) ?? bores.bedAt(x, y, level) ?? 0);
  const source: OverheadSource = {
    track,
    wired: [...track.tiles()].map((t) => ({ x: t.x, y: t.y, kind: 'catenary' as const })),
    live: () => true,
    rail,
    tunnel: () => false,
    ground: () => null,
    stretch: (x, y, level) => {
      const deck = spans.deckAt(x, y, level);
      if (deck !== undefined) return { deck, body: 1000, front: 1100 };
      const bed = level ? undefined : bores.bedAt(x, y, 0);
      return bed === undefined ? undefined : { sunk: -bed / UP_TILE_PX };
    },
    under: (x, y, level) => {
      const [low] = spans.over(x, y).filter((b) => b.tier > level);
      return low && level >= 0
        ? { room: (low.bed + rail(x, y, level)) / UP_TILE_PX - 0.1, body: 1000 }
        : undefined;
    },
  };
  return { source, bore, rail, plan: planOverhead(source), first, last };
}

describe('the wires of a line on a stretch', () => {
  it('run on from the ground over a bridge, at one height over its bed', () => {
    const { plan, rail } = world({ way: 'over' }),
      own = plan.wires.filter((w) => w.y === ROW && w.x !== AT),
      ends = own.flatMap((w) => [w.contact[0], w.contact.at(-1)!]);
    for (const w of own)
      for (const p of w.contact) {
        if (Math.abs(p.y - ROW) > 0.01) continue;
        const up = tileToWorld(p.x, p.y).y + rail(p.x, p.y, w.level) - p.sy;
        expect(up / M_PX, `${p.x}`).toBeCloseTo(WIRE_M, 1);
      }
    // each piece ends where another begins: no gap at a mouth
    const loose = ends.filter(
      (p) => ends.filter((q) => Math.hypot(p.sx - q.sx, p.sy - q.sy) < 0.6).length < 2,
    );
    expect(loose.length).toBeLessThanOrEqual(6);
    for (const p of loose) expect(Math.abs(p.x - AT)).not.toBeCloseTo(2.5, 1);
  });

  it('have their masts on the bridge within its parapets', () => {
    const { plan, first, last } = world({ way: 'over' }),
      on = plan.masts.filter((m) => m.held);
    expect(on.length).toBeGreaterThan(3);
    for (const m of on) {
      expect(m.over.x).toBeGreaterThan(first - 0.6);
      expect(m.over.x).toBeLessThan(last + 0.6);
      expect(Math.abs(m.foot.y - ROW)).toBeLessThan(VIADUCT.main.inner);
      // away from the camera, behind the trains
      expect(m.far).toBe(true);
    }
  });

  it('come down under a bridge, and lie under it', () => {
    const { plan, rail } = world({ way: 'over' }),
      below = plan.wires.find((w) => w.x === AT && w.y === ROW && !w.level)!;
    for (const p of below.contact) {
      const up = tileToWorld(p.x, p.y).y + rail(p.x, p.y) - p.sy;
      expect(up / UP_TILE_PX).toBeLessThanOrEqual(WIRE_UNDER_DECK + 0.01);
    }
    expect(below.cap).toBeLessThan(1000);
    // no mast of the lower line stands under the deck
    for (const m of plan.masts)
      if (!m.held) expect(Math.hypot(m.foot.x - AT, m.foot.y - ROW)).toBeGreaterThan(0.6);
  });

  it('have no mast that runs up into the deck, wherever along the line the bridge passes', () => {
    for (let from = 5; from < 11; from++) {
      const { plan } = world({ way: 'over' }, from),
        near = plan.masts.filter(
          (m) => !m.held && Math.abs(m.over.x - AT) < 0.1 && Math.abs(m.over.y - ROW) < 4,
        );
      for (const m of near) {
        const before = m.foot.y - ROW;
        expect(before < -0.5 || before > 1.1, `from ${from}: ${before}`).toBe(true);
      }
      // the line is held close enough on either side all the same
      expect(near.some((m) => m.foot.y < ROW)).toBe(true);
      expect(near.some((m) => m.foot.y > ROW)).toBe(true);
    }
  });

  it('hang on open line again under a high one', () => {
    const { plan, rail } = world({ way: 'over', rise: 8 }),
      below = plan.wires.find((w) => w.x === AT && w.y === ROW && !w.level)!,
      p = below.contact[0];
    expect((tileToWorld(p.x, p.y).y + rail(p.x, p.y) - p.sy) / M_PX).toBeCloseTo(WIRE_M, 2);
  });

  it('go down into a tunnel with no mast in it, and none is drawn below', () => {
    const { plan, bore } = world({ way: 'under' }),
      ramp = bore.ramp!,
      inside = bore.path.slice(ramp, -ramp).map((p) => p[0]);
    expect(plan.wires.some((w) => (w.level ?? 0) < 0)).toBe(false);
    // (the line over it has its own)
    for (const m of plan.masts)
      if (Math.abs(m.over.y - ROW) < 0.1 && Math.abs(m.over.x - AT) > 0.1)
        expect(m.over.x < inside[0] - 1 || m.over.x > inside.at(-1)! + 1).toBe(true);
  });
});
