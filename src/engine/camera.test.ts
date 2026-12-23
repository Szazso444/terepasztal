import { describe, expect, it } from 'vitest';
import { CAMERA_MARGIN_TILES, Camera, FAR_MAX, FAR_MIN, ZOOM_STEPS, clampToWorld } from './camera';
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
          else if (r < 0.98) c.centerOn(NaN, Infinity);
          else c.flyOut();
          c.update(rng.next() * 0.1);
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

/** Runs the camera until it stands still, and says after how many frames of 1/60 s. */
function settle(c: Camera) {
  for (let i = 1; i < 600; i++) {
    c.update(1 / 60);
    if (!c.moving) return i;
  }
  throw new Error('the camera never came to rest');
}

describe('zooming out past the field', () => {
  it('goes on in even steps to the view of the whole land, and back the way it came', () => {
    const c = camera(0);
    const steps = c.farSteps;
    const seen = [c.zoom];
    for (let i = 0; i < steps; i++) {
      expect(c.zoomBy(-1)).toBe(true);
      settle(c);
      seen.push(c.zoom);
    }
    expect(c.zoomBy(-1)).toBe(false);
    expect(c.farLevel).toBe(steps);
    expect(c.zoom).toBeCloseTo(c.farZoom);
    expect(c.farness).toBeCloseTo(1);
    const ratios = seen.slice(1).map((z, i) => z / seen[i]);
    for (const r of ratios) expect(r).toBeCloseTo(ratios[0]);
    // as far apart as the field's own steps, or finer
    expect(ratios[0]).toBeGreaterThan(0.66);
    for (let i = 0; i < steps; i++) c.zoomBy(1);
    settle(c);
    expect([c.farLevel, c.zoomIndex, c.zoom, c.farness]).toEqual([0, 0, ZOOM_STEPS[0], 0]);
  });

  it('is gradual: no frame jumps, and none goes back', () => {
    const c = camera(0);
    c.flyOut();
    let last = c.zoom;
    for (let i = 0; i < 120; i++) {
      c.update(1 / 60);
      expect(c.zoom).toBeLessThanOrEqual(last);
      expect(c.zoom / last).toBeGreaterThan(0.9);
      last = c.zoom;
    }
    expect(c.moving).toBe(false);
  });

  it('fits the land it is told of, within its limits', () => {
    const c = camera(0);
    const whole = c.farZoom;
    c.setLand({ x: 16, y: 16, w: 80, h: 64 });
    expect(c.farZoom).toBeGreaterThan(whole);
    c.setLand({ x: 32, y: 32, w: 16, h: 16 });
    expect(c.farZoom).toBe(FAR_MAX);
    c.viewW = 400;
    c.viewH = 300;
    c.setLand({ x: 0, y: 0, w: W, h: H });
    expect(c.farZoom).toBe(FAR_MIN);
  });

  it('ends with the whole known land on screen, more room beside the panels, wherever it began', () => {
    const c = camera(3);
    const land = { x: 0, y: 32, w: 48, h: 48 };
    c.setLand(land);
    c.centerOn(5000, 100);
    c.flyOut();
    settle(c);
    const at = (x: number, y: number) => {
      const p = tileToWorld(land.x + x, land.y + y);
      return c.worldToScreen(p.x, p.y);
    };
    const left = at(0, land.h - 1).x;
    const right = c.viewW - at(land.w - 1, 0).x;
    expect(left).toBeGreaterThan(0);
    expect(right).toBeGreaterThan(left + 100);
    const middle = at((land.w - 1) / 2, (land.h - 1) / 2).y;
    expect(Math.abs(middle - c.viewH / 2)).toBeLessThan(2);
  });

  it('keeps the point under the pointer there through a wheel step', () => {
    const c = camera(3);
    const at = c.screenToWorld(1100, 300);
    c.zoomBy(1, 1100, 300);
    for (let i = 0; i < 60; i++) {
      c.update(1 / 60);
      const s = c.worldToScreen(at.x, at.y);
      expect(Math.hypot(s.x - 1100, s.y - 300)).toBeLessThan(0.01);
    }
    expect(c.zoom).toBe(ZOOM_STEPS[4]);
  });

  it('flies to a place in the field, and lets go when the player pans', () => {
    const c = camera(0);
    c.flyOut();
    settle(c);
    const p = tileToWorld(20, 60);
    c.flyTo(p.x, p.y, { step: 1 });
    expect(c.farLevel).toBe(0);
    settle(c);
    expect(c.zoom).toBe(ZOOM_STEPS[1]);
    expect(Math.hypot(c.x - p.x, c.y - p.y)).toBeLessThan(1);
    c.flyTo(0, 0, { step: 1 });
    c.update(1 / 60);
    // left again on the way there, the place to come back to is the end of the flight
    expect(c.destination).toEqual({ x: 0, y: 0, step: 1 });
    c.pan(10, 0);
    expect(c.destination).toEqual({ x: c.x, y: c.y, step: 1 });
    const { x, y } = c;
    c.update(1 / 60);
    expect([c.x, c.y]).toEqual([x, y]);
  });
});
