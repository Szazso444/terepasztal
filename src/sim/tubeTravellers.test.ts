// The tube's long-distance travellers, with the Hyper Age shown: hidden, none come
// (tubeShown.test.ts).
import { describe, expect, it, vi } from 'vitest';
import { TrackGraph } from '../world/track';
import { simWorld, station } from '../testing/simWorld';
import { boostTravellers, LONG_RIDE, TRAVELLER_MUL } from './tube';
import { SimStep } from './step';
import { Station } from './stations';

vi.mock('../engine/audio', () => ({ sfx: vi.fn() }));
vi.mock('../data/ages.json', async (original) => {
  const real = (await original<{ default: { hidden?: boolean }[] }>()).default;
  return { default: real.map((a) => ({ ...a, hidden: false })) };
});

const ROW = 20;

/** A tube with a terminal at its west end and two Stations `apart` tiles from each other. */
function halts(apart: number) {
  const w = simWorld({ terrain: 'grass', size: 96 });
  w.builder.free = true;
  const home = station(w, 'tube_terminal', 4, ROW);
  for (let x = 3; x < 20 + apart; x++)
    w.builder.placeTrack(x, ROW, { kind: 'straight', cls: 'hyperloop' }, 1);
  const [a, b] = [12, 12 + apart].map((x) => station(w, 'station', x, ROW + 1));
  for (const s of [a, b]) s.passengerPopulation = 10;
  let on = true;
  w.fleet.onGrid = () => on;
  const work = () => boostTravellers(w.track, w.builder.stations, w.fleet.onGrid);
  return { w, home, a, b, work, current: (v: boolean) => (on = v) };
}

describe('long-distance travellers', () => {
  it('come to two Stations a live tube joins from forty tiles apart', () => {
    for (const [apart, mul] of [
      [LONG_RIDE - 1, 1],
      [LONG_RIDE, TRAVELLER_MUL],
      [LONG_RIDE + 30, TRAVELLER_MUL],
    ]) {
      const { a, b, work } = halts(apart);
      work();
      expect([a.travellerMul, b.travellerMul], `${apart} apart`).toEqual([mul, mul]);
    }
  });

  it('ride on past where another tube crosses over theirs', () => {
    const { w, a, b, work } = halts(50);
    // a second tube across the line between the two, rising over it or under it
    for (const y of [ROW - 1, ROW + 1, ROW - 2, ROW + 2])
      w.track.place(30, y, 'straight', 0, 'hyperloop');
    for (const [cls, rot] of [
      [0, 'the new one on top'],
      [1, 'the old one on top'],
    ] as const) {
      w.track.place(30, ROW, 'crossing', cls, 'hyperloop', 'hyperloop');
      work();
      expect([a.travellerMul, b.travellerMul], rot).toEqual([TRAVELLER_MUL, TRAVELLER_MUL]);
    }
  });

  it('come from no place where nobody lives', () => {
    const { a, b, work } = halts(50);
    b.passengerPopulation = 0;
    work();
    // the empty end has no people to bring, and draws those of the other
    expect([a.travellerMul, b.travellerMul]).toEqual([1, TRAVELLER_MUL]);
    b.passengerPopulation = 10;
    work();
    expect(a.travellerMul).toBe(TRAVELLER_MUL);
  });

  it('stop with the current, the tube or the other Station, and come back with them', () => {
    const { w, a, b, work, current } = halts(50);
    const muls = () => {
      work();
      return [a.travellerMul, b.travellerMul];
    };
    expect(muls()).toEqual([3, 3]);
    current(false);
    expect(muls()).toEqual([1, 1]);
    current(true);
    expect(muls()).toEqual([3, 3]);
    w.track.removeAt(30, ROW);
    expect(muls()).toEqual([1, 1]);
    w.track.place(30, ROW, 'straight', 1, 'hyperloop');
    expect(muls()).toEqual([3, 3]);
    expect(w.builder.removeStation(b)).toBe(true);
    work();
    expect(a.travellerMul).toBe(1);
  });

  it('make three times the passengers, but none where nobody lives', () => {
    const { w, a, b, work } = halts(50);
    w.builder.placeTrack(30, ROW + 11, { kind: 'straight', cls: 'branch' }, 1);
    const plain = station(w, 'station', 30, ROW + 10);
    const step = new SimStep(w, {});
    const made = () => {
      step.run(0.05, { mode: 'editor', weather: false });
      return [a, plain].map((s) => s.productionPerWeek);
    };
    // no town: however long the tube, there is nobody to carry
    expect(made()).toEqual([0, 0]);
    // as many people as give the full figure (the step counts them from the houses, so set after)
    for (const s of [a, b, plain]) s.passengerPopulation = 1e5;
    work();
    expect(a.productionPerWeek).toBeCloseTo(plain.productionPerWeek * 3);
    // the people around a Station still bound it
    a.passengerPopulation = 100;
    expect(a.productionPerWeek).toBe(40);
  });

  it('are worked out again after a load, and saved with nothing', () => {
    const { w, a, b, work } = halts(50);
    work();
    expect(Object.keys(a.toJSON())).not.toContain('travellerMul');
    const back = w.builder.stations.map((s) => Station.fromJSON(s.toJSON()));
    expect(back.map((s) => s.travellerMul)).toEqual(back.map(() => 1));
    const track = new TrackGraph(w.map.w, w.map.h);
    for (const t of w.track.tuples()) track.placeTuple(t);
    // the step counts the people again after a load
    for (const s of back) if (s.def.id === 'station') s.passengerPopulation = 10;
    boostTravellers(track, back, w.fleet.onGrid);
    expect(back.filter((s) => s.travellerMul > 1).map((s) => s.id)).toEqual([a.id, b.id]);
  });
});
