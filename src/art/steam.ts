/**
 * The engines' exhaust: a heap of round billows, lit from the upper left as everything else is,
 * painted at four texels per world pixel so that a puff can grow several times over its life
 * without showing its pixels. Steam wears the picture's own white; a diesel's is tinted
 * (`Smoke` in src/render/fx.ts lays the plume).
 */
import { AtlasBuilder, type AtlasImage } from '../engine/atlas';
import { hash2 } from '../engine/rng';
import { mix, type RGB } from './palette';
import { PixelBuf } from './pixels';

export const STEAM_RESOLUTION = 4;
/** Pictures of a puff, so that a plume is not one shape over and over. */
export const STEAM_PUFFS = 6;
/** The radius of a puff's heap in world pixels, at scale 1. */
export const STEAM_RADIUS = 9;

export const steamFrame = (n: number) => `steam/puff_${n}`;

/** From the lit crown to the belly in shade. */
const TONES: RGB[] = [
  [254, 252, 246],
  [243, 240, 233],
  [222, 220, 216],
  [196, 197, 202],
  [170, 173, 183],
];
/** Towards the light: left, up, and out of the picture. */
const LIGHT = [-0.5, -0.66, 0.56];
/** How deep the ragged, see-through rim of a billow runs, of its radius. */
const RIM = 0.2;

interface Billow {
  x: number;
  y: number;
  z: number;
  r: number;
}

/** The billows of puff `n`, in radii of the whole heap. */
function billows(n: number): Billow[] {
  const lot = (k: number) => hash2(k, n, 611),
    list: Billow[] = [{ x: 0, y: 0, z: 0, r: 0.56 }],
    ring = 8;
  for (let k = 0; k < ring; k++) {
    const a = ((k + 0.7 * lot(k)) / ring) * Math.PI * 2,
      r = 0.24 + 0.17 * lot(k + 20),
      far = 0.92 - r - 0.1 * lot(k + 40);
    list.push({ x: Math.cos(a) * far, y: Math.sin(a) * far, z: 0.1 * lot(k + 60), r });
  }
  // two on the crown, so its middle is not one smooth ball
  for (let k = 0; k < 2; k++) {
    const a = Math.PI * (1.05 + 0.9 * lot(k + 80)) + k * 1.9;
    list.push({
      x: Math.cos(a) * 0.27,
      y: Math.sin(a) * 0.27,
      z: 0.3,
      r: 0.26 + 0.06 * lot(k + 90),
    });
  }
  return list;
}

export function paintPuff(n: number): PixelBuf {
  const R = STEAM_RADIUS * STEAM_RESOLUTION,
    size = R * 2 + 4,
    buf = new PixelBuf(size, size),
    heap = billows(n);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const px = (x + 0.5 - size / 2) / R,
        py = (y + 0.5 - size / 2) / R;
      let top = -Infinity,
        light = 0,
        cover = 0;
      for (const b of heap) {
        const dx = (px - b.x) / b.r,
          dy = (py - b.y) / b.r,
          d = dx * dx + dy * dy;
        if (d >= 1) continue;
        const up = Math.sqrt(1 - d),
          z = b.z + up * b.r;
        cover = Math.max(cover, 1 - Math.sqrt(d));
        if (z <= top) continue;
        top = z;
        light = dx * LIGHT[0] + dy * LIGHT[1] + up * LIGHT[2];
      }
      if (!cover) continue;
      // the heap as a whole turns away from the light too
      const lit = 0.72 * light + 0.28 * (px * LIGHT[0] + py * LIGHT[1] + 0.45),
        grain = (hash2(x >> 2, y >> 2, 612 + n) - 0.5) * 0.09,
        k = Math.max(0, Math.min(TONES.length - 1.001, (0.78 - lit - grain) * 4.4)),
        i = Math.floor(k),
        // broad tones with a short blend between them, as a brush leaves them
        part = Math.max(0, Math.min(1, (k - i - 0.35) / 0.3)),
        rim = Math.min(1, cover / (RIM * (0.7 + 0.6 * hash2(x >> 1, y >> 1, 640 + n))));
      buf.set(x, y, mix(TONES[i], TONES[i + 1], part), Math.round(255 * rim));
    }
  return buf;
}

export function generateSteamAtlas(): AtlasImage {
  const ab = new AtlasBuilder();
  for (let n = 0; n < STEAM_PUFFS; n++) {
    const p = paintPuff(n);
    ab.add(steamFrame(n), p.toImageData(), p.w / 2, p.h / 2);
  }
  return { ...ab.build(256), resolution: STEAM_RESOLUTION };
}
