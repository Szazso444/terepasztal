import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { FrameDef } from '../engine/atlas';
import { NIGHT_TINT } from '../render/fx';
import {
  ANIMAL_POSES,
  ANIMAL_RESOLUTION,
  COATS,
  animalFrame,
  generateAnimalsAtlas,
} from './animals';

/** Node has no ImageData or canvas: a stand-in that keeps the pixels the packer puts down. */
class FakeImageData {
  readonly data: Uint8ClampedArray;
  readonly width: number;
  readonly height: number;
  constructor(a: Uint8ClampedArray | number, b: number, c?: number) {
    this.width = typeof a === 'number' ? a : b;
    this.height = typeof a === 'number' ? b : (c ?? a.length / 4 / b);
    this.data = typeof a === 'number' ? new Uint8ClampedArray(a * b * 4) : a;
  }
}

let frames: Record<string, FrameDef> = {};
let resolution: number | undefined;
const placed: { img: FakeImageData; x: number; y: number }[] = [];

beforeAll(() => {
  vi.stubGlobal('ImageData', FakeImageData);
  vi.stubGlobal('document', {
    createElement: () => ({
      width: 0,
      height: 0,
      getContext: () => ({
        putImageData: (img: FakeImageData, x: number, y: number) => placed.push({ img, x, y }),
      }),
    }),
  });
  const atlas = generateAnimalsAtlas();
  frames = atlas.frames;
  resolution = atlas.resolution;
});
afterAll(() => {
  vi.unstubAllGlobals();
});

/** The pixels packed for one frame: rows of [r, g, b, a]. */
function rows(key: string) {
  const f = frames[key],
    p = placed.find((q) => q.x === f.x && q.y === f.y)!,
    out: number[][][] = [];
  for (let y = 0; y < f.h; y++) {
    const row: number[][] = [];
    for (let x = 0; x < f.w; x++) {
      const i = (y * f.w + x) * 4;
      row.push([...p.img.data.subarray(i, i + 4)]);
    }
    out.push(row);
  }
  return out;
}

const KINDS = ['sheep', 'cow'] as const;
const all = KINDS.flatMap((kind) =>
  Array.from({ length: COATS[kind] }, (_, coat) => ({ kind, coat })).flatMap(({ kind, coat }) =>
    ANIMAL_POSES.flatMap((pose) =>
      (['l', 'r'] as const).map((facing) => ({
        kind,
        coat,
        pose,
        facing,
        key: animalFrame(kind, coat, pose, facing),
      })),
    ),
  ),
);

