import { describe, it, expect } from 'vitest';
import { BUILDING_ROTATIONS, nextRotation, rotationAxis } from '../sim/rotation';
import { STATION_DEFS, stationSpan, type StationDef } from '../sim/stations';
import { BUILDING_DEFS } from '../sim/buildings';
import { DECOR_DEFS } from '../sim/build';
import { TRACK_ITEMS, rotationCount } from '../world/track';
import type { Tool } from './toolbar';
import structures from '../../public/assets/structures.json';
import more from '../../public/assets/structures-2.json';
import {
  hasAxisPictures,
  nextToolRotation,
  stationGhostFrame,
  toolRotations,
  turnsFrom,
  turnsStation,
} from './toolRotation';

/** The pictures the game ships, as painted. */
const sheets = [structures, more].flatMap((s) => Object.keys(s.frames));
const shipped = { painted: (k: string) => sheets.includes(k) };
/** 0 to n - 1. */
const range = (n: number) => Array.from({ length: n }, (_, i) => i);

/** The rotations R steps a tool through from r0, one press at a time, until it is back at r0. */
function cycle(tool: Tool): number[] {
  const seen = [0];
  let rot = nextToolRotation(tool, 0);
  // a cycle that never comes back stops after a few laps and fails on its length
  while (rot !== 0 && seen.length < 4 * BUILDING_ROTATIONS) {
    seen.push(rot);
    rot = nextToolRotation(tool, rot);
  }
  return seen;
}

/** Tiles a station covers. */
const tiles = (def: StationDef) => {
  const span = stationSpan(def, 0);
  return span.w * span.h;
};

describe('R in the build tools', () => {
  it('turns a station with a picture per axis through the four building rotations, any other not', () => {
    expect(STATION_DEFS.some(hasAxisPictures)).toBe(true);
    // a station wider than a tile without axis pictures (the Town Hall, 2 x 1) stays at r0
    expect(STATION_DEFS.some((d) => !hasAxisPictures(d) && tiles(d) > 1)).toBe(true);
    for (const def of STATION_DEFS) {
      const tool: Tool = { kind: 'station', defId: def.id };
      const turns = turnsStation(def);
      const n = turns ? BUILDING_ROTATIONS : 1;
      expect(toolRotations(tool), def.id).toBe(n);
      expect(cycle(tool), def.id).toEqual(range(n));
      // a quarter turn clockwise each press, as a placed station counts its turns
      if (turns)
        for (const rot of range(BUILDING_ROTATIONS))
          expect(nextToolRotation(tool, rot), def.id).toBe(nextRotation(rot));
    }
  });

  it('turns a works whose turns are painted at every level, and no other', () => {
    turnsFrom(shipped);
    const turning = BUILDING_DEFS.filter(
      (def) => toolRotations({ kind: 'building', defId: def.id }) === BUILDING_ROTATIONS,
    ).map((def) => def.id);
    expect(turning.sort()).toEqual(
      [
        'electronics_works',
        'fuel_works',
        'laboratory',
        'luxury_works',
        'plastics_works',
        'reactor',
        'workshop',
      ].sort(),
    );
    for (const def of BUILDING_DEFS) {
      const tool: Tool = { kind: 'building', defId: def.id };
      const n = turning.includes(def.id) ? BUILDING_ROTATIONS : 1;
      expect(cycle(tool), def.id).toEqual(range(n));
    }
    // a level painted without its turns keeps the works as it is
    turnsFrom({ painted: (k) => shipped.painted(k) && !/reactor_lv3_r2$/.test(k) });
    expect(toolRotations({ kind: 'building', defId: 'reactor' })).toBe(1);
    turnsFrom({});
  });

  it('turns the uranium mine, painted at all four, by the same rule', () => {
    turnsFrom(shipped);
    expect(toolRotations({ kind: 'station', defId: 'uranium_mine' })).toBe(BUILDING_ROTATIONS);
    expect(toolRotations({ kind: 'station', defId: 'farm' })).toBe(1);
    turnsFrom({});
  });

  it('turns decor through the rotations its def gives it', () => {
    for (const def of DECOR_DEFS) {
      const tool: Tool = { kind: 'decor', defId: def.id };
      expect(toolRotations(tool), def.id).toBe(def.rotations);
      expect(cycle(tool), def.id).toEqual(range(def.rotations));
    }
  });

  it('turns a track piece through as many rotations as the piece has', () => {
    for (const item of TRACK_ITEMS) {
      const tool: Tool = { kind: 'track', item };
      const n = rotationCount(item.kind);
      expect(toolRotations(tool), item.kind).toBe(n);
      expect(cycle(tool), item.kind).toEqual(range(n));
    }
  });

  it('does not turn a tool that places nothing turned', () => {
    const still: Tool[] = [
      { kind: 'none' },
      { kind: 'remove' },
      { kind: 'supply', supply: 'catenary' },
      { kind: 'reclass', dir: 'up' },
      { kind: 'road' },
      { kind: 'terrain', terrain: 0 },
    ];
    for (const tool of still) expect(toolRotations(tool), tool.kind).toBe(1);
  });
});

