import { describe, expect, it } from 'vitest';
import { Container } from 'pixi.js';
import { SituationBadges } from './situationBadges';

const flat = (x: number, y: number) => ({ x: (x - y) * 32, y: (x + y) * 16 });
const make = () => {
  const layer = new Container();
  const drawn: string[] = [];
  const badges = new SituationBadges(layer, flat, (svg) => {
    drawn.push(svg);
    return new Container();
  });
  return { layer, drawn, badges };
};
const drift = { uid: 1, x: 4, y: 2, icon: 'snow' };
const flood = { uid: 2, x: 9, y: 2, icon: 'water' };

describe('situation badges', () => {
  it('stand over their place, each with its own icon', () => {
    const { layer, drawn, badges } = make();
    badges.sync([drift, flood]);
    expect(drawn).toEqual(['snow', 'water']);
    expect(layer.children.map((c) => c.x)).toEqual([flat(4, 2).x, flat(9, 2).x]);
    for (const c of layer.children) expect(c.y).toBeLessThan(flat(4, 2).y);
  });

  it('are drawn once and go when their situation ends', () => {
    const { layer, drawn, badges } = make();
    badges.sync([drift, flood]);
    const [, second] = layer.children;
    badges.sync([drift, flood]);
    expect(drawn).toHaveLength(2);
    badges.sync([flood]);
    expect(layer.children).toEqual([second]);
    badges.sync([]);
    expect(badges.count).toBe(0);
    expect(layer.children).toHaveLength(0);
  });

  it('tell two situations at one place apart', () => {
    const { layer, badges } = make();
    badges.sync([drift, { ...flood, x: drift.x, y: drift.y }]);
    expect(badges.count).toBe(2);
    // side by side, so neither hides the other
    expect(layer.children[0].x).not.toBe(layer.children[1].x);
  });

  it('forward a tap on a badge to onPick, and only a tap on a badge', () => {
    const { layer, badges } = make();
    const picked: number[] = [];
    badges.onPick = (uid) => picked.push(uid);
    badges.sync([drift, flood]);
    const [a, b] = layer.children;
    expect(badges.at(b.x, b.y)).toBe(2);
    expect(badges.tap(a.x + 3, a.y - 2)).toBe(true);
    expect(badges.tap(a.x + 200, a.y)).toBe(false);
    expect(picked).toEqual([1]);
  });

  it('still work without a callback', () => {
    const { layer, badges } = make();
    badges.sync([drift]);
    const [a] = layer.children;
    expect(badges.tap(a.x, a.y)).toBe(true);
    expect(badges.count).toBe(1);
  });
});
