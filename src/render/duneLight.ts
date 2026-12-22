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

/**
 * Takes the light `shade` for ground of which `sand` (0..1) is sand: leans the colour of shaded
 * sand in `color`, which is not lit yet, and returns the light to multiply it with. Lit sand, and
 * all other ground, is left as it is.
 */
export function duneLight(color: number[], shade: number, sand: number) {
  if (shade >= 1 || sand <= 0) return shade;
  const light = 1 - (1 - shade) * (1 - LIFT * sand),
    dark = clamp((1 - light) / 0.3) * sand;
  color[0] *= 1 + RED * dark;
  color[2] *= 1 - BLUE * dark;
  return light;
}
