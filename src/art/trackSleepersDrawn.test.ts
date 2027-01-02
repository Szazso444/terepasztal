import { underTube } from './tubeArt';
/**
 * What `generateIllustratedTrackAtlas` really paints (#405). `trackSleepers.test.ts` checks the
 * layout rule and the helpers around it; this file runs the generator itself against a 2D context
 * that records every sleeper (the one closed four-corner shape `draw` fills), so a `draw` that
 * stops using the rule, or restarts it per path again, fails here whatever the helpers say.
 *
 * The expectation is written out here from the rule alone, not from `railSleepers`: a rail line
 * holds `round(length / step)` equal pitches, the first and last sleeper half a pitch from its
 * ends. The lines come from the world geometry (`pieceLinks` and `linkPoints`, `unitDef`,
 * `unitRailPaths`, `unitIconPaths`), not from `tilePaths`.
 */
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { AtlasBuilder } from '../engine/atlas';
import { DIR_DX, DIR_DY, opposite, worldToTile, type Dir, type Vec2 } from '../engine/iso';
import {
  CLASS_N,
  SWITCH3_ITEMS,
  TrackGraph,
  TRACK_ITEMS,
  frameLine,
  isUnitKind,
  itemKey,
  pieceFrame,
  pieceLinks,
  rotationCount,
  wornFrame,
  type TrackClass,
} from '../world/track';
import {
  EDGE_MID,
  linkPoints,
  unitDef,
  unitIconPaths,
  unitRailPaths,
  type SwitchForm,
} from '../world/trackGeom';
import {
  generateIllustratedTrackAtlas,
  generateTrackInSteps,
  onBeam,
  sleeperStep,
  wornPages,
} from './trackIllustrated';
import type { MaterialImage, TrackMaterials } from './trackMaterials';

/**
 * The nominal sleeper spacing per class, in tiles: the issue keeps it as it was before the fix
 * (the pitch is derived from it per run). Retuning a class on purpose is a one-line change here.
 */
const NOMINAL_STEP: Record<TrackClass, number> = {
  narrow: 0.115,
  branch: 0.14,
  // the lines with no pieces yet are drawn as Branch Line
  main: 0.14,
  trunk: 0.14,
  maglev: 0.14,
  hyperloop: 0.14,
};
/** A drawn icon of a piece shrinks the step with its scale, but never below this share of it. */
const ICON_STEP_FLOOR = 0.75;
/** Distance in tiles within which a drawn sleeper counts as the one expected there. */
const TOLERANCE = 1e-6;

/** One rail line of a frame, with the class whose spacing it takes and the scale it is drawn at. */
interface Line {
  points: Vec2[];
  cls: TrackClass;
  scale: number;
}
/** A frame the generator should emit: its key, its rail lines and, for a one-tile piece, ends. */
interface FrameSpec {
  key: string;
  lines: Line[];
  /** one-tile pieces: each rail line's two ends, where it meets the tile edge */
  ends?: { dir: Dir; cls: TrackClass }[];
}
/** A frame as drawn: where each sleeper was painted (tile coordinates) and in which colour. */
interface Drawn {
  key: string;
  sleepers: Vec2[];
  colors: string[];
}

const dist = (a: Vec2, b: Vec2) => Math.hypot(a.x - b.x, a.y - b.y);
const fmt = (p: Vec2) => `(${p.x.toFixed(4)}, ${p.y.toFixed(4)})`;
const gaugeOf = (cls: TrackClass) => (cls === 'narrow' ? 'narrow' : 'wide');

function length(points: Vec2[]) {
  let sum = 0;
  for (let i = 1; i < points.length; i++) sum += dist(points[i - 1], points[i]);
  return sum;
}

/** The point `d` tiles along a polyline (the last point past its end). */
function pointAlong(points: Vec2[], d: number): Vec2 {
  let walked = 0;
  for (let i = 1; i < points.length; i++) {
    const seg = dist(points[i - 1], points[i]);
    if (walked + seg >= d && seg > 0) {
      const t = (d - walked) / seg;
      return {
        x: points[i - 1].x + (points[i].x - points[i - 1].x) * t,
        y: points[i - 1].y + (points[i].y - points[i - 1].y) * t,
      };
    }
    walked += seg;
  }
  return points[points.length - 1];
}

