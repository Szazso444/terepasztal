import { Container, Texture } from 'pixi.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TUBE_FLOOR_PX } from '../art/tubeArt';
import { BEAM_RIDE } from '../art/trackIllustrated';
import { Smoke } from '../render/fx';
import { M_PX, WIRE_M } from '../render/overheadPlan';
import { DEFAULT_RELIEF } from '../render/terrainRelief';
import { UP_TILE_PX } from '../sim/body';
import type { Train } from '../sim/trains';
import { MAX_RISE } from '../world/clearance';
import { MAX_LEVEL } from '../world/elevation';
import type { AtlasRegistry } from './atlas';
import { ELEV_PX, tileToWorld } from './iso';
import { VEHICLE_REACH, VIEW_MARGIN } from './residency';

afterEach(() => vi.restoreAllMocks());

/** World px a car over the highest line there can be is drawn above the tile under it. */
const RAISED = (MAX_LEVEL + MAX_RISE) * Math.max(ELEV_PX, DEFAULT_RELIEF.step);
/** What is left of the margin for what stands on that line. */
const LEFT = VIEW_MARGIN - RAISED;

/** How high over the rail an engine's smoke climbs: every puff at its fastest and longest. */
function smokeTop(speed: number, chimney: number) {
  vi.spyOn(Math, 'random').mockReturnValue(1 - 1e-9);
  const layer = new Container(),
    atlas = {
      has: () => true,
      get: () => ({ texture: Texture.EMPTY, anchorX: 0.5, anchorY: 0.5, w: 64, h: 64 }),
    } as unknown as AtlasRegistry,
    engine = {
      id: 1,
      hasSteam: true,
      state: 'moving',
      speed,
      coal: 1,
      reversed: false,
      locos: [{ def: { smoke: [{ part: 'body', along: 0, up: chimney }] } }],
      poses: [{ x: 5, y: 5, heading: 0 }],
      vehiclePoses: [{ segments: [{ part: 'body', x: 5, y: 5, angle: 0, mirror: false }] }],
    } as unknown as Train,
    smoke = new Smoke(atlas, layer),
    rail = tileToWorld(5, 5).y;
  smoke.update([engine], 0.2, true);
  let top = 0;
  for (let i = 0; i < 600 && layer.children.length; i++) {
    for (const puff of layer.children) top = Math.max(top, rail - puff.y);
    smoke.update([], 1 / 60, true);
  }
  return top;
}

describe('the margin round the view', () => {
  it('covers a line raised its most over the highest ground, and what stands on it', () => {
    const beam = BEAM_RIDE * UP_TILE_PX;
    expect(LEFT).toBeGreaterThanOrEqual(TUBE_FLOOR_PX + VEHICLE_REACH);
    expect(LEFT).toBeGreaterThanOrEqual(beam + VEHICLE_REACH);
    // a pantograph goes no higher than the wire it meets
    expect(VEHICLE_REACH).toBeGreaterThan(WIRE_M * M_PX);
  });

  it('covers the smoke of an engine there', () => {
    // the highest chimney of the fitted engines is 31 px over the rail
    const top = smokeTop(8, 31);
    expect(top).toBeGreaterThan(60);
    expect(LEFT).toBeGreaterThan(top);
  });
});
