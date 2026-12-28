// No pole and no wire ever ends up inside a guideway or a tube, whatever lifts the line: a bridge
// raised or lowered under it, what held it down taken away, and undo and redo of either.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { STR } from '../strings';
import { simWorld, station, type SimWorld } from '../testing/simWorld';
import { checkCrossed } from '../ui/autoCrossing';
import { NO_LEVEL } from '../world/elevation';
import type { Overpasses } from '../world/overpass';
import { Terrain } from '../world/tiles';
import type { TrackGraph } from '../world/track';
import { Commands } from './commands';
import { powerLinks, powerNodes, type PowerNode } from './power';
import { DEFAULT_RULES, rules } from './rules';

vi.mock('../engine/audio', () => ({ sfx: vi.fn() }));
beforeEach(() => Object.assign(rules, DEFAULT_RULES));

const SIZE = 48,
  AT = 24,
  /** the last tile of the ramps a bridge raised two heights gives a guideway */
  FAR = AT + 8;

function world() {
  const w = simWorld({ terrain: 'grass', size: SIZE });
  w.map.groundLevel = new Uint8Array(SIZE * SIZE).fill(NO_LEVEL);
  w.builder.free = true;
  w.regions.unlocked.forEach((_, i) => w.regions.own(i));
  w.economy.tier = 5;
  return w;
}
/** A guideway along AT over a railway on a bridge at (AT, AT). */
function overBridge() {
  const w = world();
  w.map.terrain[AT * SIZE + AT] = Terrain.Water;
  expect(w.builder.placeBuilding(AT, AT, 'bridge_stone')).not.toBeNull();
  for (let t = 12; t <= 40; t++)
    if (t !== AT)
      expect(w.builder.placeTrack(t, AT, { kind: 'straight', cls: 'maglev' }, 1)).toBe(true);
  for (const y of [AT - 1, AT, AT + 1])
    expect(
      w.builder.placeTrack(
        AT,
        y,
        y === AT
          ? { kind: 'crossing', cls: 'maglev', cls2: 'branch' }
          : { kind: 'straight', cls: 'branch' },
        y === AT ? 1 : 0,
      ),
    ).toBe(true);
  return w;
}
const pole = (w: SimWorld, x: number, y: number) => w.builder.placeDecor(x, y, 'power_line', 0);

/** What stands inside a line, or ''. */
function inside(w: SimWorld): string {
  const plan = w.builder.overpasses();
  for (const [k, d] of w.builder.decor)
    if (d.id === 'power_line' && (w.track.pieces.get(k)?.cls === 'hyperloop' || plan.raised.has(k)))
      return `a pole at ${d.x},${d.y}`;
  const nodes = powerNodes(
      w.builder.decor.values(),
      [...w.builder.buildings.values()].map((b) => ({ ...b, work: undefined })),
    ),
    links = powerLinks(nodes).map(([a, b]): [PowerNode, PowerNode] => [nodes[a], nodes[b]]),
    rule = w.builder as unknown as {
      wiresRefusal(t: TrackGraph, p: Overpasses, l: [PowerNode, PowerNode][]): string | null;
    };
  return rule.wiresRefusal(w.track, plan, links) ? 'a wire' : '';
}

