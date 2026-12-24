import { STR } from '../strings';
import { namesRich } from './resTokens';
import { rules } from '../sim/rules';
import { defaultStop, DYNAMIC_MODES, type RouteMode, type StopPlan } from '../sim/trains';

/**
 * What the Depot and the stop editor say and decide, as plain functions over plain data: the
 * rows of the train list, the haul meter, whether Dispatch may be pressed and why not, the stop
 * list's edits. DOM-free, so it is tested under Node from literals.
 */

/** The dynamic modes the Depot offers a consist: Maintenance only with the wagon in it. */
export function dispatchModes(hasMaintenanceWagon: boolean): RouteMode[] {
  return hasMaintenanceWagon ? [...DYNAMIC_MODES, 'maintenance'] : DYNAMIC_MODES;
}

/** How a train's state reads in colour: good, info (at a platform), warn (waiting) or bad. */
export type Tone = '' | 'good' | 'info' | 'warn' | 'bad';

/** A train's state in the game's words; a train held up behind another says so. */
export function stateText(state: string, blocked = false): string {
  if (blocked && state === 'moving') return STR.depot.state.held;
  return STR.depot.state[state] ?? state;
}

/** The colour of a state: moving is fine, a wait is amber, trouble is red. */
export function stateTone(state: string, blocked = false): Tone {
  switch (state) {
    case 'moving':
      return blocked ? 'warn' : 'good';
    case 'loading':
    case 'repairing':
      return 'info';
    case 'waiting':
    case 'yielding':
      return 'warn';
    case 'noRoute':
    case 'stranded':
    case 'noFuel':
    case 'noPower':
    case 'overweight':
      return 'bad';
    default:
      return '';
  }
}

/** What one row of the train list works from. */
export interface TrainRowInput {
  locoNames: readonly string[];
  wagonCount: number;
  /** the routing mode: `schedule` or one of the dynamic ones */
  mode: string;
  /** the stops of the route, by station name, when the train runs a schedule */
  routeNames: readonly string[];
  state: string;
  blocked: boolean;
  /** the station it heads for */
  next: string | null;
  /** units aboard */
  cargoUnits: number;
  /** wagon weight and what the engines can haul, t */
  weight: number;
  power: number;
  message: string;
}

/** The lines of a train's row. */
export interface TrainRowText {
  /** engines, wagons and route */
  consist: string;
  /** state and the station it heads for */
  status: string;
  /** hauled weight over engine power */
  load: string;
  /** the train is heavier than its engines can haul */
  over: boolean;
  /** units aboard and the last message */
  aboard: string;
  tone: Tone;
}

/** A train's route in a line: its stops in order, or the way it picks them. */
export function routeText(mode: string, routeNames: readonly string[]): string {
  return mode !== 'schedule' ? (STR.train.mode[mode] ?? mode) : routeNames.join(' > ');
}

export function trainRowText(i: TrainRowInput): TrainRowText {
  const route = routeText(i.mode, i.routeNames);
  return {
    consist: `${i.locoNames.join(' + ')} + ${STR.depot.wagonsCount(i.wagonCount)}${route ? ` · ${route}` : ''}`,
    status: `${stateText(i.state, i.blocked)}${i.next ? ` → ${i.next}` : ''}`,
    load: STR.train.weightPower(Math.round(i.weight), Math.round(i.power)),
    over: i.weight > i.power,
    aboard: `${STR.depot.cargo(Math.round(i.cargoUnits))}${i.message ? ` · ${i.message}` : ''}`,
    tone: stateTone(i.state, i.blocked),
  };
}

/** How full the haul meter is, of 1; a train no engine can pull is full. */
export function haulShare(weight: number, haul: number): number {
  if (haul <= 0) return weight > 0 ? 1 : 0;
  return Math.min(1, Math.max(0, weight / haul));
}

/** The meter turns amber near the limit and red over it. */
export function haulTone(weight: number, haul: number): '' | 'warn' | 'bad' {
  if (weight > haul) return 'bad';
  return haul > 0 && weight > haul * 0.85 ? 'warn' : '';
}

/**
 * The picks that are still free: a vehicle another screen levelled, used up or put in a train
 * since it was picked leaves the stock, and the pick goes with it. The order is kept.
 */