/** The rule alone: a whole number of equal pitches, the first and last sleeper half a pitch in. */
function ruleSleepers(line: Line): Vec2[] {
  const step = NOMINAL_STEP[line.cls] * Math.max(line.scale, ICON_STEP_FLOOR);
  const total = length(line.points);
  const count = Math.max(1, Math.round(total / step));
  const pitch = total / count;
  return Array.from({ length: count }, (_, i) => pointAlong(line.points, (i + 0.5) * pitch));
}

/** Every frame the generator emits, in its order, as the world geometry says it should look. */
function frameSpecs(): FrameSpec[] {
  const specs: FrameSpec[] = [];
  // the tube has no sleepers; what lies under it comes last
  for (const it of TRACK_ITEMS.filter((i) => i.cls !== 'hyperloop'))
    for (let rotation = 0; rotation < rotationCount(it.kind); rotation++) {
      const key = `track/${itemKey(it)}_${rotation}`;
      if (isUnitKind(it.kind, it.cls)) {
        const kind = it.kind as 'curve' | 'switch';
        const n = CLASS_N[it.cls];
        const forms: SwitchForm[] = kind === 'switch' ? ['turn', 'parallel'] : ['turn'];
        for (const form of forms) {
          const roads = unitRailPaths(kind, n, rotation, form);
          // each member tile draws the whole piece, shifted into its own tile
          unitDef(kind, n, rotation, form).members.forEach((member, i) =>
            specs.push({
              key: `${key}${form === 'parallel' ? 'p' : ''}_m${i}`,
              lines: roads.map((pts) => ({
                points: pts.map((q) => ({ x: q.x - member.dx, y: q.y - member.dy })),
                cls: it.cls,
                scale: 1,
              })),
            }),
          );
          if (form === 'turn')
            specs.push({
              key,
              lines: unitIconPaths(kind, n, rotation).map((points) => ({
                points,
                cls: it.cls,
                scale: 1 / n,
              })),
            });
        }
        continue;
      }
      const links = pieceLinks(it.kind, rotation);
      const lines: Line[] = links.map((link, i) => ({
        points: linkPoints(link[0], link[1], 96),
        cls: it.kind === 'crossing' && i === 1 ? (it.cls2 ?? it.cls) : it.cls,
        scale: 1,
      }));
      specs.push({
        key,
        lines,
        ends: links.flatMap((link, i) => link.map((dir) => ({ dir, cls: lines[i].cls }))),
      });
    }
  // the three-way switches come last, after the level crossings, member tiles then the icon
  for (const it of SWITCH3_ITEMS)
    for (let rotation = 0; rotation < rotationCount(it.kind); rotation++) {
      const key = `track/${itemKey(it)}_${rotation}`;
      const n = CLASS_N[it.cls];
      const roads = unitRailPaths('switch3', n, rotation);
      const def = unitDef('switch3', n, rotation);
      def.members.forEach((member, i) =>
        specs.push({
          key: `${key}_m${i}`,
          lines: roads.map((pts) => ({
            points: pts.map((q) => ({ x: q.x - member.dx, y: q.y - member.dy })),
            cls: it.cls,
            scale: 1,
          })),
        }),
      );
      specs.push({
        key,
        lines: unitIconPaths('switch3', n, rotation).map((points) => ({
          points,
          cls: it.cls,
          scale: 1 / Math.max(def.w, def.h),
        })),
      });
    }
  // the line under a tube, whole: the crossing's second road alone (its frame holds a shadow besides)
  // (under a tube crossing a tube lies a tube: no sleepers there either)
  for (const it of TRACK_ITEMS.filter(
    (i) => i.cls === 'hyperloop' && i.cls2 && i.cls2 !== 'hyperloop',
  ))
    for (let rotation = 0; rotation < rotationCount(it.kind); rotation++) {
      const [from, to] = pieceLinks(it.kind, rotation)[1];
      specs.push({
        key: underTube(`track/${itemKey(it)}_${rotation}`),
        lines: [{ points: linkPoints(from, to, 96), cls: it.cls2!, scale: 1 }],
        ends: [from, to].map((dir) => ({ dir, cls: it.cls2! })),
      });
    }
  return specs;
}
/** The frames of the tube itself: its whole picture, and its shadow alone. */
const tubeFrame = (key: string) =>
  /^track\/((straight|crossing)|under_straight|unheld_straight)_hyperloop_/.test(key) ||
  key.startsWith('track/under_crossing_hyperloop_hyperloop_');
