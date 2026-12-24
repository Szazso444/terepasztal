/**
 * What the goal card and the reward card show, worked out from the train loop's desk as plain data,
 * so it is tested under Node. The drawing is `goalCard.ts` and `rewardCard.ts`.
 */
import type { Cost } from '../data/content';
import { itemDef, itemKind, locoDef, wagonDef } from '../gacha/items';
import type { DrawOff } from '../gacha/crafting';
import { consistGauge } from '../sim/compat';
import { cargoWord } from '../sim/cargo';
import { chipToken, linkToken } from '../sim/chipToken';
import type { GoalStep } from '../sim/goalSteps';
import { stationDef, STATION_DEFS } from '../sim/stations';
import type { Blocker, GoalPlan, GoalRow, TrainGoal } from '../sim/trainGoal';
import type { TrainReward } from '../sim/trainReward';
import { STR } from '../strings';
import { fmtInt, fmtMoney } from './numberFormat';
import type { AdviceAct, AdviceWords } from './adviceLine';
import { costRich } from './resTokens';
import type { SendStep } from './sendView';

/** Vehicles of one model that stand side by side in the strip. */
export interface ConsistCell {
  defId: string;
  /** still to be built */
  ghost: boolean;
  count: number;
}

/** The consist as a strip: engines, then wagons; of each model the owned copies stand first. */
export function consistCells(goal: TrainGoal, toBuild: readonly string[]): ConsistCell[] {
  const owned = new Map<string, number>();
  const all = [...goal.locos, ...goal.wagons];
  for (const id of all) owned.set(id, (owned.get(id) ?? 0) + 1);
  for (const id of toBuild) owned.set(id, (owned.get(id) ?? 0) - 1);
  const cells: ConsistCell[] = [];
  for (const defId of all) {
    const left = owned.get(defId) ?? 0;
    owned.set(defId, left - 1);
    const ghost = left <= 0;
    const last = cells[cells.length - 1];
    if (last && last.defId === defId && last.ghost === ghost) last.count++;
    else cells.push({ defId, ghost, count: 1 });
  }
  return cells;
}

export const MAX_ROWS = 4;

export interface Materials {
  /** the short materials, the biggest gap first, at most `MAX_ROWS` */
  rows: GoalRow[];
  /** further short ones */
  more: number;
  /** those that are all there */
  done: GoalRow[];
}

export function materials(plan: Pick<GoalPlan, 'rows'>): Materials {
  const short = plan.rows.filter((r) => r.short > 0);
  return {
    rows: short.slice(0, MAX_ROWS),
    more: Math.max(0, short.length - MAX_ROWS),
    done: plan.rows.filter((r) => r.short <= 0),
  };
}

export interface Delivery {
  id: string;
  /** whole units more than at the last look */
  added: number;
  /** the row has just filled */
  filled: boolean;
}

/**
 * What has come in since the last look (`have` by resource id) for the materials still short then.
 * A material not seen before says nothing: it was not being waited for.
 */
export function deliveries(
  before: ReadonlyMap<string, number>,
  rows: readonly GoalRow[],
): Delivery[] {
  const out: Delivery[] = [];
  for (const r of rows) {
    const had = before.get(r.id);
    if (had === undefined || had >= r.need) continue;
    const added = Math.floor(r.have) - Math.floor(had);
    const filled = r.have >= r.need;
    if (added > 0 || filled) out.push({ id: r.id, added: Math.max(0, added), filled });
  }
  return out;
}

/** Of what a train set down, how much the goal still lacked before it came. */
export function goalShare(
  units: Readonly<Record<string, number>>,
  rows: readonly GoalRow[],
): { id: string; units: number; share: number }[] {
  return rows.flatMap((r) => {
    const n = units[r.id] ?? 0;
    const before = Math.max(0, Math.floor(r.have) - n);
    const share = Math.min(n, Math.max(0, Math.ceil(r.need) - before));
    return share > 0 ? [{ id: r.id, units: n, share }] : [];
  });
}

/** The key a goal is remembered by: the vehicles, whatever their order, and whose place it takes. */
export function goalKey(goal: TrainGoal): string {
  const key = [...goal.locos].sort().join() + '|' + [...goal.wagons].sort().join();
  return goal.replaces === undefined ? key : `${key}|${goal.replaces}`;
}

/** What two consists are compared by. */
export interface ConsistFigures {
  capacity: number;
  speed: number;
  power: number;
}

