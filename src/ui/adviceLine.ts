/**
 * The words and the one button of a supply advice (`sim/supplyAdvice.ts`), shared by the goal card,
 * the station and works panels and the top bar's tooltip, so all of them say the same thing and do
 * the same thing. The words are plain data, tested under Node; `adviceRow` and `PlaceSlot` draw them.
 */
import { buildingDef } from '../sim/buildings';
import { chipToken, linkToken } from '../sim/chipToken';
import { stationDef } from '../sim/stations';
import type { Fix, FuelTrouble, Maker, SupplyAdvice } from '../sim/supplyAdvice';
import type { TrainGoal } from '../sim/trainGoal';
import { STR } from '../strings';
import { btn, el } from './dom';
import { fmtDaysAbout, fmtDecimal, fmtInt, fmtMoney } from './numberFormat';
import { setRich } from './resIcon';
import { action, num, richText, row, text, type TipDoc } from './tooltipDoc';

/** What a button of an advice does; the panels carry it out (`AdviceDoer`). */
export type AdviceAct =
  | { kind: 'show'; maker: 'station' | 'works'; id: number; x: number; y: number }
  /** take up the tool; `at` is a place where it would serve */
  | {
      kind: 'build';
      maker: 'station' | 'works';
      defId: string;
      at?: { x: number; y: number };
      /** the way it is turned there */
      rot?: number;
    }
  | { kind: 'buy'; good: string; units: number }
  | { kind: 'sell'; good: string; units: number }
  /** buy this chunk; the camera goes to `at` on it */
  | { kind: 'land'; chunk: number; at: { x: number; y: number } }
  | { kind: 'depot' }
  | { kind: 'workshop' }
  /** give a running train the stop at this station (`TrainLoop.serve`) */
  | { kind: 'serve'; station: number }
  /** fill the dry trains from store */
  | { kind: 'refuel' }
  /** send the train the advice names, to fetch what waits */
  | { kind: 'send'; goal: TrainGoal }
  /** draw the cards this model is sure to be among */
  | { kind: 'draw'; defId: string }
  /** take up the track tool at this depot's gate */
  | { kind: 'track'; depotId: number; cls: string }
  /** lay the track the goal needs out of a free gate, in one press */
  | { kind: 'layLine' }
  /** take up the switch tool, to lay a passing loop on the line out of this depot */
  | { kind: 'loop'; depotId: number; cls: string };

export type AdviceDoer = (act: AdviceAct) => void;

export interface AdviceWords {
  text: string;
  /** green: it comes by itself; amber: something waits; red: nothing brings it yet */
  tone: 'good' | 'wait' | 'short';
  button?: { label: string; act: AdviceAct };
  /** the quiet second way beside it */
  second?: { label: string; act: AdviceAct };
}

export function defName(maker: 'station' | 'works', defId: string): string {
  return maker === 'station' ? stationDef(defId).name : buildingDef(defId).name;
}

/** "about 1.5 days": halves while it is near, whole days and hours as elsewhere. */
export function aboutDays(days: number): string {
  if (days >= 1 && days < 3) {
    const half = Math.round(days * 2) / 2;
    return STR.supply.aboutDays(fmtDecimal(half, half % 1 ? 1 : 0));
  }
  return fmtDaysAbout(days);
}

/** An amount with its icon, in a button's words. */
const unitsOf = (id: string, n: number) => chipToken({ id, amount: fmtInt(n), short: false });

const showButton = (m: Maker) => ({
  label: STR.supply.show,
  act: { kind: 'show' as const, maker: m.kind, id: m.id, x: m.x, y: m.y },
});
const depotButton = () => ({ label: STR.supply.sendTrain, act: { kind: 'depot' as const } });