/** The fill of the tube's shadow, a shape of four corners as a sleeper is. */
const SHADOW = '#1c2a16';

/** Node has no ImageData; the packer needs a width, a height and clear pixels. */
class FakeImageData {
  readonly data: Uint8ClampedArray;
  constructor(
    readonly width: number,
    readonly height: number,
  ) {
    this.data = new Uint8ClampedArray(width * height * 4);
  }
}

/**
 * A 2D context that reads every shape `fill()` paints with exactly four corners and starts a new
 * frame at each `getImageData`, the call that ends one `draw`. In `draw` that shape is a sleeper:
 * ballast is a polygon over the whole line or an ellipse, the clip and the rails are never filled
 * as four corners. A call the generator makes that is not listed here throws, so a new kind of
 * drawing is noticed rather than ignored.
 */
class RecordingContext {
  fillStyle = '';
  /** per frame: the canvas-space centre of each sleeper and its fill colour */
  readonly frames: { x: number; y: number; color: string }[][] = [[]];
  protected path: Vec2[] = [];
  private closed = false;
  beginPath() {
    this.path = [];
    this.closed = false;
  }
  moveTo(x: number, y: number) {
    this.path.push({ x, y });
  }
  lineTo(x: number, y: number) {
    this.path.push({ x, y });
  }
  closePath() {
    this.closed = true;
  }
  fill() {
    if (!this.closed || this.path.length !== 4) return;
    const x = this.path.reduce((s, p) => s + p.x, 0) / 4;
    const y = this.path.reduce((s, p) => s + p.y, 0) / 4;
    this.frames[this.frames.length - 1].push({ x, y, color: this.fillStyle });
  }
  getImageData(_x: number, _y: number, w: number, h: number) {
    this.frames.push([]);
    return new FakeImageData(w, h);
  }
  scale() {}
  save() {}
  restore() {}
  clip() {}
  stroke() {}
  ellipse() {}
  fillRect() {}
  putImageData() {}
}

/** The source rectangles a generator took from an image, per image, and what it stroked or cut. */
class PaintingContext extends RecordingContext {
  readonly taken = new Map<unknown, number[]>();
  readonly strokes: string[] = [];
  /** per stroke, the frame it fell on and its line, to three places */
  readonly lines: { frame: number; line: string }[] = [];
  /** per frame, the shapes filled to cut them out of it */
  readonly cuts = new Map<number, number>();
  strokeStyle = '';
  globalCompositeOperation = 'source-over';
  getTransform() {
    return {};
  }
  setTransform() {}
  transform() {}
  stroke() {
    this.strokes.push(this.strokeStyle);
    this.lines.push({
      frame: this.frames.length - 1,
      line: this.path.map((p) => `${p.x.toFixed(3)},${p.y.toFixed(3)}`).join(' '),
    });
  }
  fill() {
    if (this.globalCompositeOperation === 'destination-out') {
      const frame = this.frames.length - 1;
      this.cuts.set(frame, (this.cuts.get(frame) ?? 0) + 1);
    }
    super.fill();
  }
  drawImage(image: unknown, sx: number) {
    this.taken.set(image, [...(this.taken.get(image) ?? []), sx]);
  }
}

