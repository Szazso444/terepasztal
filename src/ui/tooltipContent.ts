/**
 * The content of the hover tooltips (#337): one pure function for each, from a plain snapshot of
 * what it shows to a `TipDoc` (tooltipDoc.ts). `src/game.ts` fills the snapshots (#361); nothing
 * here reads the simulation, so Node tests run these on literals. The tile tooltip has its own file,
 * tileTooltip.ts, which the tile redesign (#360) replaces.
 *
 * Each tooltip's lines are today's text, with every number in bold and every resource an icon with
 * its name underlined, and the biome named as a term. The resource tooltips also read the content
 * (src/data), which names what makes and uses each resource.
 */
import { content, type Cost } from '../data/content';
import { buildingAltIn, buildingRecipe } from '../sim/buildings';
import { itemDef, itemKind, locoDef, wagonDef } from '../gacha/items';
import { cargoName } from '../sim/cargo';
import { runsOn } from '../sim/compat';
import {
  MONEY_IN,
  MONEY_OUT,
  builtNet,
  netMoneyPerDay,
  type LedgerKind,
  type MoneyWindow,
} from '../sim/moneyLedger';
import type { WindowFlow } from '../sim/stores';
import { STR } from '../strings';
import type { Biome } from '../world/tiles';
import { biomeTerm } from './biomeTooltip';
import { fmtDecimal, fmtMoney } from './numberFormat';
import { offeredSwitches } from './recipeView';
import { MIN_DAYS, flowText, netPerDay, netText, netTone, perDay, rateText } from './netRate';
import { makersOf, shownCargo, takenAt, usersOf, type BuildRef } from './resourceOrder';
import { homesFrom } from './needsView';
import { hasResearch } from '../sim/researchEffects';
import { rules } from '../sim/rules';
import {
  bad,
  dim,
  fill,
  hint,
  icon,
  num,
  quiet,
  res,
  richText,
  row,
  term,
  text,
  title,
  vehicle,
  type Block,
  type Inline,
  type Parts,
  type TipDoc,
} from './tooltipDoc';

/** An upgrade under way: the level it ends at and the hours left. */
export interface WorkSnapshot {
  to: number;
  hoursLeft: number;
  /** a construction site: the units of material still to come, in place of the hours */
  unitsLeft?: number;
  /** a construction site: what it waits for (`siteWaitsLine`); absent once nothing is short */
  waits?: string;
}

/** A station the pointer is on in the field. */
export interface StationSnapshot {
  name: string;
  level: number;
  work: WorkSnapshot | null;
  /** everything in storage (shown rounded down) */
  stored: number;
  capacity: number;
  /** the biome of the station's own tile */
  biome: Biome;
  /**
   * Units a week a station makes at level 1 on plenty of ground under the tuning in force
   * (`weeklyOutput(1, 1)` in src/sim/stations.ts, worked out where the snapshot is built). The
   * station tooltips the biome's terms open print it as given.
   */
  weeklyAtLevel1: number;
}

/**
 * What a works is doing. `BuildingPanel.statusKind` reads it from the building; the tooltip words
 * it from `STR`, with a starved works's missing input as a resource.
 */
export type WorksStatus =
  | { kind: 'running' | 'full' | 'closed' }
  /** it leaves its input to the player's next train */
  | { kind: 'goal' }
  /** it stands out of every store's reach (`range` tiles), so nothing can feed it */
  | { kind: 'noStore'; range: number }
  | {
      kind: 'starved';
      /** the cargo id of the primary input it is short of (`missingInput`), null if none is found */
      missing: string | null;
    };

/** A works (a building that makes goods). */
export interface WorksSnapshot {
  name: string;
  /** what it turns into what (`BuildingDef.recipe`), and the inputs it falls back on (`altIn`) */
  recipe: { in: Cost; out: Cost };
  altIn?: Cost;
  /** a Laboratory: it makes nothing, so it has no recipe, status or rate to show */
  laboratory?: boolean;
  /** what it is doing (`BuildingPanel.statusKind`) */
  status: WorksStatus;
  work: WorkSnapshot | null;
  /** units a week now */
  rate: number;
}

