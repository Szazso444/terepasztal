/**
 * The words and the one button of a supply advice (`sim/supplyAdvice.ts`), shared by the goal card,
 * the station and works panels and the top bar's tooltip, so all of them say the same thing and do
 * the same thing. The words are plain data, tested under Node; `adviceRow` and `PlaceSlot` draw them.
 */
import { buildingDef } from '../sim/buildings';
import { cargoWord } from '../sim/cargo';
import { stationDef } from '../sim/stations';
import type { Fix, Maker, SupplyAdvice } from '../sim/supplyAdvice';
import { STR } from '../strings';
import { btn, el } from './dom';
import { fmtDaysAbout, fmtDecimal, fmtMoney } from './numberFormat';
import { setRich } from './resIcon';
import { num, row, type TipDoc } from './tooltipDoc';

/** What a button of an advice does; the panels carry it out (`AdviceDoer`). */
export type AdviceAct =
  | { kind: 'show'; maker: 'station' | 'works'; id: number; x: number; y: number }
  | { kind: 'build'; maker: 'station' | 'works'; defId: string }
  | { kind: 'buy'; good: string; units: number }
  | { kind: 'sell'; good: string; units: number }
  | { kind: 'depot' }
  | { kind: 'workshop' }
  /** draw the cards this model is sure to be among */
  | { kind: 'draw'; defId: string }
  /** take up the track tool at this depot's gate */
  | { kind: 'track'; depotId: number; cls: string }
  /** take up the switch tool, to lay a passing loop on the line out of this depot */
  | { kind: 'loop'; depotId: number; cls: string };

export type AdviceDoer = (act: AdviceAct) => void;

export interface AdviceWords {
  text: string;
  /** green: it comes by itself; amber: something waits; red: nothing brings it yet */
  tone: 'good' | 'wait' | 'short';
  button?: { label: string; act: AdviceAct };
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
      return depotButton();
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
        label: STR.supply.buy(fix.units, fmtMoney(fix.money)),
        act: { kind: 'buy', good: fix.good, units: fix.units },
      };
    case 'sell':
      return {
        label: STR.supply.sell(fix.units, cargoWord(fix.good), fmtMoney(fix.money)),
        act: { kind: 'sell', good: fix.good, units: fix.units },
      };
    case 'fuel':
      return fixButton(fix.next);
    case 'serve':
    case 'refuel':
    case 'wait':
      return undefined;
  }
}

const goodWord = (good: string) => cargoWord(good);
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** One sentence about the good that is short, and the button that does it. */
export function adviceWords(a: SupplyAdvice): AdviceWords {
  const S = STR.supply;
  const { fix } = a;
  const good = goodWord(a.good);
  const button = fixButton(fix);
  const say = (text: string, tone: AdviceWords['tone']): AdviceWords => ({
    text,
    tone,
    ...(button ? { button } : {}),
  });
  switch (fix.kind) {
    case 'serve':
      return say(S.serve(capital(good), fix.at.name, fix.name), 'wait');
    case 'refuel':
      return say(S.refuel, 'short');
    case 'fuel': {
      const said = adviceWords({ ...a, good: fix.good, fix: fix.next });
      const lead = fix.trains.length ? S.dry(goodWord(fix.good)) : S.fuelLow(goodWord(fix.good));
      return { ...said, text: `${lead} ${said.text}`, tone: 'short' };
    }
    case 'standing': {
      const name = fix.at.name;
      if (fix.why === 'input') return say(S.waitsFor(name, goodWord(fix.good!)), 'wait');
      if (fix.why === 'full') return say(S.full(name), 'wait');
      if (fix.why === 'noStore') return say(S.noStore(name), 'wait');
      return say(S.upgrading(name), 'wait');
    }
    case 'haul':
      return say(S.haul(capital(good), fix.at.name), 'wait');
    case 'build': {
      const what = a.makers.length
        ? S.buildAnother(defName(fix.maker, fix.defId), good)
        : S.nothingMakes(good, defName(fix.maker, fix.defId));
      return say(fix.store?.depot ? `${what} ${S.besideDepot}` : what, 'short');
    }
    case 'more':
      return say(S.slow(capital(good), defName(fix.maker, fix.defId)), 'wait');
    case 'buy':
      return say(S.canBuy(capital(goodWord(fix.good))), 'short');
    case 'sell':
      return say(S.noMoney(goodWord(fix.good)), 'short');
    case 'wait':
      return say(
        fix.days === null
          ? S.onItsWay(capital(good))
          : S.enough(capital(good), aboutDays(fix.days)),
        'good',
      );
  }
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
): AdviceWords | null {
  const S = STR.supply;
  for (const r of short) {
    if (r.short <= 0) continue;
    const a = advise(r.id, r.need);
    const good = goodWord(r.id);
    const needs = S.goalNeeds(Math.ceil(r.short), good);
    const { fix } = a;
    if (fix.kind === 'haul' && place.kind === 'station' && fix.at.id === place.id)
      return { text: `${S.noTrainHere} ${needs}`, tone: 'wait', button: depotButton() };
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
          `${here && fix.good ? S.hereWaits(goodWord(fix.good)) : S.hereStarved} ${needs}`,
          'short',
        );
      case 'full':
        return say(`${S.hereFull} ${needs}`, 'wait');
      case 'noStore':
        return say(`${S.hereNoStore} ${needs}`, 'short');
      case 'paused':
        return say(`${S.hereUpgrading} ${needs}`, 'wait');
      case 'running': {
        const days = fix.kind === 'wait' ? fix.days : a.daysLeft;
        const head = S.helps(good, Math.ceil(r.short));
        return say(days === null ? head : `${head} ${S.enoughShort(aboutDays(days))}`, 'good');
      }
    }
  }
  return null;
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
    const b = btn(button.label, () => act(button.act), 'advice-btn');
    b.dataset.k = 'advice';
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
