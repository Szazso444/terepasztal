import { Container, Texture } from 'pixi.js';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { underBeam } from '../art/tubeArt';
import { depthKey, tileToWorld } from '../engine/iso';
import { UP_TILE_PX } from '../sim/body';
import type { PowerGrid, PowerNode } from '../sim/power';
import {
  LEVEL_TILES,
  OVERPASS_LEVELS,
  PYLON_STRETCH,
  RAMP_REACH,
  rampShare,
  UPPER,
  WIRE_ROOM,
} from '../world/clearance';
import { emptyMap } from '../world/mapgen';
import { railProfile } from '../world/railProfile';
import { Terrain } from '../world/tiles';
import { TrackGraph, type TrackClass } from '../world/track';
import { broughtDown, CARRIER_LOW_M, M_PX, planOverhead, TILE_M, WIRE_M } from './overheadPlan';
import { PowerLines, wireAt } from './powerLines';
import { bedBelow } from './raisedRail';
import { RaisedBeams, type BeamSite } from './raisedBeam';
import { seatRigid } from './rigidSeat';

vi.mock('../engine/audio', () => ({ sfx: vi.fn() }));

const SIZE = 40,
  ROW = 20,
  AT = 20;
/** A guideway along ROW over a railway along y at AT. */
function crossing(upper: TrackClass = 'maglev', lower: TrackClass = 'main') {
  const map = emptyMap(1, SIZE, SIZE, Terrain.Grass),
    track = new TrackGraph(SIZE, SIZE);
  for (let x = 4; x < 37; x++) if (x !== AT) track.place(x, ROW, 'straight', 1, upper);
  for (let y = 6; y < 35; y++) if (y !== ROW) track.place(AT, y, 'straight', 0, lower);
  track.place(AT, ROW, 'crossing', 1, upper, lower);
  track.lifts = () => true;
  return { map, track };
}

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

describe('a maglev car on the ramps', () => {
  /** The largest gap or sink of a car `length` tiles long anywhere on the way over, tiles. */
  const worst = (length: number) => {
    const rise = (x: number) => OVERPASS_LEVELS * LEVEL_TILES * rampShare(x),
      ground = (x: number) => ({
        dz: -rise(x),
        sgx: -(rise(x + 0.01) - rise(x - 0.01)) / 0.02,
        sgy: 0,
      });
    let most = 0;
    for (let x = -RAMP_REACH - length; x <= RAMP_REACH + length; x += 0.05) {
      const seat = seatRigid(ground, x, 0, 0, length / 2);
      for (let d = -length / 2; d <= length / 2; d += 0.05)
        most = Math.max(most, Math.abs(seat.dz + seat.sgx * d - ground(x + d).dz));
    }
    return most;
  };
  it('never sinks into the beam or floats over it by more than 0.07 tile', () => {
    // the L0's head, the Transrapid's, and every middle car
    for (const length of [3.3681, 3.0908, 2.4058]) expect(worst(length)).toBeLessThanOrEqual(0.07);
  });
  it('lies straight on where it reaches past the end of a rail that stops high', () => {
    // the rail climbs to x = 5 and stops: past it there is the ground, far below
    const seat = seatRigid(
      (x) => (x <= 5 ? { dz: -x * 6, sgx: -6, sgy: 0 } : { dz: 0, sgx: 0, sgy: 0 }),
      4.2,
      0,
      0,
      1.5,
      (x) => x <= 5,
    );
    expect(seat.dz).toBeCloseTo(-4.2 * 6);
    expect(seat.sgx).toBeCloseTo(-6);
  });
  it('lies on a level or straight rail as it is', () => {
    const level = { dz: -4, sgx: 0, sgy: 0 };
    expect(seatRigid(() => level, 3, 4, 0.7, 1.5)).toEqual(level);
    const slope = seatRigid((x) => ({ dz: x * 3, sgx: 3, sgy: 0 }), 2, 0, 0, 1.5);
    expect(slope.dz).toBeCloseTo(6);
    expect(slope.sgx).toBeCloseTo(3);
  });
});

describe('what lies under a raised guideway', () => {
  const { map, track } = crossing(),
    beds = railProfile(map, track);
  it('is the railway at the crossing and level ground on the ramps', () => {
    const at = (x: number) => beds.get(ROW * SIZE + x)!;
    expect(at(AT).raised).toBe('maglev');
    expect(bedBelow(at(AT)).axis).toBe('y');
    for (const x of [AT - 3, AT + 5]) {
      expect(at(x).raised).toBe('maglev');
      expect(bedBelow(at(x))).toMatchObject({ axis: 'x', flat: true });
      expect(bedBelow(at(x)).hump).toBeUndefined();
    }
    expect(bedBelow(at(5))).toBe(at(5));
  });
  it('is drawn whole: the crossing shows the lower line without a gap', () => {
    expect(underBeam('track/crossing_maglev_main_1')).toBe('track/under_crossing_hyperloop_main_1');
    expect(underBeam('track/straight_maglev_0')).toBe('track/under_straight_hyperloop_0');
    expect(underBeam('track/straight_main_0')).toBe('track/straight_main_0');
  });
});

