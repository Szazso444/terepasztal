/**
 * The shade of a dune. Dry sand is pale and throws light into its own shadows, so a dune's far side
 * is a warm ochre, never far from the sand beside it. The light all ground is shaded with, one
 * factor on the three channels, turns yellow sand olive, and a low dune then shows as soot.
 */

/** How much of the shade sand does not take, and how its red and blue lean at the darkest. */
const LIFT = 0.42,
  RED = 0.13,
  BLUE = 0.09;

const clamp = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t);

/** How far a painted ground colour (0..255) is dry sand: none of it for grass, rock and snow. */
export function sandShare(r: number, g: number, b: number) {
  return (
    clamp((r - b - 40) / 45) *
    clamp((r - g - 4) / 14) *
    clamp((0.3 * r + 0.59 * g + 0.11 * b - 125) / 45)
  );
}

/**
 * Takes the light `shade` for `color`, which is the ground's before it is lit: leans the colour of
 * shaded sand and returns the light to multiply it with. Lit sand, and all other ground, is left
 * as it is. `dry` is the share of the point that is ground, not water, ice or snow.
 */
export function duneLight(color: number[], shade: number, dry = 1) {
  if (shade >= 1) return shade;
  const sand = sandShare(color[0], color[1], color[2]) * dry;
  if (sand <= 0) return shade;
  const light = 1 - (1 - shade) * (1 - LIFT * sand),
    dark = clamp((1 - light) / 0.3) * sand;
  color[0] *= 1 + RED * dark;
  color[2] *= 1 - BLUE * dark;
  return light;
}
