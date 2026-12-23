/**
 * What shines at night: the glow of a lamp and the light it lays on a tile, for additive blending.
 * They are soft pictures over a painted world, so they are sampled smoothly and carry no grain.
 */
import { AtlasBuilder, type AtlasImage } from '../engine/atlas';
import { PAL } from './palette';
import { PixelBuf } from './pixels';

/** Smoothest falloff an 8-bit alpha shows without a rim: flat at the middle and at the edge. */
const fall = (d: number) => (d >= 1 ? 0 : (1 - d) * (1 - d) * (1 + 0.6 * d));

/** A lamp's glow, a little squashed so that it sits on the ground. */
function glow(w: number, h: number): PixelBuf {
  const b = new PixelBuf(w, h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const d = Math.hypot((x + 0.5 - w / 2) / (w / 2), (y + 0.5 - h / 2) / (h / 2)),
        a = Math.round(255 * fall(d));
      if (a > 0) b.set(x, y, PAL.amber, a);
    }
  return b;
}

/** The light on one tile of ground: brightest in its middle, gone at its edges. */
function lightDiamond(): PixelBuf {
  const b = new PixelBuf(64, 32);
  for (let y = 0; y < 32; y++)
    for (let x = 0; x < 64; x++) {
      const e = Math.abs(x + 0.5 - 32) / 32 + Math.abs(y + 0.5 - 16) / 16,
        a = Math.round((1 - e) * 110);
      if (a > 0) b.set(x, y, PAL.amber, a);
    }
  return b;
}

export function generateLightAtlas(): AtlasImage {
  const ab = new AtlasBuilder();
  ab.add('fx/light_tile', lightDiamond().toImageData(), 32, 16);
  ab.add('fx/glow', glow(64, 40).toImageData(), 32, 20);
  ab.add('fx/glow_small', glow(28, 18).toImageData(), 14, 9);
  return { ...ab.build(128), smooth: true };
}
