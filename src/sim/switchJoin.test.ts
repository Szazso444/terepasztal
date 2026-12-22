/**
 * Two switches of one line that face each other on lines closer than 2n − 1 tiles run into each
 * other through their middle legs (the `join` forms): the lanes meet smoothly, trains cross both
 * ways, the ghost finds the place, and other track at an exit parts them again.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { emptyMap } from '../world/mapgen';
import { Terrain } from '../world/tiles';
import { RegionState } from '../world/regions';
import {
  CLASS_N,
  TrackGraph,
  footprintOf,
  memberClear,
  pieceFrame,
  switchForms,
  joinedFrame,
  type TrackClass,
} from '../world/track';
import {
  facingSwitch,
  joinSpans,
  unitDef,
  unitRailPaths,
  type SwitchForm,
} from '../world/trackGeom';
import { NO_LEVEL } from '../world/elevation';
import { DIR_DX, DIR_DY, opposite, type Dir } from '../engine/iso';
import { DEFAULT_RULES, rules } from './rules';
import { Builder } from './build';
import { Economy } from './economy';
import { snapSwitch, switchPorts } from './switchSnap';
import { storeWith } from '../testing/storeFixtures';

vi.mock('../engine/audio', () => ({ sfx: vi.fn() }));
beforeEach(() => Object.assign(rules, DEFAULT_RULES));

const CLASSES: TrackClass[] = ['branch', 'main', 'trunk', 'maglev'];
const ROTS = [0, 1, 2, 3, 4, 5, 6, 7];
/** Every line, distance and turn two switches can join at. */
const PAIRS = CLASSES.flatMap((cls) =>
  joinSpans(CLASS_N[cls]).flatMap((d) => ROTS.map((rot) => ({ cls, d, rot }))),
);
const AT = { x: 30, y: 30 };

function world() {
  const map = emptyMap(4242, 60, 60, Terrain.Grass);
  const track = new TrackGraph(60, 60);
  const { stores } = storeWith({}, { x: 5, y: 5 });
  const builder = new Builder(map, new RegionState(map), track, new Economy(), stores);
  builder.free = true;
  return { map, builder, track };
}
/** A switch at `AT` and the one that faces it `d` tiles over, both laid. */
function pair(cls: TrackClass, d: number, rot: number) {
  const w = world(),
    f = facingSwitch(CLASS_N[cls], rot, d),
    other = { x: AT.x + f.dx, y: AT.y + f.dy, rot: f.rot };
  for (const s of [{ ...AT, rot }, other]) w.track.place(s.x, s.y, 'switch', s.rot, cls, undefined);
  w.track.refreshSwitchForms();
  return { ...w, other };
}
const form = (track: TrackGraph, p: { x: number; y: number }) => track.get(p.x, p.y)?.form;

