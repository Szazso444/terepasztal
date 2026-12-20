// The opening of a new game on flat grass, headless: a depot, one narrow line from its gate, a farm
// beside the line and a town with a warehouse near the depot, the first train on the first-line
// schedule. Optionally a passing loop (a switch and a short siding) built into the line. It is the
// Node twin of the browser scene that jams when a second train is added (see
// `src/sim/jamAdvice.test.ts`).

import { simWorld, type SimWorld } from './simWorld';
import { rules, DEFAULT_RULES, daySeconds, modeRules } from '../sim/rules';
import { setGameMode, supplyOfMode } from '../sim/gameMode';
import { setSeasonOffset } from '../sim/weather';
import { grantDepot, startDepotKind } from '../sim/startDepot';
import { SimStep, type StepContext } from '../sim/step';
import { SIM_STEP } from '../sim/time';
import { stationGates, type Station } from '../sim/stations';
import { firstLineStops } from '../ui/depotView';
import type { Train } from '../sim/trains';
import type { TrackKind } from '../world/track';

export interface Siding {
  /** 'loop': a switch at each end and a parallel track between them, a train runs through it either
   * way; 'dead-end': one switch and a short blind siding */
  kind: 'loop' | 'dead-end';
  /** tile of the line the first switch stands on, counted from the depot gate along the line */
  at: number;
  /** loop: tiles of loop track between the two switches; dead-end: tiles of siding past the switch */
  length: number;
  /** dead-end only: the switch's throat faces the depot (the siding opens towards the farm) or the farm */
  throat?: 'depot' | 'farm';
}

export interface JamScene {
  w: SimWorld;
  step: SimStep;
  depot: Station;
  farm: Station;
  /** the town station near the depot gate; null when the scene was built without one */
  town: Station | null;
  gate: { x: number; y: number };
  /** the train from the opening */
  t1: Train;
  /** advance the whole simulation by game seconds */
  run(seconds: number): void;
  /** accept the next wheat offer on the board, if there is one */
  acceptOffer(): boolean;
  /** a second train as the depot adds one: a locomotive and one box, on the first-line schedule */
  addTrain(name: string): Train;
}

const CTX: StepContext = { mode: 'play', weather: false };

/**
 * Builds the scene. The line runs east from the depot's gate for `lineLength` tiles, the farm
 * stands four tiles along it. `siding`, when given, puts a switch and a dead-end siding south of
 * the line, `at` tiles from the gate.
 */
