/**
 * Two switches of one line that face each other on lines closer than 2n − 1 tiles, neighbouring ones
 * included, run into each other through their middle legs (the `join` forms): the lanes meet
 * smoothly, trains cross both ways and the ghost finds the place. Switches in their full blocks are
 * parted by other track at an exit; on lines closer than the switch is wide both keep narrow blocks.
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
  nearAnchor,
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
/** Those that stand in their full blocks, and those on lines closer than the switch is wide. */
const FULL = PAIRS.filter((p) => p.d >= CLASS_N[p.cls]),
  NEAR = PAIRS.filter((p) => p.d < CLASS_N[p.cls]);
const AT = { x: 30, y: 30 };
/** Where a train enters the switch that stands at `at` in this form, and the edge it comes in by. */
function toeOf(
  cls: TrackClass,
  at: { x: number; y: number },
  rot: number,
  form: SwitchForm,
  route = 0,
) {
  const def = unitDef('switch', CLASS_N[cls], rot, form),
    m = def.members[def.routes[route].members[0]];
  return { x: at.x + m.dx, y: at.y + m.dy, out: m.links.find((l) => l.route === route)!.in };
}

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
  // on lines closer than the switch is wide both stand in their narrow blocks from the start
  const near = d < CLASS_N[cls] ? (`join${d}` as const) : undefined;
  for (const s of [{ ...AT, rot }, other])
    w.track.place(s.x, s.y, 'switch', s.rot, cls, undefined, near);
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
        const p = toeOf(cls, { x: 0, y: 0 }, rot, `join${d}`),
          q = toeOf(cls, { x: f.dx, y: f.dy }, f.rot, `join${d}`);
        expect(Math.abs(rot % 2 ? q.y - p.y : q.x - p.x), where).toBe(d);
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
      const form: SwitchForm = `join${d}`,
        def = unitDef('switch', CLASS_N[cls], rot, form);
      def.members.forEach((m, i) => {
        if (memberClear('switch', cls, rot, i, form))
          expect(m.links, `${cls} d=${d}`).toHaveLength(0);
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
      const a = toeOf(cls, AT, rot, `join${d}`),
        b = toeOf(cls, other, other.rot, `join${d}`);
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
    for (const { cls, d, rot } of FULL.filter((p) => p.cls === 'main')) {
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

  it('come back joined from a save', () => {
    for (const { cls, d, rot } of PAIRS.filter((p) => p.rot % 3 === 0)) {
      const { track, other } = pair(cls, d, rot);
      const loaded = new TrackGraph(60, 60);
      for (const t of track.tuples()) loaded.placeTuple(t);
      loaded.refreshSwitchForms();
      expect([form(loaded, AT), form(loaded, other)]).toEqual([`join${d}`, `join${d}`]);
      expect(loaded.pieces).toEqual(track.pieces);
    }
  });
});

type Step = { dx: number; dy: number };
const add = (p: { x: number; y: number }, s: Step) => ({ x: p.x + s.dx, y: p.y + s.dy }),
  sub = (p: { x: number; y: number }, s: Step) => ({ x: p.x - s.dx, y: p.y - s.dy });

describe('switches on lines closer than they are wide', () => {
  /** Two lines `d` apart along the turn `rot`, each broken for the switch that will stand in it. */
  function lines(cls: TrackClass, d: number, rot: number) {
    const w = world(),
      n = CLASS_N[cls],
      own = add(AT, nearAnchor(n, rot, d)),
      f = facingSwitch(n, rot, d),
      other = add(own, f),
      held = sub(other, nearAnchor(n, f.rot, d)),
      a = toeOf(cls, own, rot, `join${d}`),
      b = toeOf(cls, other, f.rot, `join${d}`);
    const straights = (toe: typeof a) => {
      // the switch takes n tiles in from its toe; the line runs on at both ends
      const back = opposite(toe.out);
      for (let i = -12; i < 12; i++)
        if (i < 0 || i >= n)
          w.track.place(
            toe.x + DIR_DX[back] * i,
            toe.y + DIR_DY[back] * i,
            'straight',
            rot % 2,
            cls,
          );
    };
    straights(a);
    straights(b);
    return { ...w, own, other, held, rot2: f.rot, a, b };
  }

  it('are laid one after the other in two whole lines, and trains cross both ways', () => {
    for (const { cls, d, rot } of NEAR) {
      const { builder, track, own, other, held, rot2, a, b } = lines(cls, d, rot),
        item = { kind: 'switch', cls } as const,
        where = `${cls} d=${d} rot=${rot}`;
      const before = track.pieces.size;
      expect(builder.placeTrack(AT.x, AT.y, item, rot), where).toBe(true);
      expect(form(track, own), where).toBe(`join${d}`);
      // alone it leads nowhere: its lane ends between the lines
      expect(route(track, a, a.out, b), where).toBe(false);
      const snap = snapSwitch(builder, held.x, held.y, item, rot2);
      expect(snap && [snap.x, snap.y], where).toEqual([held.x, held.y]);
      expect(builder.placeLine(snap!.pieces), where).toBe(true);
      expect(form(track, other), where).toBe(`join${d}`);
      expect(route(track, a, a.out, b), where).toBe(true);
      expect(route(track, b, b.out, a), where).toBe(true);
      // both lines still run through, from one end to the other
      const n = CLASS_N[cls];
      for (const t of [a, b]) {
        const back = opposite(t.out),
          end = { x: t.x + DIR_DX[back] * (n + 3), y: t.y + DIR_DY[back] * (n + 3) };
        expect(route(track, t, t.out, end), where).toBe(true);
      }
      const added = track.unitTiles(own.x, own.y).length + track.unitTiles(other.x, other.y).length;
      expect(track.pieces.size, where).toBe(before + added);
      // taken away, one leaves the other where it stands
      expect(builder.removeTrack(other.x, other.y), where).toBe(true);
      expect(form(track, own), where).toBe(`join${d}`);
      expect(route(track, a, a.out, b), where).toBe(false);
    }
  });

  it('make one in its full block give up what the join does not need, as worn as it was', () => {
    for (const { cls, d, rot } of NEAR) {
      const { builder, track } = world(),
        n = CLASS_N[cls],
        item = { kind: 'switch', cls } as const,
        own = add(AT, nearAnchor(n, rot, d)),
        f = facingSwitch(n, rot, d),
        other = add(own, f),
        held = sub(other, nearAnchor(n, f.rot, d)),
        where = `${cls} d=${d} rot=${rot}`;
      builder.placeTrack(AT.x, AT.y, item, rot);
      track.get(AT.x, AT.y)!.wear.health = 0.5;
      expect(builder.placeTrack(held.x, held.y, item, f.rot), where).toBe(true);
      expect([form(track, own), form(track, other)], where).toEqual([`join${d}`, `join${d}`]);
      expect(track.get(own.x, own.y)!.wear.health, where).toBe(0.5);
      expect([...track.anchors()], where).toHaveLength(2);
      expect(track.pieces.size, where).toBe(
        2 * unitDef('switch', n, rot, `join${d}`).members.length,
      );
    }
  });

  it('are refused where another line than their own runs past, or a line across', () => {
    const { builder, track } = world(),
      item = { kind: 'switch', cls: 'main' } as const;
    for (let y = 25; y < 40; y++) track.place(AT.x + 1, y, 'straight', 0, 'branch');
    expect(builder.checkTrack(AT.x, AT.y, item, 0).ok).toBe(false);
    for (let y = 25; y < 40; y++) track.remove(AT.x + 1, y);
    for (let x = AT.x + 1; x < 40; x++) track.place(x, AT.y + 1, 'straight', 1, 'main');
    expect(builder.checkTrack(AT.x, AT.y, item, 0).ok).toBe(false);
  });

  it('lead only into the switch they face: track laid at the end of the lane stays apart', () => {
    const { builder, track } = lines('main', 2, 0);
    builder.placeTrack(AT.x, AT.y, { kind: 'switch', cls: 'main' }, 0);
    const e = track.switchExit(AT.x, AT.y, 0, 'main', 'join2');
    track.place(e.x, e.y, 'straight', 0, 'main');
    expect(track.connected(e.x, e.y, opposite(e.out))).toBe(false);
    expect(track.connected(e.x - DIR_DX[e.out], e.y - DIR_DY[e.out], e.out)).toBe(false);
  });
});

describe('the ghost of a switch held near one it faces', () => {
  it('goes to the place where they join, from every tile around it', () => {
    for (const { cls, d, rot } of PAIRS) {
      if (cls === 'maglev') continue;
      const { builder, track } = world(),
        n = CLASS_N[cls],
        near = d < n,
        f = facingSwitch(n, rot, d);
      track.place(AT.x, AT.y, 'switch', rot, cls);
      // where the two end up, and the anchor the player holds the second one by
      const first = near ? add(AT, nearAnchor(n, rot, d)) : AT,
        second = add(first, f),
        at = near ? sub(second, nearAnchor(n, f.rot, d)) : second;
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
      builder.placeLine(snap!.pieces);
      expect([form(track, first), form(track, second)], where).toEqual([`join${d}`, `join${d}`]);
    }
  });

  it('leaves a switch in its own line when the one near it does not face it from there', () => {
    const { builder } = world(),
      item = { kind: 'switch', cls: 'main' } as const;
    builder.placeTrack(AT.x, AT.y, item, 0);
    // a second line six tiles over, broken where a switch would go
    const f = facingSwitch(3, 0, 3),
      at = { x: AT.x + f.dx + 3, y: AT.y + f.dy + 1 };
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
    // a narrow block numbers its tiles its own way: the turn's frame is that of the same tile
    expect(joinedFrame('track/switch_main_4j1_m2')?.turn).toBe('track/switch_main_4_m8');
    expect(joinedFrame('track/switch_main_5p_m2')).toBeNull();
    expect(switchForms(3)).toEqual(['turn', 'parallel', 'join3', 'join4']);
  });
});