export function pruneToFree(picks: readonly number[], free: readonly number[]): number[] {
  const open = new Set(free);
  return picks.filter((u) => open.has(u));
}

// ---------------------------------------------------------------- the free stock, by model

/** A free copy, as the groups read it. */
export interface StockCopy {
  uid: number;
  defId: string;
  level: number;
  inCab?: boolean;
}

/** The copies one row stands for: one model at one level, fitted alike. */
export interface StockGroup {
  key: string;
  defId: string;
  level: number;
  /** fitted with in-cab signalling, which works where the others do not */
  inCab: boolean;
  /** the free copies, in the order of the stock */
  uids: number[];
  /** how many of them are in the draft */
  picked: number;
}

/**
 * One row per model. Copies that differ stay apart: another level, or a fitting the others lack.
 * The groups stand in the order their first copy has in the stock.
 */
export function stockGroups(copies: readonly StockCopy[], picks: readonly number[]): StockGroup[] {
  const groups = new Map<string, StockGroup>();
  const inDraft = new Set(picks);
  for (const c of copies) {
    const inCab = !!c.inCab;
    const key = `${c.defId}:${c.level}:${inCab ? 'cab' : ''}`;
    let g = groups.get(key);
    if (!g)
      groups.set(key, (g = { key, defId: c.defId, level: c.level, inCab, uids: [], picked: 0 }));
    g.uids.push(c.uid);
    if (inDraft.has(c.uid)) g.picked++;
  }
  return [...groups.values()];
}

/**
 * The rows in the order they are read: what can roll out of this depot first, of those what suits
 * the line (`fits`), by name, the higher level first; what cannot stands last. It does not depend on the picks, so a row stays where it
 * is as it is picked.
 */
export function stockOrder<G extends { level: number }>(
  groups: readonly G[],
  about: (g: G) => { name: string; barred: boolean; fits?: boolean },
): G[] {
  return groups
    .map((g) => ({ g, ...about(g) }))
    .sort(
      (a, b) =>
        Number(a.barred) - Number(b.barred) ||
        Number(!!b.fits) - Number(!!a.fits) ||
        a.name.localeCompare(b.name) ||
        b.g.level - a.g.level,
    )
    .map((r) => r.g);
}

/** A row of the stock, and why it cannot roll out of the depot chosen, if it cannot. */
export interface StockLine<G> {
  g: G;
  reason: string | null;
}

/**
 * What a list of the stock shows. What cannot roll out of this depot folds under one line, so that
 * a long list of another gauge does not stand between the engines and the wagons. A model in the
 * train stays out, to be seen and taken off. `reason` is what the folded rows share, if they do.
 */
export function foldStock<G extends { picked: number }>(
  lines: readonly StockLine<G>[],
  open: boolean,
): { shown: StockLine<G>[]; folded: number; reason: string | null } {
  const barred = lines.filter((l) => l.reason !== null && l.g.picked === 0);
  const reasons = new Set(barred.map((l) => l.reason));
  return {
    shown: open ? [...lines] : lines.filter((l) => !barred.includes(l)),
    folded: barred.length,
    reason: reasons.size === 1 ? barred[0].reason : null,
  };
}

/**
 * The route as it will run: `create` takes a custom list of under two stops for the automatic, and
 * the automatic one of a train of maintenance machines (`isWorksTrain`) is looking after the track.
 */
export function routeRuns(routeMode: string, stops: number, works = false): string {
  const runs = routeMode === 'custom' && stops < 2 ? 'auto' : routeMode;
  return works && runs === 'auto' ? 'maintenance' : runs;
}

/**
 * What a click on a row asks for: one more, or with every copy picked one fewer. A model that can
 * be built never runs out of copies.
 */
export function clickedCount(g: Pick<StockGroup, 'uids' | 'picked'>, buildable = false): number {
  return buildable || g.picked < g.uids.length ? g.picked + 1 : g.picked - 1;
}

// ---------------------------------------------------------------- the train as it stands

/** A vehicle in the consist strip. */
export interface Car {
  uid: number;
  defId: string;
  level: number;
  loco: boolean;
  /** it cannot roll out of the depot chosen */
  bad?: boolean;
}