/** Runs `run` with `context` behind every canvas; the frames it adds, keys and anchors. */
function drawing<T>(context: RecordingContext, run: () => T) {
  vi.stubGlobal('ImageData', FakeImageData);
  vi.stubGlobal('document', {
    createElement: () => ({ width: 0, height: 0, getContext: () => context }),
  });
  const add = vi.spyOn(AtlasBuilder.prototype, 'add');
  try {
    const value = run();
    const anchors = new Map(add.mock.calls.map(([key, , ax, ay]) => [key, `${ax},${ay}`]));
    return { value, anchors };
  } finally {
    add.mockRestore();
    vi.unstubAllGlobals();
  }
}

const specs = frameSpecs();
/** A frame of a line on a beam (the Maglev Guideway): no sleepers, and room over its tile. */
const beamFrame = (spec: FrameSpec) => spec.lines.some((l) => onBeam(l.cls));
let drawn: Drawn[] = [];
/** Where the generator anchors every frame, in canvas pixels, and the texels per world pixel. */
let anchors: { key: string; ax: number; ay: number }[] = [];
let resolution = 0;

beforeAll(() => {
  const context = new RecordingContext();
  vi.stubGlobal('ImageData', FakeImageData);
  vi.stubGlobal('document', {
    createElement: () => ({ width: 0, height: 0, getContext: () => context }),
  });
  const add = vi.spyOn(AtlasBuilder.prototype, 'add');
  try {
    resolution = generateIllustratedTrackAtlas().resolution ?? 1;
    anchors = add.mock.calls.map(([key, , ax, ay]) => ({ key, ax, ay }));
    const keys = add.mock.calls.map(([key]) => key);
    // the tile centre is where the generator anchors every frame; world pixels are texels / R
    const { ax, ay } = anchors[0];
    // a level crossing's deck lies over a straight and lays no sleepers (levelCrossing.test.ts)
    drawn = keys
      .map((key, i) => ({
        key,
        sleepers: context.frames[i]
          .filter((s) => s.color !== SHADOW)
          .map((s) => worldToTile(s.x - ax / resolution, s.y - ay / resolution)),
        colors: context.frames[i].filter((s) => s.color !== SHADOW).map((s) => s.color),
      }))
      .filter((f) => !f.key.startsWith('track/level_crossing_') && !tubeFrame(f.key));
  } finally {
    add.mockRestore();
    vi.unstubAllGlobals();
  }
}, 60_000);

/**
 * Pairs each expected point with the nearest unused drawn point within TOLERANCE. `index[i]` is the
 * drawn index of expected point i or -1; `extra` are the drawn points nothing expected.
 */
function pair(expected: Vec2[], painted: Vec2[]) {
  const unused = new Set(painted.keys());
  const index = expected.map((e) => {
    let best = -1;
    let bestDist = TOLERANCE;
    for (const i of unused) {
      const d = dist(painted[i], e);
      if (d < bestDist) {
        bestDist = d;
        best = i;
      }
    }
    if (best >= 0) unused.delete(best);
    return best;
  });
  return { index, extra: [...unused].map((i) => painted[i]) };
}

