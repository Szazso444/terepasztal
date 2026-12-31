import type { Train } from './trains';
import type { Builder } from './build';
import type { PowerGrid } from './power';
import type { TrackWear } from './wear';
import { contractTitle, type ContractBoard } from './contracts';
import { buildingDef, givesPower, missingInput, buildingLevel } from './buildings';
import { cargoName } from './cargo';
import { STR } from '../strings';
import { chipToken } from './chipToken';
import { rules } from './rules';
import { RESOURCE_IDS } from './stores';
import { trainToRecall, recallFactsOf } from './jamWayOut';
import { contractAtRisk, storeStaysFull, type AlertType } from './alerts';
import { shutByWork } from './upgrade';
import { railGaps, type RailGap } from './railGap';

export type NoticeKind = 'info' | 'warn' | 'bad';
export type NoticeTarget =
  | { kind: 'train'; id: number }
  | { kind: 'tile'; x: number; y: number }
  /** a junction: centre tile to pan to, contributing tiles to highlight */
  | { kind: 'junction'; id: number; x: number; y: number; tiles: { x: number; y: number }[] }
  /** no place on the map: the screen of the age that is ready */
  | { kind: 'age' }
  /** no place on the map: the Research screen */
  | { kind: 'research' }
  | null;
/**
 * The concepts a toast chip can show (spec section 6.4, minus the key badge, which belongs to the
 * choice cards). The UI maps each id to a picture; the simulation only names them.
 */
export const NOTICE_ICONS = [
  'coin',
  'train',
  'speedUp',
  'speedDown',
  'clock',
  'town',
  'contract',
  'rain',
  'fog',
  'wind',
  'snow',
  'water',
  'bridge',
  'line',
  'depot',
  'crew',
  'tools',
  'shovel',
  'warning',
  'flag',
  'check',
  'cross',
] as const;
export type NoticeIconId = (typeof NOTICE_ICONS)[number];
/** green, red or grey: good, bad or neutral for the player */
export const NOTICE_TONES = ['good', 'bad', 'neutral'] as const;
export type NoticeTone = (typeof NOTICE_TONES)[number];
export interface NoticeIcon {
  icon: NoticeIconId;
  tone: NoticeTone;
}
/** The tokens that name a known icon and tone, in order; anything else is dropped. */
export function validIcons(icons: readonly NoticeIcon[]): NoticeIcon[] {
  return icons
    .filter(
      (t) =>
        (NOTICE_ICONS as readonly string[]).includes(t.icon) &&
        (NOTICE_TONES as readonly string[]).includes(t.tone),
    )
    .map((t) => ({ icon: t.icon, tone: t.tone }));
}
export interface Notice {
  key: string;
  kind: NoticeKind;
  /** its row of the Notifications screen (`src/sim/alerts.ts`) */
  type: AlertType;
  text: string;
  target: NoticeTarget;
  /** what the Toast channel says in place of `text`; null when the event has a toast of its own */
  toast?: string | null;
  /** its toast is good news (an age begun), in the good tone whatever its row says */
  good?: boolean;
  /** small chips drawn beside the text in a toast; absent for a notice with none */
  icons?: NoticeIcon[];
  /** a button the notice offers: recall a train (the depot's own confirmation follows) */
  action?: { kind: 'recall'; trainId: number; label: string };
  /** wall-clock seconds; transient notices vanish after this */
  expires?: number;
}

/** Unusable pieces up to this many each have a notice; more gather into one with a count. */
const BROKEN_EACH = 3;

/**
 * Everything that deserves a marker: derived notices are recomputed from the live state every
 * refresh, transient ones (a failed contract, a purchase) are pushed with a lifetime.
 */
/** An amount of money as a chip in a string (the UI draws its icon), thousands apart as the language writes them. */
const moneyChip = (n: number, short = false) =>
  chipToken({
    id: 'money',
    amount: Math.round(n).toLocaleString('en-US').replace(/,/g, STR.format.thousandsMark),
    short,
  });

export class Notices {
  list: Notice[] = [];
  private transient: Notice[] = [];
  /** `store|good` of each good that counts as full (`storeStaysFull`) */
  private fullGoods = new Set<string>();
  onChange: (() => void) | null = null;