export function jamScene(
  opts: { siding?: Siding; lineLength?: number; seed?: number; town?: boolean } = {},
): JamScene {
  const { siding, lineLength = 12, seed = 4242, town: withTown = true } = opts;
  Object.assign(rules, DEFAULT_RULES);
  setGameMode('normal');
  Object.assign(rules, modeRules('normal'));
  // the flat grass here gives a quarter of the farm's usual output (biome, season): a day's wheat
  // as the game's own opening has it
  rules.productionMul *= 40;
  setSeasonOffset(3);
  const w = simWorld({
    seed,
    terrain: 'grass',
    size: 64,
    mode: 'normal',
    supply: supplyOfMode('normal'),
  });
  w.clock.time = daySeconds() * 0.5;
  w.economy.money = rules.startMoney;
  const depot = grantDepot(w.builder, startDepotKind(), 12, 30, 0);
  if (!depot) throw new Error('no depot');
  // every gate that has the ground free to the east is a candidate; the farthest east leaves the shed behind
  const gates = stationGates(depot.def.id, depot.x, depot.y, depot.rot);
  const gate = [...gates].sort((a, b) => b.x - a.x)[0];
  const item = { kind: 'straight', cls: 'narrow' } as const;
  w.builder.free = true;
  const lay = (x: number, y: number, kind: TrackKind, rot: number) => {
    if (!w.builder.placeTrack(x, y, { kind, cls: 'narrow' }, rot))
      throw new Error(`no ${kind} at ${x},${y}`);
  };
  // the line east from the gate; narrow switches and curves are one tile, so the siding is laid
  // south of the line, the farm and the town stand north of it
  const first = gate.x + 1;
  const last = gate.x + lineLength;
  const turnouts = new Map<number, number>();
  if (siding?.kind === 'loop') {
    turnouts.set(gate.x + siding.at, 7); // throat towards the depot, branch south
    turnouts.set(gate.x + siding.at + siding.length + 1, 1); // throat towards the farm, branch south
  } else if (siding) turnouts.set(gate.x + siding.at, siding.throat === 'farm' ? 1 : 7);
  for (let x = first; x <= last; x++) {
    const rot = turnouts.get(x);
    if (rot !== undefined) lay(x, gate.y, 'switch', rot);
    else if (!w.builder.placeTrack(x, gate.y, item, 1))
      throw new Error(`no track at ${x},${gate.y}`);
  }
  if (siding?.kind === 'loop') {
    const x0 = gate.x + siding.at;
    const x1 = x0 + siding.length + 1;
    lay(x0, gate.y + 1, 'curve', 0);
    for (let x = x0 + 1; x < x1; x++) lay(x, gate.y + 1, 'straight', 1);
    lay(x1, gate.y + 1, 'curve', 3);
  } else if (siding)
    for (let k = 1; k <= siding.length; k++) lay(gate.x + siding.at, gate.y + k, 'straight', 0);
  const farm = w.builder.placeStation(gate.x + lineLength, gate.y - 1, 'farm', 0);
  if (!farm) throw new Error('no farm');
  const town = withTown ? w.builder.placeStation(gate.x + 2, gate.y - 1, 'town', 0) : null;
  if (withTown && !town) throw new Error('no town');
  let house = false;
  let ware = false;
  outer: for (let k = 1; town && k <= 6; k++)
    for (let dx = -k; dx <= k; dx++)
      for (let dy = -k; dy <= k; dy++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== k) continue;
        const x = town.x + dx;
        const y = town.y + dy;
        if (!house)
          for (let rot = 0; rot < 4; rot++)
            if (w.builder.placeDecor(x, y, 'townhouse', rot)) {
              house = true;
              break;
            }
        if (!ware && w.builder.placeStation(x, y, 'warehouse', 0)) ware = true;
        if (house && ware) break outer;
      }
  w.builder.free = false;
  // the depot's store: what the first train burns
  const dock = w.stores.dockOf(depot);
  const store = dock ? w.stores.byKey(dock.key) : undefined;
  if (store) {
    store.amounts.set('coal', 400);
    store.amounts.set('water', 400);
  }

  const makeTrain = (name: string, boxes: number, first: boolean): Train => {
    const loco = w.inventory.items.find(
      (i) => i.kind === 'loco' && i.assigned === null && (!first || i.defId === 'mav490'),
    );
    const wagons = w.inventory.items.filter((i) => i.defId === 'narrow_box' && i.assigned === null);
    if (!loco || wagons.length < boxes) throw new Error('no spare stock for ' + name);
    const auto = w.fleet.autoSchedule(depot);
    const t = w.fleet.create(
      [loco.uid],
      wagons.slice(0, boxes).map((x) => x.uid),
      first ? firstLineStops(auto) : auto,
      name,
      'schedule',
      1,
    );
    if (typeof t === 'string') throw new Error(`${name}: ${t}`);
    return t;
  };
  const t1 = makeTrain('T1', 2, true);
  const step = new SimStep(w, {});
  return {
    w,
    step,
    depot,
    farm,
    town,
    gate,
    t1,
    run(seconds) {
      const end = w.clock.time + seconds;
      while (w.clock.time < end) {
        w.clock.time += SIM_STEP;
        step.run(SIM_STEP, CTX);
      }
    },
    acceptOffer() {
      const o = w.contracts.offers.find((c) => c.cargo === 'wheat');
      if (!o) return false;
      w.contracts.accept(o, w.clock.time);
      return true;
    },
    addTrain: (name) => makeTrain(name, 1, false),
  };
}
