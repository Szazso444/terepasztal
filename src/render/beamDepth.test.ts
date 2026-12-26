import { describe, expect, it } from 'vitest';
import { depthKey } from '../engine/iso';
import { beamDepth, rideBeam } from './beamDepth';

/** What stands on a tile: a tree at its back corner up to a pylon or a building. */
const STANDING = [0, 10, 12, 14, 15, 16, 20];

describe('the depth of a guideway beam', () => {
  it('hides what stands on the tiles behind it and is hidden by what stands before it', () => {
    for (const layer of STANDING) {
      for (const [dx, dy] of [
        [-1, 0],
        [0, -1],
        [-1, -1],
      ])
        expect(depthKey(8 + dx, 5 + dy, layer)).toBeLessThan(beamDepth(8, 5));
      for (const [dx, dy] of [
        [1, 0],
        [0, 1],
        [1, 1],
      ])
        expect(depthKey(8 + dx, 5 + dy, layer)).toBeGreaterThan(beamDepth(8, 5));
    }
    // the power pole of a line that runs along the far side of a tile next to the guideway
    expect(depthKey(8 + 0.3, 4 - 0.3, 14)).toBeLessThan(beamDepth(8, 5));
  });

  it('puts the nearer beam over the one behind it', () => {
    expect(beamDepth(8, 6)).toBeGreaterThan(beamDepth(8, 5));
    expect(beamDepth(9, 5)).toBeGreaterThan(beamDepth(8, 5));
  });
});

describe('a train on the beam', () => {
  const half = 1.1;
  it('stands over every tile of beam under it, wherever it is along the line', () => {
    for (const angle of [0, Math.PI / 2, Math.PI, -Math.PI / 2])
      for (let k = 0; k < 20; k++) {
        const t = k / 20,
          along = Math.abs(Math.cos(angle)) > 0.5,
          x = along ? 8 + t : 8,
          y = along ? 5 : 5 + t,
          z = rideBeam(x, y, angle, half, depthKey(x, y, 15));
        for (let d = -half; d <= half; d += 0.1) {
          const tx = Math.round(x + d * Math.cos(angle)),
            ty = Math.round(y + d * Math.sin(angle));
          // its bogies and wheels lie one step under the body
          expect(z - 1).toBeGreaterThan(beamDepth(tx, ty));
        }
      }
  });
});
