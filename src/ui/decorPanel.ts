import { el, btn } from './dom';
import { withIcons } from './resIcon';
import { STR } from '../strings';
import type { Builder, Decor } from '../sim/build';
import type { Commands } from '../sim/commands';
import { decorDef } from '../sim/build';
import type { PowerGrid } from '../sim/power';
import type { House, HouseRegistry } from '../sim/houses';
import { siteWaitsLine, upgradeView } from './upgradeView';
import { upgradeRow } from './upgradeRow';

/** Side panel for a selected service or utility (water tower, coaling stage, signal, pole, townhouse). */
export class DecorPanel {
  readonly root: HTMLElement;
  private body = el('div', { class: 'panel-body' });
  private title = el('span', { class: 'panel-name' });
  decor: Decor | null = null;
  /** set by the game: townhouse state for house entries */
  houses: HouseRegistry | null = null;
  onSignalGuide: (() => void) | null = null;
  onSignalBlock: ((d: Decor | null) => void) | null = null;

  constructor(
    private readonly builder: Builder,
    private readonly power: PowerGrid,
    private readonly commands: Commands,
    private readonly toast: (m: string, k?: 'info' | 'warn' | 'good') => void,
    private readonly onClose: () => void,
  ) {
    this.root = el(
      'div',
      { id: 'decor-panel', class: 'panel' },
      el(
        'div',
        { class: 'panel-title' },
        this.title,
        btn('×', () => this.close(), 'panel-x'),
      ),
      this.body,
    );
    this.root.style.display = 'none';
  }
  open(d: Decor) {
    this.decor = d;
    this.root.style.display = '';
    this.render();
    this.onSignalBlock?.(d.id === 'signal' ? d : null);
  }
  close() {
    this.onSignalBlock?.(null);
    this.decor = null;
    this.root.style.display = 'none';
    this.onClose();
  }

  /** Townhouse lines: level, people, construction, growth, or closed while it is upgraded. */
  static houseLines(h: House, houses: HouseRegistry): string[] {
    const out: string[] = [];
    const H = STR.house;
    const cap = houses.capacity(h);
    if (!houses.finished(h)) {
      // still waiting for its material: its own construction has not begun
      if (h.work) {
        const waits = siteWaitsLine(h.work);
        return [
          `${STR.house.building}: ${STR.upgrade.site(h.work.left)}`,
          ...(waits ? [waits] : []),
        ];
      }
      const stage = houses.stage(h);
      out.push(`${H.building}: ${H.stage(H.stages[stage], Math.round(h.progress * 100))}`);
      const left = (1 - h.progress) * houses.cfg.constructionDays;
      out.push(H.finishedIn(Math.max(1, Math.ceil(left))));
      return out;
    }
    out.push(`${H.level(h.level)}, ${H.residents.toLowerCase()} ${h.residents} / ${cap}`);
    // nobody moves in while it is upgraded; the people it has stay
    if (h.work) {
      out.push(siteWaitsLine(h.work) ?? STR.upgrade.closed);
      return out;
    }
    const days = houses.growthDaysLeft(h);
    if (days !== null) out.push(`${H.growth}: ${H.growthIn(Math.max(1, Math.ceil(days)))}`);
    else if (h.residents >= cap) {
      out.push(`${H.growth}: ${H.full}`);
      if (h.level < houses.maxLevel) out.push(H.makeRoom);
    } else out.push(`${H.growth}: ${H.growthNoFood}`);
    return out;
  }

  /** Lines shared with the hover tooltip. */
  static lines(
    d: Decor,
    builder: Builder,
    power: PowerGrid,
    houses?: HouseRegistry | null,
  ): string[] {
    const def = decorDef(d.id);
    const out: string[] = [];
    if (def.radius) {
      const served = builder.stations.filter(
        (s) => Math.max(Math.abs(s.x - d.x), Math.abs(s.y - d.y)) <= def.radius!,
      );
      out.push(STR.decorInfo.reach(def.radius));
      out.push(
        served.length
          ? STR.decorInfo.serves(served.map((s) => s.name).join(', '))
          : STR.decorInfo.servesNone,
      );
    }
    if (def.power) out.push(power.isPowered(d.x, d.y) ? STR.decorInfo.live : STR.decorInfo.dead);
    if (d.id === 'signal')
      out.push(STR.signals.blockHint, STR.signals.governs(STR.signals.directions[d.rot]));
    if (def.crew) out.push(`${STR.building.crew}: ${def.crew}`);
    const h = def.residents && houses ? houses.at(d.x, d.y) : undefined;
    if (h && houses) out.push(...DecorPanel.houseLines(h, houses));
    return out;
  }

  render() {
    const d = this.decor;
    if (!d || this.builder.decorAt(d.x, d.y) !== d) {
      if (d) this.close();
      return;
    }
    const def = decorDef(d.id);
    this.title.textContent = def.name;
    const b = this.body;
    b.innerHTML = '';
    b.append(el('div', { class: 'flavor', text: def.flavor }));
    for (const line of DecorPanel.lines(d, this.builder, this.power, this.houses))
      b.append(el('div', { class: 'kv' }, el('span', { class: 'k' }, ...withIcons(line))));
    if (d.id === 'signal')
      b.append(
        btn(
          STR.signals.rotate,
          () => {
            const done = this.commands.turnSignal(d);
            if (done.ok) this.onSignalBlock?.(d);
            else this.toast(done.message, 'warn');
            this.render();
          },
          'small',
        ),
        btn(STR.signals.guideButton, () => this.onSignalGuide?.(), 'small'),
      );
    const houses = this.houses;
    const h = def.residents && houses ? houses.at(d.x, d.y) : undefined;
    if (h && houses) {
      const cap = houses.capacity(h);
      const frac = houses.finished(h) ? h.residents / Math.max(1, cap) : h.progress;
      b.append(
        el(
          'div',
          { class: 'bar' },
          el('div', { class: 'bar-fill', style: `width:${Math.round(frac * 100)}%` }),
          el('div', {
            class: 'bar-label',
            text: houses.finished(h)
              ? `${STR.house.residents} ${h.residents} / ${cap}`
              : STR.house.stages[houses.stage(h)],
          }),
        ),
      );
      const view = upgradeView({
        check: houses.canUpgrade(h),
        level: h.level,
        work: h.work,
        instant: this.builder.free,
      });
      const up = upgradeRow(
        view,
        () => {
          houses.upgrade(h);
          this.render();
        },
        'small',
      );
      b.append(view.kind === 'work' ? up : el('div', { class: 'row' }, up));
    }
    b.append(
      el(
        'div',
        { class: 'row' },
        btn(
          STR.station.demolish,
          () => {
            this.commands.act(() => this.builder.removeDecor(d.x, d.y));
            this.close();
          },
          'small',
        ),
      ),
    );
  }
}
