import { Container, Texture } from 'pixi.js';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { TUBE_AXIS, TUBE_FLOOR, TUBE_R, underTube } from '../art/tubeArt';
import { BEAM_RIDE } from '../art/trackIllustrated';
import { MAST, METRES_PER_TILE } from '../art/electric';
import { depthKey } from '../engine/iso';
import {
  FADE_TO,
  HyperTubes,
  hallLayer,
  nearAlpha,
  onPylon,
  OPEN_FROM,
  tubeCrosses,
  terminalLayer,
  tubeDir,
  type TubeSite,
} from './hyperTube';
import { RaisedBeams } from './raisedBeam';

describe('the Hyperloop Tube', () => {
  it('stands only on the tube line and reads its direction from the frame', () => {
    expect(tubeDir('track/straight_hyperloop_0')).toBe(0);
    expect(tubeDir('track/straight_hyperloop_1')).toBe(1);
    expect(tubeDir('track/straight_hyperloop_3_m0')).toBe(1);
    expect(tubeDir('track/crossing_hyperloop_branch_0')).toBe(0);
    expect(tubeDir('track/crossing_hyperloop_maglev_1')).toBe(1);
    expect(tubeDir('track/straight_maglev_1')).toBeUndefined();
    expect(tubeDir(null)).toBeUndefined();
    expect(tubeCrosses('track/crossing_hyperloop_main_0')).toBe(true);
    expect(tubeCrosses('track/straight_hyperloop_0')).toBe(false);
  });
  it('lays what is under it on the ground, and leaves every other frame alone', () => {
    expect(underTube('track/crossing_hyperloop_main_1')).toBe(
      'track/under_crossing_hyperloop_main_1',
    );
    expect(underTube('track/crossing_maglev_main_1')).toBe('track/crossing_maglev_main_1');
  });
  it('is open round the selected pod and whole again a little further off', () => {
    expect(nearAlpha(0)).toBe(0);
    expect(nearAlpha(OPEN_FROM)).toBe(0);
    expect(nearAlpha((OPEN_FROM + FADE_TO) / 2)).toBeCloseTo(0.5);
    expect(nearAlpha(FADE_TO)).toBe(1);
    expect(nearAlpha(40)).toBe(1);
  });
  it('is clear of the contact wire and of a maglev on its beam, and holds the pod inside', () => {
    const foot = TUBE_AXIS - TUBE_R;
    expect(foot).toBeGreaterThan(MAST.contact / METRES_PER_TILE);
    expect(foot).toBeGreaterThan(BEAM_RIDE + 0.6);
    expect(TUBE_FLOOR).toBeGreaterThan(foot);
    expect(TUBE_FLOOR).toBeLessThan(TUBE_AXIS);
  });
  it('stands on a pylon every other tile, never over a line, a road or in a terminal', () => {
    const on = (x: number, more: Partial<TubeSite> = {}) => onPylon(x, 5, { dir: 1, ...more });
    expect([4, 5, 6, 7].map((x) => on(x))).toEqual([true, false, true, false]);
    expect(on(4, { below: 'line' })).toBe(false);
    expect(on(4, { below: 'road' })).toBe(false);
    expect(on(4, { hall: 0 })).toBe(false);
    expect(on(4, { wet: true })).toBe(true);
  });
});

describe('the picture of a terminal', () => {
  it('stands over a tree behind it and under one in front, whichever way it is turned', () => {
    // 4 x 2 tiles from (10, 20), turned: the first track tile
    const turns: [frame: string, first: [number, number], w: number, h: number][] = [
      ['structures/tube_terminal_r0', [10, 20], 4, 2],
      ['structures/tube_terminal_r1', [11, 20], 2, 4],
      ['structures/tube_terminal_r0_r2', [10, 21], 4, 2],
      ['structures/tube_terminal_r1_r3', [10, 20], 2, 4],
    ];
    for (const [frame, [x, y], w, h] of turns) {
      const z = depthKey(x, y, terminalLayer(frame));
      // the last tile of the row behind ties with the first of the row in front: only that one loses
      for (let k = 0; k < Math.max(w, h) - 1; k++)
        expect(z, frame).toBeGreaterThan(w > h ? depthKey(10 + k, 19, 0) : depthKey(9, 20 + k, 0));
      for (let k = 0; k < Math.max(w, h); k++)
        expect(z, frame).toBeLessThan(w > h ? depthKey(10 + k, 22, 20) : depthKey(12, 20 + k, 20));
    }
    expect(terminalLayer('structures/tube_terminal_front_r0')).toBeUndefined();
    expect(terminalLayer('structures/depot_maglev_r0')).toBeUndefined();
    expect(hallLayer(true)).toBeGreaterThan(hallLayer(false));
  });
});

