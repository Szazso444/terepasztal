/** Keyboard + mouse state for a canvas. Wheel and click events are queued for the game to consume. */
export interface ClickEvent {
  x: number;
  y: number;
  button: number;
  shift: boolean;
  ctrl: boolean;
}

/**
 * Keys bound by the character they type rather than by where they sit: '+' and '-' move between
 * layouts (Shift+3 and the Slash key on a Hungarian keyboard).
 */
const TYPED_KEYS = new Set(['+', '-']);

/**
 * The name a key press goes by in `pressed`: `Char+` or `Char-` when it types '+' or '-' with
 * Shift held or on a key other than a digit, else its `KeyboardEvent.code`. So Shift+3 typing '+'
 * (Hungarian) is no `Digit3` press, while an unshifted digit typing '-' (Digit6 on AZERTY) stays
 * that digit and picks its piece. With Ctrl, Meta or Alt held it is never `Char±`: Ctrl+ and Ctrl-
 * zoom the browser, and are not the game's speed keys.
 */
const pressName = (
  e: Pick<KeyboardEvent, 'code' | 'key' | 'shiftKey' | 'ctrlKey' | 'metaKey' | 'altKey'>,
) =>
  TYPED_KEYS.has(e.key) &&
  !(e.ctrlKey || e.metaKey || e.altKey) &&
  (e.shiftKey || !e.code.startsWith('Digit'))
    ? `Char${e.key}`
    : e.code;

/**
 * Undo and redo, bound by the character too: a Hungarian keyboard swaps Y and Z, so its Ctrl+Z is
 * `KeyY`. Ctrl stands for Cmd on a Mac, and with Alt held it is AltGr, which types.
 */
function undoName(e: Pick<KeyboardEvent, 'key' | 'shiftKey' | 'ctrlKey' | 'metaKey' | 'altKey'>) {
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return null;
  const key = e.key.toLowerCase();
  if (key === 'z') return e.shiftKey ? 'Ctrl+Shift+Z' : 'Ctrl+Z';
  return key === 'y' && !e.shiftKey ? 'Ctrl+Y' : null;
}

export class Input {
  /** keys held down, by `KeyboardEvent.code`, so letting a key go clears it whatever it typed */
  readonly keys = new Set<string>();
  /** keys pressed this frame, by `undoName`, else `pressName` */
  readonly pressed = new Set<string>();
  mouseX = 0;
  mouseY = 0;
  mouseInside = false;
  /** Pointer currently over a DOM overlay element (panels swallow world interaction). */
  overUi = false;
  /**
   * Pointer over the tooltip stack (`#tooltip-stack`, src/ui/tooltip.ts). That is over the UI too,
   * so nothing is built there, but it is not leaving the tooltips: the stack follows the pointer in
   * them itself, and a locked tooltip can be entered.
   */
  overTips = false;
  readonly buttons = new Set<number>();
  /** buttons that went down this frame (on the canvas) */
  readonly buttonPressed = new Set<number>();
  /** where the pointer was when the latest button went down this frame; null when none did */
  pressAt: { x: number; y: number } | null = null;
  /** buttons released this frame (anywhere) */
  readonly buttonReleased = new Set<number>();
  wheelDelta = 0;
  clicks: ClickEvent[] = [];
  /** Set true if a DOM element (UI) should swallow the pointer. */
  dragDX = 0;
  dragDY = 0;
  private lastX = 0;
  private lastY = 0;

  constructor(private readonly el: HTMLElement) {
    window.addEventListener('keydown', (e) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      // a focused select is no text field: the key is the game's, and the browser would step the
      // select with it too. It changes only by a choice from its open list, which has its own keys
      if (target?.tagName === 'SELECT') e.preventDefault();
      const undo = undoName(e);
      if (undo) e.preventDefault();
      // macOS sends no key up for a key let go under Cmd, so the key's own repeat tells here
      if (undo ? !e.repeat : !this.keys.has(e.code)) this.pressed.add(undo ?? pressName(e));
      this.keys.add(e.code);
      if (['Tab', 'Space'].includes(e.code)) e.preventDefault();
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => {
      this.keys.clear();
      this.buttons.clear();
    });
    window.addEventListener('mousemove', (e) => {
      const r = el.getBoundingClientRect();
      this.mouseX = e.clientX - r.left;
      this.mouseY = e.clientY - r.top;
      if (this.buttons.size) {
        this.dragDX += this.mouseX - this.lastX;
        this.dragDY += this.mouseY - this.lastY;
      }
      this.lastX = this.mouseX;
      this.lastY = this.mouseY;
      this.mouseInside = true;
      const over = e.target as HTMLElement | null;
      this.overUi = !!over?.closest?.('#ui-root > *');
      this.overTips = !!over?.closest?.('#tooltip-stack');
    });
    document.addEventListener('mouseleave', () => (this.mouseInside = false));

    // a press or a release carries its own position: no move need precede it (a script or a touch
    // pad can press somewhere new without one), and what the last move said may be stale
    const locate = (e: MouseEvent) => {
      const r = el.getBoundingClientRect();
      this.mouseX = e.clientX - r.left;
      this.mouseY = e.clientY - r.top;
      this.mouseInside = true;
    };
    el.addEventListener('mousedown', (e) => {
      locate(e);
      this.buttons.add(e.button);
      this.buttonPressed.add(e.button);
      this.pressAt = { x: this.mouseX, y: this.mouseY };
      this.lastX = this.mouseX;
      this.lastY = this.mouseY;
      if (e.button === 1) e.preventDefault();
      el.focus();
    });
    window.addEventListener('mouseup', (e) => {
      if (e.target === el) locate(e);
      if (this.buttons.has(e.button) && e.target === el) {
        this.clicks.push({
          x: this.mouseX,
          y: this.mouseY,
          button: e.button,
          shift: e.shiftKey,
          ctrl: e.ctrlKey,
        });
      }
      this.buttons.delete(e.button);
      this.buttonReleased.add(e.button);
    });
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    el.addEventListener(
      'wheel',
      (e) => {
        this.wheelDelta += Math.sign(e.deltaY);
        e.preventDefault();
      },
      { passive: false },
    );
  }

  isDown(code: string) {
    return this.keys.has(code);
  }
  wasPressed(code: string) {
    return this.pressed.has(code);
  }
  /** Call at end of frame. */
  endFrame() {
    this.pressed.clear();
    this.buttonPressed.clear();
    this.pressAt = null;
    this.buttonReleased.clear();
    this.wheelDelta = 0;
    this.clicks.length = 0;
    this.dragDX = 0;
    this.dragDY = 0;
  }
  get width() {
    return this.el.clientWidth;
  }
  get height() {
    return this.el.clientHeight;
  }
}
