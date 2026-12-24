import { ageStatus, AGE_DEFS, nextAge, type AgeSnapshot } from '../sim/ages';
import type { Commands } from '../sim/commands';
import type { Economy } from '../sim/economy';
import { STR } from '../strings';
import { ageNews, agePictureUrl } from './ageNews';
import { ageName, fmtGoal, goalName, levelLine, newsLines } from './ageTooltip';
import { el } from './dom';
import { columns, labelValue, note, well, type FootSpec } from './kit';
import type { Screen, ScreenManager } from './modal';
import { agePicture } from './tooltipRender';

/**
 * The screen where the age that is ready is entered: its picture, the goals that were met, what it
 * brings (`ageNews`, as the era tooltip and the Guide have it), and Enter as the primary action.
 * Not entering leaves the age waiting: Later, the header's × or Esc close the screen, and Back
 * returns to a screen it was opened over. The era widget's button and the Age goal alert's popup
 * open it.
 */
export class AgeScreen implements Screen {
  readonly id = 'age';
  title = '';
  readonly frameSize = 'M';
  readonly icon = 'up';
  readonly formKeys = true;
  /** Enter enters the age; Esc, Later and the header's × leave it waiting */
  readonly focusPrimary = true;
  readonly root = el('div', { class: 'k-page age-page' });
  /** the age this screen shows, so a refresh redraws it only when another comes up */
  private shown = -1;

  constructor(
    private readonly economy: Pick<Economy, 'tier' | 'ageReady'>,
    private readonly snapshot: () => AgeSnapshot,
    private readonly commands: Pick<Commands, 'enterNextAge'>,
    private readonly screens: Pick<ScreenManager, 'close'>,
    private readonly toast: (message: string, kind: 'warn') => void,
    /** the age was entered: the screen is closed; the game gives the clock back and answers in the world */
    private readonly onEntered: () => void = () => {},
  ) {}

  /** The age that waits for the player: the next shown one after the current (-1 after the last). */
  private get index() {
    return nextAge(this.economy.tier) ?? -1;
  }

  onOpen() {
    this.draw();
  }

  refresh() {
    // the age was entered some other way (the debug panel's Next age): nothing is left to decide
    if (!this.economy.ageReady) this.screens.close();
    else if (this.shown !== this.index) this.draw();
  }

  frameFooter(): FootSpec {
    const def = AGE_DEFS[this.index];
    if (!def) return { actions: [] };
    return {
      actions: [
        {
          label: STR.ages.screen.later,
          title: STR.ages.screen.laterHint,
          onClick: () => this.screens.close(),
        },
        {
          label: STR.ages.enter(ageName(def.id)),
          primary: true,
          icon: 'up',
          disabled: !this.economy.ageReady,
          onClick: () => this.enter(),
        },
      ],
    };
  }

  private enter() {
    const result = this.commands.enterNextAge();
    this.screens.close();
    if (!result.ok) this.toast(result.message, 'warn');
    else this.onEntered();
  }

  private draw() {
    const index = this.index;
    const def = AGE_DEFS[index];
    this.shown = index;
    if (!def) {
      this.root.replaceChildren();
      return;
    }
    this.title = ageName(def.id);
    const S = STR.ages.screen;
    const src = agePictureUrl(def.id);
    let picture: HTMLElement;
    if (src) {
      const img = el('img', { class: 'age-pic', src, alt: '' });
      img.draggable = false;
      picture = img;
    } else picture = agePicture(def.id, null, 64);
    // the goals that were met: of a group of alternatives, the ones that carry it
    const met = ageStatus(this.economy.tier, this.snapshot())[index].goals.filter((g) => g.done);
    const brings = newsLines(ageNews(index)).map((l) =>
      note(l.label.replace('{list}', l.things.map((t) => t.name).join(', '))),
    );
    const level = ageNews(index).level;
    // an age with nothing but the level says exactly that, and where the level is used
    if (level > 1) brings.push(note(brings.length ? levelLine(level) : S.levelOnly(level)));
    // the end of the ages: said before the player takes the last step
    if (nextAge(index) === null) brings.unshift(note(STR.ages.last));
    this.root.replaceChildren(
      columns(
        [
          el('figure', { class: 'age-fig' }, picture),
          note(S.lead),
          ...(met.length
            ? [
                well(
                  S.goalsHead,
                  ...met.map((g) =>
                    labelValue(
                      goalName(g),
                      `${fmtGoal(g.kind, g.current)} / ${fmtGoal(g.kind, g.target)}`,
                      'good',
                    ),
                  ),
                ),
              ]
            : []),
        ],
        [well(S.bringsHead, ...(brings.length ? brings : [note(S.nothingNew)]))],
      ),
    );
  }
}
