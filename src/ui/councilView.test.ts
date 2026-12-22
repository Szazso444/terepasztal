import { beforeEach, describe, expect, it } from 'vitest';
import { Commands } from '../sim/commands';
import { COUNCIL_LEVELS } from '../sim/council';
import { HOUSE_ID } from '../sim/houses';
import { DEFAULT_RULES, rules } from '../sim/rules';
import { STR } from '../strings';
import { line, simWorld, station } from '../testing/simWorld';
import { councilLine, councilView } from './councilView';
import { missingRich, stripRich } from './resTokens';

beforeEach(() => Object.assign(rules, DEFAULT_RULES));

/** A town with `houses` finished full Houses beside a warehouse, and a stocked store. */
function scene(houses = 3, stocked = 1200) {
  const w = simWorld({ terrain: 'grass', size: 64, seed: 7, supply: 'full' });
  line(w, 2, 31, 60);
  const hall = station(w, 'town', 30, 30);
  station(w, 'warehouse', 34, 30);
  const town = w.towns.byStation(hall.id)!;
  w.builder.free = true;
  for (let i = 0; i < houses; i++) w.builder.placeDecor(26, 24 + 2 * i, HOUSE_ID, 0);
  w.builder.free = false;
  w.houses.finishAll();
  for (const h of w.houses.houses.values()) h.residents = w.houses.capacity(h);
  w.towns.refresh();
  w.stores.refresh();
  const store = w.stores.byKey(`town:${town.id}`)!;
  for (const id of ['wood', 'stone', 'iron', 'food']) store.amounts.set(id, stocked);
  w.economy.money = 100_000;
  const view = () => councilView(w.council, w.towns, w.builder, town);
  const govern = (level: number) => Object.assign(w.council.state(town.id), { level, on: true });
  const commands = new Commands({ ...w, council: w.council });
  return { w, town, store, view, govern, commands };
}

describe('what the town hall says about its council', () => {
  it('says nobody governs a town, and offers the first level with its price', () => {
    const v = scene(1).view();
    expect(v.title).toBeNull();
    expect(v.does).toBe(STR.council.none);
    expect(v.on).toBeNull();
    expect(v.line).toBeNull();
    expect(v.next?.name).toBe(STR.council.names[0]);
    expect(stripRich(v.next!.price)).toContain('1');
    // too few people yet: the button is shut and says how many it takes
    expect(v.next?.enabled).toBe(false);
    expect(v.next?.reason).toBe(STR.council.needResidents(COUNCIL_LEVELS[0].residents));
  });

  it('says what the council is about to do', () => {
    const s = scene();
    s.govern(1);
    const v = s.view();
    expect(v.title).toBe(STR.council.names[0]);
    expect(v.on).toBe(true);
    expect(v.reserve).toBe(200);
    expect(v.line?.text).toMatch(new RegExp(`^${STR.council.ready('')}`));
  });

  it('names the goods it waits for, with their icons', () => {
    const s = scene(3, 1200);
    s.govern(1);
    s.w.council.setReserve(s.town, 50);
    s.store.amounts.set('wood', 0);
    s.store.amounts.set('stone', 0);
    const line = s.view().line!;
    expect(line.tone).toBe('warn');
    const d = s.w.council.decide(s.town);
    if (d.state !== 'goods') throw new Error(`expected to wait for goods, got ${d.state}`);
    expect(line.text).toContain(missingRich(d.short));
  });

  it('says it is switched off, and offers the next level until the highest', () => {
    const s = scene();
    s.govern(3);
    s.w.council.setOn(s.town, false);
    expect(s.view().line?.text).toBe(STR.council.switchedOff);
    expect(s.view().next).toBeNull();
  });

  it('lists the works under way', () => {
    const s = scene();
    s.govern(1);
    s.w.council.tick(1);
    const v = s.view();
    expect(v.works).toHaveLength(1);
    expect(v.works[0]).toContain('%');
  });

  it('never calls an unfinished work finished', () => {
    const s = scene();
    s.govern(1);
    s.w.council.tick(1);
    for (const h of s.w.houses.houses.values()) if (h.progress < 1) h.progress = 0.999;
    expect(s.view().works[0]).toContain('99%');
  });

  it('gives the rank and the people of the town', () => {
    const s = scene();
    const v = s.view();
    expect(v.residents).toBe(s.w.towns.population(s.town));
    expect(v.rank).toBe(STR.council.ranks[v.residents >= 50 ? 1 : 0]);
  });

  it('has one short line for the list of towns, none without a council', () => {
    const s = scene();
    expect(councilLine(s.w.council, s.town)).toBeNull();
    s.govern(2);
    expect(councilLine(s.w.council, s.town)).toContain(STR.council.names[1]);
    s.w.council.setOn(s.town, false);
    expect(councilLine(s.w.council, s.town)).toContain(STR.council.switchedOff);
  });
});

describe('the council’s commands', () => {
  it('buys a level, switches it and sets what it keeps back', () => {
    const s = scene(12);
    const wood = s.store.get('wood');
    expect(s.commands.buyCouncil(s.town).ok).toBe(true);
    expect(s.w.council.state(s.town.id)).toMatchObject({ level: 1, on: true });
    expect(s.store.get('wood')).toBeLessThan(wood);
    expect(s.commands.setCouncilOn(s.town, false).ok).toBe(true);
    expect(s.w.council.state(s.town.id).on).toBe(false);
    expect(s.commands.setCouncilReserve(s.town, 400).ok).toBe(true);
    expect(s.w.council.state(s.town.id).reserve).toBe(400);
  });

  it('refuses with the reason and changes nothing', () => {
    const s = scene(1);
    const money = s.w.economy.money;
    expect(s.commands.buyCouncil(s.town)).toEqual({
      ok: false,
      message: STR.council.needResidents(COUNCIL_LEVELS[0].residents),
    });
    expect(s.w.economy.money).toBe(money);
    expect(s.w.council.state(s.town.id).level).toBe(0);
  });
});
