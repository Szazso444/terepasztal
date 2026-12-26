/**
 * Research: three fields side by side, each with one card at work. A card is paid for in goods of
 * the age the player is in, and trains bring them: what is unloaded at a station within
 * `RESEARCH.reach` tiles of a Laboratory goes to the cards first, as it does to a landmark under
 * restoration, and the rest goes on to contracts and the store. A finished card opens a choice of up
 * to three new ones; none is ever lost, one that was passed over comes up less often.
 *
 * How it scales (docs/superpowers/specs/2026-12-23-research-design.md): an amount is what a few makers
 * of the good (`makers`), at the level the age allows, turn out in `paceMinutes`, times the square
 * root of how much bigger or smaller than usual the player's town is, so a network twice the size
 * keeps half of its lead. It is worked out from the running content and tuning, so a change of what
 * works make moves the prices with it. The amount is fixed when the card is picked. What a finished card does is in `src/sim/researchEffects.ts` and where each is read.
 */
import researchJson from '../data/research.json';
import { hash2, hashString } from '../engine/rng';
import { isHiddenAge, shownAge } from './ages';
import {
  BUILDING_DEFS,
  buildingDef,
  buildingLevel,
  buildingRate,
  buildingRecipe,
  buildingSpan,
  type Building,
} from './buildings';
import { levelCap } from './levels';
import { inSupplyMode, supplyMode } from './supply';
import { rules, weekSeconds } from './rules';
import { STATION_DEFS, weeklyOutput, type Station } from './stations';
import type { DeliveryEvent } from './trains';
import {
  RESEARCH_FIELDS,
  setResearchEffects,
  type ResearchField,
  type ResearchId,
} from './researchEffects';
import { shutByWork } from './upgrade';

export interface ResearchCard {
  id: ResearchId;
  field: ResearchField;
  /** the age whose deck it joins; it stays there in every later one */
  age: number;
}
/**
 * What a field asks for in one age: a good, another where the simple chain lacks it, and how many of
 * its makers, working for research alone, keep the field at its pace.
 */
export interface ResearchPrice {
  cargo: string;
  simple?: string;
  makers: number;
}
export type ResearchAge = { residents: number } & Record<ResearchField, ResearchPrice>;
export interface ResearchData {
  reach: number;
  paceMinutes: number;
  /** the share of a full amount the first card of each field asks, so the three never end together */
  firstShare: number[];
  repeatMul: number;
  repeatMax: number;
  ages: ResearchAge[];
  cards: ResearchCard[];
}
export const RESEARCH = researchJson as ResearchData;
export const RESEARCH_CARDS: readonly ResearchCard[] = RESEARCH.cards;
/** The most cards on offer at once. */
export const OFFER_SIZE = 3;
/** How far the size of the network moves an amount, at the most either way. */
const SIZE_RANGE = [0.5, 2] as const;
const EPS = 1e-6;

/**
 * Units a week of the good that its best maker of the running chain turns out in `age`, at the
 * highest level the age allows it; 0 when nothing makes it by then.
 */
export function makerOutput(cargo: string, age: number): number {
  let best = 0;
  for (const s of STATION_DEFS) {
    const level = levelCap(s.tier ?? 0, age);
    if (!s.terrain || (s.tier ?? 0) > age || !inSupplyMode(s)) continue;
    if (s.produces.some((p) => p.cargo === cargo && p.level <= level))
      best = Math.max(best, weeklyOutput(level, 1, rules, s.id));
  }
  for (const d of BUILDING_DEFS) {
    if (!d.perWeek || (d.tier ?? 0) > age || !inSupplyMode(d)) continue;
    const b = { id: d.id, level: levelCap(d.tier ?? 0, age) };
    best = Math.max(best, (buildingRecipe(b).out[cargo] ?? 0) * buildingRate(b));
  }
  return best;
}