/** Can a train that enters tile `from` by edge `entry` come to `to`? No reversing. */
function route(track: TrackGraph, from: { x: number; y: number }, entry: Dir, to: typeof from) {
  const seen = new Set<string>(),
    stack = [{ ...from, entry }];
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

describe('the lane between two facing switches', () => {
  it.each(CLASSES)('%s: the halves meet at one point, in one direction, with no kink', (cls) => {
    const n = CLASS_N[cls];
    for (const d of joinSpans(n))
      for (const rot of ROTS) {
        const f = facingSwitch(n, rot, d),
          a = unitDef('switch', n, rot, `join${d}`).routes[1].pts,
          b = unitDef('switch', n, f.rot, `join${d}`).routes[1].pts.map((p) => ({
            x: p.x + f.dx,
            y: p.y + f.dy,
          }));
        const where = `d=${d} rot=${rot}`,
          [a0, a1] = a.slice(-2),
          [b0, b1] = b.slice(-2);
        expect(Math.hypot(a1.x - b1.x, a1.y - b1.y), where).toBeLessThan(1e-6);
        // the two run against each other: a's way on is b's way back
        const turn = Math.atan2(a1.y - a0.y, a1.x - a0.x) - Math.atan2(b0.y - b1.y, b0.x - b1.x);
        expect(Math.abs(Math.sin(turn)), where).toBeLessThan(0.03);
        // and the lines they leave are d apart
        const across = f.dx * (rot % 2 ? 0 : 1) + f.dy * (rot % 2 ? 1 : 0);
        const toe = (r: number) => switchPorts('switch', n, r).through[0];
        const [p, q] = [toe(rot), toe(f.rot)];
        const gap = rot % 2 ? q.y - p.y : q.x - p.x;
        expect(Math.abs(across + gap), where).toBe(d);
      }
  });

  it('is drawn whole from either switch, the same line both ways', () => {
    for (const { cls, d, rot } of PAIRS) {
      const n = CLASS_N[cls],
        f = facingSwitch(n, rot, d),
        a = unitRailPaths('switch', n, rot, `join${d}`)[1],
        b = unitRailPaths('switch', n, f.rot, `join${d}`)[1].reverse();
      expect(a).toHaveLength(b.length);
      a.forEach((p, i) =>
        expect(Math.hypot(p.x - b[i].x - f.dx, p.y - b[i].y - f.dy)).toBeLessThan(1e-6),
      );
    }
  });

  it('bends no tighter than the turn it replaces', () => {
    for (const { cls, d, rot } of PAIRS) {
      const tightest = (form: SwitchForm) =>
        Math.min(
          ...unitDef('switch', CLASS_N[cls], rot, form).members.flatMap((m) =>
            m.links.map((l) => l.radius ?? Infinity),
          ),
        );
      expect(tightest(`join${d}`), `${cls} d=${d}`).toBeGreaterThan(tightest('turn'));
    }
  });

  it('lays no rail on a tile where a building may stand under the other forms', () => {
    for (const { cls, d, rot } of PAIRS) {
      const def = unitDef('switch', CLASS_N[cls], rot, `join${d}`);
      def.members.forEach((m, i) => {
        if (memberClear('switch', cls, rot, i)) expect(m.links, `${cls} d=${d}`).toHaveLength(0);
      });
    }
  });
});

describe('two facing switches on the map', () => {
  it('take the join form at every distance, turn and line, and a train crosses both ways', () => {
    for (const { cls, d, rot } of PAIRS) {
      const { track, other } = pair(cls, d, rot),
        where = `${cls} d=${d} rot=${rot}`;
      expect([form(track, AT), form(track, other)], where).toEqual([`join${d}`, `join${d}`]);
      const toe = (s: typeof other) => {
        const p = switchPorts('switch', CLASS_N[cls], s.rot).through[0];
        return { x: s.x + p.x, y: s.y + p.y, out: p.out };
      };
      const a = toe({ ...AT, rot }),
        b = toe(other);
      expect(route(track, a, a.out, b), where).toBe(true);
      expect(route(track, b, b.out, a), where).toBe(true);
    }
  });

  it('do not join with another line, nor where the partner only runs the same way', () => {
    const { track } = world(),
      f = facingSwitch(2, 0, 2);
    track.place(AT.x, AT.y, 'switch', 0, 'branch');
    for (const rot of ROTS.filter((r) => r !== f.rot)) {
      track.place(AT.x + f.dx, AT.y + f.dy, 'switch', rot, 'branch');
      track.refreshSwitchForms();
      expect(form(track, AT) ?? 'turn', `rot ${rot}`).not.toMatch(/^join/);
      track.remove(AT.x + f.dx, AT.y + f.dy);
    }
  });

  it('part when one is taken away, or track is laid at a side exit, and join again', () => {
    for (const { cls, d, rot } of PAIRS.filter((p) => p.cls === 'main')) {
      const { builder, track, other } = pair(cls, d, rot);
      const e = track.switchExit(AT.x, AT.y, rot, cls, 'turn'),
        where = `d=${d} rot=${rot}`;
      const across = DIR_DX[e.out] ? 1 : 0;
      expect(builder.placeTrack(e.x, e.y, { kind: 'straight', cls }, across), where).toBe(true);
      expect([form(track, AT), form(track, other)], where).toEqual([undefined, undefined]);
      expect(builder.removeTrack(e.x, e.y)).toBe(true);
      expect([form(track, AT), form(track, other)], where).toEqual([`join${d}`, `join${d}`]);
      expect(builder.removeTrack(other.x, other.y)).toBe(true);
      expect(form(track, AT), where).toBeUndefined();
    }
  });

  it('keep apart where the ground holds them at two levels', () => {
    const { builder, track, map } = world(),
      f = facingSwitch(3, 0, 3),
      plane = new Uint8Array(map.w * map.h).fill(NO_LEVEL);
    for (const t of footprintOf(AT.x + f.dx, AT.y + f.dy, 'switch', f.rot, 'main'))
      plane[t.y * map.w + t.x] = 1;
    map.groundLevel = plane;
    builder.placeTrack(AT.x, AT.y, { kind: 'switch', cls: 'main' }, 0);
    builder.placeTrack(AT.x + f.dx, AT.y + f.dy, { kind: 'switch', cls: 'main' }, f.rot);
    expect(track.get(AT.x + f.dx, AT.y + f.dy)?.kind).toBe('switch');
    expect(form(track, AT)).toBeUndefined();
  });

  it('come back joined from a save, which holds no form', () => {
    for (const { cls, d, rot } of PAIRS.filter((p) => p.rot % 3 === 0)) {
      const { track, other } = pair(cls, d, rot);
      const loaded = new TrackGraph(60, 60);
      for (const t of track.tuples()) loaded.placeTuple(t);
      loaded.refreshSwitchForms();
      expect([form(loaded, AT), form(loaded, other)]).toEqual([`join${d}`, `join${d}`]);
    }
  });
});

describe('the ghost of a switch held near one it faces', () => {
  it('goes to the place where they join, from every tile around it', () => {
    for (const { cls, d, rot } of PAIRS) {
      if (cls === 'maglev') continue;
      const { builder, track } = world(),
        f = facingSwitch(CLASS_N[cls], rot, d),
        at = { x: AT.x + f.dx, y: AT.y + f.dy };
      track.place(AT.x, AT.y, 'switch', rot, cls);
      const item = { kind: 'switch', cls } as const,
        where = `${cls} d=${d} rot=${rot}`;
      const snap = snapSwitch(builder, at.x, at.y, item, f.rot);
      expect(snap && [snap.x, snap.y], where).toEqual([at.x, at.y]);
      // a tile off along the line comes back onto it
      const u = rot % 2 ? { x: 1, y: 0 } : { x: 0, y: 1 };
      for (const off of [-1, 1]) {
        const s = snapSwitch(builder, at.x + u.x * off, at.y + u.y * off, item, f.rot);
        expect(s && [s.x, s.y], `${where} off ${off}`).toEqual([at.x, at.y]);
      }
      expect(track.formFor(at.x, at.y, f.rot, cls), where).toBe(`join${d}`);
      builder.placeLine(snap!.pieces);
      expect([form(track, AT), form(track, at)], where).toEqual([`join${d}`, `join${d}`]);
    }
  });

  it('leaves a switch in its own line when the lines are too close to join', () => {
    const { builder } = world(),
      item = { kind: 'switch', cls: 'main' } as const;
    builder.placeTrack(AT.x, AT.y, item, 0);
    // a second line two tiles over, broken where a switch would go
    const f = facingSwitch(3, 0, 3),
      at = { x: AT.x + f.dx - 1, y: AT.y + f.dy + 1 };
    const [toe, far] = switchPorts('switch', 3, f.rot).through;
    for (const p of [toe, far])
      builder.placeTrack(
        at.x + p.x + DIR_DX[p.out],
        at.y + p.y + DIR_DY[p.out],
        { kind: 'straight', cls: 'main' },
        0,
      );
    const snap = snapSwitch(builder, at.x, at.y, item, f.rot);
    expect(snap === null || (snap.x === at.x && snap.y === at.y)).toBe(true);
  });
});

describe('the frames of a joined switch', () => {
  it('have a name of their own, and fall back to the turn of the same tile', () => {
    const { track } = pair('main', 3, 5);
    const frame = pieceFrame(track.get(AT.x, AT.y)!);
    expect(frame).toMatch(/^track\/switch_main_5j3_m\d$/);
    expect(joinedFrame(frame)).toEqual({
      line: 'main',
      rot: 5,
      span: 3,
      turn: frame.replace('j3', ''),
    });
    expect(joinedFrame('track/switch_main_5p_m2')).toBeNull();
    expect(switchForms(3)).toEqual(['turn', 'parallel', 'join3', 'join4']);
  });
});
