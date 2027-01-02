import { describe, expect, it } from 'vitest';
import { railGaps } from './railGap';
import { Notices } from './notices';
import { grantDepot } from './startDepot';
import { simWorld, station, type SimWorld } from '../testing/simWorld';

const narrow = { kind: 'straight', cls: 'narrow', cls2: 'narrow' } as const;

function lay(w: SimWorld, x: number, y: number, rot: number) {
  w.builder.free = true;
  if (!w.builder.placeTrack(x, y, narrow, rot))
    throw new Error(`no track at ${x},${y}: ${w.builder.checkTrack(x, y, narrow, rot).reason}`);
  w.builder.free = false;
}

/** A depot with a line running +x out of a gate, `skip` left out, a farm beside its far end. */
function world(change: (x: number) => 'lay' | 'turn' | 'skip') {
  const w = simWorld({ terrain: 'grass', size: 48 });
  const depot = grantDepot(w.builder, 'narrow_depot', 10, 10, 0)!;
  const gate = depot.gateTiles().reduce((a, b) => (b.x > a.x ? b : a));
  for (let x = gate.x + 1; x <= gate.x + 8; x++) {
    const how = change(x - gate.x);
    if (how !== 'skip') lay(w, x, gate.y, how === 'turn' ? 0 : 1);
  }
  const farm = station(w, 'farm', gate.x + 6, gate.y - 1);
  return { w, gate, farm };
}

describe('a station whose rails do not reach the depot', () => {
  it('is not reported when the line is whole', () => {
    expect(railGaps(world(() => 'lay').w.builder)).toEqual([]);
  });

  it('points at the one piece that lies across', () => {
    const { w, gate, farm } = world((n) => (n === 1 ? 'turn' : 'lay'));
    expect(railGaps(w.builder)).toEqual([
      { station: farm, at: { x: gate.x + 1, y: gate.y }, kind: 'turned' },
    ]);
  });

  it('points at the end of the rails that stop short', () => {
    const { w, gate, farm } = world((n) => (n === 2 || n === 3 ? 'skip' : 'lay'));
    expect(railGaps(w.builder)).toEqual([
      { station: farm, at: { x: gate.x + 4, y: gate.y }, kind: 'short' },
    ]);
  });

  it('of another gauge is not one the depot of a gauge could mend', () => {
    const { w, gate } = world(() => 'lay');
    // a regular line of its own, with a farm on it, that no narrow rail can ever join
    const branch = { kind: 'straight', cls: 'branch' } as const;
    w.builder.free = true;
    for (let x = gate.x; x <= gate.x + 8; x++)
      if (!w.builder.placeTrack(x, gate.y + 8, branch, 1)) throw new Error(`no track at ${x}`);
    w.builder.free = false;
    const farm = station(w, 'farm', gate.x + 6, gate.y + 7);
    expect(railGaps(w.builder).map((g) => g.station)).toEqual([farm]);
    expect(railGaps(w.builder, 'narrow')).toEqual([]);
    expect(railGaps(w.builder, 'regular')).toEqual([]);
  });

  it('is a notice with its place on the map, and goes when the piece is turned', () => {
    const { w, gate } = world((n) => (n === 1 ? 'turn' : 'lay'));
    const notices = new Notices();
    const seen = () => {
      notices.refresh({
        trains: [],
        builder: w.builder,
        power: { edges: () => [] } as never,
        wear: { failedPieces: () => [] } as never,
      });
      return notices.list.find((n) => n.key.endsWith(':cutoff'));
    };
    expect(seen()).toMatchObject({
      kind: 'warn',
      type: 'noroute',
      target: { kind: 'tile', x: gate.x + 1, y: gate.y },
    });
    w.builder.free = true;
    w.track.remove(gate.x + 1, gate.y);
    lay(w, gate.x + 1, gate.y, 1);
    expect(seen()).toBeUndefined();
  });
});
