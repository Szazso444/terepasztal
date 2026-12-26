import { describe, expect, it } from 'vitest';
import { emptyMap } from './mapgen';
import { Terrain } from './tiles';
import { NO_LEVEL } from './elevation';
import { TrackGraph, TRACK_CLASSES } from './track';
import { railGrade, railLevel, railProfile, type RailBed } from './railProfile';
import { Dir } from '../engine/iso';
import { planOverpasses } from './overpass';
import {
  clearance,
  LEVEL_TILES,
  lowerTop,
  OVERPASS_LEVELS,
  RAMP_TILES,
  rampShare,
  SHARED_HUMP,
  UPPER,
} from './clearance';

const SIZE = 40;
const ROW = 20;

/** A guideway along ROW and a rail line across it at each of `xs`. */
function lines(xs: number[], rail: 'branch' | 'narrow' = 'branch') {
  const map = emptyMap(1, SIZE, SIZE, Terrain.Grass);
  const track = new TrackGraph(SIZE, SIZE);
  for (let x = 2; x < 38; x++) track.place(x, ROW, 'straight', 1, 'maglev');
  for (const x of xs) {
    for (let y = 10; y < 31; y++) track.place(x, y, 'straight', 0, rail);
    track.place(x, ROW, 'crossing', 1, 'maglev', rail);
  }
  return { map, track };
}
const bedOf = (beds: Map<number, RailBed>, x: number, y = ROW) => beds.get(y * SIZE + x)!;
const height = (beds: Map<number, RailBed>, x: number) => railLevel(bedOf(beds, x), x);

describe('the table of heights', () => {
  it('asks four levels of a guideway over a rail line, and no fewer would do', () => {
    expect(OVERPASS_LEVELS).toBe(4);
    for (const line of TRACK_CLASSES.filter((c) => c !== 'maglev' && c !== 'hyperloop')) {
      expect(clearance('maglev', OVERPASS_LEVELS, line, 0)).toBeGreaterThan(0);
      expect(clearance('maglev', OVERPASS_LEVELS - 1, line, 0)).toBeLessThanOrEqual(0);
    }
  });

  it('lets the tube over every line on the ground beside it, and over none a level up', () => {
    for (const line of TRACK_CLASSES.filter((c) => c !== 'hyperloop')) {
      expect(clearance('hyperloop', 0, line, 0), line).toBeGreaterThan(0);
      expect(clearance('hyperloop', 0, line, 1), line).toBeLessThanOrEqual(0);
    }
    expect(UPPER.maglev.under + OVERPASS_LEVELS * LEVEL_TILES).toBeGreaterThan(lowerTop('branch'));
  });
});

describe('the profile of a guideway over a railway', () => {
  it('rises four levels at the crossing, one S a side over six tiles; the rail stays', () => {
    const { map, track } = lines([20]);
    const beds = railProfile(map, track);
    const share = [1, 0.95, 0.81, 0.57, 0.3, 0.11, 0.01];
    for (const [d, want] of share.entries())
      for (const x of [20 - d, 20 + d]) {
        expect(height(beds, x) / OVERPASS_LEVELS, `at ${x}`).toBeCloseTo(want, 2);
        expect(bedOf(beds, x).raised, `at ${x}`).toBe(d <= RAMP_TILES ? true : undefined);
      }
    expect(height(beds, 13)).toBe(0);
    expect(height(beds, 27)).toBe(0);
    const at = bedOf(beds, 20);
    expect([at.axis, at.cross?.axis, at.cross?.raised]).toEqual(['x', 'y', undefined]);
    expect(railLevel(at.cross!, ROW)).toBe(0);
    expect(clearance('maglev', railLevel(at, 20), 'branch', 0)).toBeGreaterThan(0);
  });

  it('adds its rise to its own ground', () => {
    const { map, track } = lines([20]);
    map.groundLevel = new Uint8Array(SIZE * SIZE).fill(NO_LEVEL);
    for (let y = 2; y < SIZE - 2; y++)
      for (let x = 24; x < SIZE - 2; x++) map.groundLevel[y * SIZE + x] = 1;
    const beds = railProfile(map, track);
    expect(height(beds, 30)).toBe(1);
    expect(height(beds, 20)).toBe(OVERPASS_LEVELS);
    expect(height(beds, 25)).toBeCloseTo(1 + OVERPASS_LEVELS * rampShare(5), 6);
  });

  it('stays up between two crossings with fewer than thirteen tiles between them', () => {
    for (let gap = 1; gap < SHARED_HUMP; gap++) {
      const { map, track } = lines([10, 10 + gap]);
      const beds = railProfile(map, track);
      for (let x = 10; x <= 10 + gap; x++) expect(height(beds, x), `gap ${gap} at ${x}`).toBe(4);
    }
    const { map, track } = lines([10, 10 + SHARED_HUMP]);
    const beds = railProfile(map, track);
    expect(height(beds, 16)).toBeLessThan(0.1);
  });

  it('stays on the level without six plain straights a side', () => {
    for (let d = 1; d <= RAMP_TILES + 1; d++) {
      const { map, track } = lines([20]);
      // another guideway across it: a crossing no hump stands on
      track.place(20 - d, ROW, 'crossing', 1, 'maglev', 'maglev');
      const raised = planOverpasses(map, track).decks.size === 1;
      expect(raised, `${d} off`).toBe(d > RAMP_TILES);
      if (!raised) {
        const beds = railProfile(map, track);
        expect(height(beds, 20)).toBe(0);
        expect(bedOf(beds, 20).raised).toBeUndefined();
      }
    }
  });

  it('may end in its ramp', () => {
    const { map, track } = lines([20]);
    for (let x = 22; x < 38; x++) track.removeAt(x, ROW);
    expect(planOverpasses(map, track).decks.size).toBe(1);
  });
});

describe('a maglev on its ramps', () => {
  it('keeps its speed, up and down', () => {
    const { map, track } = lines([20]);
    const beds = railProfile(map, track);
    for (let x = 14; x <= 26; x++)
      expect(railGrade(beds, SIZE, x, ROW, Dir.W, Dir.E), `${x}`).toBe(1);
  });
});