export function figures(goal: Pick<TrainGoal, 'locos' | 'wagons'>): ConsistFigures {
  return {
    capacity: goal.wagons.reduce((a, id) => a + wagonDef(id).capacity, 0),
    speed: Math.max(0, ...goal.locos.map((id) => locoDef(id).speed)),
    power: goal.locos.reduce((a, id) => a + locoDef(id).power, 0),
  };
}

/** What the new train does better than the old one, as one short phrase: the load first. */
export function swapGain(before: ConsistFigures, after: ConsistFigures): string {
  const S = STR.goalCard;
  const pct = (a: number, b: number) => (a > 0 ? Math.round((b / a - 1) * 100) : 0);
  const load = pct(before.capacity, after.capacity);
  if (load > 0) return S.gainLoad(load);
  const speed = pct(before.speed, after.speed);
  if (speed > 0) return S.gainSpeed(speed);
  const power = pct(before.power, after.power);
  if (power > 0) return S.gainPower(power);
  return S.gainNone;
}

/** What a press on the card's button or its small second does. */
export type CardDo = { act: AdviceAct } | 'send' | 'layLoop';

export interface CardButton {
  label: string;
  press: CardDo;
  disabled?: boolean;
}

/** The card's one sentence, its one button and the small second one. */
export interface CardStep {
  text: string;
  tone: 'good' | 'wait' | 'short';
  button?: CardButton;
  second?: CardButton;
}

export interface CardInput {
  /** pressed while the gate was taken: it goes once that clears */
  queued?: boolean;
  /** coal or water in trouble: said before the goal's own steps */
  trouble: AdviceWords | null;
  /** something other than material stands in the way */
  blocked: AdviceWords | null;
  ready: boolean;
  send: SendStep | null;
  /** the passing loop the game would lay */
  offer: { cost: Cost; affordable: boolean } | null;
  /** where no loop fits: the button that lays a line of its own */
  own?: AdviceWords['button'] | null;
  /** every line has its train and only that stands in the way */
  crowded: boolean;
  /** the advice for the first short material */
  advice: AdviceWords | null;
  /** the station `noStation` would place */
  stop: { defId: string; name: string };
  /** the goal takes a running train's place */
  swap: boolean;
}

function fromWords(w: AdviceWords): CardStep {
  return {
    text: w.text,
    tone: w.tone,
    ...(w.button ? { button: { label: w.button.label, press: { act: w.button.act } } } : {}),
    ...(w.second ? { second: { label: w.second.label, press: { act: w.second.act } } } : {}),
  };
}

/** Track in one press where the game can lay it, else the track tool at the gate. */
function trackButton(goal: TrainGoal, depotId: number, cls: string, names: BlockerNames) {
  const line = names.gateLine?.(goal);
  return line?.affordable
    ? { label: STR.sendStep.layLineFor(costRich(line.cost)), act: { kind: 'layLine' as const } }
    : { label: STR.goalCard.trackButton, act: { kind: 'track' as const, depotId, cls } };
}

/**
 * Out of a jam no loop fits into: a line of the train's own, its station where rails for it lie,
 * else those rails in one press. Null where the ground gives neither.
 */
export function ownLineButton(goal: TrainGoal, depotId: number, cls: string, names: BlockerNames) {
  if (!names.needsTrack?.(goal)) {
    const stop = names.stop(goal);
    if (stop.at)
      return {
        label: STR.sendStep.place(stop.name),
        act: { kind: 'build' as const, maker: 'station' as const, defId: stop.defId, at: stop.at },
      };
  }
  const line = trackButton(goal, depotId, cls, names);
  return line.act.kind === 'layLine' ? line : null;
}

const placeOf = (p?: { x: number; y: number; rot: number } | null) =>
  p ? { at: { x: p.x, y: p.y }, rot: p.rot } : {};

const depotLink = (id: number, names: BlockerNames) =>
  linkToken('station', id, names.station(id)?.name ?? '');

/** What a station would give the train to carry, and the station: "[stone] ← Quarry". */
function stopWords(defId: string, goal?: TrainGoal): string {
  const def = stationDef(defId);
  const takes = goal && new Set(goal.wagons.flatMap((id) => wagonDef(id).accepts ?? []));
  const goods = def.produces.filter((p) => p.level === 1 && (!takes || takes.has(p.cargo)));
  const icons = goods.map((p) => chipToken({ id: p.cargo, amount: '', short: false })).join(' ');
  return STR.supply.makes(icons, linkToken('stationDef', defId, def.name));
}