/** A train, from the field or the overview. */
export interface TrainSnapshot {
  name: string;
  /** the key of `STR.depot.state` */
  state: string;
  /** held up behind another train (read only while the train is moving) */
  blocked: boolean;
  /** the name of the station it heads for, if it has a route */
  next: string | null;
  /** units aboard */
  cargo: number;
  /** hauled weight and engine power, in tonnes */
  weight: number;
  power: number;
}

/** What the overview picked under the pointer. */
export type PickSnapshot =
  | { kind: 'station'; name: string; level: number; stored: number; capacity: number }
  | ({ kind: 'train' } & TrainSnapshot)
  /** a station or train that is gone */
  | { kind: 'gone'; of: 'station' | 'train'; id: number };

/** An uncharted chunk the overview points at. */
export interface ChunkSnapshot {
  price: number;
  /** free tiles of harvested ground on it, by the good made of them (`freeGround`) */
  ground?: readonly { good: string; tiles: number }[];
}

/**
 * A resource on the resource bar: a cargo id, `power`, `money` or `population`. For money `have` is
 * the funds; for population the people; for passengers those waiting at the stations. Only what
 * the game counts is given: funds and passengers have no flows, population has `eats` instead.
 */
export interface ResourceSnapshot {
  id: string;
  have: number;
  /** `Infinity`: no cap, and the tooltip leaves it out */
  cap: number;
  /** what every store holds together; absent for what no store keeps */
  total?: number;
  /** the name of the store the bar shows; absent for what no store keeps */
  store?: string;
  /** units received and spent over the last week; absent where nothing counts them */
  produced?: number;
  consumed?: number;
  /** the store's book over the last days, for the rates a day (`ResourceStore.windowFlow`) */
  window?: WindowFlow;
  /** how the money moved over the last days, for the funds' net a day (`MoneyLedger`) */
  money?: MoneyWindow;
  /** food eaten per week (population) */
  eats?: number;
  /** money a game minute the good costs while it is being bought because it ran out */
  buying?: number;
  /** the age the game is in, which says which of the linked buildings are still locked */
  tier: number;
}

// ---------------------------------------------------------------- shared lines

/** A line of text out of a string from `STR`, its numbers in bold. */
export function line(s: string): Block {
  return text(...richText(s));
}

const storageLine = (stored: number, capacity: number) =>
  line(`${STR.station.storage}: ${Math.floor(stored)} / ${capacity}`);

const runningLine = (w: WorkSnapshot) =>
  line(
    w.unitsLeft === undefined
      ? STR.upgrade.running(w.to, w.hoursLeft)
      : STR.upgrade.site(w.unitsLeft),
  );

/** An upgrade under way, or a site and what it waits for. */
const workLines = (w: WorkSnapshot): Block[] => [
  runningLine(w),
  ...(w.waits ? [line(w.waits)] : []),
];

/** What a works is doing: a starved one names the input it waits for as a resource. */
function statusLine(s: WorksStatus): Block {
  switch (s.kind) {
    case 'closed':
      return line(STR.upgrade.closed);
    case 'full':
      return line(STR.building.full);
    case 'goal':
      return line(STR.building.goal);
    case 'running':
      return line(STR.building.running);
    case 'noStore':
      return line(STR.stores.noStoreNear(s.range));
    case 'starved':
      return text(
        ...fill(STR.building.waiting, {
          res: s.missing ? res(s.missing) : STR.building.unknownInput,
        }),
      );
  }
}

// ---------------------------------------------------------------- the tooltips

/** A station in the field: its level, an upgrade under way, its storage, then its biome. */
export function stationTip(s: StationSnapshot): TipDoc {
  return [
    title(s.name),
    line(STR.station.level(s.level)),
    // a site is not closed for an upgrade: it is a place not built yet
    ...(s.work
      ? [
          ...(s.work.unitsLeft === undefined && !hasResearch('open_during_works')
            ? [line(STR.upgrade.closed)]
            : []),
          ...workLines(s.work),
        ]
      : []),
    storageLine(s.stored, s.capacity),
    row(STR.station.biome, biomeTerm(s.biome, s.weeklyAtLevel1)),
  ];
}

