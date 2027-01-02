import type { Season } from '../sim/weather';
import { lampMask, wornPixels } from './landmarkDraw';
import { ImageSource, Rectangle, Sprite, Texture } from 'pixi.js';
import type { FrameInfo } from '../engine/atlas';
import type { Crane } from '../art/buildingLife';
import { windowPanes, type WindowPanes } from '../art/buildingWindows';
import { PAL } from '../art/palette';
import { structureFamily } from './assetScale';
import {
  bakedShadow,
  baseColour,
  contactShadow,
  feetOf,
  footContour,
  footShade,
  PEBBLE_COLOURS,
  SEASON_TUFTS,
  TUFT_COLOURS,
  type Foot,
  type FootGround,
  type Pebble,
  type Tuft,
} from './groundFit';
import { isPost } from './seasonCoat';
import { snowChannelLight, snowTint } from './terrainRelief';
import { windowSpots, type WindowSpot } from './water/shoreLights';
import { FIELD_RES, type FieldFrame, type FieldPicture } from './wheatField';

// Reviewed regions on the packed, rectified source frames: x/y/width/height.
// The colour selector is deliberately restricted to these windows, so blue roof
// outlines, open warehouse bays and water-tower pipes cannot become lamps.
const WINDOW_REGIONS: Record<string, number[][]> = {
  // the harbour's four sides each have their own (assets/source/harbour-2026-12-22/harbour.json)
  harbour: [
    [0.566, 0.656, 0.031, 0.084],
    [0.569, 0.454, 0.031, 0.087],
    [0.681, 0.454, 0.031, 0.089],
    [0.579, 0.309, 0.123, 0.072],
  ],
  harbour_r1: [
    [0.727, 0.36, 0.031, 0.089],
    [0.647, 0.416, 0.032, 0.087],
    [0.329, 0.609, 0.031, 0.082],
    [0.327, 0.405, 0.031, 0.089],
    [0.215, 0.405, 0.031, 0.089],
    [0.224, 0.26, 0.123, 0.072],
  ],
  harbour_r2: [
    [0.621, 0.68, 0.032, 0.075],
    [0.542, 0.634, 0.031, 0.067],
    [0.768, 0.662, 0.033, 0.077],
    [0.776, 0.554, 0.021, 0.033],
    [0.285, 0.461, 0.031, 0.071],
    [0.288, 0.29, 0.031, 0.074],
    [0.298, 0.167, 0.123, 0.06],
  ],
  harbour_r3: [
    [0.271, 0.689, 0.035, 0.08],
    [0.277, 0.578, 0.021, 0.033],
    [0.758, 0.481, 0.031, 0.067],
    [0.754, 0.301, 0.031, 0.078],
    [0.653, 0.173, 0.123, 0.064],
  ],
  station: [
    [0.185, 0.54, 0.08, 0.16],
    [0.545, 0.68, 0.065, 0.14],
    [0.78, 0.74, 0.06, 0.15],
    [0.77, 0.5, 0.05, 0.13],
    [0.34, 0.63, 0.035, 0.08],
  ],
  townhouse: [
    [0.115, 0.535, 0.085, 0.14],
    [0.43, 0.665, 0.08, 0.14],
    [0.77, 0.47, 0.052, 0.12],
  ],
  // a house's levels and looks have pictures of their own (HOUSE_LOOKS, sim/houses.ts)
  townhouse_2: [
    [0.114, 0.636, 0.069, 0.129],
    [0.284, 0.534, 0.069, 0.129],
    [0.454, 0.605, 0.069, 0.129],
    [0.744, 0.752, 0.069, 0.129],
    [0.744, 0.578, 0.069, 0.129],
  ],
  townhouse_3: [
    [0.07, 0.685, 0.155, 0.125],
    [0.139, 0.473, 0.069, 0.131],
    [0.433, 0.59, 0.069, 0.131],
    [0.425, 0.425, 0.06, 0.075],
    [0.668, 0.777, 0.069, 0.131],
    [0.824, 0.543, 0.069, 0.131],
  ],
  townhouse_4: [
    [0.09, 0.755, 0.07, 0.04],
    [0.16, 0.785, 0.07, 0.04],
    [0.23, 0.815, 0.07, 0.04],
    [0.3, 0.845, 0.07, 0.04],
    [0.114, 0.517, 0.068, 0.127],
    [0.369, 0.61, 0.068, 0.127],
    [0.242, 0.411, 0.068, 0.127],
    [0.497, 0.505, 0.068, 0.127],
    [0.311, 0.29, 0.051, 0.077],
    [0.667, 0.656, 0.068, 0.127],
    [0.831, 0.444, 0.068, 0.127],
    [0.747, 0.774, 0.081, 0.132],
  ],
  townhouse_22: [
    [0.324, 0.701, 0.064, 0.133],
    [0.486, 0.774, 0.064, 0.133],
    [0.141, 0.431, 0.064, 0.133],
    [0.486, 0.588, 0.064, 0.133],
    [0.748, 0.736, 0.064, 0.133],
    [0.748, 0.549, 0.064, 0.133],
  ],
  townhouse_32: [
    [0.141, 0.479, 0.065, 0.126],
    [0.248, 0.693, 0.059, 0.124],
    [0.374, 0.77, 0.065, 0.126],
    [0.437, 0.795, 0.065, 0.126],
    [0.374, 0.599, 0.065, 0.126],
    [0.408, 0.481, 0.059, 0.088],
    [0.826, 0.719, 0.065, 0.126],
    [0.67, 0.609, 0.065, 0.126],
  ],
  townhouse_42: [
    [0.083, 0.691, 0.064, 0.096],
    [0.139, 0.725, 0.064, 0.082],
    [0.197, 0.75, 0.058, 0.076],
    [0.411, 0.809, 0.064, 0.096],
    [0.467, 0.844, 0.064, 0.082],
    [0.525, 0.868, 0.058, 0.076],
    [0.1, 0.521, 0.064, 0.121],
    [0.3, 0.594, 0.064, 0.121],
    [0.5, 0.666, 0.064, 0.121],
    [0.2, 0.407, 0.064, 0.121],
    [0.4, 0.479, 0.064, 0.121],
    [0.156, 0.269, 0.052, 0.078],
    [0.665, 0.512, 0.064, 0.121],
    [0.828, 0.604, 0.064, 0.121],
    [0.745, 0.779, 0.077, 0.126],
  ],
  townhouse_5: [
    [0.05, 0.669, 0.158, 0.139],
    [0.413, 0.639, 0.158, 0.139],
    [0.05, 0.367, 0.158, 0.139],
    [0.413, 0.337, 0.158, 0.139],
    [0.667, 0.655, 0.097, 0.119],
    [0.841, 0.748, 0.097, 0.119],
    [0.841, 0.295, 0.097, 0.119],
    [0.265, 0.64, 0.091, 0.099],
    [0.265, 0.568, 0.091, 0.099],
    [0.265, 0.496, 0.091, 0.099],
    [0.265, 0.424, 0.091, 0.099],
    [0.265, 0.352, 0.091, 0.099],
    [0.265, 0.28, 0.091, 0.099],
  ],
  townhouse_6: [
    [0.027, 0.707, 0.062, 0.111],
    [0.083, 0.723, 0.062, 0.111],
    [0.139, 0.74, 0.062, 0.111],
    [0.195, 0.756, 0.062, 0.111],
    [0.371, 0.808, 0.062, 0.111],
    [0.427, 0.824, 0.062, 0.111],
    [0.483, 0.841, 0.062, 0.111],
    [0.538, 0.857, 0.062, 0.111],
    [0.631, 0.853, 0.074, 0.114],
    [0.699, 0.833, 0.074, 0.114],
    [0.767, 0.813, 0.074, 0.114],
    [0.835, 0.793, 0.074, 0.114],
    [0.903, 0.774, 0.074, 0.114],
    [0.063, 0.592, 0.187, 0.134],
    [0.377, 0.58, 0.187, 0.134],
    [0.063, 0.384, 0.187, 0.134],
    [0.377, 0.371, 0.187, 0.134],
    [0.377, 0.267, 0.187, 0.134],
    [0.665, 0.605, 0.104, 0.109],
    [0.838, 0.45, 0.104, 0.109],
    [0.665, 0.292, 0.104, 0.109],
  ],
  townhouse_12: [
    [0.113, 0.599, 0.079, 0.136],
    [0.45, 0.75, 0.079, 0.136],
    [0.74, 0.723, 0.076, 0.134],
    [0.747, 0.552, 0.062, 0.108],
  ],
  townhouse_52: [
    [0.033, 0.687, 0.063, 0.108],
    [0.113, 0.714, 0.063, 0.108],
    [0.391, 0.664, 0.063, 0.108],
    [0.471, 0.691, 0.063, 0.108],
    [0.033, 0.399, 0.063, 0.108],
    [0.113, 0.426, 0.063, 0.108],
    [0.292, 0.313, 0.063, 0.108],
    [0.391, 0.376, 0.063, 0.108],
    [0.67, 0.665, 0.066, 0.109],
    [0.834, 0.465, 0.066, 0.109],
    [0.834, 0.754, 0.066, 0.109],
  ],
  townhouse_62: [
    [0.028, 0.708, 0.077, 0.115],
    [0.099, 0.729, 0.077, 0.115],
    [0.17, 0.75, 0.077, 0.115],
    [0.241, 0.771, 0.077, 0.115],
    [0.312, 0.792, 0.077, 0.115],
    [0.655, 0.85, 0.063, 0.111],
    [0.712, 0.833, 0.063, 0.111],
    [0.77, 0.816, 0.063, 0.111],
    [0.827, 0.8, 0.063, 0.111],
    [0.884, 0.783, 0.063, 0.111],
    [0.046, 0.589, 0.138, 0.12],
    [0.244, 0.543, 0.138, 0.12],
    [0.442, 0.497, 0.138, 0.12],
    [0.046, 0.276, 0.138, 0.12],
    [0.244, 0.23, 0.138, 0.12],
    [0.442, 0.705, 0.138, 0.12],
    [0.663, 0.502, 0.104, 0.109],
    [0.836, 0.66, 0.104, 0.109],
    [0.836, 0.243, 0.104, 0.109],
  ],
  townhouse_13: [
    [0.096, 0.507, 0.09, 0.165],
    [0.276, 0.602, 0.09, 0.165],
    [0.64, 0.719, 0.066, 0.152],
  ],
  town: [
    [0.12, 0.43, 0.07, 0.105],
    [0.13, 0.59, 0.07, 0.09],
    [0.56, 0.59, 0.09, 0.1],
    [0.57, 0.765, 0.08, 0.09],
    [0.79, 0.62, 0.06, 0.085],
    [0.79, 0.78, 0.06, 0.09],
    [0.89, 0.58, 0.045, 0.07],
    [0.89, 0.75, 0.045, 0.09],
    [0.34, 0.49, 0.06, 0.09],
  ],
  warehouse: [
    [0.06, 0.45, 0.05, 0.14],
    [0.74, 0.43, 0.035, 0.06],
  ],
  farm: [
    [0.515, 0.61, 0.065, 0.115],
    [0.25, 0.395, 0.045, 0.075],
    [0.59, 0.31, 0.055, 0.095],
  ],
  windmill: [[0.266, 0.515, 0.05, 0.085]],
};