/**
 * The consist in the order the train runs it: the engines as picked, then the wagons as picked.
 * That is the order `Fleet.create` makes the train in. A pick no longer in the stock is left out.
 */
export function stripCars(
  locos: readonly number[],
  wagons: readonly number[],
  copy: (uid: number) => { defId: string; level: number } | null | undefined,
): Car[] {
  const cars = (uids: readonly number[], loco: boolean) =>
    uids.flatMap((uid) => {
      const c = copy(uid);
      return c ? [{ uid, defId: c.defId, level: c.level, loco }] : [];
    });
  return [...cars(locos, true), ...cars(wagons, false)];
}

/** The picks with `uid` moved to place `to`: a place past either end is that end. */
export function movedPick(picks: readonly number[], uid: number, to: number): number[] {
  if (!picks.includes(uid)) return [...picks];
  const out = picks.filter((u) => u !== uid);
  out.splice(Math.max(0, Math.min(to, out.length)), 0, uid);
  return out;
}

// ---------------------------------------------------------------- the trains of a depot

/** The list on the left: the trains of the depot chosen, or all of them. */
export type TrainScope = 'here' | 'all';

/** The trains the list shows; with no depot to choose there is only All. */
export function trainsShown<T extends { home: number | null }>(
  trains: readonly T[],
  scope: TrainScope,
  depotId: number | null,
): T[] {
  if (scope === 'all' || depotId === null) return [...trains];
  return trains.filter((t) => t.home === depotId);
}

/** How many trains belong to the depot `id`, from the depot each belongs to (`Fleet.homeDepot`). */
export function trainsHomeAt(homes: Iterable<number | null>, id: number): number {
  let n = 0;
  for (const home of homes) if (home === id) n++;
  return n;
}

/** A depot's head in the list of all trains, and its trains. */
export interface TrainGroup<T> {
  depotId: number | null;
  title: string;
  trains: T[];
}

/** All the trains under their depots, in the order of the depots; those of none come last. */
export function trainsByDepot<T extends { home: number | null }>(
  trains: readonly T[],
  depots: readonly { id: number; name: string }[],
): TrainGroup<T>[] {
  const groups: TrainGroup<T>[] = depots.map((d) => ({
    depotId: d.id,
    title: d.name,
    trains: trains.filter((t) => t.home === d.id),
  }));
  const known = new Set(depots.map((d) => d.id));
  groups.push({
    depotId: null,
    title: STR.depot.noHome,
    trains: trains.filter((t) => t.home === null || !known.has(t.home)),
  });
  return groups.filter((g) => g.trains.length > 0);
}

// ---------------------------------------------------------------- the depots and their gates

/** The last answer to whether a train could roll out of a depot. */
export interface GateAnswer {
  /** when it was asked */
  at: number;
  /** how long it stands, ms */
  lifetime: number;
  /** why not; null when one could */
  reason: string | null;
  /** no gate of the depot has track beside it yet: the refusal is "lay some", not "a train stands there" */
  noTrack?: boolean;
  /** where each gate stands, to say it in words in place of its tile coordinates */
  gates?: readonly GateSpot[];
}

/** Which side of a depot a gate is on, as the player sees the map. */
export type GateSide = 'upperLeft' | 'upperRight' | 'lowerLeft' | 'lowerRight';

/** A gate by its tile, with the side it is on. */
export interface GateSpot {
  x: number;
  y: number;
  side: GateSide;
}

/**
 * The side of a depot a gate lies on. The map is drawn 2:1 isometric, so the tile axes run
 * diagonally on screen: the gate on the -x side is at the upper left, +x lower right, -y upper
 * right, +y lower left.
 */
export function gateSide(
  depot: { x: number; y: number; w: number; h: number },
  gate: { x: number; y: number },
): GateSide {
  const dx = gate.x - (depot.x + (depot.w - 1) / 2);
  const dy = gate.y - (depot.y + (depot.h - 1) / 2);
  if (Math.abs(dx) >= Math.abs(dy)) return dx < 0 ? 'upperLeft' : 'lowerRight';
  return dy < 0 ? 'upperRight' : 'lowerLeft';
}

/** The side as a word: "upper-left". */
export const sideWord = (side: GateSide): string => STR.depot.side[side] ?? side;