describe('the raised beam in depth', () => {
  const site = (over: boolean, dir: 0 | 1): BeamSite => ({
    dir,
    heights: [30, 30, 30],
    ground: 0,
    foot: over ? undefined : 0,
    over,
  });
  it('lies over every train below, under every maglev on it, and each tile over the one before', () => {
    for (const dir of [0, 1] as const) {
      const layer = new Container(),
        beams = new RaisedBeams(layer),
        at = (k: number): [number, number] => (dir ? [k, ROW] : [ROW, k]);
      // laid from both ends, as a line may be
      for (const k of [14, 15, 16, 26, 25, 24, 23, 22, 21, 17, 18, 19, 20])
        beams.set(...at(k), { x: 0, y: 0 }, site(k === AT, dir));
      const z = [...layer.children].map((c) => c.zIndex).sort((a, b) => a - b),
        over = z[AT - 14];
      expect(new Set(z).size).toBe(13);
      for (let d = -1.7; d <= 1.7; d += 0.1) {
        const [x, y] = dir ? [AT, ROW + d] : [ROW + d, AT];
        expect(over).toBeGreaterThan(depthKey(x, y, 17));
      }
      expect(over).toBeLessThan(depthKey(AT + 1, ROW + 1, 20));
      for (let k = 15; k <= 25; k += 0.25) {
        const [x, y] = at(k),
          car = beams.ride(x, y, dir ? 0 : Math.PI / 2, 1.68, depthKey(x, y, 15));
        for (let t = Math.ceil(k - 2); t <= k + 2; t++)
          if (z[t - 14] !== undefined)
            expect(car, `tile ${t}, car ${k}`).toBeGreaterThan(z[t - 14]);
      }
    }
  });
});

describe('the wires of a railway under something', () => {
  for (const upper of ['maglev', 'hyperloop'] as const)
    it(`come down under a ${upper} and have no mast there`, () => {
      const { track } = crossing(upper),
        wired = Array.from({ length: 29 }, (_, i) => ({
          x: AT,
          y: 6 + i,
          kind: 'hv_catenary' as const,
        }));
      const plan = planOverhead({
        track,
        wired,
        live: () => true,
        rail: () => 0,
        tunnel: () => false,
        ground: () => null,
      });
      const rise = upper === 'maglev' ? OVERPASS_LEVELS * LEVEL_TILES : 0,
        under = (UPPER[upper].under + rise) * UP_TILE_PX;
      let seen = 0;
      for (const w of plan.wires)
        w.contact.forEach((c, i) => {
          if (Math.abs(c.y - ROW) > 0.3) return;
          seen++;
          const up = tileToWorld(c.x, c.y).y - w.carrier[i].y;
          expect(up).toBeLessThan(under - 1);
          expect(up).toBeLessThanOrEqual((WIRE_M + CARRIER_LOW_M) * M_PX + 1e-6);
          expect(up).toBeGreaterThan(WIRE_M * M_PX);
        });
      expect(seen).toBeGreaterThan(2);
      // no mast in the crossing's tile or the ones beside it, and the feeder does not pass through
      for (const m of plan.masts) expect(Math.round(m.foot.y) === ROW, m.key).toBe(false);
      for (const f of plan.feeders)
        expect(
          Math.min(f.feet[0].y, f.feet[1].y) < ROW && Math.max(f.feet[0].y, f.feet[1].y) > ROW,
        ).toBe(false);
      expect(broughtDown(track, { x: AT, y: ROW + 5 })).toBe(0);
    });
});

describe('a power line over a raised guideway', () => {
  const flat = (n: PowerNode) => ({ x: (n.x - n.y) * 32, y: (n.x + n.y) * 16 }),
    grid = (a: PowerNode, b: PowerNode) =>
      ({
        edges: () => [{ a, b, hv: !!a.pylon, live: true }],
      }) as unknown as PowerGrid,
    roof = OVERPASS_LEVELS * LEVEL_TILES + UPPER.maglev.top;
  const lines = () => {
    const layer = new Container(),
      beams = new RaisedBeams(layer),
      out = new PowerLines(layer, flat);
    beams.set(
      AT,
      ROW,
      { x: 0, y: 0 },
      {
        dir: 1,
        heights: [1, 1, 1].map((h) => h * OVERPASS_LEVELS * LEVEL_TILES * UP_TILE_PX),
        ground: 0,
        over: true,
      },
    );
    out.onTrack = (_, y) => y === ROW;
    return out;
  };
  it('hangs its lowest wire clear of a maglev’s roof, on pylons at most the table’s stretch', () => {
    for (const [dx, dy] of [
      [0, 1],
      [0, 3],
      [0, 4],
      [2, 2],
      [4, 4],
      [-4, 4],
    ]) {
      const a = { x: AT - dx, y: ROW - dy, plant: false, pylon: true } as PowerNode,
        b = { x: AT + dx, y: ROW + dy, plant: false, pylon: true } as PowerNode,
        l = lines();
      l.rebuild(grid(a, b));
      const k = l.stretch(a.x, a.y);
      expect(k).toBeGreaterThan(1);
      expect(k).toBeLessThanOrEqual(PYLON_STRETCH);
      for (const w of l.strung)
        for (let i = 0; i <= 32; i++) {
          const t = i / 32,
            [x, y] = [0, 1].map((c) => {
              const [p, q] = w.at.map((at) => (c ? at.y : at.x));
              return p + (q - p) * t;
            });
          if (Math.round(x) !== AT || Math.round(y) !== ROW) continue;
          const up = (tileToWorld(x, y).y - wireAt(w, t).y) / UP_TILE_PX;
          expect(up - roof, `${dx},${dy}`).toBeGreaterThanOrEqual(WIRE_ROOM - 1e-3);
        }
    }
  });
  it('stands on wooden poles as much taller as it takes', () => {
    const a = { x: AT, y: ROW - 1, plant: false } as PowerNode,
      b = { x: AT, y: ROW + 1, plant: false } as PowerNode,
      l = lines();
    l.rebuild(grid(a, b));
    for (const n of [a, b])
      expect((l.stretch(n.x, n.y) * 10.6) / TILE_M - roof).toBeGreaterThan(WIRE_ROOM);
  });
});
