/** One thing the player has to answer: a quick event, a situation's start or one of its stages. */
export interface DeskItem {
  /** tells two items apart; the same for the same item at every call */
  key: string;
  /** put the pop-up up for it */
  show: () => void;
  /** apply a choice and show what happened; false when it was refused */
  choose: (choiceId: string) => boolean;
  /** answer it with what costs nothing, when its pop-up is muted */
  free: () => void;
}

/** What the desk needs of the game: each one a call the game already has. */
export interface EventDeskParts {
  /** the first item waiting, in arrival order, or null */
  next: () => DeskItem | null;
  /** the player muted the pop-up of the `event` alert type */
  muted: () => boolean;
  /** a game is in play and no screen, dialog or menu stands in the way */
  free: () => boolean;
  clock: { speedIndex: number; setSpeed: (i: number) => void };
  /** take the pop-up down */
  hide: () => void;
}

/**
 * The game's side of what waits for an answer: it shows one item at a time when nothing is in the
 * way, stops the clock from the first to the last of them, and puts the speed back after it. Muted
 * items take their free answer at once, so none stays open. `pump` is called at each refresh. A
 * save loaded with an item waiting needs nothing more: the systems hold it and the next `pump`
 * shows it. A pop-up the player closed some other way comes back when nothing else is up, because
 * its item still waits.
 */
export class EventDesk {
  /** the key of the item the pop-up was shown for, until it is answered */
  private showing: string | null = null;
  /** the speed to go back to, while the desk holds the clock */
  private held: number | null = null;

  constructor(private readonly d: EventDeskParts) {}

  pump() {
    let item = this.d.next();
    // the item is gone, or a load put another in its place: the pop-up is for the old one
    if (this.showing !== null && item?.key !== this.showing) this.takeDown();
    if (this.showing === null && this.d.muted())
      while (item) {
        item.free();
        const after = this.d.next();
        // an item its own free answer does not settle waits for the next refresh
        if (after?.key === item.key) return;
        item = after;
      }
    if (!item) {
      this.release();
      return;
    }
    // a speed key pressed behind the pop-up does not run the world on
    if (this.showing !== null) this.d.clock.setSpeed(0);
    if (!this.d.free()) return;
    this.held ??= this.d.clock.speedIndex;
    this.showing = item.key;
    // the world stays still behind the pop-up, including when it comes back
    this.d.clock.setSpeed(0);
    item.show();
  }

  /** The player chose. A refused choice (cannot pay) leaves the pop-up up. */
  pick(choiceId: string): boolean {
    const item = this.d.next();
    if (this.showing === null || item?.key !== this.showing || !item.choose(choiceId)) return false;
    this.takeDown();
    // the next one at once, or the speed back
    this.pump();
    return true;
  }

  private takeDown() {
    this.showing = null;
    this.d.hide();
  }
  private release() {
    // restore only when nothing else has moved the clock since the pop-up stopped it
    if (this.held !== null && this.d.clock.speedIndex === 0) this.d.clock.setSpeed(this.held);
    this.held = null;
  }
}