/** The gates of a depot with their sides. */
export function gateSpots(
  depot: { x: number; y: number; w: number; h: number },
  gates: readonly { x: number; y: number }[],
): GateSpot[] {
  return gates.map((g) => ({ x: g.x, y: g.y, side: gateSide(depot, g) }));
}

/** A refusal with each gate named by its side ("Upper-left gate: no track") instead of its tile. */
export function gateWords(reason: string, gates: readonly GateSpot[] | undefined): string {
  let out = reason;
  for (const g of gates ?? [])
    out = out.split(STR.compat.gateLabel(g.x, g.y)).join(STR.compat.gateNamed(sideWord(g.side)));
  return out;
}

/**
 * Whether every refusal is that there is no track to leave on: none at the gate, or a stub that
 * ends right after it. The starting depot stands so, with its short stub, until the player lays track.
 */
function noUsableTrack(reasons: readonly string[]): boolean {
  const is = (p: string, make: (x: number, y: number) => string) => {
    const [pre, post] = make(1234567, 7654321).split('1234567,7654321');
    return p.startsWith(pre) && p.endsWith(post);
  };
  return (
    reasons.length > 0 &&
    reasons.every((r) =>
      r.split(' · ').every((p) => is(p, STR.compat.gateNoTrack) || is(p, STR.compat.gateStub)),
    )
  );
}

/**
 * What the depot bar knows of a depot's gates, from the gate report of a stand-in engine: the
 * gates alone, with no route asked, so a depot with no station yet is not "busy".
 */
export function gateAnswerOf(
  report: readonly { cls: unknown; ok: boolean; reason: string | null }[],
  gates: readonly GateSpot[],
): Pick<GateAnswer, 'reason' | 'noTrack' | 'gates'> {
  const free = report.some((g) => g.ok);
  return {
    reason: free
      ? null
      : report
          .map((g) => g.reason ?? '')
          .filter(Boolean)
          .join(' · ') || null,
    noTrack: !free && noUsableTrack(report.map((g) => g.reason ?? '').filter(Boolean)),
    gates,
  };
}

/**
 * Whether a refusal is only that a train stands on every gate: a train that has just rolled out
 * does that, and the gate is free again as it leaves. Nothing is wrong, so it is not shown as red.
 */
export function onlyBusyGates(reason: string | null): boolean {
  if (!reason) return false;
  const [pre, post] = STR.compat.gateBusy(1234567, 7654321).split('1234567,7654321');
  const [spre, spost] = STR.compat.gateStub(1234567, 7654321).split('1234567,7654321');
  const parts = reason.split(' · ');
  const busy = (p: string) => p.startsWith(pre) && p.endsWith(post);
  // a depot's other gate with no track beyond it is simply not in use: it does not make the
  // refusal one (the gate a train just left is the whole reason)
  const unused = (p: string) => p.startsWith(spre) && p.endsWith(spost);
  return parts.some(busy) && parts.every((p) => busy(p) || unused(p));
}

/** What the depot bar shows of a gate: nothing until it has been asked. */
export function gateShown(a: GateAnswer | undefined): {
  text: string;
  tone: '' | 'ok' | 'bad';
  why: string;
} {
  if (!a) return { text: '', tone: '', why: '' };
  const said = (r: string) => gateWords(r, a.gates);
  // no track beside any gate: nothing stands on it, the depot is simply not laid out yet
  if (a.noTrack && a.reason) return { text: STR.depot.gateNoTrack, tone: '', why: said(a.reason) };
  if (onlyBusyGates(a.reason))
    return { text: STR.depot.gateBusyNow, tone: '', why: said(a.reason!) };
  return a.reason === null
    ? { text: STR.depot.gateOpen, tone: 'ok', why: STR.depot.gateOpen }
    : { text: STR.depot.gateShut, tone: 'bad', why: said(a.reason) };
}

/**
 * The next depot to ask about: the one whose answer ran out longest ago, one at a time, as each
 * question walks the track. None while every answer stands.
 */
export function staleGate(
  ids: readonly number[],
  answers: ReadonlyMap<number, GateAnswer>,
  now: number,
): number | null {
  let best: number | null = null;
  let bestAt = Infinity;
  for (const id of ids) {
    const a = answers.get(id);
    const ends = a ? a.at + a.lifetime : -Infinity;
    if (ends <= now && ends < bestAt) {
      best = id;
      bestAt = ends;
    }
  }
  return best;
}

