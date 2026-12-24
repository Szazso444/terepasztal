import { beforeEach, describe, expect, it } from 'vitest';
import { defaultAlertSettings, AlertTracker } from '../sim/alerts';
import type { Building } from '../sim/buildings';
import { Research, RESEARCH_CARDS } from '../sim/research';
import { RESEARCH_FIELDS, RESEARCH_IDS, setResearchEffects } from '../sim/researchEffects';
import type { Station } from '../sim/stations';
import { setLanguage, STR } from '../strings';
import { cardLine, labView, researchDoneLine, researchView, researchWaits } from './researchView';

const lab = (x = 0, y = 0): Building => ({ id: 'laboratory', x, y }) as Building;
const station = (x: number, name = 'Halt'): Station => ({ x, y: 0, w: 1, h: 1, name }) as Station;

let labs: Building[];
let research: Research;
beforeEach(() => {
  labs = [lab()];
  research = new Research({
    seed: () => 7,
    tier: () => 0,
    residents: () => 120,
    buildings: () => labs,
  });
  research.load();
  setResearchEffects();
});

const field = (v: ReturnType<typeof researchView>, id = 'track') =>
  v.fields.find((f) => f.field === id)!;

describe('the Research screen', () => {
  it('offers cards and one price where no card is at work', () => {
    const f = field(researchView(research, [station(4)]));
    expect(f.work).toBeNull();
    expect(f.offer.map((c) => c.id)).toEqual(research.fields.track.offer);
    expect(f.price).toEqual(research.price('track'));
    expect(f.empty).toBe(false);
  });

  it('shows the card at work with what has come and what it asks for', () => {
    const card = research.fields.track.offer[0];
    research.pick('track', card);
    const s = research.fields.track;
    s.got = s.need / 4 + 0.5;
    const f = field(researchView(research, [station(4)]));
    expect(f.offer).toEqual([]);
    expect(f.price).toBeNull();
    expect(f.work).toMatchObject({ id: card, cargo: s.cargo, need: s.need, on: true });
    expect(f.work!.got).toBe(Math.floor(s.got));
    expect(f.work!.share).toBeCloseTo(s.got / s.need);
  });

  it('says so of a field that is switched off', () => {
    research.pick('track', research.fields.track.offer[0]);
    research.setOn('track', false);
    expect(field(researchView(research, [])).work!.on).toBe(false);
    expect(labView(research, labs[0], []).fields[0].state).toBe('off');
  });

  it('calls a field with no card and no offer empty, and lists what is finished', () => {
    const mine = RESEARCH_CARDS.filter((c) => c.field === 'track');
    research.done = mine.map((c) => c.id);
    Object.assign(research.fields.track, { offer: [], repeats: 3 });
    const f = field(researchView(research, []));
    expect(f.empty).toBe(true);
    expect(f.done).toHaveLength(mine.length + 1);
    expect(f.done.at(-1)).toEqual({
      id: 'repeat',
      name: STR.research.rounds(STR.research.repeat.track.name, 3),
      effect: STR.research.repeat.track.effect(6),
    });
  });

  it('tells a map with no Laboratory, or one no station is near, from a working one', () => {
    expect(researchView(research, [station(4)]).lab).toBe('ok');
    expect(researchView(research, [station(40)]).lab).toBe('far');
    expect(researchView(research, []).lab).toBe('far');
    labs = [];
    const v = researchView(research, [station(4)]);
    expect(v.lab).toBe('none');
    // neither blocks picking
    expect(field(v).offer.length).toBeGreaterThan(0);
  });
});

describe('the panel of a Laboratory', () => {
  it('names the stations near enough to this one, not to another', () => {
    const far = lab(100);
    labs.push(far);
    const stations = [station(4, 'Near'), station(95, 'By the other')];
    expect(labView(research, labs[0], stations).stations).toEqual(['Near']);
    expect(labView(research, far, stations).stations).toEqual(['By the other']);
  });

  it('says what a field at work still misses, and which wait', () => {
    research.pick('track', research.fields.track.offer[0]);
    const s = research.fields.track;
    s.got = 3;
    const v = labView(research, labs[0], []);
    expect(v.fields[0]).toMatchObject({ state: 'work', cargo: s.cargo, missing: s.need - 3 });
    expect(v.fields[1].state).toBe('waiting');
  });
});

describe('the alert "research waits for a choice"', () => {
  it('stands while a field waits and the map has a finished Laboratory', () => {
    expect(researchWaits(research)).toBe(true);
    labs = [];
    expect(researchWaits(research)).toBe(false);
    labs = [{ ...lab(), work: {} } as Building];
    expect(researchWaits(research)).toBe(false);
    labs = [lab()];
    for (const f of RESEARCH_FIELDS) research.pick(f, research.fields[f].offer[0]);
    expect(researchWaits(research)).toBe(false);
  });

  it('starts with an icon and a toast, and no pause', () => {
    const tracker = new AlertTracker();
    const settings = defaultAlertSettings();
    tracker.update([], settings, 0);
    const [fire] = tracker.update(
      [
        {
          key: 'research',
          kind: 'info',
          type: 'research',
          text: STR.research.waiting,
          target: { kind: 'research' },
        },
      ],
      settings,
      120,
    );
    expect(fire).toMatchObject({ toast: true, pause: false, popup: false });
    expect(settings.channels.research.icon).toBe(true);
  });
});

describe('the words of the cards', () => {
  it('give every card a name and one short effect line in both languages', () => {
    for (const lang of ['en', 'hu'] as const) {
      setLanguage(lang);
      for (const id of RESEARCH_IDS) {
        const c = STR.research.cards[id];
        expect(c.name, `${lang} ${id}`).toMatch(/\S/);
        expect(c.effect, `${lang} ${id}`).toMatch(/\S/);
        expect(c.effect.length, `${lang} ${id}`).toBeLessThanOrEqual(70);
      }
    }
    setLanguage('en');
  });

  it('name a finished card in its toast', () => {
    const line = researchDoneLine({ field: 'track', card: 'ballast' });
    const c = cardLine('track', 'ballast');
    expect(line).toContain(c.name);
    expect(line).toContain(c.effect);
  });
});
