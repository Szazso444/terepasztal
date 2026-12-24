import type { Notice } from '../sim/notices';
import { STR } from '../strings';
import { withIcons } from './resIcon';
import { el } from './dom';
import type { FootSpec } from './kit';
import type { Screen, ScreenManager } from './modal';

/**
 * The Popup channel: a small message on the screen frame, with Go to when it has somewhere to go.
 * It takes its turn: it waits while another screen or a dialog is up, and one comes after the
 * other. It leaves the build tool in the player's hand.
 */
export class AlertPopup implements Screen {
  readonly id = 'alert-popup';
  readonly frameSize = 'S';
  readonly keepsTool = true;
  title = '';
  readonly root = el('div', { class: 'alert-popup' });
  private queue: Notice[] = [];
  /** the message up */
  private notice: Notice | null = null;

  constructor(
    private readonly screens: ScreenManager,
    /** no dialog is in the way: the name prompt stands above the screens */
    private readonly free: () => boolean,
    /** look at what a notice points to */
    private readonly look: (n: Notice) => void,
    /** the button a notice offers (`Notice.action`) */
    private readonly act: ((n: Notice) => void) | null = null,
  ) {}

  show(n: Notice) {
    this.queue.push(n);
  }

  /** Open the next message if nothing is in its way. */
  pump() {
    if (!this.queue.length || this.screens.current || !this.free()) return;
    const n = this.queue.shift()!;
    this.notice = n;
    this.title = STR.alerts.type[n.type];
    this.root.replaceChildren(el('div', { class: 'alert-popup-text' }, ...withIcons(n.text)));
    this.screens.open(this);
  }

  /** The message the replaced popup had up and those waiting, said again by `say`. */
  inherit(from: AlertPopup, say: (text: string) => string | null) {
    const again = (n: Notice): Notice => ({ ...n, text: say(n.text) ?? n.text });
    this.queue = from.queue.map(again);
    this.notice = from.notice ? again(from.notice) : null;
    if (this.notice) {
      this.title = STR.alerts.type[this.notice.type];
      this.root.replaceChildren(
        el('div', { class: 'alert-popup-text' }, ...withIcons(this.notice.text)),
      );
    }
  }

  frameFooter(): FootSpec {
    const n = this.notice;
    const goTo = () => {
      this.screens.close();
      if (n) this.look(n);
    };
    // with no target the frame's own Close is the way out; the age that is ready leads to a screen
    const doAct =
      n?.action && this.act
        ? [
            {
              label: n.action.label,
              onClick: () => {
                this.screens.close();
                this.act?.(n);
              },
            },
          ]
        : [];
    return {
      actions: n?.target
        ? [
            { label: STR.alerts.close, onClick: () => this.screens.close() },
            ...doAct,
            {
              label:
                n.target.kind === 'age' || n.target.kind === 'research'
                  ? STR.alerts.open
                  : STR.alerts.goTo,
              onClick: goTo,
              primary: true,
            },
          ]
        : doAct,
    };
  }
}