describe('the depth of the tube', () => {
  beforeAll(() => {
    const context = new Proxy({}, { get: () => () => undefined, set: () => true });
    vi.stubGlobal('document', {
      createElement: () => ({ width: 0, height: 0, getContext: () => context }),
    });
    vi.spyOn(Texture, 'from').mockReturnValue(Texture.EMPTY);
  });
  afterAll(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  /** A tube along x over a line at x = 10, and the depths of its halves by tile. */
  function line(dir: 0 | 1 = 1) {
    const layer = new Container(),
      tubes = new HyperTubes(layer);
    const depths = (k: number) => {
      const [x, y] = dir ? [k, 20] : [20, k],
        before = new Set(layer.children),
        site: TubeSite = { dir, below: k === 10 ? 'line' : undefined };
      tubes.set(x, y, { x: 0, y: 0 }, site);
      return layer.children.filter((c) => !before.has(c));
    };
    const pieces = new Map([6, 7, 8, 9, 10, 11, 12, 13].map((k) => [k, depths(k)]));
    /** pylon (or none), far, near, snow, glow */
    const half = (k: number, which: 'far' | 'near') =>
      pieces.get(k)!.at(which === 'far' ? -4 : -3)!.zIndex;
    return { tubes, half };
  }

  it('lies over every car of the line below, however far its middle is in front', () => {
    for (const dir of [0, 1] as const) {
      const { half } = line(dir);
      for (let d = -1.7; d <= 1.7; d += 0.1)
        expect(half(10, 'far')).toBeGreaterThan(depthKey(10, 20 + d, 15));
      // and under what stands on the tile diagonally in front
      expect(half(10, 'near')).toBeLessThan(depthKey(11, 21, 20));
      expect(half(11, 'far')).toBeGreaterThan(depthKey(10, 20 + 1.7, 15));
    }
  });
  it('lies between what stands behind the line and what stands in front of it', () => {
    const { half } = line();
    expect(half(8, 'far')).toBeGreaterThan(depthKey(8, 19, 20));
    expect(half(8, 'near')).toBeLessThan(depthKey(8, 21, 20));
  });
  it('fades nothing again while the selected pod stands where it was', () => {
    const layer = new Container(),
      tubes = new HyperTubes(layer);
    tubes.set(10, 20, { x: 0, y: 0 }, { dir: 1 });
    // pylon (or none), far, near, snow, glow: the near half is third from the end
    const near = layer.children.at(-3)!;
    const at = { x: 10, y: 20 };
    tubes.open(at);
    const opened = near.alpha;
    expect(opened).toBeLessThan(1);
    near.alpha = 0.123;
    // the same place again, in a new object as `headPos` gives it, and the caller's moved later
    tubes.open({ x: 10, y: 20 });
    at.x = 40;
    tubes.open({ x: 10, y: 20 });
    expect(near.alpha).toBe(0.123);
    tubes.open(null);
    expect(near.alpha).toBe(1);
    tubes.open(null);
    near.alpha = 0.5;
    tubes.open(null);
    expect(near.alpha).toBe(0.5);
  });
  it('holds a pod between its halves wherever it is, a crossing included, and closes after it', () => {
    const { tubes, half } = line();
    const rest = [6, 7, 8, 9, 10, 11, 12, 13].map((k) => half(k, 'near'));
    for (let x = 7.5; x <= 12; x += 0.05) {
      tubes.begin();
      const z = tubes.ride(x, 20, 0, 0.96, depthKey(x, 20, 15));
      tubes.end();
      for (let k = Math.ceil(x - 1.4); k <= x + 1.4; k++) {
        expect(half(k, 'far'), `far half of ${k}, pod at ${x}`).toBeLessThan(z);
        expect(half(k, 'near'), `near half of ${k}, pod at ${x}`).toBeGreaterThan(z);
      }
    }
    tubes.begin();
    tubes.end();
    expect([6, 7, 8, 9, 10, 11, 12, 13].map((k) => half(k, 'near'))).toEqual(rest);
  });

  it('passes over a raised guideway and its train, and over another tube and its pods', () => {
    const layer = new Container(),
      tubes = new HyperTubes(layer),
      beams = new RaisedBeams(layer),
      p = { x: 0, y: 0 },
      half = (x: number, y: number, dir: 0 | 1, below?: 'raised') => {
        const before = new Set(layer.children);
        tubes.set(x, y, p, { dir, below, heights: [below ? 40 : 0] });
        return layer.children.filter((c) => !before.has(c));
      };
    // both lower lines run along y; the tube over them along x
    for (let y = 12; y <= 28; y++) {
      half(10, y, 0);
      const heights = [40, 40],
        over = y === 18 || y === 22;
      beams.set(20, y, p, { dir: 0, heights, ground: 0, over });
    }
    for (const x of [10, 20]) {
      const [far] = half(x, 20, 1, 'raised').slice(-4);
      for (let y = 17; y <= 23; y += 0.1) {
        const own = depthKey(x, y, 15);
        tubes.begin();
        const z =
          x === 10
            ? tubes.ride(x, y, Math.PI / 2, 0.96, own)
            : beams.ride(x, y, Math.PI / 2, 1.7, own);
        tubes.end();
        // as far as its body reaches under the crossing
        if (Math.abs(y - 20) < (x === 10 ? 0.96 : 1.7) + 0.5)
          expect(far.zIndex, `${x} ${y}`).toBeGreaterThan(z + 1);
      }
    }
    // each of two on a tile stands and goes by itself
    tubes.remove(10, 20, 1);
    expect(tubes.has(10, 20)).toBe(true);
    tubes.remove(10, 20);
    expect(tubes.has(10, 20)).toBe(false);
  });
  it('tells the height of its top where it climbs', () => {
    const tubes = new HyperTubes(new Container());
    tubes.set(5, 5, { x: 0, y: 0 }, { dir: 1, heights: [0, 10, 20] });
    const [low, mid, high] = [4.5, 5, 5.49].map((x) => tubes.topAt(x, 5)!);
    expect(mid - low).toBeCloseTo(10);
    expect(high - mid).toBeCloseTo(9.8);
    expect(tubes.topAt(6, 5)).toBeUndefined();
  });
});