/**
 * Why a train may not go from the depot chosen. `Fleet.dispatchCheck` answers for the depot the
 * consist's gauge finds. When that is another one, its gates are not what stops this train: on this
 * screen the depot comes first, and a train is not sent elsewhere behind the player's back.
 */
export function refusalAt(
  answer: { reason: string | null; depot: { id: number } | null },
  chosen: { id: number; name: string } | null,
): string | null {
  const elsewhere = chosen && answer.depot && answer.depot.id !== chosen.id;
  return elsewhere ? STR.fleet.wrongDepot(chosen.name) : answer.reason;
}

/** How long the answer to "would it roll out?" stands, ms, before the gate is looked at again. */
export const CHECK_MS = 2000;
/**
 * A failed route had to try every gate and every stop, a search of the track each: it is asked
 * again rarely, and at once when anything the answer depends on is changed.
 */
export const CHECK_REFUSED_MS = 10000;
/**
 * A refusal that searched nothing costs nothing to ask again, and a gate with a train on it clears
 * as the train moves off: it is asked at every refresh, which comes twice a second.
 */
export const CHECK_GATE_MS = 400;

/** How long an answer stands, by what it came to. */
export function checkLifetime(a: { gate: unknown; routeFailed: boolean }): number {
  if (a.routeFailed) return CHECK_REFUSED_MS;
  return a.gate ? CHECK_MS : CHECK_GATE_MS;
}

/** What a locomotive row says about the engine, at its level's multiplier. */
export function locoStats(
  d: { type: string; size?: string; speed: number; power: number; crew: number },
  mul: number,
): string {
  return [
    STR.roster.type[d.type] ?? d.type,
    STR.roster.size[d.size ?? 'small'],
    `${STR.depot.speed} ${(d.speed * mul).toFixed(1)}`,
    `${STR.depot.power} ${Math.round(d.power * mul)} t`,
    `${STR.roster.crew} ${d.crew}`,
  ].join(' · ');
}

/** The resource a refuelling cart brings, by its service. */
export function serviceResource(service: 'coal' | 'fuel' | 'battery'): string {
  return service === 'battery' ? 'power' : service === 'fuel' ? 'oil' : 'coal';
}

/** A wagon card's line of capacity and weight: a wagon that holds nothing has no capacity to show. */
export function wagonSizeLine(capacity: number, weight: number): string {
  const tonnes = `${STR.depot.weight} ${weight} t`;
  return capacity > 0 ? `${STR.roster.capacity} ${capacity} · ${tonnes}` : tonnes;
}

/** What a wagon row says about the wagon; a refuelling cart says what it adds instead. */
export function wagonStats(
  d: {
    carries: string;
    size?: string;
    capacity: number;
    weight: number;
    maintenance?: boolean;
    mendSpeed?: number;
    service?: 'coal' | 'fuel' | 'battery';
    serviceCap?: number;
  },
  mul: number,
): string {
  if (d.service)
    return `${STR.depot.cartLine(serviceResource(d.service), d.serviceCap ?? 0)} · ${d.weight}t`;
  return [
    // a maintenance wagon carries nothing: its role stands where the cargo class would
    d.maintenance
      ? `${STR.depot.routeMode.maintenance} ×${d.mendSpeed ?? 1}`
      : (STR.roster.carries[d.carries] ?? d.carries),
    STR.roster.size[d.size ?? 'small'],
    // a wagon that holds nothing has no capacity to show
    d.capacity > 0 ? `${Math.round(d.capacity * mul)}u` : null,
    `${d.weight}t`,
  ]
    .filter((p) => p !== null)
    .join(' · ');
}

/** What a wagon row says in its one line while there is no stop to fit it to. */
export function wagonShort(
  d: {
    capacity: number;
    service?: 'coal' | 'fuel' | 'battery';
    maintenance?: boolean;
    mendSpeed?: number;
    serviceCap?: number;
  },
  mul: number,
): string {
  if (d.service) return STR.depot.cartLine(serviceResource(d.service), d.serviceCap ?? 0);
  if (d.maintenance) return `${STR.depot.routeMode.maintenance} ×${d.mendSpeed ?? 1}`;
  return STR.depot.holds(Math.round(d.capacity * mul));
}