/** The research a field repeats once its deck is empty; no card of the data may take the name. */
export const REPEAT = 'repeat';
export type Offer = ResearchId | typeof REPEAT;

/** Is the station near enough to the laboratory to hand goods over (Chebyshev, footprint to footprint)? */
export function labReaches(b: Building, s: Station): boolean {
  const { w, h } = buildingSpan(buildingDef(b.id), b.rot ?? 0);
  const dx = Math.max(0, b.x - (s.x + s.w - 1), s.x - (b.x + w - 1));
  const dy = Math.max(0, b.y - (s.y + s.h - 1), s.y - (b.y + h - 1));
  return Math.max(dx, dy) <= RESEARCH.reach;
}

const isOpenLab = (b: Building) =>
  !!buildingDef(b.id).laboratory && !shutByWork(b.work, buildingLevel(b));
/** Does the field miss the cargo for the card at work? */
const shortOf = (f: FieldState, cargo: string) =>
  !!f.card && f.on && f.cargo === cargo && f.need - f.got > EPS;

export const researchCard = (id: string): ResearchCard | undefined =>
  RESEARCH_CARDS.find((c) => c.id === id);

export interface FieldState {
  /** the card at work; null while the player has one to pick */
  card: Offer | null;
  /** the cards to pick from, empty while one is at work or the field has none left */
  offer: Offer[];
  /** what the card at work asks for and what has come */
  cargo: string;
  need: number;
  got: number;
  /** cards finished in the field, repeats included */
  finished: number;
  /** rounds of the repeatable research done */
  repeats: number;
  /** off: the Laboratory takes no goods for the field, and they go where they went without it */
  on: boolean;
}
export interface ResearchJSON {
  fields: Record<string, Partial<FieldState>>;
  done: string[];
  /** how often a card was on offer and another was picked */
  passed: Record<string, number>;
}
export type ResearchEvent = { field: ResearchField; card: Offer };

/** What the registry reads of the game. */
export interface ResearchDeps {
  seed: () => number;
  /** the age the player is in (`Economy.tier`) */
  tier: () => number;
  residents: () => number;
  buildings: () => Iterable<Building>;
}

const emptyField = (): FieldState => ({
  card: null,
  offer: [],
  cargo: '',
  need: 0,
  got: 0,
  finished: 0,
  repeats: 0,
  on: true,
});
const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;

export class Research {
  fields: Record<ResearchField, FieldState> = {
    track: emptyField(),
    machine: emptyField(),
    town: emptyField(),
  };
  done: string[] = [];
  passed: Record<string, number> = {};
  /** a card was finished: its effect runs already */
  onDone: ((e: ResearchEvent) => void) | null = null;

  constructor(private readonly d: ResearchDeps) {}

  // ------------------------------------------------------------------ the decks
  /** The age whose goods research asks for now. */
  private get age(): number {
    return shownAge(this.d.tier());
  }
  /** The cards the field could still offer in the age the player is in. */
  deck(field: ResearchField): ResearchCard[] {
    return RESEARCH_CARDS.filter(
      (c) =>
        c.field === field && c.age <= this.age && !isHiddenAge(c.age) && !this.done.includes(c.id),
    );
  }
  /**
   * Fill the offers: up to three cards, those of this age three times as likely, one passed over
   * once half as likely and twice a quarter. The draw hangs on the seed and the field's count alone,
   * so a reload deals the same cards. An offer short of three takes more in when an age brings them.
   */
  deal() {
    for (const field of RESEARCH_FIELDS) {
      const f = this.fields[field];
      if (f.card) continue;
      const left = this.deck(field).filter((c) => !f.offer.includes(c.id));
      if (left.length && f.offer.includes(REPEAT)) f.offer = [];
      while (f.offer.length < OFFER_SIZE && left.length) {
        const weights = left.map(
          (c) => (c.age === this.age ? 3 : 1) * 0.5 ** Math.min(2, this.passed[c.id] ?? 0),
        );
        const roll = hash2(f.finished, f.offer.length, this.d.seed() ^ hashString(field));
        let at = roll * weights.reduce((a, b) => a + b, 0);
        let k = 0;
        while (k < left.length - 1 && (at -= weights[k]) >= 0) k++;
        f.offer.push(left.splice(k, 1)[0].id);
      }
      if (!f.offer.length && f.repeats < RESEARCH.repeatMax) f.offer = [REPEAT];
    }
  }

