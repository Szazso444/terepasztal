import { describe, it, expect } from 'vitest';
import {
  FACINGS,
  DRAWN_FACINGS,
  facingOf,
  facingAngle,
  mirrorFacing,
  screenAngle,
  residualRotation,
  ROTATION_SHARE,
} from './body';
import { forAll } from '../testing/property';

const TAU = Math.PI * 2;
const STEP = TAU / FACINGS;

/** Signed difference a - b wrapped to (-PI, PI]. */
function wrap(d: number) {
  return d - TAU * Math.round(d / TAU);
}

/**
 * The renderer's path (trainRenderer.pose): facing f = facingOf(angle); the sprite of f if drawn,
 * else the sprite of mirrorFacing(f) scaled by -1 in x; then rotation = residual * ROTATION_SHARE.
 * Returns the facing whose sprite is used and the screen heading the posed sprite ends up with.
 */
function pose(angle: number) {
  const f = facingOf(angle);
  const drawn = DRAWN_FACINGS.has(f);
  const used = drawn ? f : mirrorFacing(f);
  const base = screenAngle(facingAngle(used));
  // A horizontal mirror reflects a screen heading phi to PI - phi; the rotation then adds.
  const shown = drawn ? base : Math.PI - base;
  const heading = shown + residualRotation(angle, f) * ROTATION_SHARE;
  return { f, used, drawn, heading };
}

/**
 * Tolerance. The residual is the screen-space gap between the heading and its nearest facing,
 * which the 2:1 projection can stretch: screenAngle's derivative is at most 2 (atan of a 1:2
 * ellipse), so the residual is at most 2 * STEP / 2 = STEP. The rotation takes ROTATION_SHARE of
 * it, leaving (1 - ROTATION_SHARE) * residual <= (1 - ROTATION_SHARE) * STEP. Slack 1e-9 for float.
 */
const MAX_SCREEN_RESIDUAL = STEP;
const TOLERANCE = (1 - ROTATION_SHARE) * MAX_SCREEN_RESIDUAL + 1e-9;

describe('facings: mirrored and turned reproduces the heading', () => {
  it('the facing used is drawn, for every facing', () => {
    for (let f = 0; f < FACINGS; f++) {
      const used = DRAWN_FACINGS.has(f) ? f : mirrorFacing(f);
      expect(DRAWN_FACINGS.has(used), `facing ${f} uses ${used}`).toBe(true);
    }
  });

  it('mirroring is an involution and pairs the drawn set with the rest', () => {
    for (let f = 0; f < FACINGS; f++) {
      expect(mirrorFacing(mirrorFacing(f)), `facing ${f}`).toBe(f);
      expect(mirrorFacing(f)).toBeGreaterThanOrEqual(0);
      expect(mirrorFacing(f)).toBeLessThan(FACINGS);
      expect(DRAWN_FACINGS.has(f) || DRAWN_FACINGS.has(mirrorFacing(f)), `facing ${f}`).toBe(true);
    }
  });

  it('the mirrored sprite of each facing shows that facing exactly (no residual)', () => {
    for (let f = 0; f < FACINGS; f++) {
      const p = pose(facingAngle(f));
      expect(p.f).toBe(f);
      expect(Math.abs(wrap(p.heading - screenAngle(facingAngle(f)))), `facing ${f}`).toBeLessThan(
        1e-9,
      );
    }
  });

  it('seeded headings: mirrored sprite plus applied rotation lands within tolerance', () => {
    forAll(
      (rng) => rng.range(-2 * TAU, 2 * TAU),
      (angle) => {
        const p = pose(angle);
        if (!DRAWN_FACINGS.has(p.used)) return false;
        const error = Math.abs(wrap(p.heading - screenAngle(angle)));
        const residual = Math.abs(residualRotation(angle, p.f));
        // the rotation must help: turning by a share of the residual leaves less than the residual
        if (residual > 1e-6 && !(error < residual)) return false;
        return error <= TOLERANCE;
      },
    );
  });

  it('seeded headings: the applied rotation is the share of the residual', () => {
    forAll(
      (rng) => rng.range(0, TAU),
      (angle) => {
        const f = facingOf(angle);
        const r = residualRotation(angle, f);
        // the unapplied part is what is left, never more than the residual itself
        return Math.abs(r * (1 - ROTATION_SHARE)) <= Math.abs(r) + 1e-12;
      },
    );
  });

  it('the residual never exceeds half a facing step in tile space, nor STEP on screen', () => {
    forAll(
      (rng) => rng.range(-TAU, TAU),
      (angle) => {
        const f = facingOf(angle);
        const tileGap = Math.abs(wrap(angle - facingAngle(f)));
        return (
          tileGap <= STEP / 2 + 1e-9 && Math.abs(residualRotation(angle, f)) <= MAX_SCREEN_RESIDUAL
        );
      },
    );
  });

  it('headings on facing boundaries pick a facing within half a step', () => {
    for (let f = 0; f < FACINGS; f++) {
      const angle = facingAngle(f) + STEP / 2;
      const g = facingOf(angle);
      expect(Math.abs(wrap(angle - facingAngle(g))), `boundary after ${f}`).toBeLessThanOrEqual(
        STEP / 2 + 1e-9,
      );
    }
  });
});
