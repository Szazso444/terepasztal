import { describe, expect, it } from 'vitest';
import { CAMERA_MARGIN_TILES, Camera, ZOOM_STEPS, clampToWorld } from './camera';
import { tileToWorld, worldToTile } from './iso';
import { Rng } from './rng';

const W = 96;
const H = 80;

/** Whether the camera's centre stands on a tile of the map or within the margin of it. */
function inWorld(c: Camera) {
  const t = worldToTile(c.x, c.y);
  const m = CAMERA_MARGIN_TILES + 1e-6;
  return t.x >= -m && t.y >= -m && t.x <= W - 1 + m && t.y <= H - 1 + m;
}

function camera(zoomIndex: number, vw = 1600, vh = 900) {
  const c = new Camera();
  c.setMapSize(W, H);
  c.viewW = vw;
  c.viewH = vh;
  c.zoomIndex = zoomIndex;
  c.zoom = ZOOM_STEPS[zoomIndex];
  c.centerOn(...(Object.values(tileToWorld(W / 2, H / 2)) as [number, number]));
  return c;
}

describe('the camera stays over the playable world', () => {
  it('clampToWorld leaves a point inside alone and brings one outside to the margin', () => {
    const mid = tileToWorld(10, 10);
    expect(clampToWorld(mid.x, mid.y, W, H)).toEqual(mid);
    const far = tileToWorld(-50, 200);
    const c = clampToWorld(far.x, far.y, W, H);
    const t = worldToTile(c.x, c.y);
    expect(t.x).toBeCloseTo(-CAMERA_MARGIN_TILES);
    expect(t.y).toBeCloseTo(H - 1 + CAMERA_MARGIN_TILES);
    expect(clampToWorld(NaN, 5, W, H)).toEqual(tileToWorld((W - 1) / 2, (H - 1) / 2));
  });

  it('no sequence of pans, zooms and jumps takes the centre off the map', () => {
    const rng = new Rng(7);
    for (let zoomIndex = 0; zoomIndex < ZOOM_STEPS.length; zoomIndex++)
      for (const [vw, vh] of [
        [1600, 900],
        [1280, 720],
        [3840, 2160],
      ]) {
        const c = camera(zoomIndex, vw, vh);
        for (let i = 0; i < 400; i++) {
          const r = rng.next();
          if (r < 0.5) c.pan((rng.next() - 0.5) * 20000, (rng.next() - 0.5) * 20000);
          else if (r < 0.7) c.zoomBy(rng.next() < 0.5 ? -1 : 1, rng.next() * vw, rng.next() * vh);
          else if (r < 0.95) c.centerOn((rng.next() - 0.5) * 60000, (rng.next() - 0.5) * 60000);
          else c.centerOn(NaN, Infinity);
          expect(inWorld(c), `zoom ${zoomIndex} ${vw}x${vh} step ${i}: ${c.x}, ${c.y}`).toBe(true);
        }
      }
  });

  it('holding a diagonal for ten seconds stops at the edge', () => {
    for (const [dx, dy] of [
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1],
    ]) {
      const c = camera(2);
      for (let f = 0; f < 600; f++) c.pan(dx * 15, dy * 15);
      expect(inWorld(c)).toBe(true);
    }
  });
});