  // ------------------------------------------------------------------ the price
  /** What a card of the field would ask for if it were picked now. */
  price(field: ResearchField): { cargo: string; amount: number } {
    const row = RESEARCH.ages[this.age];
    const p = row[field];
    const cargo = supplyMode() === 'simple' ? (p.simple ?? p.cargo) : p.cargo;
    const usual =
      (makerOutput(cargo, this.age) * p.makers * RESEARCH.paceMinutes * 60) / weekSeconds();
    const f = this.fields[field];
    const [lo, hi] = SIZE_RANGE;
    const size = Math.min(hi, Math.max(lo, Math.sqrt(this.d.residents() / row.residents)));
    const first = f.finished ? 1 : (RESEARCH.firstShare[RESEARCH_FIELDS.indexOf(field)] ?? 1);
    const again = f.offer[0] === REPEAT ? RESEARCH.repeatMul ** f.repeats : 1;
    const amount = usual * size * first * again * rules.researchCostMul;
    return {
      cargo,
      amount: Math.max(1, amount < 100 ? Math.round(amount) : Math.round(amount / 5) * 5),
    };
  }

  // ------------------------------------------------------------------ the player's choices
  /** Start one of the cards on offer; false when it is not. */
  pick(field: ResearchField, card: Offer): boolean {
    const f = this.fields[field];
    if (f.card || !f.offer.includes(card)) return false;
    const { cargo, amount } = this.price(field);
    for (const o of f.offer)
      if (o !== card && o !== REPEAT) this.passed[o] = (this.passed[o] ?? 0) + 1;
    Object.assign(f, { card, offer: [], cargo, need: amount, got: 0 });
    return true;
  }
  /** Whether the Laboratory takes goods for the field. */
  setOn(field: ResearchField, on: boolean) {
    this.fields[field].on = on;
  }
  /** The fields that wait for the player to pick a card. */
  waiting(): ResearchField[] {
    return RESEARCH_FIELDS.filter((x) => !this.fields[x].card && this.fields[x].offer.length > 0);
  }

  // ------------------------------------------------------------------ deliveries
  /** The finished laboratories of the map. */
  laboratories(): Building[] {
    return [...this.d.buildings()].filter(isOpenLab);
  }
  /** Is a finished laboratory within reach of the station? */
  reaches(s: Station): boolean {
    for (const b of this.d.buildings()) if (isOpenLab(b) && labReaches(b, s)) return true;
    return false;
  }
  /** The fields that miss the cargo, the one furthest from done first. */
  private short(cargo: string): FieldState[] {
    return RESEARCH_FIELDS.map((x) => this.fields[x])
      .filter((f) => shortOf(f, cargo))
      .sort((a, b) => a.got / a.need - b.got / b.need);
  }
  /** How much of the cargo research still misses at the station: 0 with no laboratory in reach. */
  wants(s: Station, cargo: string): number {
    // asked for every wagon and every station it could go to, so it makes no list
    let missing = 0;
    for (const x of RESEARCH_FIELDS) {
      const f = this.fields[x];
      if (shortOf(f, cargo)) missing += f.need - f.got;
    }
    return missing > 0 && this.reaches(s) ? missing : 0;
  }
  /** Credit a delivery, up to what is missing; returns the units taken. */
  credit(e: DeliveryEvent): number {
    const short = this.short(e.cargo);
    if (!short.length || !this.reaches(e.station)) return 0;
    let left = e.amount;
    for (const f of short) {
      const n = Math.min(left, f.need - f.got);
      f.got += n;
      left -= n;
      if (f.need - f.got <= EPS) this.finish(RESEARCH_FIELDS.find((x) => this.fields[x] === f)!);
      if (left <= EPS) break;
    }
    return e.amount - left;
  }
  private finish(field: ResearchField) {
    const f = this.fields[field];
    const card = f.card!;
    if (card === REPEAT) f.repeats++;
    else this.done.push(card);
    f.finished++;
    Object.assign(f, { card: null, cargo: '', need: 0, got: 0 });
    this.apply();
    this.deal();
    this.onDone?.({ field, card });
  }
  /** Hand what is finished to the rules that read it. */
  private apply() {
    const { track, machine, town } = this.fields;
    setResearchEffects(this.done, {
      track: track.repeats,
      machine: machine.repeats,
      town: town.repeats,
    });
  }