/** The button that carries out a fix; none where it only has to be waited for. */
export function fixButton(fix: Fix): AdviceWords['button'] {
  switch (fix.kind) {
    case 'standing':
      // what would set it going again, else the place itself
      return (
        (fix.next && fixButton(fix.next)) ||
        (fix.why === 'full' ? depotButton() : showButton(fix.at))
      );
    case 'haul':
      return fix.send
        ? { label: STR.supply.sendTrain, act: { kind: 'send', goal: fix.send } }
        : depotButton();
    case 'serve':
      return { label: STR.supply.addStop, act: { kind: 'serve', station: fix.at.id } };
    case 'refuel':
      return { label: STR.supply.fillUp, act: { kind: 'refuel' } };
    case 'build':
      return (
        (fix.next && fixButton(fix.next)) || {
          label: STR.supply.buildNamed(defName(fix.maker, fix.defId)),
          act: { kind: 'build', maker: fix.maker, defId: fix.defId },
        }
      );
    case 'more':
      return {
        label: STR.supply.buildNamed(defName(fix.maker, fix.defId)),
        act: { kind: 'build', maker: fix.maker, defId: fix.defId },
      };
    case 'buy':
      return {
        label: STR.supply.buy(unitsOf(fix.good, fix.units), fmtMoney(fix.money)),
        act: { kind: 'buy', good: fix.good, units: fix.units },
      };
    case 'sell':
      return {
        label: STR.supply.sell(unitsOf(fix.good, fix.units), fmtMoney(fix.money)),
        act: { kind: 'sell', good: fix.good, units: fix.units },
      };
    case 'land':
      return {
        label: STR.supply.buyLand(fmtMoney(fix.money)),
        act: { kind: 'land', chunk: fix.chunk, at: fix.at },
      };
    case 'fuel':
      return fixButton(fix.next);
    case 'wait':
      return undefined;
  }
}

/** A good in a line: its icon, which opens its tooltip. */
const mark = (id: string) => chipToken({ id, amount: '', short: false });
/** An amount that is short, with its icon. */
const lacking = (id: string, n: number) =>
  chipToken({ id, amount: fmtInt(Math.ceil(n)), short: true });
const kindLink = (maker: 'station' | 'works', defId: string) =>
  linkToken(maker === 'station' ? 'stationDef' : 'worksDef', defId, defName(maker, defId));
const placeLink = (p: { id: number; name: string; kind?: 'station' | 'works' }) =>
  linkToken(p.kind ?? 'station', p.id, p.name);
const trainLink = (id: number, name: string) => linkToken('train', id, name);

/** One line about the good that is short, in icons and links, the button that does it, and the second way. */
export function adviceWords(a: SupplyAdvice): AdviceWords {
  const S = STR.supply;
  const { fix, alternative } = a;
  const good = mark(a.good);
  const button = fixButton(fix);
  const other = alternative?.kind === 'buy' && button?.act.kind !== 'buy' ? alternative : null;
  const say = (text: string, tone: AdviceWords['tone']): AdviceWords => ({
    text,
    tone,
    ...(button ? { button } : {}),
    ...(other
      ? {
          second: {
            label: S.orBuy(unitsOf(other.good, other.units), fmtMoney(other.money)),
            act: { kind: 'buy' as const, good: other.good, units: other.units },
          },
        }
      : {}),
  });
  switch (fix.kind) {
    case 'serve':
      return say(S.serve(good, placeLink(fix.at), trainLink(fix.train, fix.name)), 'wait');
    case 'refuel':
      return say(S.refuel, 'short');
    case 'fuel': {
      const fuel = mark(fix.good);
      const lead = fix.trains.length ? S.dry(fix.trains.length, fuel) : S.fuelLow(fuel);
      const { next } = fix;
      // where the button says it all, the sentence only says what is wrong
      const plain =
        next.kind === 'refuel' ||
        next.kind === 'buy' ||
        next.kind === 'more' ||
        (next.kind === 'build' && !next.lacking);
      const said = adviceWords({ ...a, good: fix.good, fix: next, alternative: undefined });
      return say(plain ? lead : `${lead} · ${said.text}`, 'short');
    }
    case 'standing': {
      const name = placeLink(fix.at);
      if (fix.why === 'input') return say(S.waitsFor(name, mark(fix.good!)), 'wait');
      if (fix.why === 'full') return say(S.full(name), 'wait');
      if (fix.why === 'noStore') return say(S.noStore(name), 'wait');
      return say(S.upgrading(name), 'wait');
    }
    case 'haul':
      return say(S.haul(good, placeLink(fix.at)), 'wait');
    case 'build': {
      const name = kindLink(fix.maker, fix.defId);
      // the button does the first thing on the way to it: the sentence says what that is for
      const lack = fix.next && Object.entries(fix.lacking ?? {})[0];
      if (lack) return say(S.needsFor(name, lacking(lack[0], lack[1])), 'short');
      const what = a.makers.length ? S.makesMore(good, name) : S.makes(good, name);
      return say(fix.store?.depot ? `${what} · ${S.besideDepot}` : what, 'short');
    }
    case 'more':
      return say(S.slow(good, kindLink(fix.maker, fix.defId)), 'wait');
    case 'land':
      return say(S.noFreeGround(good), 'short');
    case 'buy':
      return say(S.canBuy(mark(fix.good)), 'short');
    case 'sell':
      return say(S.noMoney(mark('money'), mark(fix.good)), 'short');
    case 'wait':
      return say(
        fix.days === null ? S.onItsWay(good) : S.enough(good, aboutDays(fix.days)),
        'good',
      );
  }
}

