import { describe, it, expect, beforeEach, vi } from 'vitest';
import { emptyMap } from '../world/mapgen';
import { Terrain } from '../world/tiles';
import { RegionState } from '../world/regions';
import { CLASS_N, TrackGraph, footprintOf, pieceCost, type TrackClass } from '../world/track';
import { Dir, DIRS, DIR_DX, DIR_DY, opposite } from '../engine/iso';
import { rules, DEFAULT_RULES } from './rules';
import { Builder } from './build';
import { Economy } from './economy';
import { snapSwitch, switchPorts } from './switchSnap';
import { storeWith } from '../testing/storeFixtures';

vi.mock('../engine/audio', () => ({ sfx: vi.fn() }));
beforeEach(() => Object.assign(rules, DEFAULT_RULES));

/** every class with wide switches on the standard network */
const CLASSES: TrackClass[] = ['branch', 'main', 'trunk'];
type Vec = { x: number; y: number };
const vec = (d: Dir): Vec => ({ x: DIR_DX[d], y: DIR_DY[d] });
const dot = (a: Vec, b: Vec) => a.x * b.x + a.y * b.y;

function world(stock: Record<string, number> = {}) {
  const map = emptyMap(4242, 80, 80, Terrain.Grass);
  const track = new TrackGraph(80, 80);
  const { stores, depot } = storeWith(stock, { x: 40, y: 40 });
  const builder = new Builder(map, new RegionState(map), track, new Economy(), stores);
  builder.free = true;
  return { builder, track, depot };
}

/** The switch turn whose straight road runs `u` from the toe and whose turn leaves towards `v`. */
function rotFor(n: number, u: Dir, v: Dir): number {
  for (let rot = 0; rot < 8; rot++) {
    const p = switchPorts('switch', n, rot);
    if (p.through[1].out === u && p.legs[0].out === v) return rot;
  }
  throw new Error('no rot');
}

/**
 * A switch on a line running `u`, turning towards `v`, and a second bare line `d` tiles over on
 * that side, broken where the second switch goes: what the owner's picture shows.
 */
function twoLines(cls: TrackClass, u: Dir, v: Dir, d: number, secondU = opposite(u)) {
  const n = CLASS_N[cls];
  const w = world();
  const upper = { x: 40, y: 40, rot: rotFor(n, u, v) };
  expect(w.builder.placeTrack(40, 40, { kind: 'switch', cls }, upper.rot)).toBe(true);
  const held = { rot: rotFor(n, secondU, opposite(v)) };
  const ports = switchPorts('switch', n, held.rot);
  const up = switchPorts('switch', n, upper.rot);
  const toe = { x: 40 + up.through[0].x, y: 40 + up.through[0].y };
  const leg = { x: 40 + up.legs[0].x, y: 40 + up.legs[0].y };
  const k = d - (2 * n - 1);
  // where the second switch belongs: its leg against the first leg, k tiles between
  const at = {
    x: leg.x + (Math.max(k, 0) + 1) * DIR_DX[v] - ports.legs[0].x,
    y: leg.y + (Math.max(k, 0) + 1) * DIR_DY[v] - ports.legs[0].y,
  };
  const block = new Set(
    footprintOf(at.x, at.y, 'switch', held.rot, cls).map((t) => `${t.x},${t.y}`),
  );
  // both lines, carried on past the switches
  const uv = vec(u),
    vv = vec(v);
  const rot = uv.x ? 1 : 0;
  for (const off of [0, d])
    for (let s = -10; s <= 10; s++) {
      const p = { x: toe.x + uv.x * s + vv.x * off, y: toe.y + uv.y * s + vv.y * off };
      if (off && block.has(`${p.x},${p.y}`)) continue;
      w.builder.placeTrack(p.x, p.y, { kind: 'straight', cls }, rot);
    }
  return { ...w, n, k, upper, held, ports, toe, leg, at, block, u, v };
}

/** Can a train that sets off from `from` heading `head` come to `to`? No reversing. */
function route(track: TrackGraph, from: Vec, head: Dir, to: Vec): boolean {
  const seen = new Set<string>();
  const stack = [{ x: from.x, y: from.y, entry: opposite(head) }];
  while (stack.length) {
    const s = stack.pop()!;
    if (s.x === to.x && s.y === to.y) return true;
    const key = `${s.x},${s.y},${s.entry}`;
    if (seen.has(key)) continue;
    seen.add(key);
    for (const out of track.exits(s.x, s.y, s.entry))
      if (track.connected(s.x, s.y, out))
        stack.push({ x: s.x + DIR_DX[out], y: s.y + DIR_DY[out], entry: opposite(out) });
  }
  return false;
}

const along = (p: Vec, u: Dir, s: number) => ({ x: p.x + DIR_DX[u] * s, y: p.y + DIR_DY[u] * s });

