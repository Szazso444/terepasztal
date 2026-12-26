import { afterEach, describe, it, expect } from 'vitest';
import { tractionKey } from '../sim/atomic';
import { shownCargo } from './resourceOrder';
import { LOCOS, WAGONS, type LocoDef, type WagonDef } from '../gacha/items';
import { vehicleSpec } from '../sim/body';
import { tankCap } from '../sim/rules';
import { setResearchEffects } from '../sim/researchEffects';
import { STR } from '../strings';
import { chipToken, namesRich } from './resTokens';
import { vehicleFacts, vehicleProperties } from './vehicleProperties';

/** The values a vehicle's data stores that the player should only ever read as names. */
function storedValues(d: LocoDef | WagonDef): string[] {
  const s = vehicleSpec(d);
  const out: string[] = [s.size, s.plan];
  if (d.size) out.push(d.size);
  if ('plan' in d && d.plan) out.push(d.plan);
  if ('type' in d) out.push(d.type);
  if ('carries' in d) out.push(d.carries, ...(d.accepts ?? []));
  return out;
}

/** A line, each ' · ' part of it, and each ', ' item of a part, with text in parentheses dropped. */
function pieces(line: string): string[] {
  const parts = line
    .replace(/\s*\([^)]*\)/g, '')
    .split(' · ')
    .map((p) => p.trim());
  return [line, ...parts, ...parts.flatMap((p) => p.split(', ').map((i) => i.trim()))];
}