/** A works: its recipe, its status, an upgrade under way, its rate. */
export function worksTip(w: WorksSnapshot): TipDoc {
  const { altIn } = w;
  const slots = {
    input: amounts(w.recipe.in),
    alt: amounts(altIn ?? {}),
    output: amounts(w.recipe.out),
  };
  if (w.laboratory) return [title(w.name), ...(w.work ? workLines(w.work) : [])];
  return [
    title(w.name),
    text(...fill(altIn ? STR.building.recipeAlt : STR.building.recipeLine, slots)),
    ...(w.work?.unitsLeft === undefined ? [statusLine(w.status)] : []),
    ...(w.work ? workLines(w.work) : []),
    line(`${STR.building.rate}: ${STR.station.perWeek(Math.round(w.rate * 10) / 10)}`),
  ];
}

/** A train: where it is in its trip, what it carries, its weight against its power. */
export function trainTip(t: TrainSnapshot, clickHint: boolean): TipDoc {
  return [title(t.name), ...trainLines(t), ...(clickHint ? [hint(STR.train.clickHint)] : [])];
}

/** What the overview picked: a station (level, storage), a train, or a pick that is gone. */
export function pickTip(p: PickSnapshot): TipDoc {
  switch (p.kind) {
    case 'station':
      return [title(p.name), line(STR.station.level(p.level)), storageLine(p.stored, p.capacity)];
    case 'train':
      return trainTip(p, false);
    case 'gone':
      return [title(STR.overview.gone(p.of, p.id))];
  }
}

/** An uncharted chunk in the overview: its price and how to buy it. */
export function chunkTip(c: ChunkSnapshot): TipDoc {
  return [
    title(STR.overview.chunkTitle),
    ...(c.ground ?? []).map((g) => row(res(g.good), num(g.tiles))),
    ...STR.overview.chunkLines(fmtMoney(c.price)).map(line),
  ];
}

/**
 * A resource on the bar: its stock, its last week in and out (or the food its people eat), then
 * what makes it, what uses it and where trains take it, each building a term that opens
 * `buildingDefTip`, then what it is for.
 */
export function resourceTip(s: ResourceSnapshot): TipDoc {
  const have = s.id === 'money' ? fmtMoney(s.have) : Math.floor(s.have);
  const stock = Number.isFinite(s.cap) ? [num(have), ' / ', num(s.cap)] : [num(have)];
  const links = (label: string, refs: BuildRef[]): Block[] =>
    refs.length
      ? [
          row(
            label,
            refs.flatMap((r, i) => [...(i ? [', '] : []), buildingTerm(r, s.tier)]),
          ),
        ]
      : [];
  // homes use it too, from the house level that first asks for it
  const homes = homesFrom(s.id, rules.needsMul > 0);
  const works = usersOf(s.id).flatMap((r, i) => [...(i ? [', '] : []), buildingTerm(r, s.tier)]);
  const users = [
    ...works,
    ...(homes === null ? [] : [...(works.length ? [', '] : []), STR.needs.homes(homes)]),
  ];
  const needs = STR.res.needs[s.id];
  return [
    // the name is written beside the icon, so the icon reads as nothing
    title(icon(s.id, ''), resourceName(s.id)),
    row(stockLabels()[s.id] ?? STR.res.have, stock),
    // power is the grid's, whichever store the bar shows
    ...(s.store && s.id !== 'power' ? [dim(STR.res.shownStore(s.store))] : []),
    ...(s.total !== undefined && Math.floor(s.total) !== Math.floor(s.have)
      ? [dim(STR.res.allStores(Math.floor(s.total)))]
      : []),
    ...(s.window ? rateRows(s.window) : []),
    ...(s.money ? moneyRows(s.money) : []),
    ...(s.eats !== undefined
      ? [row(STR.res.eats, [num(s.eats.toFixed(1)), ' ', res('food'), ' ', STR.res.perWeek])]
      : []),
    ...(s.buying
      ? [row(STR.res.buying, num(fmtMoney(s.buying)), { tone: 'bad' }), dim(STR.res.buyingHint)]
      : []),
    ...links(STR.res.madeBy, makersOf(s.id)),
    ...(users.length ? [row(STR.res.usedBy, users)] : []),
    ...links(STR.res.takenAt, takenAt(s.id)),
    ...(needs ? [row(STR.res.neededFor, needs)] : []),
  ];
}