  // ------------------------------------------------------------------ the save
  toJSON(): ResearchJSON {
    const fields: ResearchJSON['fields'] = {};
    for (const x of RESEARCH_FIELDS)
      fields[x] = { ...this.fields[x], offer: [...this.fields[x].offer] };
    return { fields, done: [...this.done], passed: { ...this.passed } };
  }
  /**
   * Take a save's research in, or start with none. A card the content no longer has is let go of
   * where it was at work or on offer, and stays in `done`, where it does nothing.
   */
  load(j?: Partial<ResearchJSON> | null) {
    this.done = Array.isArray(j?.done)
      ? [...new Set(j.done.filter((x) => typeof x === 'string'))]
      : [];
    this.passed = {};
    for (const [k, v] of Object.entries(j?.passed ?? {})) if (isCount(v)) this.passed[k] = v;
    for (const field of RESEARCH_FIELDS) {
      const f = emptyField();
      const s = j?.fields?.[field];
      if (s) {
        const known = (o: unknown): o is Offer =>
          o === REPEAT ||
          (researchCard(String(o))?.field === field && !this.done.includes(String(o)));
        f.on = s.on !== false;
        if (isCount(s.finished)) f.finished = Math.floor(s.finished);
        if (isCount(s.repeats)) f.repeats = Math.min(RESEARCH.repeatMax, Math.floor(s.repeats));
        if (known(s.card) && typeof s.cargo === 'string' && isCount(s.need) && s.need >= 1) {
          Object.assign(f, { card: s.card, cargo: s.cargo, need: s.need });
          // never all of it: a delivery finishes the card, so a damaged save cannot hold it up
          f.got = isCount(s.got) ? Math.min(s.got, s.need - EPS * 2) : 0;
        } else if (Array.isArray(s.offer))
          f.offer = [...new Set(s.offer.filter(known))].slice(0, OFFER_SIZE);
      }
      this.fields[field] = f;
    }
    this.apply();
    this.deal();
  }
}

/** Problems with the research table; empty means valid. `cargo` lists the goods of the game. */
export function researchProblems(data: ResearchData, cargo: readonly string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const c of data.cards) {
    if (seen.has(c.id)) out.push(`card ${c.id}: listed twice`);
    seen.add(c.id);
    if (!RESEARCH_FIELDS.includes(c.field)) out.push(`card ${c.id}: no field is called ${c.field}`);
    if (!data.ages[c.age]) out.push(`card ${c.id}: there is no age ${c.age}`);
  }
  data.ages.forEach((a, i) => {
    if (!(a.residents > 0)) out.push(`age ${i}: residents must be above 0`);
    for (const x of RESEARCH_FIELDS) {
      const p = a[x];
      if (!p || !(p.makers > 0)) out.push(`age ${i} ${x}: needs makers above 0`);
      for (const id of [p?.cargo, p?.simple])
        if (id !== undefined && !cargo.includes(id))
          out.push(`age ${i} ${x}: no cargo is called ${id}`);
    }
  });
  return out;
}
