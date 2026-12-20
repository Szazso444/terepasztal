import { el, btn } from './dom';
import { STR } from '../strings';
import {
  actionButton,
  footerLayout,
  isShown,
  keyBadge,
  lineIcon,
  nextIndex,
  pausedBadge,
  tabStrip,
  type FootAction,
  type FootLayout,
  type FootSpec,
  type IconName,
  type TabDef,
} from './kit';
import { screenKey } from './keymap';
import { stackHoldsClock } from './screenKinds';
import { withIcons } from './resIcon';
import { hasChips } from './resTokens';

/** S a dialog as tall as its content, M a form, L the full frame. */
export type FrameSize = 'S' | 'M' | 'L';

/** The frame's tab strip: what a screen with tabs answers with. */
export interface FrameTabs {
  tabs: readonly TabDef[];
  current: string;
  /** show tab `id`; the frame draws the strip again after it */
  pick(id: string): void;
}

export interface Screen {
  readonly id: string;
  readonly title: string;
  readonly root: HTMLElement;
  /** the frame's size; L when it does not say */
  readonly frameSize?: FrameSize;
  /** it opens by itself, not by the player's asking: the build tool in hand stays there */
  readonly keepsTool?: boolean;
  /** the key shown in the header; a screen on a letter key has that without saying so */
  readonly hotkey?: string;
  /** the tooltip of that key */
  readonly hotkeyHint?: string;
  /** a line icon before the title */
  readonly icon?: IconName;
  /**
   * Nothing but a choice leaves it: no ×, no Close, and neither Esc nor a click beside the frame
   * takes it down (the title screen, an event's pop-up). The game can still close it.
   */
  readonly noClose?: boolean;
  /** a class on the frame, for a screen that dresses its own header */
  readonly frameClass?: string;
  /**
   * The keys that work controls stay in the frame: Tab goes round the controls that show, and Enter
   * presses the one that has the focus. Space stays the game's pause key and presses nothing.
   */
  readonly formKeys?: boolean;
  /**
   * The focus goes on the footer's primary action when it opens, so Enter presses it. For a screen
   * the player opened to take one step, where an Enter that presses nothing reads as a dead key.
   */
  readonly focusPrimary?: boolean;
  /** the tab strip under the header, read again at every refresh; none without it */
  frameTabs?(): FrameTabs | null;
  /** the footer's actions, read again at every refresh; a screen on another still gets Back */
  frameFooter?(): FootSpec | null;
  onOpen?(): void;
  onClose?(): void;
  /** periodic refresh while open and on top */
  refresh?(): void;
}

/** What a stack calls on a screen: `onOpen` and `onClose` once each, as it enters and leaves. */
type Stackable = Pick<Screen, 'onOpen' | 'onClose'>;

export interface StackView<S> {
  /** the top screen changed; null when none is left. It goes up before the screen's `onOpen` */
  show(top: S | null): void;
  /** the change is complete */
  changed(top: S | null): void;
}

/**
 * The open screens, the top one showing. A screen under another keeps its state: it is neither
 * closed nor opened again when the one over it leaves. DOM-free, so it is tested under Node.
 */
export class ScreenStack<S extends Stackable> {
  private stack: S[] = [];

  constructor(private readonly view: StackView<S>) {}

  get current(): S | null {
    return this.stack[this.stack.length - 1] ?? null;
  }
  get depth() {
    return this.stack.length;
  }
  /** every open screen, the bottom one first */
  get items(): readonly S[] {
    return this.stack;
  }
  /** `s` alone: everything else closes. */
  open(s: S) {
    if (this.current === s) return;
    const staying = this.stack.includes(s);
    this.closeDown((o) => o === s);
    if (!staying) this.stack.push(s);
    this.arrive(staying ? null : s);
  }
  /** `s` over the top screen. One already in the stack is gone back to. */
  push(s: S) {
    if (this.current === s) return;
    if (this.stack.includes(s)) {
      while (this.current !== s) this.leaveTop();
      this.arrive(null);
      return;
    }
    this.stack.push(s);
    this.arrive(s);
  }
  /** The top screen leaves, and the one under it shows. */
  back() {
    if (!this.current) return;
    this.leaveTop();
    this.arrive(null);
  }
  /** Every screen leaves. */
  close() {
    if (!this.current) return;
    this.closeDown(() => false);
    this.arrive(null);
  }
  toggle(s: S) {
    if (this.current === s) this.back();
    else this.open(s);
  }
  /** Each open screen stands in for another, nothing closed or opened: the UI was built again. */
  swap(by: (s: S) => S) {
    this.stack = this.stack.map(by);
  }