  push(n: Omit<Notice, 'expires'>, ttl = 30) {
    this.transient = this.transient.filter((t) => t.key !== n.key);
    const note: Notice = { ...n, expires: performance.now() / 1000 + ttl };
    if (n.icons) note.icons = validIcons(n.icons);
    this.transient.push(note);
  }
  /**
   * The pushed notices, said again after the language changed: `say` gives a text in the language
   * now, or null for one it cannot say, which keeps its words. Derived notices need none: they
   * are made again from the state at every refresh.
   */
  relabel(say: (text: string) => string | null) {
    for (const n of this.transient) {
      n.text = say(n.text) ?? n.text;
      if (n.toast) n.toast = say(n.toast) ?? n.toast;
    }
  }
  /** Withdraw a transient notice before its lifetime ends. */
  drop(key: string) {
    this.transient = this.transient.filter((t) => t.key !== key);
  }

  /** the stations cut off from every depot, kept until the track or the stations change */
  private gaps: { key: string; list: RailGap[] } | null = null;
  private gapsOf(builder: Builder): RailGap[] {
    const railed = builder.stations.filter((s) => !builder.isOrphaned(s));
    if (!railed.length) return [];
    const key = `${builder.track.version}|${railed.map((s) => s.id).join()}`;
    if (this.gaps?.key !== key) this.gaps = { key, list: railGaps(builder) };
    return this.gaps.list;
  }

  /** A notice for each unusable piece, or one with a count when there are many. */
  private brokenTrack(wear: TrackWear, out: Notice[]) {
    const at = wear.failedPieces();
    if (!at.length) return;
    const notice = (key: string, text: string, t: { x: number; y: number }): Notice => ({
      key,
      kind: 'bad',
      type: 'trackbroken',
      text,
      target: { kind: 'tile', x: t.x, y: t.y },
    });
    if (at.length > BROKEN_EACH)
      out.push(notice('track:broken', STR.notice.trackBrokenMany(at.length), at[0]));
    else
      for (const t of at)
        out.push(notice(`track${t.x},${t.y}:broken`, STR.notice.trackBroken(t.x, t.y), t));
  }

