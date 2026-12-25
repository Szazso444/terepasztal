/**
 * The wheel and the vane of a farm windpump, on the tower the atlas draws without them. The wheel is
 * painted face-on; here it is laid into the plane it has on the map, square to the painted axle, and
 * turns in that plane with the wind, faster in a gust.
 */
import { Matrix, Sprite, type Container } from 'pixi.js';
import type { AtlasRegistry } from '../../engine/atlas';
import { hash2 } from '../../engine/rng';
import type { WindState } from '../../sim/wind';
import { gustAt } from '../lifeMotion';

/** The two ends of the axle from the tower's foot, world px: the wheel's, and the vane's middle. */
const HUB = { x: -4.6, y: -49.5 },
  VANE = { x: 12.5, y: -57 };
/** One tile axis and the upright of the map on the screen, by length: 2:1 isometric. */
const ACROSS = 0.76,
  DOWN = 0.38,
  UP = 0.93;
/** The vane is a blade of the wheel drawn out this much along the boom and upright. */
const LONG = 1.8,
  TALL = 1.4;
/** Radians a second at wind strength 1, and what is left of it between gusts; a breath in a calm. */
const SPEED = 5.2,
  LULL = 0.35,
  CALM = 0.12;

export interface WindWheel {
  /** in the order they lie: the boom and the vane behind the tower, the wheel before it */
  readonly parts: readonly Sprite[];
  turn: number;
}

/** The matrix of a picture held by its middle, turned by `turn` in the plane of the wheel. */
export function wheelMatrix(turn: number, x: number, y: number, out: Matrix) {
  const c = Math.cos(turn),
    s = Math.sin(turn);
  return out.set(ACROSS * c, DOWN * c + UP * s, -ACROSS * s, -DOWN * s + UP * c, x, y);
}

const MATRIX = new Matrix();

/** Builds them on `parent` for a tower whose foot is at `at` with depth `z`. */
export function windWheel(
  atlas: AtlasRegistry,
  parent: Container,
  at: { x: number; y: number },
  z: number,
): WindWheel | null {
  if (!atlas.has('land_mesa/windwheel') || !atlas.has('land_mesa/windvane')) return null;
  const make = (key: string, depth: number) => {
    const f = atlas.get(key),
      s = new Sprite(f.texture);
    s.anchor.set(f.anchorX, f.anchorY);
    s.zIndex = depth;
    s.cullable = true;
    s.eventMode = 'none';
    parent.addChild(s);
    return s;
  };
  const vane = make('land_mesa/windvane', z - 0.02),
    wheel = make('land_mesa/windwheel', z + 0.02),
    turn = hash2(Math.round(at.x), Math.round(at.y), 3407) * Math.PI * 2;
  // its narrow end to the tower, along the axle: up the picture is up and to the right of the screen
  vane.setFromMatrix(
    MATRIX.set(0, UP * TALL, -ACROSS * LONG, DOWN * LONG, at.x + VANE.x, at.y + VANE.y),
  );
  wheel.setFromMatrix(wheelMatrix(turn, at.x + HUB.x, at.y + HUB.y, MATRIX));
  return { parts: [vane, wheel], turn };
}

/** Turns a wheel `dt` seconds on. */
export function blowWheel(w: WindWheel, dt: number, t: number, wind: WindState) {
  const wheel = w.parts[1],
    { x, y } = wheel.position,
    gust = gustAt(wind.strength, wind.dir, x, y, t);
  w.turn += dt * (CALM + SPEED * wind.strength * (LULL + (1 - LULL) * gust));
  if (w.turn > Math.PI * 2) w.turn -= Math.PI * 2;
  wheel.setFromMatrix(wheelMatrix(w.turn, x, y, MATRIX));
}