  private leaveTop() {
    this.stack.pop()?.onClose?.();
  }
  /** Close from the top down, keeping the one `keep` picks. */
  private closeDown(keep: (s: S) => boolean) {
    for (const s of [...this.stack].reverse()) if (!keep(s)) s.onClose?.();
    this.stack = this.stack.filter(keep);
  }
  /** Show the top; `opened` is the screen that has just entered. */
  private arrive(opened: S | null) {
    const top = this.current;
    this.view.show(top);
    opened?.onOpen?.();
    this.view.changed(top);
  }
}

/** Where a frame stands, as it shows a screen. */
export interface FrameState {
  /** on another screen or a menu: its way out is Back */
  stacked: boolean;
  /** the clock stands: a menu or a decision screen holds it with a game under it */
  paused: boolean;
  /**
   * The clock runs behind this screen: the text of its running-clock line, read again at every
   * refresh (null when no game is in play). Absent while `paused`.
   */
  clock?: (() => string | null) | null;
  /** one of the stack's screens: on its own, a footer with no way out gets a Close */
  closable?: boolean;
}

/**
 * The frame every screen and dialog stands in: the header (amber title, hotkey, ×), the tab strip,
 * the body, the footer. `ScreenManager` has one; a menu or dialog outside the stack makes its own.
 */
export class ScreenFrame {
  // focusable, so a click on a dialog's text keeps the keys in the dialog
  readonly root = el('div', { class: 'panel k-frame', tabindex: '-1' });
  private iconSlot = el('span', { class: 'k-slot' });
  private titleEl = el('span', { class: 'k-ttl' });
  private badges = el('span', { class: 'k-slot' });
  /** the running clock of an information screen: day, time and speed, kept current */
  private clockEl = el('em', { class: 'k-clock' });
  private close: HTMLButtonElement;
  private tabsEl = el('div', { class: 'k-slot' });
  private body = el('div', { class: 'k-frame-body' });
  private foot = el('div', { class: 'k-foot' });
  private screen: Screen | null = null;
  private state: FrameState = { stacked: false, paused: false };
  /** what the strip and the footer drew: they are built again only when it changes */
  private drawnTabs: string | null = null;
  private drawnFoot: string | null = null;
  private tabs: FrameTabs | null = null;
  private layout: FootLayout | null = null;
  private leftButtons: HTMLButtonElement[] = [];
  private rightButtons: HTMLButtonElement[] = [];

  /** @param leave what ×, Back and Done do */
  constructor(private readonly leave: () => void) {
    this.close = btn('×', () => this.leave(), 'k-x');
    this.root.append(
      el(
        'div',
        { class: 'panel-title k-head' },
        this.iconSlot,
        this.titleEl,
        this.badges,
        this.close,
      ),
      this.tabsEl,
      this.body,
      this.foot,
    );
    this.root.addEventListener('keydown', (e) => this.onKey(e));
    this.root.addEventListener('keyup', (e) => this.onKeyUp(e));
  }