/** The fleet's fuel trouble in the same words as any other advice. */
export function fuelWords(t: FuelTrouble): AdviceWords {
  return adviceWords({
    good: t.good,
    have: 0,
    perDay: 0,
    daysLeft: null,
    makers: [],
    fix: t.fix,
  });
}

/** Whether the fix is about the station: goods to fetch from it. */
function atStation(fix: Fix, id: number): boolean {
  if ((fix.kind === 'haul' || fix.kind === 'serve') && fix.at.id === id) return true;
  return 'next' in fix && !!fix.next && atStation(fix.next, id);
}

/** A station or a works the player is looking at. */
export interface Place {
  kind: 'station' | 'works';
  /** a station's id; a works' tile key (`Maker.id`) */
  id: number;
}

/** A good the goal is short of, as `GoalPlan.rows` names it. */
export interface Short {
  id: string;
  need: number;
  short: number;
}

/**
 * The one line of a station or works panel: what the goal needs from here, and whether the place
 * holds it back or helps. Null when the place has nothing to do with what is short.
 */
export function placeWords(
  place: Place,
  short: readonly Short[],
  advise: (good: string, need: number) => SupplyAdvice,
  trouble: FuelTrouble | null = null,
): AdviceWords | null {
  const S = STR.supply;
  // coal that runs out is said where it can be fetched from
  if (trouble && place.kind === 'station' && atStation(trouble.fix, place.id))
    return fuelWords(trouble);
  for (const r of short) {
    if (r.short <= 0) continue;
    const a = advise(r.id, r.need);
    const needs = S.goalNeeds(lacking(r.id, r.short));
    const { fix } = a;
    const inner = fix.kind === 'fuel' ? fix.next : fix;
    if ((inner.kind === 'haul' || inner.kind === 'serve') && place.kind === 'station') {
      if (inner.at.id === place.id) {
        const button = fixButton(inner);
        const head =
          inner.kind === 'serve' ? S.canStop(trainLink(inner.train, inner.name)) : S.noTrainHere;
        return { text: `${head} · ${needs}`, tone: 'wait', ...(button ? { button } : {}) };
      }
    }
    const maker = a.makers.find((m) => m.kind === place.kind && m.id === place.id);
    if (!maker) continue;
    const here = fix.kind === 'standing' && fix.at.kind === place.kind && fix.at.id === place.id;
    // the camera is here already
    const offered = fixButton(fix);
    const button = offered && offered.act.kind !== 'show' ? offered : undefined;
    const say = (text: string, tone: AdviceWords['tone']): AdviceWords => ({
      text,
      tone,
      ...(button ? { button } : {}),
    });
    switch (maker.state) {
      case 'input':
        return say(
          `${here && fix.good ? S.hereWaits(mark(fix.good)) : S.hereStarved} · ${needs}`,
          'short',
        );
      case 'full':
        return say(`${S.hereFull} · ${needs}`, 'wait');
      case 'noStore':
        return say(`${S.hereNoStore} · ${needs}`, 'short');
      case 'paused':
        return say(`${S.hereUpgrading} · ${needs}`, 'wait');
      case 'running': {
        const days = fix.kind === 'wait' ? fix.days : a.daysLeft;
        return say(days === null ? needs : `${needs} · ${S.enoughShort(aboutDays(days))}`, 'good');
      }
    }
  }
  return null;
}

