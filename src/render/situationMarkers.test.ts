import { describe, expect, it } from 'vitest';
import { Container } from 'pixi.js';
import { APART } from './situationBadges';
import { SituationMarkers, markerAt, placeMarkers } from './situationMarkers';

const U = 8;
const at = (x: number, y: number) => ({ x: (x + 0.5) * U, y: (y + 0.5) * U });
const make = () => {
  const drawn: string[] = [];
  const markers = new SituationMarkers(at, (svg) => {
    drawn.push(svg);
    return new Container();
  });
  return { drawn, markers };
};
const drift = { uid: 1, x: 4, y: 2, icon: 'snow' };
const flood = { uid: 2, x: 40, y: 20, icon: 'water' };

describe('overview situation markers', () => {
  it('stand over their place, kept to a size on screen whatever the zoom', () => {
    for (const k of [0.25, 1, 2]) {
      const [m] = placeMarkers([drift], at, k);
      expect(m.x).toBe(at(4, 2).x);
      expect(m.y).toBeLessThan(at(4, 2).y);
      // the stem's tip is at the place
      expect((at(4, 2).y - m.y) * k).toBeGreaterThan(0);
    }
    const { markers } = make();
    markers.sync([drift], 0.25);
    expect(markers.layer.children[0].scale.x).toBeCloseTo(4);
  });

  it('come with the situation, are drawn once and go when it ends', () => {
    const { drawn, markers } = make();
    markers.sync([drift, flood], 0.5);
    markers.sync([drift, flood], 0.4);
    expect(drawn).toEqual(['snow', 'water']);
    expect(markers.count).toBe(2);
    markers.sync([flood], 0.4);
    expect(markers.count).toBe(1);
    expect(markers.layer.children).toHaveLength(1);
    markers.sync([], 0.4);
    expect(markers.count).toBe(0);
    expect(markers.layer.children).toHaveLength(0);
  });

  it('tell two situations at one place apart by a badge width on screen', () => {
    const k = 0.5;
    const [a, b] = placeMarkers([drift, { ...drift, uid: 3, icon: 'water' }], at, k);
    expect(b.y).toBe(a.y);
    expect((b.x - a.x) * k).toBeGreaterThanOrEqual(APART);
  });

  it('are hit inside the ring and not outside, the last drawn winning', () => {
    const k = 0.5;
    const placed = placeMarkers([drift, flood], at, k);
    expect(markerAt(placed, k, placed[0].x, placed[0].y)).toBe(1);
    expect(markerAt(placed, k, placed[1].x + 3 / k, placed[1].y)).toBe(2);
    expect(markerAt(placed, k, placed[0].x + 40 / k, placed[0].y)).toBeNull();
    const { markers } = make();
    markers.sync([drift], k);
    expect(markers.hit(placed[0].x, placed[0].y)).toBe(1);
    expect(markers.hit(0, 0)).toBeNull();
  });
});