  show(s: Screen, state: FrameState) {
    this.screen = s;
    this.state = state;
    this.root.className = `panel k-frame sz-${s.frameSize ?? 'L'} ${s.frameClass ?? ''}`.trim();
    this.close.style.display = s.noClose ? 'none' : '';
    this.iconSlot.replaceChildren(...(s.icon ? [lineIcon(s.icon)] : []));
    const key = s.hotkey ?? screenKey(s.id);
    this.badges.replaceChildren(
      ...(state.paused ? [pausedBadge()] : []),
      this.clockEl,
      ...(key ? [keyBadge(key, s.hotkeyHint)] : []),
    );
    this.close.title = STR.kit.closeHint(key);
    this.body.replaceChildren(s.root);
    this.drawnTabs = this.drawnFoot = null;
    this.sync();
  }

  /** Bring the title, the strip and the footer up to the screen. What has not changed stays put. */
  sync() {
    const s = this.screen;
    if (!s) return;
    if (this.titleEl.textContent !== s.title) this.titleEl.textContent = s.title;
    const line = this.state.paused ? null : (this.state.clock?.() ?? null);
    if (line === null) this.clockEl.style.display = 'none';
    else {
      this.clockEl.style.display = '';
      if (this.clockEl.textContent !== line) this.clockEl.textContent = line;
      this.clockEl.title = STR.kit.runningHint;
    }
    this.tabs = s.frameTabs?.() ?? null;
    const tabs = this.tabs ? JSON.stringify([this.tabs.tabs, this.tabs.current]) : '';
    if (tabs !== this.drawnTabs) {
      this.drawnTabs = tabs;
      this.tabsEl.replaceChildren(
        ...(this.tabs
          ? [
              tabStrip(this.tabs.tabs, this.tabs.current, (id) => {
                this.tabs?.pick(id);
                this.sync();
              }),
            ]
          : []),
      );
    }
    this.layout = footerLayout(
      s.frameFooter?.() ?? null,
      this.state.stacked,
      () => this.leave(),
      this.state.closable && !s.noClose,
    );
    const foot = JSON.stringify(this.layout);
    if (foot !== this.drawnFoot) {
      this.drawnFoot = foot;
      this.drawFoot();
    }
  }

  /** The rightmost button of the footer, which a dialog puts the focus on. */
  get primaryButton(): HTMLElement | null {
    return this.rightButtons[this.rightButtons.length - 1] ?? null;
  }
  /** The leftmost button of the footer: where a dialog that destroys something puts the focus. */
  get cancelButton(): HTMLElement | null {
    return this.leftButtons[0] ?? null;
  }

  private drawFoot() {
    const l = this.layout;
    this.leftButtons = [];
    this.rightButtons = [];
    if (!l) {
      this.foot.replaceChildren();
      return;
    }
    // a click runs the footer of the last refresh: the buttons outlive it
    const button = (side: 'left' | 'right') => (a: FootAction, i: number) =>
      actionButton(a.label, () => this.layout?.[side][i].onClick(), {
        cls: [a.primary ? 'pri' : '', a.danger ? 'danger' : ''].join(' ').trim(),
        icon: a.icon,
        title: a.title,
        disabled: a.disabled,
      });
    this.leftButtons = l.left.map(button('left'));
    this.rightButtons = l.right.map(button('right'));
    this.foot.replaceChildren(
      el(
        'div',
        { class: 'k-fl' },
        ...this.leftButtons,
        // a resource amount in the note is its icon (`resTokens.ts`)
        l.note
          ? hasChips(l.note)
            ? el('span', { class: 'k-note' }, ...withIcons(l.note))
            : el('span', { class: 'k-note', text: l.note })
          : null,
      ),
      el('div', { class: 'k-fr' }, ...this.rightButtons),
    );
  }

  private onKey(e: KeyboardEvent) {
    if (!this.screen?.formKeys) return;
    // it goes on to the game: time keys work under a plain screen. Only the press stops here
    if (e.code === 'Space') e.preventDefault();
    if (e.code !== 'Tab' && e.code !== 'Enter') return;
    e.stopPropagation();
    if (e.code !== 'Tab') return;
    e.preventDefault();
    const all = [
      ...this.root.querySelectorAll<HTMLElement>(
        'button:not(:disabled), input:not(:disabled), textarea',
      ),
    ].filter(isShown);
    if (!all.length) return;
    const at = all.indexOf(document.activeElement as HTMLElement);
    all[nextIndex(all.length, at, e.shiftKey)].focus();
  }

