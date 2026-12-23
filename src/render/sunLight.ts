/**
 * How bright the sun makes the ground. The light of a slope and the light of its height multiply,
 * and pale ground (sand, bare rock) or a high meadow then burned out: white without a texture, or
 * lime. Light rolls off instead, sooner on pale ground than on dark.
 */

/** Up to this light the ground takes it as it comes. */
const KNEE = 1.03;
/** The most light any ground takes, and the least room pale ground keeps. */
const MOST = 1.25,
  LEAST = 1.07;
/** Ground is lit towards this brightness and no further (0..255). */
const BRIGHTEST = 219;

/** The most light ground of brightness `luma` (0..255, unlit) takes. */
export function mostLight(luma: number): number {
  return Math.max(LEAST, Math.min(MOST, BRIGHTEST / Math.max(1, luma)));
}

/** The light `light` rolled off for ground of brightness `luma`: shade and flat ground keep theirs. */
export function sunLight(light: number, luma: number): number {
  if (light <= KNEE) return light;
  const room = mostLight(luma) - KNEE;
  return KNEE + room * (1 - Math.exp((KNEE - light) / room));
}

export function lumaOf(color: ArrayLike<number>): number {
  return 0.3 * color[0] + 0.59 * color[1] + 0.11 * color[2];
}