/** Frame `f`'s size in world px over `canvas`, filtered linearly with no mipmaps. */
function texture(canvas: HTMLCanvasElement, f: FrameInfo, mipmaps = false) {
  return canvasTexture(canvas, f.w, f.h, mipmaps);
}
/** Frame `f`'s texels copied one to one onto a canvas of their own. */
function copy(f: FrameInfo) {
  const rect = f.texture.frame,
    canvas = document.createElement('canvas');
  canvas.width = rect.width;
  canvas.height = rect.height;
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(f.image, rect.x, rect.y, rect.width, rect.height, 0, 0, rect.width, rect.height);
  return { canvas, ctx };
}
function read(f: FrameInfo) {
  const { canvas, ctx } = copy(f);
  return { canvas, ctx, pixels: ctx.getImageData(0, 0, canvas.width, canvas.height) };
}
/**
 * A texture of RGBA texels `w` x `h`, drawn `ow` x `oh` world px and filtered linearly, through
 * mipmaps when `mipmaps` is set.
 */
function layer(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  ow: number,
  oh: number,
  mipmaps: boolean,
) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  canvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(data), w, h), 0, 0);
  return canvasTexture(canvas, ow, oh, mipmaps);
}
/**
 * The light of a pane, laid over the glass and not added to it, for much of this glass is pale and
 * would turn white: a window as a house's looks, and the darker glow of a rooflight or a glasshouse.
 */
