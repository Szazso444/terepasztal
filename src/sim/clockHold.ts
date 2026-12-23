/**
 * Who is holding the game clock still, and the speed to give back. A menu holds it, and so does
 * a decision screen (`src/ui/screenKinds.ts`); an information screen does not. Whoever stopped
 * the clock first remembers the speed the player had, and the clock goes back to exactly that
 * speed when the last holder lets go, whatever order they came and went in, and whether the
 * player had paused it themselves already.
 *
 * DOM-free, so Node tests drive it through any sequence of opens and closes.
 */
export interface HeldClock {
  speedIndex: number;
  setSpeed(i: number): void;
}

export class ClockHold {
  /** the clock is stopped by a holder */
  held = false;
  /** the speed the player had when it was stopped */
  savedSpeed = 0;
  /** the stop is a screen's, not a menu's or an alert's */
  private byScreen = false;

  constructor(private readonly clock: HeldClock) {}

  /** A menu or an alert stops the clock, remembering its speed. Already stopped: nothing changes. */
  stop() {
    if (this.held) return;
    this.held = true;
    this.savedSpeed = this.clock.speedIndex;
    this.clock.setSpeed(0);
  }

  /** A menu stops it for good: a screen it replaced no longer holds it. */
  stopForMenu() {
    this.byScreen = false;
    this.stop();
  }

  /**
   * The screens now open hold the clock, or none of them does. A stop a menu or an alert already
   * has is theirs to end, not the screens'. `menuOpen`: a menu stands under the screens.
   * Returns whether the clock was let go.
   */
  screens(hold: boolean, menuOpen: boolean): boolean {
    if (hold) {
      if (this.held) return false;
      this.byScreen = true;
      this.stop();
      return false;
    }
    if (!this.byScreen) return false;
    this.byScreen = false;
    return menuOpen ? false : this.release();
  }

  /** Let go: the clock runs at the speed it had. False when nobody held it. */
  release(): boolean {
    if (!this.held) return false;
    this.held = false;
    this.byScreen = false;
    this.clock.setSpeed(this.savedSpeed);
    return true;
  }
}