/** The last step: the train can be built, what is in the way of it rolling out. */
function sendingStep(i: CardInput): CardStep {
  const S = STR.sendStep;
  const go = i.swap ? STR.goalCard.buildAndSwap : STR.goalCard.buildAndSend;
  const { send } = i;
  const plain: CardStep = { text: '', tone: 'good', button: { label: go, press: 'send' } };
  if (!send) return plain;
  const { depot, cls } = send;
  switch (send.kind) {
    case 'ready':
      return send.insteadOf ? { ...plain, text: S.elsewhere(depot.name) } : plain;
    case 'jam':
      return {
        text: S.jam,
        tone: 'wait',
        button: i.offer
          ? {
              label: S.layLoopFor(costRich(i.offer.cost)),
              press: 'layLoop',
              disabled: !i.offer.affordable,
            }
          : i.own
            ? { label: i.own.label, press: { act: i.own.act } }
            : { label: S.layLoop, press: { act: { kind: 'loop', depotId: depot.id, cls } } },
        ...(i.ready ? { second: { label: S.sendAnyway, press: 'send' as const } } : {}),
      };
    case 'busy':
      // pressed once, it goes by itself when the gate clears
      return i.queued
        ? { text: S.queued, tone: 'good', button: { label: go, press: 'send', disabled: true } }
        : { text: S.busy, tone: 'wait', button: { label: go, press: 'send' } };
    case 'noStation':
      return {
        text: stopWords(i.stop.defId),
        tone: 'short',
        button: {
          label: S.place(i.stop.name),
          press: { act: { kind: 'build', maker: 'station', defId: i.stop.defId } },
        },
      };
    case 'noTrack':
    case 'noWay':
      return {
        text: send.kind === 'noTrack' ? S.noTrack : S.noWay,
        tone: 'short',
        button: {
          label: STR.goalCard.trackButton,
          press: { act: { kind: 'track', depotId: depot.id, cls } },
        },
      };
  }
}

/** The one next thing the card says and offers; null when there is nothing to do but wait. */
export function cardStep(i: CardInput): CardStep | null {
  const loopFirst = i.crowded && !!i.offer && i.send?.kind === 'jam';
  if (i.trouble) {
    const step = fromWords(i.trouble);
    // a train that could roll out all the same stays one small press away
    if (i.ready && i.send?.kind === 'ready')
      step.second = {
        label: i.swap ? STR.goalCard.buildAndSwap : STR.goalCard.buildAndSend,
        press: 'send',
      };
    return step;
  }
  if (i.ready || loopFirst) return sendingStep(i);
  if (i.blocked) {
    const step = fromWords(i.blocked);
    if (i.crowded && i.send?.kind === 'jam') {
      const { depot, cls } = i.send;
      step.second = {
        label: i.own?.label ?? STR.sendStep.layLoop,
        press: { act: i.own?.act ?? { kind: 'loop', depotId: depot.id, cls } },
      };
    } else {
      // material is gathered meanwhile: the last of it bought, else what the advice does
      const way = i.advice?.second ?? i.advice?.button;
      if (way && way.act.kind !== 'show')
        step.second = { label: way.label, press: { act: way.act } };
    }
    return step;
  }
  return i.advice ? fromWords(i.advice) : null;
}

/** The depot the build menu offers for a gauge. */
export function depotDefId(gauge: string): string {
  return (
    STATION_DEFS.find((d) => d.depot && (d.gauge ?? 'regular') === gauge)?.id ?? STATION_DEFS[0].id
  );
}

/** What the words of a blocker are filled in from. */
export interface BlockerNames {
  age(tier: number): string;
  station(id: number): { name: string; x: number; y: number } | null;
  /** how a recipe is come by now: the draw's price, or why none can be made */
  recipe(defId: string): {
    off: DrawOff | null;
    price: number;
    free: boolean;
    /** the money there is for it */
    have?: number;
    /** spare goods that would pay for it, or for a part of it */
    sale?: { good: string; units: number; money: number } | null;
  };
  /** a station worth putting on the goal's line */
  stop(goal: TrainGoal): { defId: string; name: string; at?: { x: number; y: number } };
  /** where a further depot would stand well */
  depotSpot?(defId: string): { x: number; y: number; rot: number } | null;
  /** every line out of the depot has its train: a new one needs track out of a free gate */
  needsTrack?(goal: TrainGoal): boolean;
  /** the track the game would lay for it in one press, and its price; null when it cannot */
  gateLine?(goal: TrainGoal): { cost: Cost; affordable: boolean } | null;
  /** the name of a track line */
  line(cls: string): string;
}

