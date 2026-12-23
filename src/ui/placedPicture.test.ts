import { describe, expect, it } from 'vitest';
import painted from '../../public/assets/structures.json';
import golden from '../art/atlasFrames.golden.json';
import { structureFrame } from '../art/frames';
import { TILE_W, tileToWorld } from '../engine/iso';
import { structureScale } from '../render/assetScale';
import { BUILDING_DEFS, buildingSpan } from '../sim/buildings';
import { DECOR_DEFS } from '../sim/build';
import { STATION_DEFS, stationSpan } from '../sim/stations';
import { buildingPicture, decorPicture, stationPicture, supplyFrame } from './placedPicture';
import { stationGhostFrame } from './toolRotation';

// What the game draws at runtime: the painted structures plus the generator's frames for the rest.
const names = new Set<string>([
  ...Object.keys(painted.frames),
  ...Object.keys((golden as unknown as Record<string, Record<string, unknown>>).structures ?? {}),
]);
const atlas = { has: (k: string) => names.has(k) };
const ROTS = [0, 1, 2, 3];

describe('a ghost is drawn from the picture the placed thing has', () => {
  it('shows a station at every rotation as the game draws it, and the frame exists', () => {
    for (const def of STATION_DEFS)
      for (const rot of ROTS) {
        const pic = stationPicture(atlas, { def, x: 5, y: 7, rot, spriteLevel: 1 });
        expect(stationGhostFrame(atlas, def, rot), `${def.id} r${rot}`).toBe(pic.frame);
        expect(names.has(pic.frame), `${def.id} r${rot}: ${pic.frame}`).toBe(true);
        if (pic.over) expect(names.has(pic.over.frame), `${def.id} over`).toBe(true);
      }
  });

  it("centres a station's picture on its footprint, whichever way it is drawn", () => {
    for (const def of STATION_DEFS)
      for (const rot of ROTS) {
        const pic = stationPicture(atlas, { def, x: 5, y: 7, rot, spriteLevel: 1 });
        if (def.depot && def.trackRows) continue; // anchored at its first track tile, not its centre
        const { w, h } = stationSpan(def, rot);
        const want = tileToWorld(5 + (w - 1) / 2, 7 + (h - 1) / 2),
          at = tileToWorld(pic.x, pic.y);
        expect(at.x + pic.dx, `${def.id} r${rot} x`).toBeCloseTo(want.x, 5);
        expect(at.y + pic.dy, `${def.id} r${rot} y`).toBeCloseTo(want.y + 0, 5);
      }
  });

  it("centres a works' picture on its footprint at every rotation, and its frame exists", () => {
    for (const def of BUILDING_DEFS) {
      if (def.bridge) continue;
      for (const rot of ROTS) {
        const pic = buildingPicture(atlas, { id: def.id, x: 5, y: 7, rot, level: 1 });
        expect(names.has(pic.frame), `${def.id} r${rot}: ${pic.frame}`).toBe(true);
        const { w, h } = buildingSpan(def, rot);
        const want = tileToWorld(5 + (w - 1) / 2, 7 + (h - 1) / 2),
          at = tileToWorld(pic.x, pic.y);
        expect(at.x + pic.dx, `${def.id} r${rot} x`).toBeCloseTo(want.x, 5);
        expect(at.y + pic.dy, `${def.id} r${rot} y`).toBeCloseTo(want.y, 5);
      }
    }
  });

  it('shows a signal as its semaphore and a pole beside its tile, as they are placed', () => {
    const sig = decorPicture(atlas, { id: 'signal', x: 3, y: 3, rot: 1 });
    expect(sig.frame).toMatch(/^structures\/semaphore_m3_d3$/);
    expect(names.has(sig.frame)).toBe(true);
    const pole = decorPicture(atlas, { id: 'power_line', x: 3, y: 3, rot: 0 });
    expect(pole.frame).toBe('structures/power_line');
    expect(pole.dx).not.toBe(0);
    for (const d of DECOR_DEFS)
      for (const rot of ROTS) {
        const pic = decorPicture(atlas, { id: d.id, x: 3, y: 3, rot });
        expect(names.has(pic.frame), `${d.id} r${rot}: ${pic.frame}`).toBe(true);
      }
  });

  it('turns a decor to the painted frame of its facing where the atlas has one', () => {
    for (const id of ['water_tower', 'fuel_stop', 'fuel_pump'])
      for (const rot of ROTS)
        expect(decorPicture(atlas, { id, x: 0, y: 0, rot }).frame).toBe(
          structureFrame(atlas, `structures/${id}`, rot),
        );
  });

  it('draws a supply post along its track, a crossing where it runs both ways', () => {
    expect(supplyFrame('catenary', [[0, 2]])).toBe('structures/supply_catenary_ns');
    expect(supplyFrame('catenary', [[1, 3]])).toBe('structures/supply_catenary_ew');
    expect(
      supplyFrame('third_rail', [
        [0, 2],
        [1, 3],
      ]),
    ).toBe('structures/supply_third_rail_x');
  });
});

describe('the Charcoal Kiln', () => {
  const frame = painted.frames['structures/kiln' as keyof typeof painted.frames] as {
    w: number;
    h: number;
  };
  const farm = painted.frames['structures/farm_1' as keyof typeof painted.frames] as {
    w: number;
    h: number;
  };
  const drawn = (f: { w: number; h: number }, scale: number) => ({
    w: (f.w / painted.resolution) * scale,
    h: (f.h / painted.resolution) * scale,
  });

  it('stands on one tile and its picture agrees: narrower than the tile it stands on', () => {
    const def = BUILDING_DEFS.find((d) => d.id === 'kiln')!;
    expect(buildingSpan(def, 0)).toEqual({ w: 1, h: 1 });
    const k = drawn(frame, structureScale('structures/kiln'));
    expect(k.w).toBeLessThan(TILE_W / 2);
  });

  it("is about half a farm halt's size on screen, every level", () => {
    for (const suffix of ['', '_lv2', '_lv3', '_lv4']) {
      expect(structureScale(`structures/kiln${suffix}`)).toBe(0.5);
    }
    const k = drawn(frame, structureScale('structures/kiln')),
      f = drawn(farm, structureScale('structures/farm_1'));
    expect(k.h / f.h).toBeGreaterThan(0.3);
    expect(k.h / f.h).toBeLessThan(0.55);
  });
});
