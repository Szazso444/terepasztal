import { describe, expect, it } from 'vitest';
import { depthKey } from '../engine/iso';
import { lineDepth, PARAPET_LAYER, seatOnLine } from './lineDepth';

/** What stands on a tile: a tree at its back corner up to a pylon or a building. */
const STANDING = [0, 10, 12, 14, 15, 16, 20];

describe('the depth of a line that stands over the ground', () => {
  it('hides what stands on the tiles behind it and is hidden by what stands before it', () => {
    for (const layer of STANDING) {
      for (const [dx, dy] of [
        [-1, 0],
        [0, -1],
        [-1, -1],
      ])
        expect(depthKey(8 + dx, 5 + dy, layer)).toBeLessThan(lineDepth(8, 5));
      for (const [dx, dy] of [
        [1, 0],
        [0, 1],
        [1, 1],
      ])
        expect(depthKey(8 + dx, 5 + dy, layer)).toBeGreaterThan(lineDepth(8, 5));
    }
    // the power pole of a line that runs along the far side of a tile next to the guideway
    expect(depthKey(8 + 0.3, 4 - 0.3, 14)).toBeLessThan(lineDepth(8, 5));
  });

  it('puts the nearer beam over the one behind it', () => {
    expect(lineDepth(8, 6)).toBeGreaterThan(lineDepth(8, 5));
    expect(lineDepth(9, 5)).toBeGreaterThan(lineDepth(8, 5));
  });
});

const BEAM = { stands: () => true, fenced: () => false },
  DECK = { stands: () => true, fenced: () => true },
  LOW = { stands: () => false, fenced: () => true };

describe('a train on such a line', () => {
  const half = 1.1;
  it('stands over every tile of beam under it, wherever it is along the line', () => {
    for (const angle of [0, Math.PI / 2, Math.PI, -Math.PI / 2])
      for (let k = 0; k < 20; k++) {
        const t = k / 20,
          along = Math.abs(Math.cos(angle)) > 0.5,
          x = along ? 8 + t : 8,
          y = along ? 5 : 5 + t,
          z = seatOnLine(x, y, angle, half, depthKey(x, y, 15), BEAM);
        for (let d = -half; d <= half; d += 0.1) {
          const tx = Math.round(x + d * Math.cos(angle)),
            ty = Math.round(y + d * Math.sin(angle));
          // its bogies and wheels lie one step under the body
          expect(z - 1).toBeGreaterThan(lineDepth(tx, ty));
        }
      }
  });

  it('lies over the deck under each strip and under the parapet before it', () => {
    // the longest strip a car is drawn in (slices.ts)
    const strip = 0.4;
    for (const lines of [DECK, LOW])
      for (const angle of [0, Math.PI / 2, Math.PI, -Math.PI / 2])
        for (let k = 0; k < 20; k++) {
          const t = k / 20,
            along = Math.abs(Math.cos(angle)) > 0.5,
            x = along ? 8 + t : 8,
            y = along ? 5 : 5 + t,
            z = seatOnLine(x, y, angle, strip, depthKey(x, y, 15), lines);
          for (let d = -strip; d <= strip; d += 0.05) {
            const px = along ? x + d : x,
              py = along ? y : y + d;
            if (lines.stands())
              expect(z - 1).toBeGreaterThan(lineDepth(Math.round(px), Math.round(py)) + 0.9);
            // the parapet seen before that part stands that much further along, at the tile's edge
            const fence = depthKey(
              Math.round(px + (along ? 0.45 : 0)),
              Math.round(py + (along ? 0 : 0.45)),
              PARAPET_LAYER,
            );
            expect(z).toBeLessThan(fence);
          }
        }
  });

  it('keeps its own depth where the line lies on the ground', () => {
    const none = { stands: () => false, fenced: () => false },
      own = depthKey(8.3, 5, 15);
    expect(seatOnLine(8.3, 5, 0, 2, own, none)).toBe(own);
  });
});