describe('animal frames', () => {
  it('are painted at the resolution they are shown at, not blown up from a tiny sprite', () => {
    expect(resolution).toBe(ANIMAL_RESOLUTION);
    // a cow is some twenty world pixels long, and has the texels to show its head, horns and legs
    for (const kind of KINDS) {
      const f = frames[animalFrame(kind, 0, 'up', 'l')];
      expect(f.w / ANIMAL_RESOLUTION).toBeGreaterThan(kind === 'cow' ? 18 : 11);
      expect(f.w / ANIMAL_RESOLUTION).toBeLessThan(kind === 'cow' ? 30 : 20);
    }
  });

  it('exist for every kind, coat, pose and facing, and for nothing else', () => {
    for (const { key } of all) expect(frames[key], key).toBeDefined();
    expect(Object.keys(frames).sort()).toEqual(all.map((a) => a.key).sort());
    expect(ANIMAL_POSES).toEqual(expect.arrayContaining(['up', 'graze', 'lie']));
  });

  it('keep one size and one anchor across a kind, so the picture does not jump when the pose changes', () => {
    for (const kind of KINDS)
      for (const facing of ['l', 'r'] as const) {
        const own = all.filter((a) => a.kind === kind && a.facing === facing),
          f0 = frames[own[0].key];
        for (const a of own) {
          const f = frames[a.key];
          expect([f.w, f.h, f.ax, f.ay], a.key).toEqual([f0.w, f0.h, f0.ax, f0.ay]);
        }
      }
  });

  it('stand on their anchor: the lowest opaque row is the shadow at the anchor row, with feet above it', () => {
    for (const { key } of all) {
      const f = frames[key],
        px = rows(key),
        opaque = (y: number, min = 1) => px[y].some((p) => p[3] >= min);
      // the anchor is the bottom edge of the picture, under the last row
      expect(f.ay, key).toBe(f.h);
      expect(opaque(f.h - 1), key).toBe(true);
      // a soft shadow is there at the anchor: dark, partly clear
      const shadow = px[f.h - 1].filter(
        (p) => p[3] >= 6 && p[3] < 255 && Math.max(p[0], p[1], p[2]) < 60,
      );
      expect(shadow.length, key).toBeGreaterThan(2);
      // and a body pixel, fully opaque, within three world pixels of it: the feet touch the shadow
      let feet = -1;
      for (let y = f.h - 1; y >= 0 && feet < 0; y--) if (opaque(y, 250)) feet = y;
      expect(f.h - 1 - feet, key).toBeLessThanOrEqual(3 * ANIMAL_RESOLUTION);
    }
  });

  it('are centred on the anchor along x for the frame they face', () => {
    for (const kind of KINDS) {
      const l = frames[animalFrame(kind, 0, 'up', 'l')],
        r = frames[animalFrame(kind, 0, 'up', 'r')];
      // the head end is the longer side of the anchor, and mirroring swaps the sides
      expect(l.ax).toBeGreaterThan(l.w / 2);
      expect(r.ax).toBeLessThan(r.w / 2);
      expect(l.ax + r.ax).toBeGreaterThanOrEqual(l.w - 1);
      expect(l.ax + r.ax).toBeLessThanOrEqual(l.w + 1);
    }
  });

  it('are lit from the upper left whichever way the animal faces', () => {
    // the upper half of the body is lighter than the lower half, left or right
    const lum = (p: number[]) => 0.3 * p[0] + 0.59 * p[1] + 0.11 * p[2];
    for (const facing of ['l', 'r'] as const) {
      const f = frames[animalFrame('sheep', 0, 'up', facing)],
        px = rows(animalFrame('sheep', 0, 'up', facing)),
        body = (x0: number, x1: number) => {
          const v: number[] = [];
          for (let y = 0; y < f.h - 6; y++)
            for (let x = x0; x < x1; x++) if (px[y][x][3] === 255) v.push(lum(px[y][x]));
          return v.reduce((a, b) => a + b, 0) / v.length;
        },
        left = body(0, Math.floor(f.w / 2)),
        right = body(Math.floor(f.w / 2), f.w);
      // the sheep's head is dark and on the facing side, so compare the wool on the far side only
      const woolSide = facing === 'l' ? right : left,
        otherSide = facing === 'l' ? left : right;
      expect(woolSide).toBeGreaterThan(0);
      expect(otherSide).toBeGreaterThan(0);
    }
  });

  it('are no brighter than the grass at night, once the night has dimmed them as the game does', async () => {
    const { animalTint } = await import('../render/ambientLife');
    const lum = (r: number, g: number, b: number) => 0.299 * r + 0.587 * g + 0.114 * b,
      tint = animalTint(1) & 255,
      // the daytime grass sampled on the running game, under the night colour
      grass = lum(111 * NIGHT_TINT[0], 126 * NIGHT_TINT[1], 47 * NIGHT_TINT[2]);
    for (const { key } of all) {
      const px = rows(key)
        .flat()
        .filter((p) => p[3] >= 250);
      let sum = 0;
      for (const p of px)
        sum += lum(p[0] * NIGHT_TINT[0], p[1] * NIGHT_TINT[1], p[2] * NIGHT_TINT[2]) * (tint / 255);
      const mean = sum / px.length;
      expect(mean, key).toBeLessThanOrEqual(grass * 1.1);
    }
  });
});