/** Every run of the four directions and both hands. */
const WAYS = DIRS.flatMap((u) => [((u + 1) % 4) as Dir, ((u + 3) % 4) as Dir].map((v) => [u, v]));

describe('where the legs of a wide switch end', () => {
  it('reaches n − 0.5 across its line and along it, at right angles to it', () => {
    for (const cls of CLASSES) {
      const n = CLASS_N[cls];
      for (const [u, v] of WAYS) {
        const p = switchPorts('switch', n, rotFor(n, u, v));
        const [toe] = p.through,
          [leg] = p.legs;
        expect(leg.out).toBe(v);
        const step = { x: leg.x - toe.x, y: leg.y - toe.y };
        expect(dot(step, vec(u))).toBe(n - 1);
        expect(dot(step, vec(v))).toBe(n - 1);
      }
    }
  });
});

describe('a second switch snaps its leg onto the first', () => {
  it('meets at 2n − 1 tiles between the lines, or with straights beyond that, every way round', () => {
    for (const cls of CLASSES) {
      const n = CLASS_N[cls];
      for (let d = 2 * n - 1; d <= 2 * n; d++)
        for (const [u, v] of WAYS)
          for (const secondU of [opposite(u), u]) {
            const s = twoLines(cls, u, v, d, secondU);
            const where = `${cls} d=${d} u=${u} v=${v} second=${secondU}`;
            // held a tile off along the line, and on the place itself
            for (const off of [-1, 0, 1]) {
              const p = along(s.at, u, off);
              const snap = snapSwitch(s.builder, p.x, p.y, { kind: 'switch', cls }, s.held.rot);
              expect(snap && [snap.x, snap.y, snap.pieces.length], `${where} off ${off}`).toEqual([
                s.at.x,
                s.at.y,
                d - (2 * n - 1) + 1,
              ]);
              expect(snap!.check.ok, where).toBe(true);
            }
            const snap = snapSwitch(
              s.builder,
              s.at.x,
              s.at.y,
              { kind: 'switch', cls },
              s.held.rot,
            )!;
            expect(s.builder.placeLine(snap.pieces), where).toBe(true);
            expect(s.track.get(40, 40)!.form ?? 'turn').toBe('turn');
            expect(s.track.get(s.at.x, s.at.y)!.form ?? 'turn').toBe('turn');
            // the far ends of both lines, and a train from one to the other and back
            const lower = along(
              { x: s.toe.x + DIR_DX[v] * d, y: s.toe.y + DIR_DY[v] * d },
              u,
              secondU === u ? -9 : 9,
            );
            const start = along(s.toe, u, -9);
            expect(route(s.track, start, u, lower), `${where} there`).toBe(true);
            // back: it leaves the second line towards the second switch's toe end
            const back = secondU === u ? u : opposite(u);
            expect(route(s.track, lower, back, start), `${where} back`).toBe(true);
          }
    }
  });

  it('leaves lines closer than 2n − 1 apart unjoined', () => {
    for (const cls of CLASSES) {
      const n = CLASS_N[cls];
      for (let d = 2; d <= 2 * n - 2; d++)
        for (const [u, v] of WAYS) {
          const s = twoLines(cls, u, v, d);
          const start = along(s.toe, u, -9);
          const second = { x: s.toe.x + DIR_DX[v] * d, y: s.toe.y + DIR_DY[v] * d };
          const tried = new Set<string>();
          for (let dy = -n; dy <= n; dy++)
            for (let dx = -n; dx <= n; dx++) {
              const snap = snapSwitch(
                s.builder,
                s.at.x + dx,
                s.at.y + dy,
                { kind: 'switch', cls },
                s.held.rot,
              );
              if (!snap || tried.has(`${snap.x},${snap.y}`)) continue;
              tried.add(`${snap.x},${snap.y}`);
              const w = world();
              for (const [k, p] of s.track.pieces) w.track.pieces.set(k, p);
              expect(w.builder.placeLine(snap.pieces)).toBe(true);
              for (const end of [along(second, u, -9), along(second, u, 9)])
                expect(route(w.track, start, u, end), `${cls} d=${d} u=${u} v=${v}`).toBe(false);
            }
        }
    }
  });

  it('with the lines one tile apart needs no second switch: the first bends into an S', () => {
    for (const cls of CLASSES) {
      const w = world();
      const n = CLASS_N[cls];
      const rot = rotFor(n, Dir.E, Dir.S);
      expect(w.builder.placeTrack(40, 40, { kind: 'switch', cls }, rot)).toBe(true);
      const e = w.track.switchExit(40, 40, rot, cls, 'parallel');
      for (let i = 0; i < 6; i++) w.builder.placeTrack(e.x + i, e.y, { kind: 'straight', cls }, 1);
      const toe = { x: 40 + switchPorts('switch', n, rot).through[0].x, y: e.y - 1 };
      expect(route(w.track, toe, Dir.E, { x: e.x + 5, y: e.y }), cls).toBe(true);
    }
  });

  it('charges what the ghost said, and demolishing gives the ground back', () => {
    for (const cls of CLASSES) {
      const n = CLASS_N[cls];
      const s = twoLines(cls, Dir.E, Dir.S, 2 * n);
      const stock = world({ wood: 10000, stone: 10000, iron: 10000, steel: 10000, planks: 10000 });
      for (const t of s.track.anchors())
        stock.track.place(t.x, t.y, t.piece.kind, t.piece.rot, t.piece.cls);
      stock.builder.free = false;
      stock.builder.regions.unlocked.fill(true);
      rules.lineAgeLocks = 0;
      const before = new Map(stock.depot.amounts);
      const tiles = stock.track.pieces.size;
      const snap = snapSwitch(stock.builder, s.at.x, s.at.y, { kind: 'switch', cls }, s.held.rot)!;
      expect(snap.check.ok, `${cls} ${snap.check.reason}`).toBe(true);
      const price: Record<string, number> = {};
      for (const c of [pieceCost('switch', cls), pieceCost('straight', cls)])
        for (const [k, v] of Object.entries(c)) price[k] = (price[k] ?? 0) + v;
      expect(Object.keys(snap.check.cost).sort()).toEqual(Object.keys(price).sort());
      expect(stock.builder.placeLine(snap.pieces)).toBe(true);
      const spent: Record<string, number> = {};
      for (const [k, v] of before) {
        const d = v - stock.depot.get(k);
        if (d) spent[k] = d;
      }
      expect(spent, cls).toEqual(snap.check.cost);
      for (const p of snap.pieces) expect(stock.builder.removeTrack(p.x, p.y)).toBe(true);
      expect(stock.track.pieces.size).toBe(tiles);
    }
  });

  it('keeps the pointer where it holds the switch away from any end', () => {
    for (const cls of CLASSES) {
      const n = CLASS_N[cls];
      const s = twoLines(cls, Dir.E, Dir.S, 2 * n - 1);
      for (const off of [2 * n + 3, -(2 * n + 3)])
        expect(
          snapSwitch(s.builder, s.at.x + off, s.at.y + 2 * n, { kind: 'switch', cls }, s.held.rot),
        ).toBeNull();
      // a turn that cannot meet the leg head on is not turned for the player
      const same = rotFor(n, Dir.W, Dir.S);
      const snap = snapSwitch(s.builder, s.at.x, s.at.y, { kind: 'switch', cls }, same);
      expect(snap?.pieces.at(-1)?.rot ?? same).toBe(same);
    }
  });

  it('joins Main Lines 3 tiles apart with Branch switches, which reach far enough', () => {
    const w = world();
    const lay = (x: number, y: number) =>
      w.builder.placeTrack(x, y, { kind: 'straight', cls: 'main' }, 1);
    const up = rotFor(2, Dir.E, Dir.S),
      low = rotFor(2, Dir.W, Dir.N);
    expect(w.builder.placeTrack(40, 40, { kind: 'switch', cls: 'branch' }, up)).toBe(true);
    for (let x = 30; x < 40; x++) lay(x, 40);
    for (let x = 30; x < 41; x++) lay(x, 43);
    for (let x = 43; x < 50; x++) lay(x, 43);
    const snap = snapSwitch(w.builder, 41, 42, { kind: 'switch', cls: 'branch' }, low)!;
    expect([snap.x, snap.y, snap.pieces.length]).toEqual([41, 42, 1]);
    expect(w.builder.placeLine(snap.pieces)).toBe(true);
    expect(route(w.track, { x: 30, y: 40 }, Dir.E, { x: 49, y: 43 })).toBe(true);
    expect(route(w.track, { x: 49, y: 43 }, Dir.W, { x: 30, y: 40 })).toBe(true);
  });

  it('snaps onto an open end of plain track too', () => {
    for (const cls of CLASSES) {
      const w = world();
      for (let x = 30; x <= 39; x++) w.builder.placeTrack(x, 40, { kind: 'straight', cls }, 1);
      const rot = rotFor(CLASS_N[cls], Dir.E, Dir.S);
      const snap = snapSwitch(w.builder, 41, 41, { kind: 'switch', cls }, rot);
      expect(snap && [snap.x, snap.y], cls).toEqual([40, 40]);
      // already joined where it is held: left alone
      expect(snapSwitch(w.builder, 40, 40, { kind: 'switch', cls }, rot)).toBeNull();
    }
  });
});