describe('a bridge raised under a guideway', () => {
  it('takes a bare pole its ramps grow over, and undo and redo keep it so', () => {
    const w = overBridge();
    expect(pole(w, FAR, AT)).toBeTruthy();
    w.builder.free = false;
    rules.buildCostMul = 0;
    const commands = new Commands(w);
    for (let n = 0; n < 2; n++) expect(commands.act(() => w.builder.raiseSpan(AT, AT))).toBe(true);
    expect(w.builder.decorAt(FAR, AT)).toBeUndefined();
    expect(inside(w)).toBe('');
    for (let n = 0; n < 2; n++) {
      expect(commands.history.undo()).toEqual({ ok: true });
      expect(inside(w)).toBe('');
    }
    expect(w.builder.decorAt(FAR, AT)).toBeDefined();
    for (let n = 0; n < 2; n++) {
      expect(commands.history.redo()).toEqual({ ok: true });
      expect(inside(w)).toBe('');
    }
    expect(w.builder.decorAt(FAR, AT)).toBeUndefined();
    // and lowered again
    while (w.builder.lowerSpan(AT, AT)) expect(inside(w)).toBe('');
  });

  it('is refused where the ramps would grow over a pole with wires, naming its tile', () => {
    const w = overBridge();
    expect(pole(w, FAR, AT)).toBeTruthy();
    expect(pole(w, FAR, AT + 1)).toBeTruthy();
    let reason: string | undefined;
    for (let n = 0; n < 2; n++) {
      reason = w.builder.checkRaise(AT, AT).reason;
      w.builder.raiseSpan(AT, AT);
      expect(inside(w)).toBe('');
    }
    expect(reason).toBe(STR.build.atTile(STR.build.poleInWay, FAR, AT));
    expect(w.builder.decorAt(FAR, AT)).toBeDefined();
  });
});

describe('a wired pole in the way of a crossing', () => {
  it('is named by its own tile, once, not by the line’s', () => {
    const w = world();
    for (let y = 12; y <= 40; y++)
      w.builder.placeTrack(AT, y, { kind: 'straight', cls: 'branch' }, 0);
    for (let x = 12; x < AT; x++)
      w.builder.placeTrack(x, AT, { kind: 'straight', cls: 'maglev' }, 1);
    for (let x = AT + 1; x <= 40; x++)
      w.builder.placeTrack(x, AT, { kind: 'straight', cls: 'maglev' }, 1);
    expect(pole(w, AT + 4, AT)).toBeTruthy();
    expect(pole(w, AT + 4, AT + 1)).toBeTruthy();
    const { check } = checkCrossed(w.builder, [
      { kind: 'track', x: AT, y: AT, item: { kind: 'straight', cls: 'maglev' }, rot: 1 },
    ]);
    expect(check.reason).toBe(STR.build.atTile(STR.build.poleInWay, AT + 4, AT));
  });
});

describe('what held a guideway down, taken away', () => {
  /** An old save's level crossing, a station's platforms where its ramp would be. */
  function held(wired: boolean) {
    const w = world();
    for (let t = 12; t <= 40; t++)
      if (t !== AT) {
        w.track.place(t, AT, 'straight', 1, 'maglev');
        w.track.place(AT, t, 'straight', 0, 'branch');
      }
    const s = station(w, 'warehouse', AT + 2, AT + 1);
    w.track.place(AT, AT, 'crossing', 1, 'maglev', 'branch');
    expect(w.track.overpass(AT, AT)).toBe(false);
    expect(pole(w, AT + 5, AT)).toBeTruthy();
    if (wired) expect(pole(w, AT + 5, AT + 1)).toBeTruthy();
    return { w, s };
  }

  it('lets it rise, and takes a bare pole the ramp comes over', () => {
    const { w, s } = held(false);
    expect(w.builder.removeStation(s)).toBe(true);
    expect(w.track.overpass(AT, AT)).toBe(true);
    expect(w.builder.decorAt(AT + 5, AT)).toBeUndefined();
    expect(inside(w)).toBe('');
  });

  it('leaves it down where a pole with wires stands, until the wires are gone', () => {
    const { w, s } = held(true);
    expect(w.builder.removeStation(s)).toBe(true);
    expect(w.track.overpass(AT, AT)).toBe(false);
    expect(inside(w)).toBe('');
    // the other pole gone, nothing hangs on this one: the line rises and takes it
    expect(w.builder.removeDecor(AT + 5, AT + 1)).toBe(true);
    expect(w.track.overpass(AT, AT)).toBe(true);
    expect(w.builder.decorAt(AT + 5, AT)).toBeUndefined();
    expect(inside(w)).toBe('');
  });
});
