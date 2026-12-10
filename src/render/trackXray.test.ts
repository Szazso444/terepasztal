import { describe, expect, it } from 'vitest';
import { screenFit, XRAY_ALPHA } from './trackXray';

describe('track seen through hills and trees', () => {
  it('lays the screen-sized picture exactly over the screen, whatever the camera does', () => {
    for (const root of [
      { x: 0, y: 0, scale: { x: 1 } },
      { x: 1170, y: -6710, scale: { x: 3 } },
      { x: -250.5, y: 99, scale: { x: 0.5 } },
    ]) {
      const fit = screenFit(root);
      // a point of the picture (px, py) must land on the same screen pixel
      for (const [px, py] of [
        [0, 0],
        [800, 450],
      ]) {
        expect(root.x + (fit.x + px * fit.scale) * root.scale.x).toBeCloseTo(px);
        expect(root.y + (fit.y + py * fit.scale) * root.scale.x).toBeCloseTo(py);
      }
    }
  });
  it('is glassy: the tree in front stays readable, the track behind it too', () => {
    expect(XRAY_ALPHA).toBeGreaterThan(0.3);
    expect(XRAY_ALPHA).toBeLessThan(0.8);
  });
});