/** An advice inside a tooltip: its sentence, its button and the second way. */
export function adviceTip(w: AdviceWords, act: AdviceDoer): TipDoc {
  return [
    text(...richText(w.text)),
    ...(w.button ? [action(w.button.label, () => act(w.button!.act))] : []),
    ...(w.second ? [action(w.second.label, () => act(w.second!.act))] : []),
  ];
}

/**
 * The lines the top bar's tooltip adds for a good: who makes it now and how much a day, and when a
 * goal that needs it has enough.
 */
export function supplyRows(a: SupplyAdvice, short: boolean): TipDoc {
  const S = STR.supply;
  const by = new Map<string, { n: number; perDay: number }>();
  for (const m of a.makers) {
    const e = by.get(m.name) ?? { n: 0, perDay: 0 };
    by.set(m.name, { n: e.n + 1, perDay: e.perDay + m.perDay });
  }
  // stations carry their own names ("Farm Halt 2"): a long list is summed up
  const rows =
    by.size > 3
      ? [row(S.tipMakers(a.makers.length), num(S.aDay(rate(a.makers))))]
      : [...by].map(([name, e]) =>
          row(
            S.tipYours(e.n > 1 ? `${name} ×${e.n}` : name),
            e.perDay > 0 ? num(S.aDay(fmtDecimal(e.perDay, 1))) : S.stands,
            e.perDay > 0 ? {} : { tone: 'bad' },
          ),
        );
  if (short) {
    const days = a.fix.kind === 'wait' ? a.fix.days : a.daysLeft;
    // with no rate known the card says what would help; the tooltip claims nothing
    if (days !== null) rows.push(row(S.tipGoal, num(S.inDays(aboutDays(days)))));
  }
  return rows;
}

function rate(makers: readonly Maker[]) {
  return fmtDecimal(
    makers.reduce((s, m) => s + m.perDay, 0),
    1,
  );
}

/** A sentence and its button, in the colour of its tone. */
export function adviceRow(w: AdviceWords, act: AdviceDoer, cls = 'advice'): HTMLElement {
  const said = el('span', { class: 'advice-text' });
  setRich(said, w.text);
  const out = el('div', { class: `${cls} ${w.tone}` }, said);
  if (w.button) {
    const { button } = w;
    const b = btn('', () => act(button.act), 'advice-btn');
    setRich(b, button.label);
    b.dataset.k = 'advice';
    out.append(b);
  }
  if (w.second) {
    const { second } = w;
    const b = btn('', () => act(second.act), 'small advice-second');
    setRich(b, second.label);
    b.dataset.k = 'advice2';
    out.append(b);
  }
  return out;
}

/** The line's place in a panel that draws itself twice a second: drawn again only when it differs. */
export class PlaceSlot {
  readonly root = el('div', { class: 'advice-slot' });
  private said = '';

  constructor(private readonly act: AdviceDoer) {}

  show(w: AdviceWords | null) {
    const key = w ? JSON.stringify(w) : '';
    if (key === this.said) return;
    this.said = key;
    this.root.replaceChildren(...(w ? [adviceRow(w, this.act)] : []));
  }
}