describe('the frames the generator paints', () => {
  it('are the ones the world geometry lists, in order, all anchored on the tile centre', () => {
    expect(drawn.map((f) => f.key)).toEqual(specs.map((s) => s.key));
    // the sleepers below are read relative to this anchor, so every frame must share it
    const beams = new Set(specs.filter(beamFrame).map((sp) => sp.key));
    const of = (beam: boolean) =>
      new Set(
        anchors
          .filter((a) => beams.has(a.key) === beam && !tubeFrame(a.key))
          .map((a) => `${a.ax},${a.ay}`),
      );
    expect(of(false).size).toBe(1);
    // a beam's frames have room over the tile, the same for all of them
    expect(of(true).size).toBe(1);
    expect([...of(true)]).not.toEqual([...of(false)]);
  });

  it('hold exactly the sleepers the layout rule gives each rail line, nowhere else', () => {
    const problems: string[] = [];
    specs.forEach((spec, i) => {
      if (beamFrame(spec)) return;
      const frame = drawn[i];
      const expected = spec.lines.flatMap(ruleSleepers);
      const { index, extra } = pair(expected, frame.sleepers);
      const missing = expected.filter((_, k) => index[k] < 0);
      if (missing.length)
        problems.push(
          `${spec.key}: ${missing.length} sleepers not painted, first at ${fmt(missing[0])}`,
        );
      if (extra.length)
        problems.push(
          `${spec.key}: ${extra.length} sleepers painted off the rule, first at ${fmt(extra[0])}`,
        );
    });
    expect(problems).toEqual([]);
  });

  it('leave one pitch between the sleepers either side of a join, measured on the painted frames', () => {
    // The two sleepers nearest to the midpoint of an edge where exactly one rail line ends; a
    // neighbouring piece across that edge shows its own pair, and the gap across is the distance
    // between the two nearest. Measured on what was painted, with no layout rule in it.
    interface End {
      name: string;
      gauge: string;
      dir: Dir;
      first: Vec2;
      second: Vec2;
    }
    const ends: End[] = [];
    specs.forEach((spec, i) => {
      if (beamFrame(spec)) return;
      for (const end of spec.ends ?? []) {
        if ((spec.ends ?? []).filter((e) => e.dir === end.dir).length !== 1) continue;
        const mid = EDGE_MID[end.dir];
        const near = [...drawn[i].sleepers].sort((a, b) => dist(a, mid) - dist(b, mid));
        ends.push({
          name: `${spec.key} at edge ${end.dir}`,
          gauge: gaugeOf(end.cls),
          dir: end.dir,
          first: near[0],
          second: near[1],
        });
      }
    });
    expect(ends.length).toBeGreaterThan(40);
    let joins = 0;
    for (const a of ends)
      for (const b of ends) {
        // b sits in the tile across a's edge, and meets it with its opposite edge
        if (a.gauge !== b.gauge || b.dir !== opposite(a.dir)) continue;
        const across = { x: b.first.x + DIR_DX[a.dir], y: b.first.y + DIR_DY[a.dir] };
        const gap = dist(a.first, across);
        for (const [side, pitch] of [
          [a.name, dist(a.first, a.second)],
          [b.name, dist(b.first, b.second)],
        ] as const) {
          expect(
            Math.abs(gap / pitch - 1),
            `${a.name} to ${b.name}: gap ${gap}, ${side} pitch ${pitch}`,
          ).toBeLessThan(0.05);
        }
        joins++;
      }
    expect(joins).toBeGreaterThan(100);
  });
});