const BLOCKER_ORDER: Blocker['kind'][] = [
  'mixed',
  'recipe',
  'age',
  'depot',
  'gate',
  'room',
  'stop',
  'yard',
  'heavy',
];

/** The blocker a step stands for; the materials have their own rows. */
export function stepBlocker(step: GoalStep): Blocker | null {
  switch (step.kind) {
    case 'recipe':
      return { kind: 'recipe', defId: step.defId };
    case 'depot':
      return { kind: 'depot', gauge: step.gauge };
    case 'track':
      return step.depotId === null
        ? { kind: 'depot', gauge: step.gauge }
        : (step.short ?? { kind: 'gate', depotId: step.depotId });
    case 'stop':
      return step.depotId === null
        ? null
        : { kind: 'stop', depotId: step.depotId, ...(step.own ? { own: true } : {}) };
    case 'materials':
      return null;
  }
}

/** The one next step when something other than material stands in the way; null when nothing does. */
export function blockerWords(
  goal: TrainGoal,
  plan: Pick<GoalPlan, 'blockers'>,
  names: BlockerNames,
): AdviceWords | null {
  const S = STR.goalCard;
  const depotButton = { label: S.openDepot, act: { kind: 'depot' as const } };
  const b = [...plan.blockers].sort(
    (x, y) => BLOCKER_ORDER.indexOf(x.kind) - BLOCKER_ORDER.indexOf(y.kind),
  )[0];
  if (!b) {
    return goal.locos.length ? null : { text: S.noEngine, tone: 'wait', button: depotButton };
  }
  switch (b.kind) {
    case 'mixed':
      return { text: S.mixed, tone: 'short', button: depotButton };
    case 'recipe': {
      const name = linkToken('vehicle', b.defId, itemDef(b.defId).name);
      const how = names.recipe(b.defId);
      if (how.off === 'funds')
        return {
          text: S.recipeCost(
            name,
            how.have === undefined
              ? fmtMoney(how.price)
              : `${fmtInt(Math.max(0, how.have))}/${fmtMoney(how.price)}`,
          ),
          tone: 'wait',
          ...(how.sale
            ? {
                button: {
                  label: STR.supply.sell(
                    chipToken({ id: how.sale.good, amount: fmtInt(how.sale.units), short: false }),
                    fmtMoney(how.sale.money),
                  ),
                  act: { kind: 'sell' as const, good: how.sale.good, units: how.sale.units },
                },
              }
            : {}),
        };
      const draw = how.off === null;
      return {
        text: how.off === 'pending' ? S.cardsWait : S.drawRecipe(name),
        tone: 'short',
        button: draw
          ? {
              label: how.free ? S.drawFree : S.drawFor(fmtMoney(how.price)),
              act: { kind: 'draw', defId: b.defId },
            }
          : { label: how.off === 'pending' ? S.seeCards : S.toWorkshop, act: { kind: 'workshop' } },
      };
    }
    case 'age':
      return {
        text: S.waitsForAge(
          linkToken('vehicle', b.defId, itemDef(b.defId).name),
          names.age(b.tier),
        ),
        tone: 'wait',
      };
    case 'depot': {
      const defId = depotDefId(b.gauge);
      const name = stationDef(defId).name;
      return {
        text: S.needsDepot(linkToken('stationDef', defId, name)),
        tone: 'short',
        button: {
          label: STR.supply.buildNamed(name),
          act: { kind: 'build', maker: 'station', defId, ...placeOf(names.depotSpot?.(defId)) },
        },
      };
    }
    case 'gate': {
      const d = names.station(b.depotId);
      const gauge = consistGauge([...goal.locos, ...goal.wagons].map(itemDef));
      const g = gauge && gauge !== 'mixed' ? gauge : 'regular';
      // the smallest line of the gauge
      const cls = g === 'regular' ? 'branch' : g;
      return {
        text: S.layTrack(names.line(cls), d ? linkToken('station', b.depotId, d.name) : ''),
        tone: 'short',
        button: trackButton(goal, b.depotId, cls, names),
      };
    }
    case 'room': {
      const gauge = consistGauge([...goal.locos, ...goal.wagons].map(itemDef));
      const cls = gauge === 'narrow' || gauge === 'maglev' ? gauge : 'branch';
      return {
        text: S.longTrack(b.tiles),
        tone: 'short',
        button: trackButton(goal, b.depotId, cls, names),
      };
    }
    case 'stop': {
      if (names.needsTrack?.(goal)) {
        const gauge = consistGauge([...goal.locos, ...goal.wagons].map(itemDef));
        const cls = gauge === 'narrow' || gauge === 'maglev' ? gauge : 'branch';
        return {
          text: `${depotLink(b.depotId, names)} · ${STR.sendStep.ownTrack}`,
          tone: 'short',
          button: trackButton(goal, b.depotId, cls, names),
        };
      }
      const stop = names.stop(goal);
      return {
        // the depot is a link: a click shows whose gate it is
        text: `${depotLink(b.depotId, names)} → ${stopWords(stop.defId, goal)}`,
        tone: 'short',
        button: {
          label: STR.sendStep.place(stop.name),
          act: {
            kind: 'build',
            maker: 'station',
            defId: stop.defId,
            ...(stop.at ? { at: stop.at } : {}),
          },
        },
      };
    }
    case 'yard': {
      const name = stationDef(b.defId).name;
      const gauge = consistGauge([...goal.locos, ...goal.wagons].map(itemDef));
      const cls = gauge === 'narrow' || gauge === 'maglev' ? gauge : 'branch';
      // no ground for it along these rails: they are run on to some
      const rails =
        !stationDef(b.defId).depot && names.needsTrack?.(goal)
          ? trackButton(goal, b.depotId, cls, names)
          : null;
      if (rails)
        return {
          text: S.oneMoreYard(linkToken('stationDef', b.defId, name)),
          tone: 'short',
          button: rails,
        };
      return {
        text: S.oneMoreYard(linkToken('stationDef', b.defId, name)),
        tone: 'short',
        button: {
          label: STR.sendStep.place(name),
          act: {
            kind: 'build',
            maker: 'station',
            defId: b.defId,
            ...(stationDef(b.defId).depot
              ? placeOf(names.depotSpot?.(b.defId))
              : { at: names.stop(goal).at }),
          },
        },
      };
    }
    case 'heavy':
      return {
        text: S.heavy(Math.round(b.weight), Math.round(b.haul)),
        tone: 'short',
        button: depotButton,
      };
  }
}