// ---------------------------------------------------------------- the stop editor

/** The longest a stop's times may be, in seconds. */
export const MAX_DWELL = 600;
/** What a click on − or + moves a stop's time by, and Shift+click (the ledger: 15 s). */
export const DWELL_STEP = 15;
export const DWELL_BIG_STEP = 5;
/**
 * The field of a stop's time: any whole second can be typed or stored, 0 to 600, and a press of
 * − or + moves it by 15 (Shift: 5). A stored 7 shows as 7.
 */
export const DWELL_RANGE = {
  min: 0,
  max: MAX_DWELL,
  step: DWELL_STEP,
  bigStep: DWELL_BIG_STEP,
  free: true,
} as const;

/** A stop moved one place up; the first stays. Returns whether anything moved. */
export function moveStopUp(stops: StopPlan[], i: number): boolean {
  if (i < 1 || i >= stops.length) return false;
  [stops[i - 1], stops[i]] = [stops[i], stops[i - 1]];
  return true;
}

/** A stop moved one place down; the last stays. Returns whether anything moved. */
export function moveStopDown(stops: StopPlan[], i: number): boolean {
  if (i < 0 || i >= stops.length - 1) return false;
  [stops[i + 1], stops[i]] = [stops[i], stops[i + 1]];
  return true;
}

/** A stop taken out. Returns whether there was one. */
export function removeStopAt(stops: StopPlan[], i: number): boolean {
  if (i < 0 || i >= stops.length) return false;
  stops.splice(i, 1);
  return true;
}

/**
 * A new stop, with the game's defaults. A depot has nothing to wait for: its stop does not wait
 * for full wagons, which would hold a train at the shed for a load no one brings.
 */
export function newStop(stationId: number, isDepot: boolean): StopPlan {
  const s = defaultStop(stationId);
  if (isDepot) s.waitFull = false;
  return s;
}

/** A stop at the end, with the game's defaults. */
export function appendStop(stops: StopPlan[], stationId: number, isDepot = false): StopPlan {
  const s = newStop(stationId, isDepot);
  stops.push(s);
  return s;
}

/** The short phrases that say what a stop does, for a list to read; none for a plain stop. */
export function stopSummary(s: StopPlan): string[] {
  const t = STR.depot.stopSum;
  return [
    s.load === 'none' ? t.loadNone : '',
    s.unload === 'all' ? t.unloadAll : s.unload === 'none' ? t.unloadNone : '',
    s.waitFull ? t.waitFull : '',
    s.refuel ? t.refuel : '',
    s.pass ? t.pass : '',
    s.depart === 'forward' ? t.departForward : s.depart === 'reverse' ? t.departReverse : '',
    s.minDwell ? t.atLeast(s.minDwell) : '',
    s.maxDwell ? t.leaveAfter(s.maxDwell) : '',
  ].filter(Boolean);
}

/** What the "Add stop" list says about one station. */
export interface StationInput {
  id: number;
  name: string;
  /** the cargo it produces, by id */
  produces: readonly string[];
  refuelsFuel: boolean;
  refuelsWater: boolean;
  hasPlatform: boolean;
}

export interface StationRow {
  id: number;
  name: string;
  /** what it produces, whether it refuels, and why it cannot be a stop */
  tags: string[];
  hasPlatform: boolean;
}

export function stationRow(s: StationInput): StationRow {
  return {
    id: s.id,
    name: s.name,
    hasPlatform: s.hasPlatform,
    tags: [
      // each good's icon (resTokens.ts)
      namesRich(s.produces) || '-',
      s.refuelsFuel ? STR.depot.fuelTag : '',
      s.refuelsWater ? STR.depot.waterTag : '',
      s.hasPlatform ? '' : STR.station.noPlatform,
    ].filter(Boolean),
  };
}

/**
 * What the editor drew its stops and its station list from. It is built again only when this
 * changes, so a refresh never rebuilds a field being typed in. The stop the train heads for is not
 * in it: that mark moves without a redraw.
 */
export function editorSignature(
  stops: readonly StopPlan[],
  stations: readonly StationRow[],
): string {
  return JSON.stringify([stops, stations]);
}

// ---------------------------------------------------------------- what the wagons carry