/**
 * A building a resource tooltip links to, as the build menu knows it: its name, its flavour, its
 * cost, its recipe if it has one, and the age it waits for while `tier` is short of it.
 */
export function buildingDefTip(ref: BuildRef, tier: number): TipDoc {
  const def = defOf(ref);
  if (!def) return [title(ref.name)];
  const recipe: Block[] = [];
  if ('recipe' in def && !def.laboratory) {
    const of = { id: def.id, level: 1 };
    const first = buildingRecipe(of);
    const altIn = buildingAltIn(of);
    recipe.push(
      row(
        STR.building.recipe,
        fill(altIn ? STR.building.recipeAlt : STR.building.recipeLine, {
          input: amounts(first.in),
          alt: amounts(altIn ?? {}),
          output: amounts(first.out),
        }),
      ),
      ...offeredSwitches(def).map((w) =>
        row(
          STR.building.recipeFrom(w.fromLevel),
          fill(STR.building.recipeLine, {
            input: amounts(w.recipe.in),
            output: amounts(w.recipe.out),
          }),
        ),
      ),
    );
  }
  return [
    title(def.name),
    ...('produces' in def && def.produces.length
      ? [
          row(
            STR.res.makes,
            def.produces
              .filter((v) => v.level === 1)
              .flatMap((v, i) => [...(i ? [' '] : []), res(v.cargo)]),
          ),
        ]
      : []),
    text(...fill(STR.build.cost('{cost}'), { cost: amounts(def.cost) })),
    ...recipe,
    ...(ref.tier > tier ? [bad(STR.build.tierLocked(ref.tier))] : []),
  ];
}

// ---------------------------------------------------------------- parts

function trainLines(t: TrainSnapshot): Block[] {
  const state = t.blocked && t.state === 'moving' ? 'held' : t.state;
  const said = richText(STR.depot.state[state] ?? state);
  return [
    text(...(t.next ? fill(STR.train.toward, { state: said, station: t.next }) : said)),
    line(STR.depot.cargo(Math.round(t.cargo))),
    line(STR.train.weightPower(Math.round(t.weight), Math.round(t.power))),
  ];
}

/** What the bar's resources that are not cargo are called; a cargo goes by its own name. */
const resourceNames = (): Record<string, string> => ({
  money: STR.res.funds,
  population: STR.res.population,
  power: STR.res.power,
});
const resourceName = (id: string) => resourceNames()[id] ?? cargoName(id);

/** The stock row's label where it is not a stockpile against its cap. */
const stockLabels = (): Record<string, string> => ({
  money: STR.res.funds,
  population: STR.res.people,
  passengers: STR.res.waiting,
});

/** A linked building: its name, opening its own tooltip. */
function buildingTerm(ref: BuildRef, tier: number): Inline {
  return term(ref.name, () => buildingDefTip(ref, tier));
}

/** The content def a link stands for. */
function defOf(ref: BuildRef) {
  const defs =
    ref.kind === 'station'
      ? content.stations.defs
      : ref.kind === 'building'
        ? content.buildings
        : content.decor;
  return defs.find((d) => d.id === ref.id);
}

/**
 * A good's rates a game day, from the book of the store the bar shows: the net first (green when it
 * gains, red when it drains), then what makes it up, then what building took today, which is no
 * part of the net. Before the first game day there is nothing to average, and it says so.
 */
