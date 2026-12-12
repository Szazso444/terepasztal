import type { EventChoiceDef, EventDef } from '../data/content';
import { ageScale, choiceCost } from '../sim/events';
import { STR } from '../strings';
import { el } from './dom';
import { choiceLabel, eventTexts, eventTitle, outcomeLine } from './eventView';
import type { FootSpec } from './kit';
import type { Screen } from './modal';
import { fmtMoney } from './numberFormat';

/**
 * The choice pop-up of an event: the situation as the body, one footer button per choice with its
 * outcome as the tooltip. A choice the player cannot pay is disabled, with the reason. It leaves
 * the build tool in the player's hand, and nothing but a choice closes it. The game opens it and answers `onChoose`.
 */
export class EventPopup implements Screen {
  readonly id = 'event-popup';
  readonly frameSize = 'S';
  readonly keepsTool = true;
  /** the event stays open until it is answered, so only a choice closes its pop-up */
  readonly noClose = true;
  title = '';
  readonly root = el('div', { class: 'alert-popup event-popup' });
  private def: EventDef | null = null;
  private tier = 0;

  constructor(
    /** the player chose; the game applies it and closes the screen */
    private readonly onChoose: (choiceId: string) => void,
    /** can the player pay it now, with the reserve kept */
    private readonly canPay: (choice: EventChoiceDef) => boolean,
  ) {}

  /** Set the event up in this age's money; the caller opens the screen. */
  setEvent(def: EventDef, tier: number) {
    this.def = def;
    this.tier = tier;
    this.title = eventTitle(def.id);
    this.root.replaceChildren(
      el(
        'div',
        { class: 'alert-popup-text event-popup-text' },
        eventTexts(def.id)?.situation ?? '',
      ),
    );
  }

  frameFooter(): FootSpec {
    const def = this.def;
    if (!def) return { actions: [] };
    const scale = ageScale(this.tier);
    return {
      actions: def.choices.map((c, i) => {
        const ok = this.canPay(c);
        return {
          label: choiceLabel(def.id, c.id),
          onClick: () => this.onChoose(c.id),
          primary: i === 0,
          disabled: !ok,
          title: ok
            ? outcomeLine(c, scale)
            : STR.events.notEnoughMoney(fmtMoney(choiceCost(c, this.tier))),
        };
      }),
    };
  }
}
