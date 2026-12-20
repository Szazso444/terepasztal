import { el } from './dom';
import { fmtMoney, fmtInt } from './numberFormat';
import { STR } from '../strings';
import { actionButton, labelValue, note, page, well, type IconName } from './kit';
import { ScreenFrame, type Screen } from './modal';

export interface BankruptActions {
  /** Saved games, on its Load tab */
  loadGame(): void;
  /** the title screen; its Continue goes back to the last save */
  mainMenu(): void;
  /** the editor, for a play-test of a level */
  backToEditor(): void;
}

/** What the screen tells of the game that ended. */
export interface BankruptFacts {
  /** the day the money ran out */
  day: number;
  /** money taken in over the whole game (`Economy.earned`) */
  earned: number;
  /** the game is the editor's play-test of a level: the editor is a way out too */
  testing: boolean;
}

/**
 * The end of a game: money reached 0 (`Economy.onBankrupt`). A modal screen of its own, over the
 * stopped game, with no × and no Esc: it is left only by loading a game or going to the title.
 */
export class BankruptScreen {
  readonly root = el('div', { id: 'bankrupt-root', class: 'menu-root' });
  // nothing leaves it by the frame: there is no × and no Back
  private frame = new ScreenFrame(() => undefined);
  visible = false;
  /** what it was shown with: it is drawn again when a screen over it leaves */
  private shown: BankruptFacts | null = null;
  constructor(private readonly actions: BankruptActions) {
    this.root.append(this.frame.root);
    this.root.style.display = 'none';
  }
  /** What it is up with, to show it again in a rebuilt UI; null while it is down. */
  get shownWith() {
    return this.visible ? this.shown : null;
  }
  show(facts: BankruptFacts) {
    this.shown = facts;
    this.visible = true;
    this.root.style.display = 'flex';
    const item = (icon: IconName, label: string, run: () => void, cls = '') =>
      actionButton(label, run, { icon, cls });
    const load = item('folder', STR.menu.loadGame, () => this.actions.loadGame(), 'pri');
    const stack = el('div', { class: 'k-stack' }, load);
    if (facts.testing)
      stack.append(item('undo', STR.menu.backToEditor, () => this.actions.backToEditor()));
    stack.append(item('home', STR.menu.mainMenu, () => this.actions.mainMenu()));
    const screen: Screen = {
      id: 'bankrupt',
      title: STR.bankrupt.title,
      frameSize: 'S',
      noClose: true,
      formKeys: true,
      root: page(
        note(STR.bankrupt.lead, 'bad'),
        well(
          null,
          labelValue(STR.bankrupt.day, fmtInt(facts.day)),
          labelValue(STR.bankrupt.earned, fmtMoney(facts.earned)),
        ),
        note(STR.bankrupt.note),
        well(null, stack),
      ),
    };
    this.frame.show(screen, { stacked: false, paused: true });
    load.focus();
  }
  hide() {
    this.visible = false;
    this.root.style.display = 'none';
  }
  /** A screen over it takes the view and the scrim: the map dims once. */
  setCovered(covered: boolean) {
    this.root.style.visibility = covered ? 'hidden' : '';
    if (!covered && this.visible && this.shown) this.show(this.shown);
  }
}
