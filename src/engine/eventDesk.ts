import type { EventDef } from '../data/content';
import { freeChoice, type OpenEvent } from '../sim/events';

/** What the desk needs of the game: each one a call the game already has. */
export interface EventDeskParts {
  /** the event the system holds open, if any */
  open: () => OpenEvent | null;
  /** the event's definition in the content table */
  def: (id: string) => EventDef | undefined;
  /** the player muted the pop-up of the `event` alert type */
  muted: () => boolean;
  /** a game is in play and no screen, dialog or menu stands in the way */
  free: () => boolean;
  clock: { speedIndex: number; setSpeed: (i: number) => void };
  /** apply a choice through the system and show what happened; false when it was refused */
  choose: (choiceId: string) => boolean;
  /** put the pop-up up for this event */
  show: (def: EventDef) => void;
  /** take the pop-up down */
  hide: () => void;
}

/**
 * The game's side of an open event: it shows the pop-up when nothing is in the way, stops the clock
 * while the event is open and puts the speed back after the choice, and answers a muted event with
 * its free choice at once so none stays open. `pump` is called at each refresh. A save loaded with
 * an event open needs nothing more: the system holds it and the next `pump` shows it. A pop-up the
 * player closed some other way comes back when nothing else is up, because the event is still open.
 */
export class EventDesk {
  /** the id of the event the pop-up was shown for, until it is answered */
  private showing: string | null = null;
  private speedBefore = 0;

  constructor(private readonly d: EventDeskParts) {}

  pump() {
    const open = this.d.open();
    if (!open) {
      // the event is gone (a load replaced the system's state): the pop-up has nothing to say
      if (this.showing !== null) this.finish();
      return;
    }
    // a load put another event in its place: the pop-up is for the old one
    if (this.showing !== null && this.showing !== open.id) this.finish();
    const def = this.d.def(open.id);
    if (!def) return;
    if (this.showing === null && this.d.muted()) {
      this.d.choose(freeChoice(def).id);
      return;
    }
    if (!this.d.free()) return;
    if (this.showing === null) {
      this.speedBefore = this.d.clock.speedIndex;
      this.showing = open.id;
    }
    // the world stays still behind the pop-up, including when it comes back
    this.d.clock.setSpeed(0);
    this.d.show(def);
  }

  /** The player chose. A refused choice (cannot pay) leaves the pop-up up. */
  pick(choiceId: string): boolean {
    if (this.showing === null || !this.d.choose(choiceId)) return false;
    this.finish();
    return true;
  }

  private finish() {
    this.showing = null;
    this.d.hide();
    // restore only when nothing else has moved the clock since the pop-up stopped it
    if (this.d.clock.speedIndex === 0) this.d.clock.setSpeed(this.speedBefore);
  }
}