const PANE_LIGHT = { lit: 'rgb(255,208,150)', dim: 'rgba(158,122,80,0.8)' } as const;
/** The light of a picture `w` x `h`, where its panes are. */
function paneLight(panes: WindowPanes, w: number, h: number) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  for (const kind of ['dim', 'lit'] as const) {
    ctx.fillStyle = PANE_LIGHT[kind];
    for (const p of panes[kind] ?? []) {
      ctx.beginPath();
      for (let i = 0; i < p.length; i += 2) ctx.lineTo(p[i], p[i + 1]);
      ctx.fill();
    }
  }
  return ctx.getImageData(0, 0, w, h).data;
}
/** Weeds and pebbles are drawn at this many texels per world px. */
const WEED_RES = 3;
/** A colour `0xRRGGBB` at alpha `a`, for a canvas. */
const css = (c: number, a = 1) => `rgba(${c >> 16},${(c >> 8) & 255},${c & 255},${a})`;
function canvasTexture(canvas: HTMLCanvasElement, ow: number, oh: number, mipmaps: boolean) {
  return new Texture({
    source: new ImageSource({
      resource: canvas,
      scaleMode: 'linear',
      autoGenerateMipmaps: mipmaps,
    }),
    orig: new Rectangle(0, 0, ow, oh),
  });
}
/**
 * The wheat field variants' atlas frames as the fields' pictures read them (wheatField.ts): their
 * texels, how many there are per world px, and their anchors in texels. An atlas loaded from a
 * file is decoded again off the main thread from the file (`createImageBitmap` of the image itself
 * decodes it on the main thread: some 20 ms for the props sheet), so reading costs no frame its
 * time.
 */