export function rateRows(w: WindowFlow): Block[] {
  const net = netPerDay(w);
  if (net === null) return [row(STR.res.netDay, '—')];
  const tone = netTone(net);
  /** a line of the breakdown: signed and coloured by which way it moves the stock */
  const line = (label: string, n: number, dir: 'in' | 'out') =>
    row(label, num(flowText(perDay(n, w) ?? 0, dir)), {
      indent: true,
      tone: dir === 'in' ? 'good' : 'bad',
    });
  return [
    row(STR.res.netDay, num(netText(net)), tone === 'good' || tone === 'bad' ? { tone } : {}),
    ...(w.produced > 0 ? [line(STR.res.madeDay, w.produced, 'in')] : []),
    ...(w.trainsIn > 0 ? [line(STR.res.trainsInDay, w.trainsIn, 'in')] : []),
    ...(w.consumed > 0 ? [line(STR.res.usedDay, w.consumed, 'out')] : []),
    ...(w.trainsOut > 0 ? [line(STR.res.trainsOutDay, w.trainsOut, 'out')] : []),
    ...(w.builtToday >= 1 ? [row(STR.res.builtToday, num(Math.round(w.builtToday)))] : []),
    dim(STR.res.netWindow(fmtDecimal(Math.round(w.days * 10) / 10, 1))),
  ];
}

/**
 * The funds' rates a game day, as a good's: the net first (green when it gains, red when it
 * drains), then each kind that makes it up, then what building took, which is no part of the net.
 */
export function moneyRows(w: MoneyWindow): Block[] {
  const net = netMoneyPerDay(w, MIN_DAYS);
  if (net === null) return [row(STR.res.netDay, '—')];
  const tone = netTone(net);
  const kinds = (list: readonly LedgerKind[], dir: 'in' | 'out'): Block[] =>
    list.flatMap((k) =>
      w.by[k] > 0
        ? [
            row(STR.res.money[k], num(flowText(w.by[k] / w.days, dir)), {
              indent: true,
              tone: dir === 'in' ? 'good' : 'bad',
            }),
          ]
        : [],
    );
  const built = builtNet(w);
  return [
    row(STR.res.netDay, num(netText(net)), tone === 'good' || tone === 'bad' ? { tone } : {}),
    ...kinds(MONEY_IN, 'in'),
    ...kinds(MONEY_OUT, 'out'),
    // building is no part of the net, so it stays unsigned and plain
    ...(built > 0 ? [row(STR.res.money.build, num(rateText(built / w.days)))] : []),
    dim(STR.res.netWindow(fmtDecimal(Math.round(w.days * 10) / 10, 1))),
  ];
}

/** "30 wood, 10 stone": each amount in bold, each resource with its icon. */
export function amounts(cost: Cost): Inline[] {
  const out: Inline[] = [];
  for (const [cargo, v] of Object.entries(cost)) {
    if (v <= 0) continue;
    if (out.length) out.push(', ');
    out.push(num(Math.ceil(v)), ' ', res(cargo));
  }
  return out.length ? out : [STR.build.free];
}

/** What an engine or a wagon does, against the best the player has of its kind. */
export function vehicleTip(defId: string, owned: readonly string[]): TipDoc {
  const def = itemDef(defId);
  const mine = owned.filter((id) => itemKind(id) === itemKind(defId));
  const against = (value: number, of: (id: string) => number): Parts => {
    const best = Math.max(0, ...mine.map(of));
    const pct = best > 0 ? Math.round((value / best - 1) * 100) : 0;
    return pct ? [' ', quiet(`${pct > 0 ? '+' : '−'}${Math.abs(pct)}%`)] : [];
  };
  const head: TipDoc = [vehicle(defId), title(def.name)];
  if (itemKind(defId) === 'loco') {
    const l = locoDef(defId);
    return [
      ...head,
      row(STR.depot.speed, [
        num(l.speed.toFixed(1)),
        ...against(l.speed, (id) => locoDef(id).speed),
      ]),
      row(STR.depot.power, [num(`${l.power} t`), ...against(l.power, (id) => locoDef(id).power)]),
      dim(runsOn(l)),
    ];
  }
  const w = wagonDef(defId);
  return [
    ...head,
    ...(w.capacity
      ? [
          row(
            [num(w.capacity)],
            shownCargo(w.accepts ?? []).flatMap((c, i) => [...(i ? [' '] : []), res(c)]),
          ),
        ]
      : []),
    dim(runsOn(w)),
  ];
}