/** What a first line leaves its stops at: half a game day, game seconds (see `firstLineStops`). */

/**
 * The goods of `made` a wagon that takes `accepts` carries, in the order they are made. An empty
 * answer means the wagon cannot carry anything the stop makes.
 */
export function carriedOf(
  accepts: readonly string[] | undefined,
  made: readonly string[],
): string[] {
  return made.filter((c) => (accepts ?? []).includes(c));
}

/**
 * The goods a wagon can load: what it accepts, or nothing for one with no hold (a maintenance
 * wagon, a refuelling cart), whatever cargo class its body is listed under.
 */
export function loadable(def: {
  accepts?: readonly string[];
  capacity: number;
  service?: string;
}): readonly string[] {
  return def.capacity > 0 && !def.service ? (def.accepts ?? []) : [];
}

/**
 * True when the stops make goods and no wagon of the consist carries any of them: the train would
 * run empty. A consist with no wagon at all is the same case. A route that makes nothing (stops
 * that only take goods in, or passengers a coach carries) is not asked about.
 */
export function runsEmpty(
  wagonAccepts: readonly (readonly string[] | undefined)[],
  made: readonly string[],
): boolean {
  return made.length > 0 && !wagonAccepts.some((a) => carriedOf(a, made).length > 0);
}

/**
 * The stops of the first line of a game: each waits for full wagons only up to `FIRST_LINE_DWELL`,
 * not the day a stop waits otherwise. A low-output station then sends its first goods on after half a
 * day instead of a whole one, which is when a new player is watching. A stop with a limit of its own
 * keeps it, and the schedule stays the player's to edit.
 */
export function firstLineStops(
  stops: readonly StopPlan[],
  dwell = rules.firstTrainWaitSeconds,
): StopPlan[] {
  return stops.map((s) =>
    s.waitFull && !(s.maxDwell && s.maxDwell > 0) ? { ...s, maxDwell: dwell } : { ...s },
  );
}

/**
 * The roll-out block says one thing about why Dispatch is out of reach: the first unmet condition
 * (`Fleet.dispatchCheck` asks them in order: an engine, the consist, the depot, the route, the
 * gates), as `why`, beside the button. The gate line only says where a train would leave from, and
 * stays empty when it would not, so the two never give two different reasons.
 */
export function dockView(c: { reason: string | null; dock: { text: string; ok: boolean } }): {
  gate: string;
  why: string | null;
} {
  return { gate: c.dock.ok ? c.dock.text : '', why: c.reason };
}

/**
 * What a train sent out says of itself, once: the second and later ones only. The first has its
 * own step on the goal line ("Train dispatched"), and the line must not be said twice. Null for
 * the first train; otherwise where it is bound, or just that it is on its way.
 */
export function dispatchLine(trainsOut: number, name: string, stop: string | null): string | null {
  if (trainsOut <= 1) return null;
  return stop ? STR.depot.onItsWay(name, stop) : STR.depot.onItsWayBare(name);
}

// ---------------------------------------------------------------- the draft as a wish

/**
 * A vehicle of the draft that is still to be built stands in the pick lists as a negative number,
 * so it is moved, taken off and counted like a copy; the screen keeps which model each one is.
 */
export const isNewPick = (uid: number) => uid < 0;

/**
 * `want` vehicles of one row in the draft: its free copies first, then the model's other free ones,
 * then new ones to build when the model can be built. Taken off in the other order.
 */
export function stepDraft(o: {
  picks: readonly number[];
  /** the row's own free copies, and every other free copy of its model */
  uids: readonly number[];
  others: readonly number[];
  /** the to-build picks this row counts */
  news: readonly number[];
  want: number;
  buildable: boolean;
  max: number;
  /** the number of one more vehicle to build */
  make: () => number;
}): { list: number[]; full: boolean } {
  let list = [...o.picks];
  const mine = [...list.filter((u) => o.uids.includes(u)), ...o.news];
  let count = mine.length;
  const want = Math.max(0, o.want);
  while (count > want) {
    const off = mine.pop();
    list = list.filter((u) => u !== off);
    count--;
  }
  while (count < want) {
    if (list.length >= o.max) return { list, full: true };
    const free = [...o.uids, ...o.others].find((u) => !list.includes(u));
    const add = free ?? (o.buildable ? o.make() : undefined);
    if (add === undefined) break;
    list.push(add);
    count++;
  }
  return { list, full: false };
}