export function fieldFrames(frames: readonly (FrameInfo | null)[]) {
  const files = new Map<string, Promise<Blob>>(),
    source = (image: FrameInfo['image']) => {
      if (!(image instanceof HTMLImageElement) || !image.src) return Promise.resolve(image);
      let file = files.get(image.src);
      if (!file) {
        file = fetch(image.src).then((r) => r.blob());
        files.set(image.src, file);
      }
      return file;
    };
  return Promise.all(
    frames.map(async (f): Promise<FieldFrame | null> => {
      if (!f) return null;
      const rect = f.texture.frame,
        from = await source(f.image),
        // a file's texels go straight to the canvas, which premultiplies them: Chrome's WebP
        // decoder rounds that otherwise than a PNG's
        bitmap = await createImageBitmap(
          from,
          rect.x,
          rect.y,
          rect.width,
          rect.height,
          from instanceof Blob ? { premultiplyAlpha: 'none' } : {},
        ),
        canvas = document.createElement('canvas');
      canvas.width = rect.width;
      canvas.height = rect.height;
      const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
      ctx.drawImage(bitmap, 0, 0);
      bitmap.close();
      return {
        data: ctx.getImageData(0, 0, rect.width, rect.height).data,
        width: rect.width,
        height: rect.height,
        density: rect.width / f.w,
        anchorX: f.anchorX * rect.width,
        anchorY: f.anchorY * rect.height,
      };
    }),
  );
}
/**
 * A field tile's picture as a texture of its own, its size in world px, filtered through mipmaps
 * like the illustrated atlases (the picture's skirt keeps its joins closed through them).
 */
export function fieldTexture(p: FieldPicture) {
  const canvas = document.createElement('canvas');
  canvas.width = p.width;
  canvas.height = p.height;
  canvas.getContext('2d')!.putImageData(new ImageData(p.data, p.width, p.height), 0, 0);
  return canvasTexture(canvas, p.width / FIELD_RES, p.height / FIELD_RES, true);
}
/** A layer drawn with a building, placed by its anchor (0..1 of its size). */
export interface AnchoredTexture {
  texture: Texture;
  anchorX: number;
  anchorY: number;
}
/** What fits a building to the ground (groundFit.ts), for one picture at one scale. */
export interface GroundFitArt {
  /** The darkening over the picture's foot, drawn over it at its place and scale. */
  foot: AnchoredTexture | null;
  /**
   * The soft shadow it casts on the ground, at scale 1; null when nothing stands on the ground or
   * the picture has its own ground shadow baked in.
   */
  shadow: AnchoredTexture | null;
  /** Its feet about one world px apart, in world px from its anchor at that scale. */
  feet: Foot[];
  /** The colour of its walls just above their foot (`baseColour`), for a plinth under them. */
  base: readonly [number, number, number] | null;
}
/**
 * Colour statistics measured from the atlases (terrain/mountain_* frames, and the rock material
 * of assets/terrain-surfaces.webp); re-measure if either is regenerated.
 */
const SPRITE_ROCK = { mean: [118, 116, 109], std: [47.1, 37, 26] };
const TERRAIN_ROCK = { mean: [138, 133, 119], std: [45.6, 36.5, 26.7] };
/** The lit snow of the pictures (229, 219, 202) in grey: snow at its brightest has shade 1. */
const SPRITE_SNOW_LUM = (229 + 219 + 202) / 3;
/** The painter's snow (landscape.worker.ts SNOW). */
const TERRAIN_SNOW = [234, 239, 246];
const unit = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