  refresh(src: {
    trains: Train[];
    builder: Builder;
    power: PowerGrid;
    wear: TrackWear;
    stuck?: { id: number; since: number }[];
    /** the jams in force (`Fleet.jamGroups`): trains that block each other with no passing loop */
    jams?: { ids: number[]; names: string[]; x: number; y: number }[];
    /** the contract board and the game time */
    contracts?: {
      board: Pick<ContractBoard, 'active' | 'offers' | 'remaining' | 'failFine' | 'fineCovered'>;
      now: number;
    };
    /** the funds: under `rules.lowMoneyWarn` they raise a warning */
    money?: number;
    /** a research field waits for the player to pick a card (`researchWaits`) */
    researchWaits?: boolean;
    /** the towns short of a need for a day or more (`Needs.shortTowns`), at their town hall */
    shortTowns?: { town: string; good: string; x: number; y: number }[];
  }) {
    const now = performance.now() / 1000;
    this.transient = this.transient.filter((t) => (t.expires ?? 0) > now);
    const out: Notice[] = [...this.transient];
    // a train in a jam has the jam's notice and its advice: no second one for being stuck
    const jamIds = new Set((src.jams ?? []).flatMap((j) => j.ids));
    for (const s of src.shortTowns ?? [])
      out.push({
        key: `town${s.x},${s.y}:${s.good}`,
        kind: 'warn',
        type: 'townshort',
        text: STR.needs.short(s.town, cargoName(s.good)),
        target: { kind: 'tile', x: s.x, y: s.y },
      });
    for (const t of src.trains) {
      const target = { kind: 'train' as const, id: t.id };
      if (t.state === 'noFuel')
        out.push({
          key: `t${t.id}:fuel`,
          kind: 'bad',
          type: 'nofuel',
          text: t.outOfRods ? STR.notice.noRods(t.name) : STR.notice.outOfFuel(t.name),
          target,
        });
      else if (t.state === 'noPower')
        out.push({
          key: `t${t.id}:power`,
          kind: 'bad',
          type: 'nofuel',
          text: STR.notice.noPower(t.name),
          target,
        });
      else if (t.state === 'overweight')
        out.push({
          key: `t${t.id}:heavy`,
          kind: 'bad',
          type: 'noroute',
          text: STR.notice.overweight(t.name),
          target,
        });
      else if (t.state === 'noRoute' || t.state === 'stranded') {
        // the stop it cannot reach, named, when it has one (a maintenance train has none)
        const id =
          t.maintaining || !t.route.length
            ? undefined
            : (t.detour ?? t.route[t.routeIndex % t.route.length]);
        const stop = id === undefined ? undefined : src.builder.stationById(id);
        out.push({
          key: `t${t.id}:route`,
          kind: 'warn',
          type: 'noroute',
          text: stop ? STR.notice.noRouteTo(t.name, stop.name) : STR.notice.noRoute(t.name),
          target,
        });
      } else if (t.state === 'repairing' && t.repairUnpaid)
        out.push({
          key: `t${t.id}:repairfunds`,
          kind: 'warn',
          type: 'starved',
          text: STR.notice.repairUnpaid(t.name),
          target,
        });
      else if (t.eco)
        out.push({
          key: `t${t.id}:eco`,
          kind: 'warn',
          type: 'slow',
          text: STR.notice.ecoMode(t.name),
          target,
        });
      else if (src.stuck?.some((x) => x.id === t.id) && !jamIds.has(t.id))
        out.push({
          key: `t${t.id}:stuck`,
          kind: 'bad',
          type: 'stuck',
          text: STR.notice.stuck(t.name, Math.round(src.stuck.find((x) => x.id === t.id)!.since)),
          target,
        });
      else if (t.blocked && t.blockedTime > 8 && !jamIds.has(t.id))
        out.push({
          key: `t${t.id}:held`,
          kind: 'info',
          type: 'slow',
          text: STR.notice.held(t.name),
          target,
        });
    }
    // one notice per jam, made again from the fleet at every refresh, so it stands while the jam does
    for (const j of src.jams ?? []) {
      // the way out at once: the train whose recall costs least, named, with a button that asks
      const members = src.trains.filter((t) => j.ids.includes(t.id));
      const recallId = trainToRecall(members.map(recallFactsOf));
      const recall = members.find((t) => t.id === recallId);
      out.push({
        key: `jam:${j.ids.join('-')}`,
        kind: 'bad',
        type: 'jam',
        text: STR.notice.jam(j.names, recall?.name ?? null),
        toast: STR.notice.jamToast(j.names, recall?.name ?? null),
        target: { kind: 'tile', x: j.x, y: j.y },
        ...(recall
          ? {
              action: {
                kind: 'recall' as const,
                trainId: recall.id,
                label: STR.notice.recallTrain(recall.name),
              },
            }
          : {}),
      });
    }
    for (const s of src.builder.stations) {
      if (src.builder.isOrphaned(s))
        out.push({
          key: `s${s.id}:orphan`,
          kind: 'bad',
          type: 'noroute',
          text: STR.notice.orphaned(s.name),
          target: { kind: 'tile', x: s.x, y: s.y },
        });
    }
    for (const g of this.gapsOf(src.builder))
      out.push({
        key: `s${g.station.id}:cutoff`,
        kind: 'warn',
        type: 'noroute',
        text: STR.notice.cutOff(g.station.name),
        target: { kind: 'tile', x: g.at.x, y: g.at.y },
      });
    const plantsWired = new Set<string>();
    for (const e of src.power.edges()) {
      if (e.a.plant) plantsWired.add(`${e.a.x},${e.a.y}`);
      if (e.b.plant) plantsWired.add(`${e.b.x},${e.b.y}`);
    }
    // the places whose works already say they are full
    const worksFull = new Set<string>();
    for (const b of src.builder.buildings.values()) {
      // closed for its upgrade: off the grid and idle on purpose, nothing to report
      if (shutByWork(b.work, buildingLevel(b))) continue;
      const def = buildingDef(b.id);
      const target = { kind: 'tile' as const, x: b.x, y: b.y };
      if (givesPower(b) && !plantsWired.has(`${b.x},${b.y}`))
        out.push({
          key: `b${b.x},${b.y}:wire`,
          kind: 'warn',
          type: 'starved',
          text: STR.notice.unwired(def.name),
          target,
        });
      else if (b.reason === 'inputs') {
        const store = src.builder.stores.worksStore(b);
        const m = missingInput(b, store);
        out.push({
          key: `b${b.x},${b.y}:in`,
          kind: 'warn',
          type: 'starved',
          text: store
            ? STR.notice.starved(def.name, m ? cargoName(m) : '?')
            : STR.notice.noStore(def.name, rules.buildReach),
          target,
        });
      } else if (b.reason === 'full') {
        const store = src.builder.stores.worksStore(b);
        if (store) worksFull.add(store.key);
        out.push({
          key: `b${b.x},${b.y}:full`,
          kind: 'info',
          type: 'full',
          text: STR.notice.full(def.name),
          target,
        });
      }
    }
    // a place that keeps goods (the global stock too), full of one or more of them.
    // A works saying so has already told of that place
    const stores = src.builder.stores;
    const fullGoods = new Set<string>();
    for (const pool of stores.places()) {
      const full = RESOURCE_IDS.filter((id) => {
        if (id === 'power' || pool.cap(id) <= 0) return false;
        const good = `${pool.key}|${id}`;
        if (!storeStaysFull(this.fullGoods.has(good), pool.get(id), pool.cap(id))) return false;
        fullGoods.add(good);
        return true;
      });
      if (full.length && !worksFull.has(pool.key))
        out.push({
          key: `store:${pool.key}:full`,
          kind: 'warn',
          type: 'full',
          text: STR.notice.storeFull(stores.label(pool), full.map(cargoName).join(', ')),
          // the global stock stands nowhere
          target:
            pool.key === stores.global.key
              ? null
              : { kind: 'tile', x: pool.anchor.x, y: pool.anchor.y },
        });
    }
    this.fullGoods = fullGoods;
    this.brokenTrack(src.wear, out);
    if (src.contracts) {
      const { board, now } = src.contracts;
      const destOf = (destId: number): NoticeTarget => {
        const dest = src.builder.stationById(destId);
        return dest ? { kind: 'tile', x: dest.x, y: dest.y } : null;
      };
      for (const c of board.active)
        if (contractAtRisk(board.remaining(c, now), c.delivered, c.amount))
          out.push({
            key: `contract:${c.id}:risk`,
            kind: 'warn',
            type: 'contract',
            text: STR.notice.contractAtRisk(contractTitle(c.name)),
            target: destOf(c.destId),
          });
      for (const c of board.offers) {
        // what a miss would cost, said where the player is asked; and when the money cannot cover
        // it, that it would end the game (nothing on Easy, where a miss costs nothing)
        const fine = board.failFine(c);
        const name = contractTitle(c.name);
        const text =
          fine <= 0
            ? STR.notice.contractOffered(name)
            : board.fineCovered(c)
              ? STR.notice.contractOfferedFine(name, moneyChip(fine))
              : STR.notice.contractOfferedRisk(name, moneyChip(fine, true));
        out.push({
          key: `offer:${c.id}`,
          kind: 'info',
          type: 'offer',
          text,
          target: destOf(c.destId),
        });
      }
    }
    if (src.money !== undefined && src.money < rules.lowMoneyWarn)
      out.push({
        key: 'lowMoney',
        kind: 'bad',
        type: 'lowmoney',
        text: STR.notice.lowMoney,
        target: null,
      });
    if (src.researchWaits)
      out.push({
        key: 'research',
        kind: 'info',
        type: 'research',
        text: STR.research.waiting,
        target: { kind: 'research' },
      });
    const order = { bad: 0, warn: 1, info: 2 };
    out.sort((a, b) => order[a.kind] - order[b.kind]);
    const key = out.map((n) => n.key + n.kind).join('|');
    const prev = this.list.map((n) => n.key + n.kind).join('|');
    this.list = out;
    if (key !== prev) this.onChange?.();
  }
}