describe('the data sheet of a vehicle', () => {
  const vehicles: (LocoDef | WagonDef)[] = [...LOCOS, ...WAGONS];

  it('covers locomotives and wagons, every body plan among them', () => {
    expect(LOCOS.length).toBeGreaterThan(0);
    expect(WAGONS.length).toBeGreaterThan(0);
    const plans = new Set(vehicles.map((d) => vehicleSpec(d).plan));
    // a rendered model's plan is read off its gear: none ships as a one-frame Meyer any more
    expect([...plans].sort()).toEqual(['garratt', 'rigid', 'tender']);
  });

  it('shows no stored size, body plan, type, cargo class or cargo id, and no empty line', () => {
    for (const d of vehicles) {
      const stored = new Set(storedValues(d));
      const lines = vehicleProperties(d.id);
      expect(lines.length, d.id).toBeGreaterThan(0);
      for (const line of lines) {
        expect(line.trim(), `${d.id}: an empty line`).not.toBe('');
        expect(line, d.id).not.toMatch(/undefined|NaN/);
        for (const p of pieces(line))
          expect(stored.has(p), `${d.id}: "${p}" in "${line}"`).toBe(false);
      }
    }
  });

  it('leaves out the accepted-cargo line of a wagon whose class has no cargo', () => {
    // no wagon in the shipped data has an empty `accepts`, so each one is copied without it
    for (const base of [...WAGONS]) {
      const full = vehicleProperties(base.id);
      for (const accepts of [[], undefined]) {
        const id = `${base.id}__no_cargo`;
        WAGONS.push({ ...base, id, accepts });
        const tag = `${id} with accepts ${JSON.stringify(accepts)}`;
        try {
          const lines = vehicleProperties(id);
          for (const line of lines) expect(line.trim(), `${tag}: an empty line`).not.toBe('');
          // the same sheet with one line left out: the one naming the cargo the wagon takes
          const dropped = full.findIndex((l) => !lines.includes(l));
          expect(dropped, `${tag}: no line left out of ${full.join(' | ')}`).not.toBe(-1);
          expect(lines, tag).toEqual(full.filter((_, i) => i !== dropped));
          for (const c of shownCargo(base.accepts ?? []))
            expect(full[dropped], tag).toContain(namesRich([c]));
        } finally {
          WAGONS.splice(
            WAGONS.findIndex((w) => w.id === id),
            1,
          );
        }
      }
    }
  });

  it('states the tile count once, on the first line', () => {
    // a length in tiles; "tiles/s" is a speed and "per tile" a rate
    const length = /\d+(?:\.\d+)? tiles?\b(?!\/)/g;
    for (const d of vehicles) {
      const lines = vehicleProperties(d.id);
      const found = lines.map((l) => l.match(length) ?? []);
      expect(found[0], `${d.id}: ${lines[0]}`).toHaveLength(1);
      // to a tenth: the player reads a size, not a measurement
      expect(parseFloat(found[0][0]), d.id).toBe(Math.round(vehicleSpec(d).L * 10) / 10);
      expect(found.slice(1).flat(), `${d.id}: ${lines.join(' | ')}`).toEqual([]);
    }
  });

  it('names the size, the body plan and the type or cargo class in the crafting list', () => {
    for (const d of vehicles) {
      const s = vehicleSpec(d);
      // the crafting list shows the first three lines
      const [body, , what] = vehicleProperties(d.id);
      expect(body, d.id).toContain(STR.roster.sizes[s.size]);
      expect(body, d.id).toContain(STR.vehicle.plan[s.plan]);
      expect(what, d.id).toContain(
        'type' in d
          ? STR.roster.type[tractionKey(d)]
          : // a maintenance wagon carries nothing: how fast it mends stands there
            d.maintenance
            ? STR.vehicle.mends(d.mendSpeed ?? 1)
            : STR.roster.carries[d.carries],
      );
    }
  });

  it('tells the skill of every maintenance machine that has one, in both languages', () => {
    const skilled = vehicles.filter((d) => d.mendSkill);
    expect(skilled).toHaveLength(10);
    for (const d of skilled) {
      expect(STR.vehicle.skill[d.mendSkill!], d.id).toBeTruthy();
      expect(vehicleProperties(d.id), d.id).toContain(STR.vehicle.skill[d.mendSkill!]);
    }
  });

  it('is the same sheet as labelled facts: the lines, in order, each with a label to read', () => {
    for (const d of vehicles) {
      const facts = vehicleFacts(d.id);
      expect(
        facts.map((f) => f.line),
        d.id,
      ).toEqual(vehicleProperties(d.id));
      expect(new Set(facts.map((f) => f.key)).size, `${d.id}: a key twice`).toBe(facts.length);
      for (const f of facts) {
        expect(STR.vehicle.fact[f.key], `${d.id}: no label for ${f.key}`).toBeTruthy();
        expect(f.value.trim(), `${d.id}: an empty ${f.key}`).not.toBe('');
      }
      expect(facts[0].key, d.id).toBe('body');
      expect(facts[facts.length - 1].key, d.id).toBe('track');
    }
  });

  it('leaves the tank rows without the label their line starts with', () => {
    for (const d of vehicles) {
      for (const f of vehicleFacts(d.id)) {
        if (f.key !== 'fuel' && f.key !== 'water') continue;
        // the fuel line starts with its label; the water line has the water's icon after its
        // number instead, so it names no resource beside an amount
        const line =
          f.key === 'fuel'
            ? `${STR.vehicle.fact.fuel} ${f.value}`
            : f.value.replace(/^\d+/, (cap) =>
                chipToken({ id: 'water', amount: cap, short: false }),
              );
        expect(f.line, d.id).toBe(line);
      }
    }
  });
});

describe('the data sheet once research is done', () => {
  afterEach(() => setResearchEffects());
  const tanks = (id: string) =>
    vehicleFacts(id)
      .filter((f) => f.key === 'fuel' || f.key === 'water')
      .map((f) => f.value);
  it('shows the tanks and the thirst a steam engine now runs with, and leaves a diesel alone', () => {
    const V = STR.vehicle;
    const steam = LOCOS.find((l) => l.type === 'steam' && l.waterCap)!;
    const diesel = LOCOS.find((l) => l.type === 'diesel' && l.fuelCap)!;
    const before = tanks(diesel.id);
    setResearchEffects(['big_tender', 'feedwater_heater']);
    expect(tanks(steam.id)).toEqual([
      V.tank(tankCap(steam.fuelCap) * 2, steam.fuelPerTile),
      V.tank(tankCap(steam.waterCap) * 2, steam.waterPerTile! / 2),
    ]);
    expect(tanks(diesel.id)).toEqual(before);
  });
});