describe('the station ghost', () => {
  /**
   * An atlas drawn the way `src/art/structures.ts` draws a family: a station with axis pictures,
   * `_r0` and `_r1` with their half turns `_r0_r2` and `_r1_r3`, a one-tile station's `_1` with
   * all three turns. The plain station is always there.
   */
  function drawn(def: StationDef) {
    const fam = `structures/${def.art}`;
    const keys = hasAxisPictures(def)
      ? [`${fam}_r0`, `${fam}_r1`, `${fam}_r0_r2`, `${fam}_r1_r3`]
      : [`${fam}_1`, `${fam}_1_r1`, `${fam}_1_r2`, `${fam}_1_r3`];
    keys.push('structures/station_1');
    return { has: (k: string) => keys.includes(k) };
  }

  it('shows a picture of its own for each of the four rotations', () => {
    // the Space Elevator is round about its cable: one picture a stage, no turns
    for (const def of STATION_DEFS.filter((d) => !d.elevator)) {
      const atlas = drawn(def);
      const frames = range(BUILDING_ROTATIONS).map((rot) => stationGhostFrame(atlas, def, rot));
      for (const f of frames) expect(atlas.has(f), `${def.id}: ${f}`).toBe(true);
      expect(new Set(frames).size, def.id).toBe(BUILDING_ROTATIONS);
    }
  });

  it("draws a station with axis pictures from the picture of its rotation's axis", () => {
    for (const def of STATION_DEFS.filter(hasAxisPictures)) {
      const atlas = drawn(def);
      for (const rot of range(BUILDING_ROTATIONS))
        expect(stationGhostFrame(atlas, def, rot), `${def.id} r${rot}`).toMatch(
          new RegExp(`^structures/${def.art}_r${rotationAxis(rot)}(_r${rot})?$`),
        );
    }
  });

  it('keeps the unturned picture where the atlas has no turn', () => {
    for (const def of STATION_DEFS) {
      const fam = `structures/${def.art}`;
      const unturned = [`${fam}_1`, `${fam}_r0`, `${fam}_r1`];
      const atlas = { has: (k: string) => unturned.includes(k) };
      for (const rot of range(BUILDING_ROTATIONS))
        expect(stationGhostFrame(atlas, def, rot), `${def.id} r${rot}`).toBe(
          hasAxisPictures(def) ? `${fam}_r${rotationAxis(rot)}` : `${fam}_1`,
        );
    }
  });

  it('borrows the plain station, turned, for a station without a picture of its own', () => {
    const def = { ...STATION_DEFS[0], art: 'no_such_art', size: 1, long: false };
    const atlas = { has: (k: string) => k.startsWith('structures/station_1') };
    expect(stationGhostFrame(atlas, def, 0)).toBe('structures/station_1');
    for (const rot of [1, 2, 3])
      expect(stationGhostFrame(atlas, def, rot)).toBe(`structures/station_1_r${rot}`);
  });
});
