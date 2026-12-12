import { eventBanner, paintedBannerUrl } from '../art/eventBanners';
import type { EventDef, SituationDef } from '../data/content';
import { sfx } from '../engine/audio';
import { STR } from '../strings';
import { el } from './dom';
import { approachCards, cardOfKey, eventCards, stageCards, type ChoiceCard } from './eventCards';
import { eventIcon, type EventIconName } from './eventIcons';
import { eventTexts, eventTitle, situationTexts, type EffectChip } from './eventView';
import { keyBadge } from './kit';
import type { Screen } from './modal';

/**
 * A digit pressed this soon after the pop-up came up was meant for the build bar, which picks its
 * pieces with the same keys: it is dropped.
 */
const KEY_GRACE_MS = 600;

export const iconSpan = (id: EventIconName, cls: string) => {
  const e = el('span', { class: cls });
  e.innerHTML = eventIcon(id);
  return e;
};

/** The picture across the top: the painted one when there is one, else the drawn scene. */
export function banner(id: string): HTMLElement {
  const e = el('div', { class: 'ev-banner' });
  const url = paintedBannerUrl(id);
  if (url) e.append(el('img', { src: url, alt: '' }));
  else e.innerHTML = eventBanner(id);
  return e;
}

/** Effects as icons with their numbers, each in its tone. */
export const chipSpans = (chips: readonly EffectChip[]) =>
  chips.map((x) => el('span', { class: `ev-chip ${x.tone}` }, iconSpan(x.icon, 'ev-ic'), x.text));

/** One choice as a button: its picture, label and effects, and `badge` at its end. */
export function cardButton(
  c: ChoiceCard,
  onPick: () => void,
  badge: HTMLElement | null,
): HTMLButtonElement {
  const b = el(
    'button',
    { class: 'ev-card', type: 'button' },
    iconSpan(c.icon, 'ev-pic'),
    el(
      'span',
      { class: 'ev-main' },
      el('b', { text: c.label }),
      el('span', { class: 'ev-chips' }, ...chipSpans(c.chips)),
      c.reason ? el('span', { class: 'ev-why', text: c.reason }) : null,
    ),
    badge,
  );
  b.disabled = c.reason !== null;
  b.addEventListener('click', (e) => {
    e.stopPropagation();
    onPick();
  });
  return b;
}

/** A situation's progress, 0 to 100, with a mark at each stage; `lit` of them are reached. */
export function progressTrack(def: SituationDef, progress: number, lit: number): HTMLElement {
  const at = (v: number) => `left:${Math.min(100, Math.max(0, v))}%`;
  return el(
    'div',
    { class: 'ev-track' },
    el('div', { class: 'ev-fill', style: `width:${Math.min(100, Math.max(0, progress))}%` }),
    ...def.stages.map((s, i) => {
      const mark = iconSpan('flag', i < lit ? 'ev-mark lit' : 'ev-mark');
      mark.setAttribute('style', at(s.at));
      return mark;
    }),
  );
}

/**
 * The choice pop-up of an event or a situation: a picture, the text, and one card per choice with
 * its icon and what it does. A card that cannot be picked is greyed and says why. Keys 1 to 9 pick
 * a card by its number. It leaves the build tool in the player's hand, and nothing but a choice
 * closes it. The game opens it and answers `onChoose`.
 */
export class EventPopup implements Screen {
  readonly id = 'event-popup';
  readonly frameSize = 'S';
  readonly keepsTool = true;
  /** the event stays open until it is answered, so only a choice closes its pop-up */
  readonly noClose = true;
  title = '';
  readonly root = el('div', { class: 'event-popup' });
  private cards: ChoiceCard[] = [];
  /** reads the cards again: money may have moved since they were drawn */
  private read: () => ChoiceCard[] = () => [];
  private drawn = '';
  private list = el('div', { class: 'ev-cards' });
  private openedAt = 0;

  constructor(
    /** the player chose; the game applies it and closes the screen */
    private readonly onChoose: (choiceId: string) => void,
    /** can the player pay this now, with the reserve kept */
    private readonly canPay: (cost: number) => boolean,
  ) {}

  /** Set a quick event up in this age's money; the caller opens the screen. */
  setEvent(def: EventDef, tier: number) {
    this.set(def.id, eventTitle(def.id), [eventTexts(def.id)?.situation ?? ''], () =>
      eventCards(def, tier, this.canPay),
    );
  }
  /** Set a situation's start up: its approaches. `cause` is the situation that chained it. */
  setSituation(def: SituationDef, tier: number, cause: string | null = null) {
    const t = situationTexts(def.id);
    const before = cause === null ? undefined : situationTexts(cause)?.title;
    this.set(
      def.id,
      t?.title ?? STR.situations.title,
      [
        before ? el('div', { class: 'dim', text: STR.situations.because(before) }) : null,
        t?.text(String(def.deadlineDays)) ?? '',
      ],
      () => approachCards(def, tier, this.canPay),
    );
  }
  /** Set a stage of a running situation up (0 for the first), with how far it has come. */
  setStage(def: SituationDef, stage: number, tier: number, progress: number) {
    const t = situationTexts(def.id);
    const s = t?.stages[stage];
    this.set(
      def.id,
      t?.title ?? STR.situations.title,
      [
        progressTrack(def, progress, stage + 1),
        s ? el('b', { text: s.title }) : null,
        s?.text ?? '',
      ],
      () => stageCards(def, stage, tier, this.canPay),
    );
  }

  onOpen() {
    this.openedAt = performance.now();
    // before the game's own listener, which is on the window too: a digit here is no build key
    window.addEventListener('keydown', this.onKey, true);
  }
  onClose() {
    window.removeEventListener('keydown', this.onKey, true);
  }
  refresh() {
    this.draw();
  }

  private set(
    id: string,
    title: string,
    text: (HTMLElement | string | null)[],
    read: () => ChoiceCard[],
  ) {
    this.title = title;
    this.read = read;
    this.drawn = '';
    this.root.replaceChildren(
      banner(id),
      el(
        'div',
        { class: 'ev-text' },
        ...text.map((t) => (typeof t === 'string' ? el('p', { text: t }) : t)),
      ),
      this.list,
    );
    this.draw();
  }

  private draw() {
    this.cards = this.read();
    const key = JSON.stringify(this.cards);
    if (key === this.drawn) return;
    this.drawn = key;
    this.list.replaceChildren(
      ...this.cards.map((c, i) => cardButton(c, () => this.pick(i), keyBadge(String(i + 1)))),
    );
  }

  private pick(i: number) {
    const c = this.cards[i];
    if (!c || c.reason !== null) return;
    sfx('ui.click');
    this.onChoose(c.id);
  }

  private readonly onKey = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
    const i = cardOfKey(e.code, this.cards.length);
    if (i === null) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (i < 0 || e.repeat || performance.now() - this.openedAt < KEY_GRACE_MS) return;
    this.pick(i);
  };
}