/**
 * What a proposed train is and brings, in words: its engine, and the goods its wagons would carry
 * (of those the player's stations make, when any does), two at most.
 */
export function changeLine(
  goal: TrainGoal,
  owned: ReadonlySet<string>,
  biggest: number,
  wish = false,
  made: ReadonlySet<string> = new Set(),
): { engine: string; brings: string } {
  const S = STR.sendStep;
  const room = goal.wagons.reduce((a, id) => a + wagonDef(id).capacity, 0);
  const takes = [...new Set(goal.wagons.flatMap((id) => wagonDef(id).accepts ?? []))];
  const here = takes.filter((c) => made.has(c));
  const goods = (here.length ? here : takes).slice(0, 2).map(cargoWord).join(S.or);
  const fresh = goal.locos.find((id) => itemKind(id) === 'loco' && !owned.has(id));
  const name = itemDef(fresh ?? goal.locos[0]).name;
  const engine = fresh ? S.newEngineNamed(name) : S.engineNamed(name);
  if (fresh && wish) return { engine, brings: STR.goalCard.needsRecipe };
  const brings =
    biggest > 0 && room > biggest
      ? S.bringsMore(room, goods, room - biggest)
      : S.brings(room, goods);
  return { engine, brings };
}

export const REWARD_MS = 12000;
export const REWARD_SHORT_MS = 6000;

export interface RewardView {
  /** whole units of each good set down; passengers too */
  units: Record<string, number>;
  money: number;
  before: number;
  after: number;
  /** the longer of the two bars */
  top: number;
  /** from the third reward on: smaller, and gone sooner */
  short: boolean;
  ms: number;
}

/** `seen` is how many rewards have been shown before this one. */
export function rewardView(
  r: Pick<TrainReward, 'units' | 'money' | 'perDayBefore' | 'perDayAfter'>,
  seen: number,
): RewardView {
  const units = Object.fromEntries(
    Object.entries(r.units)
      .map(([k, v]) => [k, Math.floor(v)] as const)
      .filter(([, v]) => v > 0),
  );
  const before = Math.round(r.perDayBefore);
  const after = Math.round(r.perDayAfter);
  const short = seen >= 2;
  return {
    units,
    money: Math.round(r.money),
    before,
    after,
    top: Math.max(1, before, after),
    short,
    ms: short ? REWARD_SHORT_MS : REWARD_MS,
  };
}