  /** A browser may press a button as Space comes up, whatever became of its going down. */
  private onKeyUp(e: KeyboardEvent) {
    if (this.screen?.formKeys && e.code === 'Space') e.preventDefault();
  }
}

/**
 * The modal screens over the game, in one frame, on a scrim. `open` is one screen at a time, as a
 * letter key does; `push` stacks one on it, and Back, Esc, the × or a click beside it return to
 * the one under. Whether the clock runs on behind a screen follows from its kind (screenKinds.ts).
 */
export class ScreenManager {
  readonly root = el('div', { id: 'modal-root' });
  private frame = new ScreenFrame(() => this.back());
  private stack = new ScreenStack<Screen>({
    show: (s) => this.show(s),
    changed: (s) => {
      // what `onOpen` has just worked out, such as a tab's count, shows at once
      if (s) this.frame.sync();
      this.onChange?.(s);
    },
  });
  onChange: ((s: Screen | null) => void) | null = null;
  /** a menu stands under the screens, which go back to it */
  menuUnder: (() => boolean) | null = null;
  /** that menu holds the clock with a game under it: the header says so */
  pausedUnder: (() => boolean) | null = null;
  /** the running clock a screen that lets time run shows in its header; null outside a game */
  runningClock: (() => string | null) | null = null;

  constructor() {
    this.root.append(this.frame.root);
    this.root.style.display = 'none';
    this.root.addEventListener('mousedown', (e) => {
      if (e.target === this.root && !this.current?.noClose) this.back();
    });
  }
  /** the top screen */
  get current() {
    return this.stack.current;
  }
  /** the open screens stop the game clock: one of them is a decision or a menu's (`screenKinds.ts`) */
  get holdsClock() {
    return stackHoldsClock(this.stack.items.map((s) => s.id));
  }
  /** the top screen stands on another one or on a menu */
  get stacked() {
    return this.stack.depth > 1 || !!this.menuUnder?.();
  }
  /** every open screen, the bottom one first */
  get openScreens(): readonly Screen[] {
    return this.stack.items;
  }
  /**
   * The UI was built again: each open screen is replaced by its twin in the new one, drawn as it
   * opens, and the frame shows the top one. No screen closes or opens for the game's purposes, so
   * the clock, the build tool and the sounds are left as they were.
   */
  replaceOpen(twin: (s: Screen) => Screen) {
    this.stack.swap(twin);
    for (const s of this.stack.items) s.onOpen?.();
    const top = this.stack.current;
    if (top) this.show(top);
  }
  /** Open `s` alone, in place of whatever is up. */
  open(s: Screen) {
    this.stack.open(s);
  }
  /** Open `s` over the top screen, which Back and Esc return to. */
  push(s: Screen) {
    this.stack.push(s);
  }
  /** The top screen leaves; the one under it shows, if any. */
  back() {
    this.stack.back();
  }
  /** Every screen leaves. */
  close() {
    this.stack.close();
  }
  /** The same hotkey again closes it; on another screen, it takes the place of everything up. */
  toggle(s: Screen) {
    this.stack.toggle(s);
  }
  refresh() {
    if (!this.current) return;
    this.current.refresh?.();
    this.frame.sync();
  }
  /** Draw the tab strip and the footer again now, not at the next refresh. */
  redraw() {
    if (this.current) this.frame.sync();
  }

  private show(s: Screen | null) {
    this.root.style.display = s ? 'flex' : 'none';
    if (!s) return;
    this.frame.show(s, {
      stacked: this.stacked,
      // a game in play whose clock stands: a decision screen, or any screen over a menu
      paused: !!this.pausedUnder?.() && (this.holdsClock || !!this.menuUnder?.()),
      clock: () => (this.pausedUnder?.() ? (this.runningClock?.() ?? null) : null),
      closable: true,
    });
    if (s.focusPrimary) this.frame.primaryButton?.focus();
  }
}