describe('a worn set', () => {
  // the lines on the ground: a line on a beam never wears
  const sound = () =>
    drawing(new RecordingContext(), () => generateIllustratedTrackAtlas(undefined, 'ground'));
  const worn = (
    line: TrackClass,
    state: 'degraded' | 'unusable',
    context = new RecordingContext(),
  ) => drawing(context, () => generateIllustratedTrackAtlas(undefined, { line, state }));

  /** The anchors of the sound set, drawn once for the cases that only read them. */
  let kept: ReturnType<typeof sound>['anchors'] | undefined;
  const soundAnchors = () => (kept ??= sound().anchors);

  it.each(['narrow', 'branch', 'main', 'trunk'] as const)(
    'the worn set of the %s line has the same anchors as the sound set',
    (line) => {
      const base = soundAnchors();
      for (const state of ['degraded', 'unusable'] as const) {
        const { anchors } = worn(line, state);
        expect(anchors.size, state).toBeGreaterThan(0);
        for (const [key, anchor] of anchors) {
          const twin = key.replace(/_[du]\d?$/, '');
          expect(base.get(twin), key).toBe(anchor);
        }
      }
    },
  );

  it('is its line in one state: every piece but the icons, four straights and four decks', () => {
    const base = [...soundAnchors().keys()];
    for (const [line, state, tag] of [
      ['branch', 'degraded', 'd'],
      ['narrow', 'unusable', 'u'],
    ] as const) {
      const keys = [...worn(line, state).anchors.keys()];
      const name = (k: string, v: number) => `${k}_${tag}${v || ''}`;
      const expected = base
        .filter((k) => new RegExp(`^track/(level_crossing|[a-z]+3?)_${line}_`).test(k))
        // a multi-tile piece's bare name is its icon
        .filter(
          (k) => !/^track\/(curve|switch3?)_/.test(k) || CLASS_N[line] === 1 || /_m\d+$/.test(k),
        )
        .flatMap((k) =>
          /^track\/(straight|level_crossing)_/.test(k)
            ? [0, 1, 2, 3].map((v) => name(k, v))
            : [name(k, 0)],
        );
      expect([...keys].sort()).toEqual([...expected].sort());
    }
  });

  it('has the picture of every tile of a worn three-way switch', () => {
    for (const { cls } of SWITCH3_ITEMS) {
      if (cls === 'maglev' || cls === 'hyperloop') continue;
      const keys = worn(cls, 'unusable').anchors;
      for (let rot = 0; rot < rotationCount('switch3'); rot++) {
        const track = new TrackGraph(16, 16);
        track.place(5, 5, 'switch3', rot, cls);
        expect(track.pieces.size, cls).toBeGreaterThan(0);
        for (const p of track.pieces.values()) {
          const sound = pieceFrame(p);
          expect(frameLine(sound), sound).toBe(cls);
          expect(keys.has(wornFrame(sound, 'unusable')), sound).toBe(true);
        }
      }
    }
  });

  it('draws no frame of the sound set, and leaves the sound set as it was', () => {
    const before = [...sound().anchors.keys()];
    const keys = [...worn('main', 'unusable').anchors.keys()];
    expect(keys.filter((k) => before.includes(k))).toEqual([]);
    expect([...sound().anchors.keys()]).toEqual(before);
  });

  it('comes out the same, frame by frame, spread over several steps', async () => {
    const whole = worn('main', 'degraded').value;
    const context = new RecordingContext();
    let pauses = 0;
    vi.stubGlobal('ImageData', FakeImageData);
    vi.stubGlobal('document', {
      createElement: () => ({ width: 0, height: 0, getContext: () => context }),
    });
    try {
      const stepped = await generateTrackInSteps(
        undefined,
        { line: 'main', state: 'degraded' },
        async () => void pauses++,
        0,
      );
      expect(stepped.frames).toEqual(whole.frames);
      expect(pauses).toBeGreaterThan(Object.keys(whole.frames).length / 2);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  /** The sleepers the straights of a set keep, each one a shape where no materials are painted. */
  const sleepersKept = (state: 'degraded' | 'unusable') => {
    const context = new RecordingContext();
    const keys = [...worn('branch', state, context).anchors.keys()];
    return keys
      .filter((k) => k.startsWith('track/straight_'))
      .reduce((sum, k) => sum + context.frames[keys.indexOf(k)].length, 0);
  };

  it('misses sleepers, the unusable state more of them', () => {
    const whole = 8 * Math.round(1 / sleeperStep('branch'));
    const degraded = sleepersKept('degraded'),
      unusable = sleepersKept('unusable');
    expect(degraded).toBeLessThan(whole);
    expect(unusable).toBeLessThan(degraded);
    expect(unusable).toBeGreaterThan(whole * 0.4);
  });

  it('lays each of the three painted sleepers of an unusable line, whole and in two', () => {
    const sleeper = { width: 360, height: 15 } as unknown as MaterialImage;
    const materials: TrackMaterials = {
      pxPerTile: 256,
      lines: { branch: { sleeper, sleeperCells: 3 } },
    };
    const context = new PaintingContext();
    drawing(context, () =>
      generateIllustratedTrackAtlas(materials, { line: 'branch', state: 'unusable' }),
    );
    const taken = new Set(context.taken.get(sleeper));
    for (const whole of [0, 120, 240]) expect(taken.has(whole), `cell at ${whole}`).toBe(true);
    // the far half of a cell: a sleeper broken in two
    expect([60, 180, 300].some((half) => taken.has(half))).toBe(true);
  });

  it('wears a crossing deck too: baulks gone, more of them on unusable track', () => {
    const holes = (state: 'degraded' | 'unusable') => {
      const context = new PaintingContext();
      const keys = [...worn('branch', state, context).anchors.keys()];
      return keys
        .map((k, i) => (k.startsWith('track/level_crossing_') ? (context.cuts.get(i) ?? 0) : 0))
        .reduce((sum, n) => sum + n, 0);
    };
    const sound = new PaintingContext();
    drawing(sound, () => generateIllustratedTrackAtlas(undefined, 'ground'));
    expect(sound.cuts.size).toBe(0);
    expect(holes('degraded')).toBeGreaterThan(0);
    expect(holes('unusable')).toBeGreaterThan(holes('degraded'));
  });

  it('cuts the bent rails of the very straight under it out of a deck', () => {
    const context = new PaintingContext();
    const keys = [...worn('main', 'unusable', context).anchors.keys()];
    const linesOf = (key: string) =>
      context.lines.filter((l) => l.frame === keys.indexOf(key)).map((l) => l.line);
    const decks = keys.filter((k) => k.startsWith('track/level_crossing_'));
    expect(decks).toHaveLength(8);
    for (const deck of decks) {
      const straight = linesOf(deck.replace('level_crossing', 'straight'));
      expect(linesOf(deck).length, deck).toBeGreaterThan(0);
      for (const line of linesOf(deck)) expect(straight, deck).toContain(line);
    }
    // the pictures differ: the rails of one straight are not those of the next
    expect(linesOf('track/straight_main_0_u')).not.toEqual(linesOf('track/straight_main_0_u1'));
  });

  it('comes in pages that together are the whole set, its straights and decks on the first', () => {
    for (const line of ['narrow', 'branch', 'main', 'trunk'] as const) {
      const whole = [...worn(line, 'unusable').anchors.keys()];
      const pages = Array.from({ length: wornPages(line) }, (_, page) => {
        const { anchors } = drawing(new RecordingContext(), () =>
          generateIllustratedTrackAtlas(undefined, { line, state: 'unusable', page }),
        );
        return [...anchors.keys()];
      });
      expect(pages.flat().sort(), line).toEqual([...whole].sort());
      for (const page of pages) expect(page.length).toBeLessThanOrEqual(32);
      // a deck never waits behind its straight
      for (const key of whole.filter((k) => /_(straight|level_crossing)_/.test(k)))
        expect(pages[0], key).toContain(key);
    }
  });

  it('keeps two sets drawn at once apart, each in its own look', async () => {
    const alone = (state: 'degraded' | 'unusable') => {
      const context = new PaintingContext();
      worn('narrow', state, context);
      return context.strokes;
    };
    const context = new PaintingContext();
    vi.stubGlobal('ImageData', FakeImageData);
    vi.stubGlobal('document', {
      createElement: () => ({ width: 0, height: 0, getContext: () => context }),
    });
    try {
      const turn = () => Promise.resolve();
      await Promise.all(
        (['degraded', 'unusable'] as const).map((state) =>
          generateTrackInSteps(undefined, { line: 'narrow', state }, turn, 0),
        ),
      );
    } finally {
      vi.unstubAllGlobals();
    }
    expect([...context.strokes].sort()).toEqual(
      [...alone('degraded'), ...alone('unusable')].sort(),
    );
  });

  it('rusts the rails, degraded and unusable alike', () => {
    const steel = new PaintingContext();
    drawing(steel, () => generateIllustratedTrackAtlas(undefined, 'ground'));
    const clean = new Set(steel.strokes);
    for (const state of ['degraded', 'unusable'] as const) {
      const context = new PaintingContext();
      worn('branch', state, context);
      expect(context.strokes.filter((s) => !clean.has(s)).length, state).toBeGreaterThan(0);
    }
  });
});

describe('the nominal sleeper step', () => {
  it('stays what each class had, and an icon of a piece shrinks it to three quarters at most', () => {
    for (const cls of Object.keys(NOMINAL_STEP) as TrackClass[])
      for (const scale of [1, 0.9, 0.75, 0.5, 0.25])
        expect(sleeperStep(cls, scale), `${cls} at scale ${scale}`).toBeCloseTo(
          NOMINAL_STEP[cls] * Math.max(scale, ICON_STEP_FLOOR),
          12,
        );
  });
});