export class SurfaceAssets {
  /** Puts a copied picture under the season (seasonCoat.ts); the world sets it. */
  coat: ((key: string, f: FrameInfo, copied: Texture) => Texture) | null = null;
  private pictures = new Map<string, Texture>();
  private windows = new Map<string, Texture>();
  /** Where the windows of each lit picture are, for their light on the water. */
  readonly windowSpots = new WeakMap<Texture, readonly WindowSpot[]>();
  private landmarkTextures = new Map<string, Texture>();
  private cranes = new Map<string, { picture: Texture; load: AnchoredTexture }>();
  private groundFits = new Map<string, GroundFitArt>();
  private summits = new Map<string, Texture>();
  /**
   * Building `key`'s picture as it is drawn: a copy of its atlas frame, texel for texel, filtered
   * linearly with no mipmaps. The atlas draws an illustrated frame through its mipmaps, which
   * softens a building at the scales the view shows it at, and a generated one nearest; the copy
   * keeps each as crisp as it has always been drawn. Nothing is ever written over it.
   */
  picture(key: string, f: FrameInfo) {
    let result = this.pictures.get(key);
    if (!result) {
      result = this.seasoned(key, f, copy(f).canvas);
      this.pictures.set(key, result);
    }
    return result;
  }
  private seasoned(key: string, f: FrameInfo, canvas: HTMLCanvasElement) {
    // a lattice seen from far off has many texels to a pixel: unaveraged, its bars turn to specks
    const copied = texture(canvas, f, isPost(key));
    return this.coat?.(key, f, copied) ?? copied;
  }
  /**
   * Picture `key` see-through at `level` (0..1), its crown a little less so than its trunk. The
   * whole tree goes: one that kept its crown and lost its foot hung in the air.
   */
  faded(key: string, f: FrameInfo, level: number) {
    const id = `${key}|fade${level}`;
    let result = this.pictures.get(id);
    if (!result) {
      const { canvas, ctx, pixels } = read(f),
        { width: w, height: h, data } = pixels;
      for (let y = 0; y < h; y++) {
        const k = 1 - (1 - level) * (0.72 + (0.28 * y) / h);
        for (let x = 0; x < w; x++)
          data[(y * w + x) * 4 + 3] = Math.round(data[(y * w + x) * 4 + 3] * k);
      }
      ctx.putImageData(pixels, 0, 0);
      result = this.seasoned(key, f, canvas);
      this.pictures.set(id, result);
    }
    return result;
  }
  /**
   * The crane's load cut out of building `key`'s picture: the picture without it, and the load as
   * a texture of its own, anchored at the pivot it hangs from. Nothing stands behind the load, so
   * the two laid over each other are the picture.
   */
  crane(key: string, f: FrameInfo, crane: Crane) {
    let result = this.cranes.get(key);
    if (!result) {
      const { canvas, ctx } = copy(f),
        res = canvas.width / f.w,
        // a rectangle in world px from the anchor as texels of the picture
        x = (v: number) => Math.round((v + f.anchorX * f.w) * res),
        y = (v: number) => Math.round((v + f.anchorY * f.h) * res),
        boxes = crane.load.map(([x0, y0, x1, y1]) => [x(x0), y(y0), x(x1), y(y1)] as const),
        left = Math.min(...boxes.map((b) => b[0])),
        top = Math.min(...boxes.map((b) => b[1])),
        width = Math.max(...boxes.map((b) => b[2])) - left,
        height = Math.max(...boxes.map((b) => b[3])) - top,
        cut = document.createElement('canvas');
      cut.width = width;
      cut.height = height;
      const hung = cut.getContext('2d')!;
      for (const [x0, y0, x1, y1] of boxes) {
        hung.drawImage(canvas, x0, y0, x1 - x0, y1 - y0, x0 - left, y0 - top, x1 - x0, y1 - y0);
        ctx.clearRect(x0, y0, x1 - x0, y1 - y0);
      }
      result = {
        picture: this.seasoned(key, f, canvas),
        load: {
          texture: canvasTexture(cut, width / res, height / res, false),
          anchorX: (x(crane.pivot[0]) - left) / width,
          anchorY: (y(crane.pivot[1]) - top) / height,
        },
      };
      this.cranes.set(key, result);
    }
    return result;
  }
  /**
   * `match` (0..1) recolours the illustration toward the terrain's own rock and snow, `light`
   * multiplies its rock like the painter's height light, so the summit reads as the same stone as
   * the banks under it. Its snow takes no height light: it is lit and tinted as the painted ground's
   * snow is (snowChannelLight, snowTint), so a cap is no brighter than the snow round it.
   * `tint` (0xRRGGBB) is the season's ground tint, which the picture has baked in: snow takes a
   * share of it, and the sprite shows the picture under no tint of its own.
   */
  summit(key: string, f: FrameInfo, match = 0, light = 1, tint = 0xffffff) {
    const id = `${key}|${match}|${light.toFixed(3)}|${tint}`,
      cached = this.summits.get(id);
    if (cached) return cached;
    const { canvas, ctx, pixels } = read(f),
      { width: w, height: h, data: p } = pixels;
    if (match > 0 || light !== 1 || tint !== 0xffffff)
      for (let k = 0; k < p.length; k += 4) {
        if (!p[k + 3]) continue;
        const r = p[k],
          g = p[k + 1],
          b = p[k + 2],
          lum = (r + g + b) / 3,
          sat = Math.max(r, g, b) - Math.min(r, g, b),
          // Snow: bright and nearly grey. It takes the painter's snow colour, shading kept: its
          // shade is how far it stands from the lit snow of the picture.
          snow = unit((lum - 175) / 25) * (1 - unit((sat - 35) / 20)),
          shade = lum / SPRITE_SNOW_LUM;
        for (let c = 0; c < 3; c++) {
          const v = p[k + c],
            season = ((tint >> (16 - c * 8)) & 255) / 255,
            rock =
              ((v - SPRITE_ROCK.mean[c]) * TERRAIN_ROCK.std[c]) / SPRITE_ROCK.std[c] +
              TERRAIN_ROCK.mean[c],
            ice = TERRAIN_SNOW[c] * snowChannelLight(shade, c),
            stone = (v + (rock - v) * match) * light * season,
            cap = (v + (ice - v) * match) * snowTint(season);
          p[k + c] = Math.max(0, Math.min(255, stone + (cap - stone) * snow));
        }
      }
    // A wide fade so the cap rises out of the rocky mountain top instead of sitting on it.
    const band = (w / f.w) * 16;
    for (let x = 0; x < w; x++) {
      let bottom = h - 1;
      while (bottom > h * 0.45 && p[(bottom * w + x) * 4 + 3] < 100) bottom--;
      for (let d = 0; d < band && bottom - d >= 0; d++) {
        const t = Math.min(1, d / band),
          k = ((bottom - d) * w + x) * 4;
        p[k + 3] *= t * t * (3 - 2 * t);
      }
    }
    ctx.putImageData(pixels, 0, 0);
    const result = texture(canvas, f);
    this.summits.set(id, result);
    return result;
  }
  private shafts = new Map<string, { texture: Texture; anchorY: number }>();
  /**
   * A bridge pier shaft cut `length` logical px below the centre of its top face, its foot a V
   * following the ground under a square footprint `half` px wide on each side. `fade` px at the
   * foot fade out (a pier entering water). Lengths past the drawn shaft stretch its lowest row.
   */
  shaft(key: string, f: FrameInfo, length: number, half: number, fade = 0) {
    const L = Math.round(length),
      id = `${key}|${L}|${fade}`,
      cached = this.shafts.get(id);
    if (cached) return cached;
    const { canvas: source } = read(f),
      d = source.width / f.w,
      top = f.anchorY * f.h,
      height = Math.min(f.h, top + L + half / 2 + 1),
      canvas = document.createElement('canvas');
    canvas.width = source.width;
    canvas.height = Math.ceil((top + L + half / 2 + 1) * d);
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(source, 0, 0, source.width, height * d, 0, 0, source.width, height * d);
    // Past the drawn shaft, repeat its last row down to the foot.
    for (let y = Math.floor(height * d); y < canvas.height; y++)
      ctx.drawImage(canvas, 0, Math.floor(height * d) - 2, source.width, 1, 0, y, source.width, 1);
    const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height),
      p = pixels.data,
      cx = f.anchorX * f.w;
    for (let y = 0; y < canvas.height; y++)
      for (let x = 0; x < canvas.width; x++) {
        const lx = x / d - cx,
          foot = top + L + (half / 2) * Math.max(0, 1 - Math.abs(lx) / half),
          below = foot - y / d,
          k = (y * canvas.width + x) * 4;
        if (below < 0) p[k + 3] = 0;
        else if (fade && below < fade) p[k + 3] *= below / fade;
      }
    ctx.putImageData(pixels, 0, 0);
    const texture = new Texture({
        source: new ImageSource({ resource: canvas, scaleMode: 'linear' }),
        orig: new Rectangle(0, 0, f.w, canvas.height / d),
      }),
      result = { texture, anchorY: top / (canvas.height / d) };
    this.shafts.set(id, result);
    return result;
  }
  /**
   * The ground fit of picture `key` drawn at `scale`: read from its pixels once, never written
   * back to them; the picture stays its atlas frame's texels (`picture`).
   */
  groundFit(key: string, f: FrameInfo, scale: number): GroundFitArt {
    const id = `${key}|${scale}`,
      cached = this.groundFits.get(id);
    if (cached) return cached;
    const { pixels } = read(f),
      { width: w, height: h } = pixels,
      density = w / f.w,
      picture = { data: pixels.data, width: w, height: h, density },
      foot = footContour(picture),
      at = { anchorX: f.anchorX * w, anchorY: f.anchorY * h, scale },
      band = footShade(picture, foot),
      // a generated works or station has its own ground shadow: a second one would double it
      cast = bakedShadow(picture) ? null : contactShadow(picture, foot, at);
    let shade: AnchoredTexture | null = null;
    if (band) {
      // Sampled as the picture is (no mipmaps), with a clear row under the band where the picture
      // goes on below it, so the filter fades the shade at its lower edge as it fades the picture.
      const rows = Math.min(band.rows + 1, h - band.top),
        data = new Uint8ClampedArray(w * rows * 4);
      data.set(band.data);
      shade = {
        texture: layer(data, w, rows, f.w, rows / density, false),
        anchorX: f.anchorX,
        anchorY: (f.anchorY * h - band.top) / rows,
      };
    }
    const result: GroundFitArt = {
      foot: shade,
      shadow: cast && {
        texture: layer(
          cast.data,
          cast.width,
          cast.height,
          cast.width / cast.resolution,
          cast.height / cast.resolution,
          true,
        ),
        anchorX: (-cast.x * cast.resolution) / cast.width,
        anchorY: (-cast.y * cast.resolution) / cast.height,
      },
      feet: feetOf(picture, foot, at),
      base: baseColour(picture, foot),
    };
    this.groundFits.set(id, result);
    return result;
  }
  /**
   * Weeds and pebbles (groundFit.ts `footScatter`, world px from a building's anchor) drawn once
   * into a texture of their own, so they are one sprite in the building's depth rather than a
   * shape drawn every frame. Each building has its own: the caller owns and destroys it. Null when
   * nothing grows.
   */
  weeds(
    items: readonly (Tuft | Pebble)[],
    ground: FootGround,
    season: Season = 'summer',
  ): AnchoredTexture | null {
    if (!items.length || ground === 'none') return null;
    let x0 = Infinity,
      x1 = -Infinity,
      y0 = Infinity,
      y1 = -Infinity;
    for (const it of items) {
      x0 = Math.min(x0, it.x - 3);
      x1 = Math.max(x1, it.x + 3);
      y0 = Math.min(y0, it.y - (it.kind === 'tuft' ? it.h : it.s) - 1);
      y1 = Math.max(y1, it.y + 2.5);
    }
    const R = WEED_RES,
      canvas = document.createElement('canvas');
    canvas.width = Math.ceil((x1 - x0) * R);
    canvas.height = Math.ceil((y1 - y0) * R);
    const ctx = canvas.getContext('2d')!,
      { blade, highlight } = SEASON_TUFTS[season] ?? TUFT_COLOURS[ground];
    ctx.setTransform(R, 0, 0, R, -x0 * R, -y0 * R);
    ctx.lineCap = 'round';
    for (const it of items) {
      if (it.kind === 'tuft') {
        const tone = it.dark ? 0 : 1;
        ctx.lineWidth = 0.65;
        ctx.strokeStyle = css(blade[tone], 0.95);
        ctx.beginPath();
        for (let q = 0; q < 4; q++) {
          const o = (q - 1.5) * 0.5;
          ctx.moveTo(it.x + o, it.y);
          ctx.lineTo(it.x + o * 1.8 + it.lean[q], it.y - it.h * (q === 1 || q === 2 ? 1 : 0.7));
        }
        ctx.stroke();
        ctx.lineWidth = 0.4;
        ctx.strokeStyle = css(highlight[tone], 0.85);
        ctx.beginPath();
        ctx.moveTo(it.x - 0.2, it.y - it.h * 0.4);
        ctx.lineTo(it.x - 0.4, it.y - it.h * 0.95);
        ctx.stroke();
      } else {
        const s = it.s,
          dot = (x: number, y: number, rx: number, ry: number, fill: string) => {
            ctx.fillStyle = fill;
            ctx.beginPath();
            ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
            ctx.fill();
          };
        dot(
          it.x + 0.35 * s,
          it.y + 0.3 * s,
          1.1 * s,
          0.5 * s,
          css(PEBBLE_COLOURS.shadow, PEBBLE_COLOURS.alpha),
        );
        dot(it.x, it.y - 0.2 * s, s, 0.62 * s, css(PEBBLE_COLOURS.body));
        dot(it.x - 0.25 * s, it.y - 0.42 * s, 0.45 * s, 0.28 * s, css(PEBBLE_COLOURS.top));
      }
    }
    return {
      texture: canvasTexture(canvas, canvas.width / R, canvas.height / R, true),
      anchorX: (-x0 * R) / canvas.width,
      anchorY: (-y0 * R) / canvas.height,
    };
  }
  /**
   * Existing glass pixels become emissive; masks inherit the owner's depth/pose. `family` picks
   * the reviewed window regions; a turned frame passes its unturned frame's (assetScale.ts
   * `scaleReference`). A picture whose glass is known from its model lights that instead
   * (`windowPanes`).
   */
  window(key: string, f: FrameInfo, procedural = false, family = structureFamily(key)) {
    let result = this.windows.get(key);
    if (!result) {
      const { canvas, ctx, pixels } = read(f),
        { width: w, height: h, data: p } = pixels;
      const name = key.replace('structures/', ''),
        regions =
          WINDOW_REGIONS[name.replace(/_r[1-3]$/, '')] ??
          // a family with a picture for every turn: its name and the turn, without the level
          WINDOW_REGIONS[name.replace(/_\d+(?=(_r[1-3])?$)/, '')] ??
          WINDOW_REGIONS[family] ??
          [],
        panes = procedural ? undefined : windowPanes(key),
        light = panes && paneLight(panes, w, h);
      const lit = new Uint32Array(w),
        rows = new Float64Array(w),
        foot = new Uint32Array(w);
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const i = (y * w + x) * 4,
            r = p[i],
            g = p[i + 1],
            b = p[i + 2];
          if (p[i + 3] > 127) foot[x] = y;
          const amber = [PAL.amber, PAL.amberDark].some(
            (c) => r === c[0] && g === c[1] && b === c[2],
          );
          const inside = regions.some(
            ([rx, ry, rw, rh]) => x / w >= rx && x / w < rx + rw && y / h >= ry && y / h < ry + rh,
          );
          const glass = inside && r < 85 && g < 105 && b < 110 && b > r - 12;
          if (light) {
            // in a pane only what is as blue as red is glass: its bars stay dark
            const on = p[i + 3] > 127 && b >= r;
            p.set(light.subarray(i, i + 3), i);
            p[i + 3] = on ? light[i + 3] : 0;
            // a glow is too weak to show on the water
            if (on && light[i + 3] === 255) {
              lit[x]++;
              rows[x] += y;
            }
          } else if (procedural ? amber : glass) {
            p[i] = 255;
            p[i + 1] = 187;
            p[i + 2] = 91;
            if (p[i + 3] > 127) {
              lit[x]++;
              rows[x] += y;
            }
          } else p[i + 3] = 0;
        }
      ctx.putImageData(pixels, 0, 0);
      result = texture(canvas, f);
      this.windowSpots.set(result, windowSpots(lit, rows, foot, w, h));
      this.windows.set(key, result);
    }
    return result;
  }
  /** A landmark's picture darkened and desaturated (a salvaged one). */
  landmarkWorn(key: string, f: FrameInfo) {
    return this.landmarkTexture(`worn:${key}`, f, wornPixels);
  }
  /** The lamp-yellow pixels of a landmark's picture, which light up at night (restored). */
  landmarkWindow(key: string, f: FrameInfo) {
    return this.landmarkTexture(`lamp:${key}`, f, lampMask);
  }
  private landmarkTexture(
    cacheKey: string,
    f: FrameInfo,
    make: (data: Uint8ClampedArray) => Uint8ClampedArray,
  ) {
    let result = this.landmarkTextures.get(cacheKey);
    if (!result) {
      const { canvas, ctx, pixels } = read(f);
      ctx.putImageData(
        new ImageData(new Uint8ClampedArray(make(pixels.data)), pixels.width, pixels.height),
        0,
        0,
      );
      result = texture(canvas, f);
      this.landmarkTextures.set(cacheKey, result);
    }
    return result;
  }
  destroy() {
    for (const t of [
      ...this.landmarkTextures.values(),
      ...this.pictures.values(),
      ...this.windows.values(),
      ...[...this.groundFits.values()].flatMap((g) =>
        [g.foot, g.shadow].flatMap((l) => (l ? [l.texture] : [])),
      ),
      ...this.summits.values(),
      ...[...this.shafts.values()].map((v) => v.texture),
    ])
      t.destroy(true);
    this.pictures.clear();
    this.windows.clear();
    this.landmarkTextures.clear();
    this.groundFits.clear();
    this.summits.clear();
    this.shafts.clear();
  }
}
export function windowSprite() {
  const sprite = new Sprite({ cullable: true, label: 'emissive' });
  sprite.blendMode = 'add';
  sprite.alpha = 0;
  return sprite;
}
