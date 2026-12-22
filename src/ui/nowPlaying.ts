import { btn, el } from './dom';
import { lineIcon, type IconName } from './kit';
import { ttTerm, type TipBuild } from './tooltip';
import { STR } from '../strings';
import type { MusicView } from '../engine/audio';
import { paintedIcon, type PaintedIcon } from './paintedIcon';

/** What the widget reads and works: the audio bus. */
export interface MusicDeck {
  readonly view: MusicView;
  togglePause(): void;
  back(): void;
  forward(): void;
}

/** The painted icon of each button; silence keeps its line icon. */
const PAINTED: Partial<Record<IconName, PaintedIcon>> = {
  play: 'play',
  pause: 'pause',
  trackback: 'previous',
  trackforward: 'next',
};
function deckIcon(icon: IconName): Node {
  const painted = PAINTED[icon];
  return painted ? paintedIcon(painted, 14, () => lineIcon(icon)) : lineIcon(icon);
}

/**
 * The music in the top bar: back, pause or play, forward and the title. It changes no volume and
 * no setting. The title is the track's, never a file's name. It stands still and ends in an ellipsis
 * where it is wider than its room (the room grows with the window), and its tooltip says it in full. With
 * nothing to hear it says so in the title's place, and its buttons are off: Audio is the way back.
 */
export class NowPlaying {
  private text = el('span', { class: 'np-text' });
  private box = el('span', { class: 'np-title' }, this.text);
  private backBtn = this.press('trackback', () => this.deck.back());
  private toggleBtn = this.press('pause', () => this.deck.togglePause());
  private forwardBtn = this.press('trackforward', () => this.deck.forward());
  /** the icon on the toggle button */
  private toggleIcon: IconName = 'pause';
  /** what the widget shows now; it is written only where this changes, as it runs every frame */
  private shown: MusicView | null = null;
  /** what each button is called now, as a change writes to the page */
  private named = new Map<HTMLButtonElement, string>();
  readonly root: HTMLElement;

  /** `tip` builds a tooltip that says the text it reads when it opens. */
  constructor(
    private readonly deck: MusicDeck,
    tip: (text: () => string) => TipBuild,
  ) {
    this.root = el(
      'div',
      { class: 'panel stat now-playing' },
      // a term around the button: one that is off still says why
      ttTerm(
        this.backBtn,
        tip(() => this.backSays()),
      ),
      ttTerm(
        this.toggleBtn,
        tip(() => this.toggleSays()),
      ),
      ttTerm(
        this.forwardBtn,
        tip(() => this.forwardSays()),
      ),
      ttTerm(
        this.box,
        tip(() => this.shown?.title ?? STR.nowPlaying.noTrack),
      ),
    );
  }

  private press(icon: IconName, run: () => void): HTMLButtonElement {
    const b = btn(
      '',
      () => {
        run();
        // the keys go back to the game: Enter finishes a route, and Space pauses the clock
        b.blur();
      },
      'small',
    );
    b.append(deckIcon(icon));
    return b;
  }

  private backSays() {
    if (this.shown?.silent) return STR.nowPlaying.silentTip;
    return this.shown?.canGoBack ? STR.nowPlaying.back : STR.nowPlaying.noBack;
  }
  private toggleSays() {
    if (this.shown?.silent) return STR.nowPlaying.silentTip;
    return this.shown?.paused ? STR.nowPlaying.play : STR.nowPlaying.pause;
  }
  private forwardSays() {
    return this.shown?.silent ? STR.nowPlaying.silentTip : STR.nowPlaying.forward;
  }

  /** A button is only an icon: its name for a screen reader says what it does. */
  private name(b: HTMLButtonElement, text: string) {
    if (this.named.get(b) === text) return;
    this.named.set(b, text);
    b.setAttribute('aria-label', text);
  }

  update() {
    const now = this.deck.view;
    const was = this.shown;
    this.shown = now;
    const words = now.silent ? STR.nowPlaying.silent : (now.title ?? STR.nowPlaying.noTrack);
    if (this.text.textContent !== words) {
      this.text.textContent = words;
    }
    const icon = now.silent ? 'speakeroff' : now.paused ? 'play' : 'pause';
    if (icon !== this.toggleIcon) {
      this.toggleIcon = icon;
      this.toggleBtn.replaceChildren(deckIcon(icon));
    }
    const still = now.paused || now.silent;
    if (still !== (was?.paused || was?.silent)) this.box.classList.toggle('paused', still);
    if (now.held !== was?.held) this.root.classList.toggle('held', now.held);
    this.backBtn.disabled = now.silent || !now.canGoBack;
    this.toggleBtn.disabled = now.silent;
    this.forwardBtn.disabled = now.silent || !now.canGoForward;
    this.name(this.backBtn, this.backSays());
    this.name(this.toggleBtn, this.toggleSays());
    this.name(this.forwardBtn, this.forwardSays());
  }
}
