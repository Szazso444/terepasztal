// A second line whose track is too short for the train to stand on: the game says so, and by how
// much, instead of sending the train onto the taken line or asking for a passing loop.
import { describe, expect, it } from 'vitest';
import { grantDepot } from '../sim/startDepot';
import { suggestTrain, type SuggestDeps } from '../sim/suggestTrain';
import { simWorld, station } from '../testing/simWorld';
import { sendStep } from './sendView';

/** A depot with a train out on the farm's line, and a yard on a second line `run` tiles long. */
function world(run: number, second = false) {
  const w = simWorld({ terrain: 'grass', size: 48, mode: 'normal' });
  const depot = grantDepot(w.builder, 'narrow_depot', 20, 20, 0)!;
  const [left, right] = [...depot.gateTiles()].sort((a, b) => a.x - b.x);
  const lay = (x: number, y: number) => {
    w.builder.free = true;
    const item = { kind: 'straight', cls: 'narrow', cls2: 'narrow' } as const;
    if (!w.builder.placeTrack(x, y, item, 1)) throw new Error(`no track at ${x},${y}`);
    w.builder.free = false;
  };
  for (let i = 1; i <= 8; i++) lay(right.x + i, right.y);
  for (let i = 1; i <= run; i++) lay(left.x - i, left.y);
  station(w, 'farm', right.x + 7, right.y + 1);
  station(w, 'town', right.x + 5, right.y + 1);
  station(w, 'lumber', left.x - 2, left.y + 1);
  if (second) {
    // another depot further down, its line clear out to a farm of its own
    const other = grantDepot(w.builder, 'narrow_depot', 18, 12, 0)!;
    const gate = other.gateTiles().reduce((a, b) => (b.x > a.x ? b : a));
    for (let i = 1; i <= 8; i++) lay(gate.x + i, gate.y);
    station(w, 'farm', gate.x + 7, gate.y + 1);
  }
  for (const id of ['mav490', 'rocket', 'narrow_box', 'narrow_box', 'narrow_box'])
    w.inventory.add(id, 0);
  const deps = {
    crafting: w.crafting,
    inventory: w.inventory,
    fleet: w.fleet,
    builder: w.builder,
    stores: w.stores,
    economy: w.economy,
    trade: w.trade,
  } as SuggestDeps;
  const farm = w.builder.stations.find((s) => s.def.id === 'farm')!;
  const uid = (kind: 'loco' | 'wagon') => w.inventory.free(kind)[0].uid;
  const first = w.fleet.create(
    [uid('loco')],
    [uid('wagon')],
    [farm.id, depot.id],
    undefined,
    undefined,
    depot.id,
  );
  expect(typeof first).toBe('object');
  return { deps, depot, left, goal: suggestTrain(depot, deps)! };
}

describe('a free line too short for the train', () => {
  it('is named, with its gate and the tiles missing', () => {
    const { deps, depot, left, goal } = world(2);
    expect(sendStep(goal, deps, { depot })).toMatchObject({
      kind: 'short',
      short: { gate: left, missing: 1 },
    });
  });

  it('gives way to another depot with a clear line when it would go on the taken one', () => {
    for (const second of [false, true]) {
      const { deps, depot, left, goal } = world(2, second);
      // the game's own preview would send it out onto the taken line: that is the jam case
      const real = deps.fleet;
      const fleet = Object.create(real) as typeof real;
      fleet.previewModels = (...a) => ({ ...real.previewModels(...a), reason: null, gate: left });
      fleet.jamsFrom = (g) => g === left || real.jamsFrom(g);
      const step = sendStep(goal, { ...deps, fleet }, { depot });
      if (!second) expect(step).toMatchObject({ kind: 'short', short: { jams: true } });
      else {
        expect(step).toMatchObject({ kind: 'jam' });
        expect(step?.other).not.toBeNull();
        expect(step?.other).not.toBe(depot);
      }
    }
  });

  it('is no matter once the track is long enough: the train takes that line', () => {
    const { deps, depot, goal } = world(4);
    expect(sendStep(goal, deps, { depot })?.kind).toBe('ready');
  });
});