/**
 * The picks with every vehicle to build that a free copy can now stand for swapped for that copy
 * (it was built in the workshop, or a train came home).
 */
export function fillFromFree(
  picks: readonly number[],
  modelOf: (uid: number) => string | undefined,
  free: readonly { uid: number; defId: string }[],
): number[] {
  const taken = new Set(picks);
  return picks.map((u) => {
    if (!isNewPick(u)) return u;
    const copy = free.find((c) => c.defId === modelOf(u) && !taken.has(c.uid));
    if (!copy) return u;
    taken.add(copy.uid);
    return copy.uid;
  });
}

/** What the one gold button of the new train does. */
export type DraftKind = 'send' | 'build' | 'goal' | 'atGoal';

export interface DraftAction {
  kind: DraftKind;
  disabled: boolean;
}

/**
 * The gold button by state. What only time or another action brings (materials, a depot, track at
 * the gate, a recipe, an age) makes the draft a goal; what the draft itself has wrong, or a gate
 * that is busy now, holds the button back with its reason beside it.
 */
export function draftAction(d: {
  empty: boolean;
  /** vehicles still to build */
  toBuild: number;
  /** the kinds of the plan's blockers */
  blockers: readonly string[];
  /** the materials are there and nothing blocks */
  ready: boolean;
  /** the game's words for why it cannot roll out now */
  refusal: string | null;
  /** this very consist is the goal */
  isGoal: boolean;
}): DraftAction {
  const kind: DraftKind = d.toBuild ? 'build' : 'send';
  if (d.empty || d.blockers.some((b) => b === 'mixed' || b === 'heavy'))
    return { kind, disabled: true };
  const missing =
    d.blockers.some((b) => ['depot', 'gate', 'room', 'stop', 'recipe', 'age'].includes(b)) ||
    (d.toBuild > 0 && !d.ready);
  if (missing) return { kind: d.isGoal ? 'atGoal' : 'goal', disabled: false };
  return { kind, disabled: d.refusal !== null };
}

/** The button beside the reason: where the thing that is missing is got. */
export type WayOut = 'depot' | 'track' | 'station' | 'workshop';

export function wayOut(blockers: readonly string[], noGateTrack: boolean): WayOut | null {
  if (blockers.includes('depot')) return 'depot';
  if (blockers.includes('gate') || blockers.includes('room') || noGateTrack) return 'track';
  if (blockers.includes('stop')) return 'station';
  if (blockers.includes('recipe')) return 'workshop';
  return null;
}

/** Days until every short good is there: 0 with none short, null when one is not coming. */
export function daysToEnough(days: readonly (number | null)[]): number | null {
  let most = 0;
  for (const d of days) {
    if (d === null) return null;
    most = Math.max(most, d);
  }
  return most;
}

/** The stations on a depot's rails, as its footer counts them: not the depot itself. */
export function otherStops(depot: { id: number }, served: readonly { id: number }[]) {
  return served.filter((s) => s.id !== depot.id).length;
}

/** While the draft is the game's suggestion, an engine chosen takes the suggested one's place. */
export function replacesSuggested(suggested: boolean, loco: boolean, adding: boolean) {
  return suggested && loco && adding;
}

/** How long the build moment runs, ms: shorter once it has been seen twice, a still when asked. */
export function momentMs(seen: number, reduced: boolean): number {
  if (reduced) return 500;
  return seen < 2 ? 1600 : 700;
}

/**
 * The saved consists with this one in: under a name already there it takes that one's place. Null
 * when the list is full.
 */
export function keptSaved<G extends { name?: string }>(
  saved: readonly G[],
  goal: G,
  max: number,
): G[] | null {
  const at = saved.findIndex((s) => s.name === goal.name);
  if (at >= 0) return saved.map((s, i) => (i === at ? goal : s));
  return saved.length >= max ? null : [...saved, goal];
}

/** The first `name(n)` no saved consist has. */
export function freeName(saved: readonly { name?: string }[], name: (n: number) => string): string {
  let n = 1;
  while (saved.some((s) => s.name === name(n))) n++;
  return name(n);
}
