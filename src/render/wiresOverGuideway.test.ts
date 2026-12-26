// What the build rule lets hang over a raised guideway is drawn clear of a maglev's roof, on any
// ground (`wireClearance` in src/world/clearance.ts).
import { Container, Texture } from 'pixi.js';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import type { Rng } from '../engine/rng';
import { tileToWorld } from '../engine/iso';
import { DEFAULT_RULES, rules } from '../sim/rules';
import { UP_TILE_PX } from '../sim/body';
import type { PowerGrid, PowerNode } from '../sim/power';
import { forAll } from '../testing/property';
import { simWorld, type SimWorld } from '../testing/simWorld';
import { LEVEL_TILES, PYLON_STRETCH, UPPER, WIRE_ROOM } from '../world/clearance';
import { levelAt, NO_LEVEL } from '../world/elevation';
import type { Overpasses } from '../world/overpass';
import type { TrackGraph } from '../world/track';
import { railLevel, railProfile } from '../world/railProfile';
import { PowerLines, wireAt } from './powerLines';
import { RaisedBeams } from './raisedBeam';

vi.mock('../engine/audio', () => ({ sfx: vi.fn() }));

beforeEach(() => Object.assign(rules, DEFAULT_RULES));
beforeAll(() => {
  const context = new Proxy({}, { get: () => () => undefined, set: () => true });
  vi.stubGlobal('document', {
    createElement: () => ({ width: 0, height: 0, getContext: () => context }),
  });
  vi.spyOn(Texture, 'from').mockReturnValue(Texture.EMPTY);
});
afterAll(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const SIZE = 40,
  AT = 20;

/** A guideway over a railway on ground that climbs and falls by chance, and spans across it. */
interface Case {
  /** the ground's level along x and along y; a tile has the higher */
  ground: [number[], number[]];
  alongX: boolean;
  pylon: boolean;
  /** each span's two posts: along the guideway from the crossing, and across it */
  spans: [number, number, number, number][];
}
const generate =
  (pylon: boolean) =>
  (rng: Rng): Case => {
    const walk = () => {
        let level = rng.int(0, 4);
        return Array.from({ length: SIZE }, () => {
          if (rng.chance(0.6)) level = Math.max(0, Math.min(6, level + rng.int(-1, 1)));
          return level;
        });
      },
      reach = pylon ? 5 : 2;
    return {
      ground: [walk(), walk()],
      alongX: rng.chance(0.5),
      pylon,
      spans: Array.from({ length: 12 }, () => {
        const u = rng.int(-7, 7);
        return [u, -rng.int(1, reach), u + rng.int(-reach, reach), rng.int(1, reach)];
      }),
    };
  };

/** What the drawn wires of a case's allowed spans have over a passing maglev's roof, tiles. */
function rooms({ ground: [px, py], alongX, pylon, spans }: Case) {
  const w = simWorld({ terrain: 'grass', size: SIZE }),
    levels = (w.map.groundLevel = new Uint8Array(SIZE * SIZE).fill(NO_LEVEL)),
    turned = (u: number, v: number) => (alongX ? { x: u, y: v } : { x: v, y: u }),
    level = LEVEL_TILES * UP_TILE_PX;
  for (let y = 1; y < SIZE - 1; y++)
    for (let x = 1; x < SIZE - 1; x++) levels[y * SIZE + x] = Math.max(px[x], py[y]);
  for (let t = 6; t < 34; t++) {
    if (t === AT) continue;
    const a = turned(t, AT),
      b = turned(AT, t);
    w.track.place(a.x, a.y, 'straight', alongX ? 1 : 0, 'maglev');
    w.track.place(b.x, b.y, 'straight', alongX ? 0 : 1, 'main');
  }
  w.track.place(AT, AT, 'crossing', alongX ? 1 : 0, 'maglev', 'main');
  const plan = w.builder.overpasses(),
    beds = railProfile(w.map, w.track, undefined, undefined, undefined, plan),
    layer = new Container(),
    beams = new RaisedBeams(layer);
  expect(plan.raised.size).toBeGreaterThan(0);
  for (const k of plan.raised) {
    const x = k % SIZE,
      y = Math.floor(k / SIZE),
      bed = beds.get(k)!;
    beams.set(x, y, tileToWorld(x, y), {
      dir: alongX ? 1 : 0,
      heights: Array.from(
        { length: 9 },
        (_, i) => railLevel(bed, (alongX ? x : y) + i / 8 - 0.5) * level,
      ),
      ground: levelAt(w.map, x, y) * level,
      over: !!bed.cross,
    });
  }
  const out: { room: number; stretch: number; sag?: number; span: string }[] = [];
  for (const [u, v, u2, v2] of spans) {
    const a: PowerNode = { ...turned(AT + u, AT + v), plant: false, pylon },
      b: PowerNode = { ...turned(AT + u2, AT + v2), plant: false, pylon };
    // the posts stand clear of the railway, and the rule lets the wires hang there
    if (w.track.get(a.x, a.y) || w.track.get(b.x, b.y)) continue;
    if (refusal(w, plan, a, b)) continue;
    const lines = new PowerLines(layer, (n) => {
      const p = tileToWorld(n.x, n.y);
      return { x: p.x, y: p.y - levelAt(w.map, n.x, n.y) * level };
    });
    lines.onTrack = (x, y) => !!w.track.get(x, y);
    lines.rebuild({ edges: () => [{ a, b, hv: pylon, live: true }] } as unknown as PowerGrid);
    let least = { room: Infinity, sag: undefined as number | undefined };
    for (const wire of lines.strung)
      for (let i = 0; i <= 64; i++) {
        const t = i / 64,
          x = wire.at[0].x + (wire.at[1].x - wire.at[0].x) * t,
          y = wire.at[0].y + (wire.at[1].y - wire.at[0].y) * t,
          k = Math.round(y) * SIZE + Math.round(x);
        if (!plan.raised.has(k)) continue;
        const up = (tileToWorld(x, y).y - wireAt(wire, t).y) / UP_TILE_PX,
          roof = railLevel(beds.get(k)!, alongX ? x : y) * LEVEL_TILES + UPPER.maglev.top;
        if (up - roof < least.room) least = { room: up - roof, sag: wire.sag };
      }
    const span = `${a.x},${a.y} to ${b.x},${b.y}`;
    out.push({ ...least, stretch: lines.stretch(a.x, a.y), span });
  }
  return out;
}
/** The build rule itself, as the builder asks it of a new span. */
function refusal(w: SimWorld, plan: Overpasses, a: PowerNode, b: PowerNode): string | null {
  const rule = w.builder as unknown as {
    wiresRefusal(track: TrackGraph, plan: Overpasses, links: [PowerNode, PowerNode][]): string;
  };
  return rule.wiresRefusal(w.track, plan, [[a, b]]);
}

it('between wooden poles on any ground, a wire the rule allows clears the roof', () => {
  let seen = 0;
  forAll(generate(false), (c) => {
    for (const { room, span } of rooms(c)) {
      seen++;
      expect(room, span).toBeGreaterThanOrEqual(WIRE_ROOM);
    }
  });
  expect(seen).toBeGreaterThan(300);
});

it('between pylons on any ground too, or they are as tall and the wires as taut as they get', () => {
  let seen = 0,
    short = 0;
  forAll(generate(true), (c) => {
    for (const { room, stretch, sag, span } of rooms(c)) {
      seen++;
      if (room >= WIRE_ROOM) continue;
      // the rule reads the bed in whole tiles: where it climbs there may be this much less
      short++;
      expect(stretch, span).toBeCloseTo(PYLON_STRETCH, 6);
      expect(sag, span).toBe(0);
      expect(room, span).toBeGreaterThan(WIRE_ROOM - 0.12);
    }
  });
  expect(seen).toBeGreaterThan(300);
  expect(short / seen).toBeLessThan(0.03);
});
