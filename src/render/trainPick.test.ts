import { describe, expect, it } from 'vitest';
import { tileToWorld } from '../engine/iso';
import type { Train } from '../sim/trains';
import { trainAt } from './trainPick';

/** A train of one car `L` tiles long at (10, 10), heading along x. */
const train = (id: number, L: number, y = 10) =>
  ({ id, poses: [{ x: 10, y, heading: 0 }], vehicleSpecs: [{ L }] }) as unknown as Train;
/** Rails `up` world px over the ground. */
const rails = (up: number) => (_: Train, x: number, y: number) => {
  const w = tileToWorld(x, y);
  return { x: w.x, y: w.y - up };
};
/** The middle of a car on those rails, `along` tiles ahead of the train's own. */
const car = (along: number, up = 0) => {
  const w = tileToWorld(10 + along, 10);
  return { x: w.x, y: w.y - up - 10 };
};

describe('the train under the cursor', () => {
  it('is found along the whole length of a long car, and not past its ends', () => {
    const t = train(1, 3.2);
    for (const along of [-1.5, -1, 0, 1, 1.5]) expect(trainAt([t], car(along), rails(0))).toBe(t);
    for (const along of [-2.5, 2.5]) expect(trainAt([t], car(along), rails(0))).toBeNull();
  });
  it('is found where it is drawn, high on a bridge, and not on the ground under it', () => {
    const t = train(1, 2);
    expect(trainAt([t], car(0, 40), rails(40))).toBe(t);
    expect(trainAt([t], car(0), rails(40))).toBeNull();
  });
  it('is the nearer one of two on neighbouring lines', () => {
    const near = train(1, 2),
      far = train(2, 2, 10.8);
    expect(trainAt([far, near], car(0), rails(0))).toBe(near);
    expect(trainAt([near, far], car(0), rails(0))).toBe(near);
  });
  it('is none with no train out', () => {
    expect(trainAt([], car(0), rails(0))).toBeNull();
  });
});
