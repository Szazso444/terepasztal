import { Dir, DIRS, rotateDir, opposite, DIR_DX, DIR_DY, type Vec2 } from '../engine/iso';
import { hash2 } from '../engine/rng';
import { content, type Cost } from '../data/content';
import { rules } from '../sim/rules';
import { AGE_DEFS } from '../sim/ages';
import type { WearState } from '../sim/wear';
import {
  linkPoints,
  linkLength,
  isCurveLink,
  facingSwitch,
  isNear,
  joinSpan,
  joinSpans,
  nearAnchor,
  tilesOffLine,
  unitDef,
  type MemberLink,
  type SwitchForm,
  type UnitKind,
} from './trackGeom';
import {
  BELOW,
  isBelow,
  surfaceY,
  onRampOf,
  rampOf,
  levelOf,
  levelOfStretch,
  offsetOf,
  type Bore,
} from './below';

export type { SwitchForm };
export { BELOW, isBelow, surfaceY, type Bore };

const trackData = content.track;

/**
 * Track lines. Narrow Gauge, Maglev Guideway and Hyperloop Tube are networks of their own; Branch,
 * Main and Trunk Line are tiers of the one standard network and join each other directly. A
 * line's curves and switches span n×n tiles with radius n − 0.5; Hyperloop has straights only.
 */
export type TrackClass = 'narrow' | 'branch' | 'main' | 'trunk' | 'maglev' | 'hyperloop';
export type Network = 'standard' | 'narrow' | 'maglev' | 'hyperloop';
export interface LineDef {
  /** curve and switch footprint n×n */
  n: number;
  network: Network;
  /** rank on the standard network (1 Branch, 2 Main, 3 Trunk); 0 off it */
  tier: number;
  /** multiplier on a piece's base cost */
  costMul: number;
  /** age the line is first built in */
  age: 'steam' | 'diesel' | 'electric' | 'magnetic' | 'hyper';
  /** curves and switches exist (Hyperloop runs straight only) */
  curves: boolean;
  /** a road may cross its plain straights on the level */
  roadCrossing: boolean;
}
export const LINES: Record<TrackClass, LineDef> = {
  narrow: {
    n: 1,
    network: 'narrow',
    tier: 0,
    costMul: 0.6,
    age: 'steam',
    curves: true,
    roadCrossing: true,
  },
  branch: {
    n: 2,
    network: 'standard',
    tier: 1,
    costMul: 1,
    age: 'steam',
    curves: true,
    roadCrossing: true,
  },
  main: {
    n: 3,
    network: 'standard',
    tier: 2,
    costMul: 1.5,
    age: 'diesel',
    curves: true,
    roadCrossing: true,
  },
  trunk: {
    n: 4,
    network: 'standard',
    tier: 3,
    costMul: 2.5,
    age: 'electric',
    curves: true,
    roadCrossing: false,
  },
  maglev: {
    n: 5,
    network: 'maglev',
    tier: 0,
    costMul: 4,
    age: 'magnetic',
    curves: true,
    roadCrossing: false,
  },
  hyperloop: {
    n: 1,
    network: 'hyperloop',
    tier: 0,
    costMul: 4,
    age: 'hyper',
    curves: false,
    roadCrossing: false,
  },
};
export const TRACK_CLASSES = Object.keys(LINES) as TrackClass[];
export const CLASS_N = Object.fromEntries(TRACK_CLASSES.map((c) => [c, LINES[c].n])) as Record<
  TrackClass,
  number
>;
export function classRadius(cls: TrackClass) {
  return CLASS_N[cls] - 0.5;
}
export function classCostMul(cls: TrackClass) {
  return LINES[cls].costMul;
}
/** Index of the age (`economy.tier`) a line is first built in. */
export function lineAge(cls: TrackClass): number {
  return Math.max(
    0,
    AGE_DEFS.findIndex((a) => a.id === LINES[cls].age),
  );
}
/** Age a track item needs: its line's, or the later of a crossing's two lines. */
export function itemAge(item: { cls: TrackClass; cls2?: TrackClass }): number {
  return Math.max(lineAge(item.cls), item.cls2 ? lineAge(item.cls2) : 0);
}
export function networkOf(cls: TrackClass): Network {
  return LINES[cls].network;
}
/**
 * The line of a piece saved before the six lines: regular and high-speed track became Branch
 * Line (both had 2×2 curves); a line name stays as it is.
 */
export function legacyClass(cls: string | undefined): TrackClass {
  return cls !== undefined && cls in LINES ? (cls as TrackClass) : 'branch';
}

export type TrackKind = 'straight' | 'curve' | 'switch' | 'switch3' | 'crossing' | 'bridge';
export const TRACK_KINDS: TrackKind[] = [
  'straight',
  'curve',
  'switch',
  'switch3',
  'crossing',
  'bridge',
];

/**
 * A stored anchor piece: x, y, kind, rotation, line, second line of a crossing, health share
 * (written only below 1, with null for a second line the piece has none of), and for a switch in a
 * narrow block how many tiles away the next line is.
 */
export type TrackTuple = [
  number,
  number,
  TrackKind,
  number,
  TrackClass?,
  (TrackClass | null)?,
  number?,
  (number | null)?,
  (number | null)?,
  1?,
];
/**
 * Stored track from before the six lines, in today's terms: every piece gets its line
 * (`legacyClass`), and a transition, which joined wide and high-speed track, becomes the Branch
 * Line straight on its axis. Track already in today's terms comes back as it was.
 */
export function liftLegacyTrack(track: TrackTuple[]): TrackTuple[] {
  return track.map(([x, y, kind, rot, cls, cls2, health, near, salvage, eased]): TrackTuple => {
    const line = legacyClass(cls);
    if ((kind as string) === 'transition') return [x, y, 'straight', rot % 2, line];
    const second = cls2 == null ? null : legacyClass(cls2);
    if (eased) return [x, y, kind, rot, line, second, health, near, salvage, eased];
    if (salvage !== undefined) return [x, y, kind, rot, line, second, health, near, salvage];
    if (near !== undefined) return [x, y, kind, rot, line, second, health, near];
    if (health !== undefined) return [x, y, kind, rot, line, second, health];
    return second === null ? [x, y, kind, rot, line] : [x, y, kind, rot, line, second];
  });
}
export type Link = [Dir, Dir];

/** A buildable entry: kind plus class (crossings carry a class per axis). */
export interface TrackItem {
  kind: TrackKind;
  cls: TrackClass;
  cls2?: TrackClass;
}
export const TRACK_ITEMS: TrackItem[] = [
  { kind: 'straight', cls: 'branch' },
  { kind: 'curve', cls: 'branch' },
  { kind: 'switch', cls: 'branch' },
  { kind: 'crossing', cls: 'branch', cls2: 'branch' },
  { kind: 'straight', cls: 'narrow' },
  { kind: 'curve', cls: 'narrow' },
  { kind: 'switch', cls: 'narrow' },
  { kind: 'crossing', cls: 'narrow', cls2: 'narrow' },
  { kind: 'crossing', cls: 'narrow', cls2: 'branch' },
  { kind: 'straight', cls: 'main' },
  { kind: 'curve', cls: 'main' },
  { kind: 'switch', cls: 'main' },
  { kind: 'crossing', cls: 'main', cls2: 'main' },
  { kind: 'crossing', cls: 'branch', cls2: 'main' },
  { kind: 'straight', cls: 'trunk' },
  { kind: 'curve', cls: 'trunk' },
  { kind: 'switch', cls: 'trunk' },
  { kind: 'crossing', cls: 'trunk', cls2: 'trunk' },
  { kind: 'crossing', cls: 'branch', cls2: 'trunk' },
  { kind: 'crossing', cls: 'main', cls2: 'trunk' },
  { kind: 'straight', cls: 'maglev' },
  { kind: 'curve', cls: 'maglev' },
  { kind: 'switch', cls: 'maglev' },
  { kind: 'crossing', cls: 'maglev', cls2: 'maglev' },
  // the guideway over a railway, on the level: one tile, straight across, the two never joined.
  // The guideway is the first class, so what reads `cls` alone sees a beam line that never wears
  { kind: 'crossing', cls: 'maglev', cls2: 'narrow' },
  { kind: 'crossing', cls: 'maglev', cls2: 'branch' },
  { kind: 'crossing', cls: 'maglev', cls2: 'main' },
  { kind: 'crossing', cls: 'maglev', cls2: 'trunk' },
  // the tube on its pylons, straight only: over every other line it is a crossing piece whose two
  // levels never meet (`TrackGraph.overpass`)
  { kind: 'straight', cls: 'hyperloop' },
  { kind: 'crossing', cls: 'hyperloop', cls2: 'narrow' },
  { kind: 'crossing', cls: 'hyperloop', cls2: 'branch' },
  { kind: 'crossing', cls: 'hyperloop', cls2: 'main' },
  { kind: 'crossing', cls: 'hyperloop', cls2: 'trunk' },
  { kind: 'crossing', cls: 'hyperloop', cls2: 'maglev' },
  { kind: 'crossing', cls: 'hyperloop', cls2: 'hyperloop' },
];
/**
 * The three-way switch of every line that has curves. Not in `TRACK_ITEMS` yet: that list feeds
 * the toolbar and the sprite generators, and the piece has neither a name nor frames. Joining the
 * two is one line once they exist.
 */
export const SWITCH3_ITEMS: TrackItem[] = TRACK_CLASSES.filter((c) => LINES[c].curves).map(
  (cls) => ({ kind: 'switch3', cls }),
);
/** Lines that have pieces to build. */
export const BUILDABLE_CLASSES = TRACK_CLASSES.filter((c) => TRACK_ITEMS.some((i) => i.cls === c));
export function itemKey(it: TrackItem) {
  return it.kind === 'crossing'
    ? `${it.kind}_${it.cls}_${it.cls2 ?? it.cls}`
    : `${it.kind}_${it.cls}`;
}

/** What a piece has lost: one object per piece, shared by every tile of a multi-tile piece. */
export interface PieceWear {
  /** share of its maximum HP left, 0 to 1 (`src/sim/wear.ts`) */
  health: number;
  /** game days the fresh ballast under it still lasts (`TrackWear.bed`); missing: none */
  bedding?: number;
  /**
   * Share of its list price that is really in the piece when it is whole; missing: all of it. An
   * upgrade of worn track is charged the difference alone, so what was worn off stays off.
   */
  salvage?: number;
}

export interface TrackPiece {
  /** Re-derived from the independent platform under this rail. */
  bridgeCapacity?: number;
  kind: TrackKind;
  rot: number;
  cls: TrackClass;
  /** crossings: class of the second axis (the E–W link at rotation 0) */
  cls2?: TrackClass;
  links: Link[];
  /** part of a multi-tile piece: anchor tile and member index */
  unit?: { ax: number; ay: number; member: number };
  /**
   * A guideway the player has built under since the ramps of its humps are as long as a bridge's:
   * one that rises here takes that length where there is room (`planOverpasses`).
   */
  eased?: true;
  /** wide switches: which diverging lane is laid (absent: turn); chosen by the track around it */
  form?: SwitchForm;
  wear: PieceWear;
  /** part of a stretch (src/world/below.ts): a ramp on the ground, or a piece under or over it */
  bore?: 'ramp' | 'under' | 'over';
  /** a mouth: the edge of this ramp tile that leads off the ground */
  mouth?: Dir;
  /** what is added to the row past a mouth (`offsetOf`) */
  leads?: number;
}

const BASE: Record<TrackKind, Link[][]> = {
  straight: [[[Dir.N, Dir.S]]],
  bridge: [[[Dir.N, Dir.S]]],
  curve: [[[Dir.N, Dir.E]]],
  crossing: [
    [
      [Dir.N, Dir.S],
      [Dir.E, Dir.W],
    ],
  ],
  // two mirror families of 4 rotations each
  switch: [
    [
      [Dir.N, Dir.S],
      [Dir.N, Dir.E],
    ],
    [
      [Dir.N, Dir.S],
      [Dir.N, Dir.W],
    ],
  ],
  // straight on, or a turn to either side: one family of 4 rotations
  switch3: [
    [
      [Dir.N, Dir.S],
      [Dir.N, Dir.E],
      [Dir.N, Dir.W],
    ],
  ],
};

export function rotationCount(kind: TrackKind): number {
  return trackData.pieces[kind]?.rotations ?? 1;
}

export function pieceLinks(kind: TrackKind, rot: number): Link[] {
  const n = rotationCount(kind);
  rot = ((rot % n) + n) % n;
  const families = BASE[kind];
  const fam = families[Math.floor(rot / 4) % families.length];
  const steps = rot % 4;
  return fam.map(([a, b]) => [rotateDir(a, steps), rotateDir(b, steps)] as Link);
}

/** Curves and switches of lines with n > 1 span n × n tiles. */
export function isUnitKind(kind: TrackKind, cls: TrackClass) {
  return (kind === 'curve' || kind === 'switch' || kind === 'switch3') && CLASS_N[cls] > 1;
}

export function makePiece(
  kind: TrackKind,
  rot: number,
  cls: TrackClass = 'branch',
  cls2?: TrackClass | null,
): TrackPiece {
  const p: TrackPiece = { kind, rot, cls, links: pieceLinks(kind, rot), wear: { health: 1 } };
  if (kind === 'crossing') p.cls2 = cls2 ?? cls;
  return p;
}

/**
 * Ratio matrix from track.json, scaled by class and the global track cost scale. A line with a
 * matrix of its own (`lineCost`) pays in its goods. A crossing costs of every good at least what a
 * straight of either of its lines does: a line can be laid across a standing one and either be taken
 * up again (`Builder.demolishTrack`), and no good may be won by going round and round.
 */
export function pieceCost(kind: TrackKind, cls: TrackClass = 'branch', cls2?: TrackClass): Cost {
  const top = cls2 && classCostMul(cls2) > classCostMul(cls) ? cls2 : cls;
  const own = (trackData as { lineCost?: Partial<Record<TrackClass, Record<string, Cost>>> })
    .lineCost?.[top]?.[kind];
  const base = own ?? trackData.pieces[kind]?.cost ?? trackData.pieces.straight.cost;
  const mul = classCostMul(top) * rules.trackCostScale;
  const out: Cost = {};
  for (const [k, v] of Object.entries(base)) out[k] = Math.max(1, Math.round(v * mul));
  if (kind === 'crossing')
    for (const c of new Set([cls, cls2 ?? cls]))
      for (const [k, v] of Object.entries(pieceCost('straight', c)))
        out[k] = Math.max(out[k] ?? 0, v);
  return out;
}

/** A switch of either kind: one road in, a straight and at least one turn out. */
export function isSwitch(p: TrackPiece) {
  return p.kind === 'switch' || p.kind === 'switch3';
}

/** Class a piece presents on edge `d` (crossings differ per axis). */
export function portClass(p: TrackPiece, d: Dir): TrackClass {
  if (p.kind === 'crossing') {
    const second = p.links[1];
    if (second && (second[0] === d || second[1] === d)) return p.cls2 ?? p.cls;
  }
  return p.cls;
}
/** Lines of one network join: Branch, Main and Trunk with each other, every other line with itself. */
export function classesJoin(a: TrackClass, b: TrackClass) {
  return networkOf(a) === networkOf(b);
}

/** Tiles a piece would cover if its anchor were at (x,y); a switch in a narrow block names its form. */
export function footprintOf(
  x: number,
  y: number,
  kind: TrackKind,
  rot: number,
  cls: TrackClass = 'branch',
  form?: SwitchForm,
): { x: number; y: number }[] {
  if (!isUnitKind(kind, cls)) return [{ x, y }];
  const def = unitDef(kind as UnitKind, CLASS_N[cls], rot, form);
  return def.members.map((m) => ({ x: x + m.dx, y: y + m.dy }));
}

/**
 * Is member `member` of a curve or switch clear of its rail? The block reserves the tile, but a
 * building may stand on it. A switch counts in all the forms of its full block, since laying or
 * lifting track round it turns it from one into another; one in a narrow block (`form`) keeps that.
 */
export function memberClear(
  kind: TrackKind,
  cls: TrackClass,
  rot: number,
  member: number,
  form?: SwitchForm,
) {
  if (!isUnitKind(kind, cls)) return false;
  const n = CLASS_N[cls],
    forms = kind !== 'switch' ? (['turn'] as const) : isNear(n, form) ? [form!] : switchForms(n);
  return forms.every((f) => unitDef(kind as UnitKind, n, rot, f).members[member].clear);
}

/** Every form a switch of block size `n` can take in its full block. */
export function switchForms(n: number): SwitchForm[] {
  const joins = joinSpans(n).map((d): SwitchForm => `join${d}`);
  return ['turn', 'parallel', ...joins.filter((f) => !isNear(n, f))];
}
/** The form of a stored switch (`TrackTuple`'s last field), or undefined: one the track around it chooses. */
export function nearForm(
  kind: TrackKind,
  cls: TrackClass | undefined,
  near: number | null | undefined,
): SwitchForm | undefined {
  if (kind !== 'switch' || typeof near !== 'number' || !Number.isInteger(near)) return undefined;
  const form: SwitchForm = `join${near}`;
  return near >= 1 && isNear(CLASS_N[cls ?? 'branch'], form) ? form : undefined;
}
/** What a form adds to the name of a switch's frames. */
export function formTag(form: SwitchForm | undefined): string {
  const span = joinSpan(form);
  return span !== null ? `j${span}` : form === 'parallel' ? 'p' : '';
}

/** The pictures a worn straight has, so that its damage does not repeat tile after tile. */
export const WORN_STRAIGHTS = 4;
/** The frames with `WORN_STRAIGHTS` pictures: a level crossing's deck follows its straight. */
const VARIED = /^track\/(?:straight|level_crossing)_/;
/**
 * The frame that shows `frame` in wear `state`: `_d` or `_u` added, and its picture where it has
 * several. A sound piece's frame keeps its name.
 */
export function wornFrame(frame: string, state: WearState, variant = 0): string {
  return state === 'healthy' ? frame : `${frame}_${state[0]}${variant || ''}`;
}
/**
 * What a `join` form's `frame` shows: the line, the turn and how far apart the lines are, and the
 * same tile's frame of the switch turning alone. Null for any other frame.
 */
export function joinedFrame(frame: string) {
  const m = /^track\/switch_([a-z]+)_(\d)j(\d+)_m(\d+)$/.exec(frame);
  if (!m) return null;
  const line = m[1] as TrackClass,
    rot = Number(m[2]),
    span = Number(m[3]),
    n = CLASS_N[line],
    tile = unitDef('switch', n, rot, `join${span}`).members[Number(m[4])],
    at = nearAnchor(n, rot, span),
    full = (tile.dy + at.dy) * n + tile.dx + at.dx;
  return { line, rot, span, turn: `track/switch_${line}_${rot}_m${full}` };
}
/** Which of its pictures `frame` shows on tile (x, y). */
export function tileVariant(frame: string, x: number, y: number) {
  return VARIED.test(frame) ? Math.floor(hash2(x, y, 977) * WORN_STRAIGHTS) : 0;
}
/** The line a sound track frame draws (`pieceFrame`, a level crossing's deck): a crossing's first. */
export function frameLine(frame: string): TrackClass {
  return /^track\/(?:level_crossing|[a-z]+3?)_([a-z]+)_/.exec(frame)![1] as TrackClass;
}

/** Frame name of a piece's sprite, worn to `state` (`wornFrame`). */
export function pieceFrame(p: TrackPiece, state: WearState = 'healthy', variant = 0): string {
  const tag = p.kind === 'switch' ? formTag(p.form) : '';
  const base =
    p.kind === 'crossing'
      ? `track/crossing_${p.cls}_${p.cls2 ?? p.cls}_${p.rot}`
      : `track/${p.kind}_${p.cls}_${p.rot}${tag}`;
  return wornFrame(p.unit ? `${base}_m${p.unit.member}` : base, state, variant);
}

/** The columns each piece of a stretch covers on the map, in the order of its path. */
export function boreColumns({
  cls,
  path,
}: Pick<Bore, 'cls' | 'path'>): { x: number; y: number }[][] {
  return path.map(([x, y, rot, kind]) => footprintOf(x, y, kind, rot, cls));
}

type SegGeom = { pts: Vec2[]; len: number; radius: number | null; route: number | null };
/** Frozen `segGeom` results for plain tiles, by (in, out, samples). */
const PLAIN_GEOM = new Map<number, SegGeom>();
/** Frozen reversed polylines of member links, by link (links are themselves cached). */
const REVERSED = new WeakMap<object, Vec2[]>();

/** The rail network: one piece per tile; multi-tile pieces store one member piece per tile. */
export class TrackGraph {
  readonly pieces = new Map<number, TrackPiece>();
  version = 0;
  /** a piece was ever written on a bridge tier's rows */
  tiered = false;
  /**
   * May the lanes of two facing switches run into each other over the edge between these tiles?
   * The builder answers from the ground: both must lie at one height.
   */
  mayJoin: (a: { x: number; y: number }, b: { x: number; y: number }) => boolean = () => true;
  /**
   * Does one line pass over the other at this crossing? The builder answers from its plan; a graph
   * on its own knows only that the tube stands over what it crosses.
   */
  lifts: (x: number, y: number) => boolean = (x, y) => this.get(x, y)?.cls === 'hyperloop';
  constructor(
    readonly w: number,
    readonly h: number,
  ) {}
  key(x: number, y: number) {
    return y * this.w + x;
  }
  get(x: number, y: number): TrackPiece | undefined {
    if (x < 0 || y < 0 || x >= this.w) return undefined;
    // the map's own rows, or those of a level off the ground (src/world/below.ts)
    if (y >= this.h) {
      const row = surfaceY(y);
      if (row < 0 || row >= this.h) return undefined;
    }
    return this.pieces.get(this.key(x, y));
  }
  /**
   * The tile that lies over edge `d` of (x, y), on the level the line goes on at: off the ground
   * past a mouth, on it again where a level comes to one. It works both ways: the neighbour of the
   * neighbour back over the same edge is (x, y). A tile on the ground beside the edge of a mouth
   * that leads off it gets the (empty) tile past it: nothing on the ground joins that edge.
   */
  next(x: number, y: number, d: Dir): Vec2 {
    const nx = x + DIR_DX[d];
    const ny = y + DIR_DY[d];
    const off = y - surfaceY(y);
    if (off) {
      if (this.get(nx, ny)) return { x: nx, y: ny };
      const foot = this.get(nx, ny - off);
      if (foot?.mouth !== opposite(d) || foot.leads !== off) return { x: nx, y: ny };
      return { x: nx, y: ny - off };
    }
    const here = this.get(x, y);
    if (here?.mouth === d) return { x: nx, y: ny + here.leads! };
    const there = this.get(nx, ny);
    if (there?.mouth === opposite(d)) return { x: nx, y: ny + there.leads! };
    return { x: nx, y: ny };
  }
  /** Low-level: write one tile (1×1 pieces). Prefer `place`. */
  set(x: number, y: number, p: TrackPiece) {
    if (levelOf(y) > 0) this.tiered = true;
    this.pieces.set(this.key(x, y), p);
    this.version++;
  }
  /** Take over every piece of `other`, as a copy of it to try things on. */
  copyFrom(other: TrackGraph) {
    for (const [k, p] of other.pieces) this.pieces.set(k, p);
    this.tiered = other.tiered;
  }
  /**
   * Mark the one-tile piece on (x, y) `eased`, or take the mark off. A piece object of its own:
   * copies of the graph share the objects.
   */
  ease(x: number, y: number, on = true) {
    const p = this.get(x, y);
    if (!p) return;
    const next = { ...p };
    if (on) next.eased = true;
    else delete next.eased;
    this.set(x, y, next);
    this.version++;
  }
  /** Low-level: clear one tile. Prefer `removeAt`. */
  remove(x: number, y: number) {
    this.pieces.delete(this.key(x, y));
    this.version++;
  }
  has(x: number, y: number) {
    return this.pieces.has(this.key(x, y));
  }
  /** Does the rail itself run on this tile? False for a clear member of a curve or switch block. */
  railOn(x: number, y: number) {
    const p = this.get(x, y);
    return !!p && !(p.unit && memberClear(p.kind, p.cls, p.rot, p.unit.member, p.form));
  }
  inBounds(x: number, y: number) {
    const row = surfaceY(y);
    return x >= 0 && row >= 0 && x < this.w && row < this.h;
  }
  /**
   * Does one line pass over the other on this tile? The two are on levels of their own: what
   * runs on the one never meets what runs on the other.
   */
  overpass(x: number, y: number) {
    const p = this.get(x, y);
    return p?.kind === 'crossing' && this.lifts(x, y);
  }
  /**
   * Place a piece with its anchor at (x,y). Multi-tile pieces write every member tile; the
   * blocked inner tiles get a piece with no links. Returns the tiles written.
   */
  place(
    x: number,
    y: number,
    kind: TrackKind,
    rot: number,
    cls: TrackClass = 'branch',
    cls2?: TrackClass | null,
    form: SwitchForm = 'turn',
  ): { x: number; y: number }[] {
    if (!isUnitKind(kind, cls)) {
      this.set(x, y, makePiece(kind, rot, cls, cls2));
      return [{ x, y }];
    }
    const def = unitDef(kind as UnitKind, CLASS_N[cls], rot, form);
    const out: { x: number; y: number }[] = [];
    const wear: PieceWear = { health: 1 };
    def.members.forEach((m, i) => {
      const mx = x + m.dx;
      const my = y + m.dy;
      if (!this.inBounds(mx, my)) return;
      const links: Link[] = [];
      for (const l of m.links)
        if (!links.some(([a, b]) => (a === l.in && b === l.out) || (a === l.out && b === l.in)))
          links.push([l.in, l.out]);
      const piece: TrackPiece = { kind, rot, cls, links, unit: { ax: x, ay: y, member: i }, wear };
      if (kind === 'switch' && form !== 'turn') piece.form = form;
      if (levelOf(my) > 0) this.tiered = true;
      this.pieces.set(this.key(mx, my), piece);
      out.push({ x: mx, y: my });
    });
    this.version++;
    return out;
  }
  /** Remove the piece covering (x,y), whole unit included. Returns the tiles cleared. */
  removeAt(x: number, y: number): { x: number; y: number }[] {
    const p = this.get(x, y);
    if (!p) return [];
    const tiles = this.unitTiles(x, y);
    for (const t of tiles) this.pieces.delete(this.key(t.x, t.y));
    this.version++;
    return tiles;
  }
  /** Every tile of the piece covering (x,y) (just the tile itself for 1×1 pieces). */
  unitTiles(x: number, y: number): { x: number; y: number }[] {
    const p = this.get(x, y);
    if (!p) return [];
    if (!p.unit) return [{ x, y }];
    return footprintOf(p.unit.ax, p.unit.ay, p.kind, p.rot, p.cls, p.form).filter((t) => {
      const q = this.get(t.x, t.y);
      return q?.unit && q.unit.ax === p.unit!.ax && q.unit.ay === p.unit!.ay;
    });
  }
  /** Anchor piece of the piece covering (x,y): the tile that is saved. */
  anchorOf(x: number, y: number): { x: number; y: number } {
    const p = this.get(x, y);
    return p?.unit ? { x: p.unit.ax, y: p.unit.ay } : { x, y };
  }
  /** Per-tile geometry of a member of a multi-tile piece (null for 1×1 pieces). */
  memberLinks(x: number, y: number): MemberLink[] | null {
    const p = this.get(x, y);
    if (!p?.unit) return null;
    return unitDef(p.kind as UnitKind, CLASS_N[p.cls], p.rot, p.form ?? 'turn').members[
      p.unit.member
    ].links;
  }
  /**
   * Where a switch's diverging lane leaves its block: the tile beyond and the edge. A plain switch
   * has one lane (route 1) in each form; a three-way switch (`kind` 'switch3') has route 1 to the
   * east side and route 2 to the west at rotation 0, and no other form.
   */
  switchExit(
    ax: number,
    ay: number,
    rot: number,
    cls: TrackClass,
    form: SwitchForm,
    kind: 'switch' | 'switch3' = 'switch',
    lane = 1,
  ) {
    const def = unitDef(kind, CLASS_N[cls], rot, form);
    const route = def.routes[lane].members;
    const last = def.members[route[route.length - 1]];
    const out = last.links.find((l) => l.route === lane)!.out;
    return { x: ax + last.dx + DIR_DX[out], y: ay + last.dy + DIR_DY[out], out };
  }
  /** Does joinable track outside the unit anchored at (ax, ay) meet the block at this exit? */
  private meets(ax: number, ay: number, cls: TrackClass, e: { x: number; y: number; out: Dir }) {
    const q = this.get(e.x, e.y);
    if (!q || (q.unit && q.unit.ax === ax && q.unit.ay === ay)) return false;
    if (!this.opensTo(e.x, e.y, opposite(e.out)) || this.nearLaneEnds(q, opposite(e.out)))
      return false;
    return classesJoin(cls, portClass(q, opposite(e.out)));
  }
  /**
   * Is edge `d` of this tile where the lane of a switch in a narrow block ends? It ends there on the
   * slant, half way to the next line, so nothing goes on from it but the lane of the switch it faces.
   */
  nearLaneEnds(p: TrackPiece, d: Dir): boolean {
    if (p.kind !== 'switch' || !p.unit || !isNear(CLASS_N[p.cls], p.form)) return false;
    const def = unitDef('switch', CLASS_N[p.cls], p.rot, p.form),
      lane = def.routes[1].members;
    if (lane[lane.length - 1] !== p.unit.member) return false;
    return def.members[p.unit.member].links.some((l) => l.route === 1 && l.out === d);
  }
  /** Do these two switches in narrow blocks face each other, end to end, on ground at one height? */
  private nearJoined(p: TrackPiece, q: TrackPiece): boolean {
    if (!p.unit || !q.unit || p.form !== q.form || p.cls !== q.cls) return false;
    const { ax, ay } = p.unit,
      f = facingSwitch(CLASS_N[p.cls], p.rot, joinSpan(p.form)!);
    if (q.rot !== f.rot || q.unit.ax !== ax + f.dx || q.unit.ay !== ay + f.dy) return false;
    return this.lanesLevel(ax, ay, p.rot, p.cls, p.form!);
  }
  /** Does the ground let the lane of the switch at (ax, ay) run on over the edge it ends at? */
  private lanesLevel(ax: number, ay: number, rot: number, cls: TrackClass, form: SwitchForm) {
    const e = this.switchExit(ax, ay, rot, cls, form);
    return this.mayJoin({ x: e.x - DIR_DX[e.out], y: e.y - DIR_DY[e.out] }, e);
  }
  /**
   * The switch whose lane runs into this one's in a `join` form, both of one line and on lines `d`
   * apart: its anchor. Null where none faces it, or the ground keeps them apart.
   */
  private facing(ax: number, ay: number, rot: number, cls: TrackClass) {
    const n = CLASS_N[cls];
    for (const d of joinSpans(n)) {
      const form: SwitchForm = `join${d}`;
      if (isNear(n, form)) continue;
      const f = facingSwitch(n, rot, d),
        x = ax + f.dx,
        y = ay + f.dy;
      if (!this.fullSwitchAt(x, y, f.rot, cls)) continue;
      return this.lanesLevel(ax, ay, rot, cls, form) ? { x, y, rot: f.rot, form } : null;
    }
    return null;
  }
  /** Does a switch of this line and turn stand in its full block with its anchor at (x, y)? */
  private fullSwitchAt(x: number, y: number, rot: number, cls: TrackClass) {
    const q = this.get(x, y);
    return (
      q?.kind === 'switch' &&
      q.cls === cls &&
      q.rot === rot &&
      q.unit?.ax === x &&
      q.unit.ay === y &&
      !isNear(CLASS_N[cls], q.form)
    );
  }
  /**
   * The switch on a line closer than its block is wide that one held with its full block at (ax, ay)
   * would join: where the held one goes and in which form, and the anchor and turn of the other in
   * its narrow block. `full` is set where the other still stands in its full block (its anchor),
   * with nothing at its own exits: it gives up the rest of that block.
   */
  nearPartner(ax: number, ay: number, rot: number, cls: TrackClass) {
    const n = CLASS_N[cls];
    for (let d = 1; d < n; d++) {
      const form: SwitchForm = `join${d}`,
        own = nearAnchor(n, rot, d),
        f = facingSwitch(n, rot, d),
        x = ax + own.dx,
        y = ay + own.dy,
        other = { x: x + f.dx, y: y + f.dy, rot: f.rot };
      const q = this.get(other.x, other.y);
      const near =
        q?.kind === 'switch' &&
        q.cls === cls &&
        q.rot === f.rot &&
        q.form === form &&
        q.unit?.ax === other.x &&
        q.unit.ay === other.y;
      const back = nearAnchor(n, f.rot, d),
        full = { x: other.x - back.dx, y: other.y - back.dy };
      const wide = !near && this.fullSwitchAt(full.x, full.y, f.rot, cls);
      if (!near && !wide) continue;
      // joined with another switch, or leading somewhere of its own, it stays as it is
      if (wide && this.formFor(full.x, full.y, f.rot, cls) !== 'turn') continue;
      if (wide && this.metForm(full.x, full.y, f.rot, cls, null)) continue;
      if (!this.lanesLevel(x, y, rot, cls, form)) continue;
      return { x, y, form, other, full: wide ? full : null };
    }
    return null;
  }
  /**
   * Where a switch laid with its full block at (ax, ay) stands, and in which form it is laid. Next to
   * a line of its own kind that runs through that block it takes the narrow one, its lane ending half
   * way to that line: there it waits for the switch that faces it (`nearPartner`).
   */
  switchPlace(
    ax: number,
    ay: number,
    rot: number,
    cls: TrackClass,
  ): { x: number; y: number; form: SwitchForm } {
    const turn = { x: ax, y: ay, form: 'turn' as SwitchForm },
      n = CLASS_N[cls];
    if (!isUnitKind('switch', cls)) return turn;
    const partner = this.nearPartner(ax, ay, rot, cls);
    if (partner) return partner;
    let d = n;
    for (const t of footprintOf(ax, ay, 'switch', rot, cls))
      if (this.has(t.x, t.y)) d = Math.min(d, tilesOffLine(n, rot, t.x - ax, t.y - ay));
    if (d === 0 || d === n) return turn;
    // that track is a line which runs past: straights of this line, side by side with the switch
    const runs = footprintOf(ax, ay, 'switch', rot, cls)
      .filter((t) => tilesOffLine(n, rot, t.x - ax, t.y - ay) === d)
      .every((t) => {
        const p = this.get(t.x, t.y);
        return !p || (p.cls === cls && this.opensTo(t.x, t.y, rot % 2 ? Dir.E : Dir.S));
      });
    if (!runs) return turn;
    const own = nearAnchor(n, rot, d);
    return { x: ax + own.dx, y: ay + own.dy, form: `join${d}` };
  }
  /** The anchor of the full block of the switch anchored at (x, y), its own in every other form. */
  fullAnchor(x: number, y: number): { x: number; y: number } {
    const p = this.get(x, y);
    if (p?.kind !== 'switch' || !isNear(CLASS_N[p.cls], p.form)) return { x, y };
    const own = nearAnchor(CLASS_N[p.cls], p.rot, joinSpan(p.form)!);
    return { x: x - own.dx, y: y - own.dy };
  }
  /**
   * The form that track at one of its own exits asks of the switch anchored at (ax, ay), laid or
   * not: the turn at its side exit, else `parallel` past its S exit. Null where neither is met. The
   * lane of the switch at `but`, which faces it, does not count.
   */
  private metForm(
    ax: number,
    ay: number,
    rot: number,
    cls: TrackClass,
    but: { x: number; y: number } | null,
  ): SwitchForm | null {
    for (const form of ['turn', 'parallel'] as const) {
      const e = this.switchExit(ax, ay, rot, cls, form);
      const q = this.get(e.x, e.y)?.unit;
      if (but && q && q.ax === but.x && q.ay === but.y) continue;
      if (this.meets(ax, ay, cls, e)) return form;
    }
    return null;
  }
  /**
   * The switch whose lane runs into that of a plain switch anchored at (ax, ay), laid or only held
   * there, and the form both take: each faces the other and has nothing at its own exits.
   */
  joinAt(ax: number, ay: number, rot: number, cls: TrackClass) {
    const other = this.facing(ax, ay, rot, cls);
    if (!other || this.metForm(ax, ay, rot, cls, other)) return null;
    return this.metForm(other.x, other.y, other.rot, cls, { x: ax, y: ay }) ? null : other;
  }
  /** The form the track around it asks of the switch anchored at (ax, ay), laid or only held there. */
  formFor(ax: number, ay: number, rot: number, cls: TrackClass): SwitchForm {
    const met = this.metForm(ax, ay, rot, cls, this.facing(ax, ay, rot, cls));
    return met ?? this.joinAt(ax, ay, rot, cls)?.form ?? 'turn';
  }
  /**
   * Re-choose the form of every wide switch whose block touches one of `near` (every switch when
   * omitted), and of the switch each faces (`formFor`). Rewrites the switches that change and
   * returns their tiles.
   */
  refreshSwitchForms(near?: { x: number; y: number }[]): { x: number; y: number }[] {
    const found: { x: number; y: number; piece: TrackPiece }[] = [];
    for (const t of this.anchors()) {
      if (t.piece.kind !== 'switch' || !t.piece.unit) continue;
      if (isNear(CLASS_N[t.piece.cls], t.piece.form)) continue;
      if (near) {
        const fp = footprintOf(t.x, t.y, 'switch', t.piece.rot, t.piece.cls);
        const touches = near.some((n) =>
          fp.some((f) => Math.abs(f.x - n.x) + Math.abs(f.y - n.y) <= 1),
        );
        if (!touches) continue;
      }
      found.push(t);
    }
    // two that face each other choose together: what is laid at one's side exit parts both
    if (near)
      for (const { x, y, piece } of [...found]) {
        const other = this.facing(x, y, piece.rot, piece.cls);
        if (other && !found.some((f) => f.x === other.x && f.y === other.y))
          found.push({ x: other.x, y: other.y, piece: this.get(other.x, other.y)! });
      }
    const changed: { x: number; y: number }[] = [];
    for (const { x, y, piece } of found) {
      const want = this.formFor(x, y, piece.rot, piece.cls);
      if ((piece.form ?? 'turn') === want) continue;
      // a bridge platform's capacity lives on each tile's piece: carry it over
      const caps = this.unitTiles(x, y).map((t) => ({
        ...t,
        cap: this.get(t.x, t.y)!.bridgeCapacity,
      }));
      const tiles = this.place(x, y, 'switch', piece.rot, piece.cls, undefined, want);
      for (const c of caps) if (c.cap !== undefined) this.get(c.x, c.y)!.bridgeCapacity = c.cap;
      // the same switch in another form: it keeps what it has lost
      for (const t of tiles) this.get(t.x, t.y)!.wear = piece.wear;
      changed.push(...tiles);
    }
    return changed;
  }
  /** Does the piece at (x,y) have a link touching edge d? */
  opensTo(x: number, y: number, d: Dir): boolean {
    const p = this.get(x, y);
    if (!p) return false;
    return p.links.some(([a, b]) => a === d || b === d);
  }
  /** Is the edge d of tile (x,y) connected to matching track of a compatible class on the neighbour? */
  connected(x: number, y: number, d: Dir): boolean {
    if (!this.opensTo(x, y, d)) return false;
    const { x: nx, y: ny } = this.next(x, y, d);
    if (!this.opensTo(nx, ny, opposite(d))) return false;
    const p = this.get(x, y)!;
    const q = this.get(nx, ny)!;
    if (p.unit && q.unit && p.unit.ax === q.unit.ax && p.unit.ay === q.unit.ay) return true;
    if (this.nearLaneEnds(p, d) || this.nearLaneEnds(q, opposite(d))) return this.nearJoined(p, q);
    return classesJoin(portClass(p, d), portClass(q, opposite(d)));
  }
  /**
   * Track tiles reachable from the given tile keys (`y * w + x`), ignoring direction. The walk
   * follows each tile's own links, so the two lines of a crossing stay apart while every branch
   * of a switch is reached from any other.
   */
  reach(seeds: number[]): Set<number> {
    const out = new Set<number>(seeds);
    const seen = new Set<number>();
    const stack: number[] = [];
    // a state is a tile and one of its edges: the rails that touch that edge
    const visit = (k: number, d: Dir) => {
      const s = k * 4 + d;
      if (seen.has(s)) return;
      seen.add(s);
      out.add(k);
      stack.push(s);
    };
    for (const k of seeds) for (const d of DIRS) visit(k, d);
    while (stack.length) {
      const s = stack.pop()!;
      const d = (s % 4) as Dir;
      const k = (s - d) / 4;
      const x = k % this.w;
      const y = Math.floor(k / this.w);
      const p = this.get(x, y);
      if (!p || !p.links.some(([a, b]) => a === d || b === d)) continue;
      if (this.connected(x, y, d)) {
        const n = this.next(x, y, d);
        visit(this.key(n.x, n.y), opposite(d));
      }
      for (const [a, b] of p.links) if (a === d || b === d) visit(k, a === d ? b : a);
    }
    return out;
  }
  /** Exits reachable when entering tile (x,y) through edge `entry`. */
  exits(x: number, y: number, entry: Dir): Dir[] {
    const p = this.get(x, y);
    if (!p) return [];
    const out: Dir[] = [];
    for (const [a, b] of p.links) {
      if (a === entry) out.push(b);
      else if (b === entry) out.push(a);
    }
    return out;
  }
  /**
   * Geometry of one tile crossing from `in` to `out`: points relative to the tile centre, arc
   * length and curve radius. Member tiles of a multi-tile piece use their own polylines; where two
   * routes share a tile with the same edges (a switch's throat) `routeHint` picks the one meant.
   */
  segGeom(
    x: number,
    y: number,
    inDir: Dir,
    outDir: Dir,
    routeHint?: number,
    samples = 8,
  ): { pts: Vec2[]; len: number; radius: number | null; route: number | null } {
    const ml = this.memberLinks(x, y);
    if (ml) {
      const fits = ml.filter(
        (l) => (l.in === inDir && l.out === outDir) || (l.in === outDir && l.out === inDir),
      );
      if (fits.length) {
        const pick = fits.find((l) => l.route === routeHint) ?? fits[0];
        let pts = pick.pts;
        if (pick.in !== inDir) {
          let rev = REVERSED.get(pick);
          if (!rev) REVERSED.set(pick, (rev = Object.freeze([...pick.pts].reverse()) as Vec2[]));
          pts = rev;
        }
        return { pts, len: pick.len, radius: pick.radius, route: pick.route };
      }
    }
    // plain tiles: the geometry depends only on (in, out, samples), so one frozen result is
    // shared by every call; the key space is finite (8 x 8 directions, few sample counts)
    const key = (inDir * 8 + outDir) * 1024 + (samples & 1023);
    let g = samples < 1024 ? PLAIN_GEOM.get(key) : undefined;
    if (!g) {
      const pts = linkPoints(inDir, outDir, samples);
      for (const p of pts) Object.freeze(p);
      g = Object.freeze({
        pts: Object.freeze(pts) as Vec2[],
        len: linkLength(inDir, outDir),
        radius: isCurveLink(inDir, outDir) ? 0.5 : null,
        route: null,
      });
      if (samples < 1024) PLAIN_GEOM.set(key, g);
    }
    return g;
  }
  /**
   * Fill in `route` for path segments inside multi-tile pieces. Where a tile's edges fit two
   * routes (a switch's throat) the route shared with the neighbouring segments of the same piece
   * wins, so the throat draws the arc when the path diverges and the straight when it does not.
   */
  resolveRoutes(path: { x: number; y: number; in: Dir; out: Dir; route?: number }[]) {
    for (let i = 0; i < path.length; i++) {
      const seg = path[i];
      const p = this.get(seg.x, seg.y);
      const ml = p?.unit ? this.memberLinks(seg.x, seg.y) : null;
      if (!ml || !p?.unit) {
        seg.route = undefined;
        continue;
      }
      const fits = ml.filter(
        (l) => (l.in === seg.in && l.out === seg.out) || (l.in === seg.out && l.out === seg.in),
      );
      if (fits.length <= 1) {
        seg.route = fits[0]?.route;
        continue;
      }
      seg.route = undefined;
      const candidates = new Set(fits.map((l) => l.route));
      // a block deeper than two tiles shares its throat over several tiles: the nearest tile of
      // the piece along the path that fits one route only settles it
      const lone = (o: { x: number; y: number; in: Dir; out: Dir }) => {
        const q = this.get(o.x, o.y);
        if (!q?.unit || q.unit.ax !== p.unit!.ax || q.unit.ay !== p.unit!.ay) return null;
        const routes = new Set(
          (this.memberLinks(o.x, o.y) ?? [])
            .filter((l) => (l.in === o.in && l.out === o.out) || (l.in === o.out && l.out === o.in))
            .map((l) => l.route),
        );
        return routes.size === 1 ? [...routes][0] : undefined;
      };
      for (let k = 1; k < path.length && seg.route === undefined; k++)
        for (const j of [i + k, i - k]) {
          const o = path[j];
          const r = o ? lone(o) : null;
          if (r !== null && r !== undefined && candidates.has(r)) {
            seg.route = r;
            break;
          }
        }
      if (seg.route !== undefined) continue;
      for (const j of [i + 1, i - 1]) {
        const o = path[j];
        if (!o) continue;
        const q = this.get(o.x, o.y);
        if (!q?.unit || q.unit.ax !== p.unit.ax || q.unit.ay !== p.unit.ay) continue;
        const oml = this.memberLinks(o.x, o.y) ?? [];
        const routes = oml
          .filter((l) => (l.in === o.in && l.out === o.out) || (l.in === o.out && l.out === o.in))
          .map((l) => l.route);
        const shared = routes.find((r) => candidates.has(r));
        if (shared !== undefined) {
          seg.route = shared;
          break;
        }
      }
      if (seg.route === undefined) seg.route = fits[0].route;
    }
  }
  /** Shortest crossing length of a tile from `in` to `out` (for path costs). */
  segLength(x: number, y: number, inDir: Dir, outDir: Dir): number {
    const ml = this.memberLinks(x, y);
    if (ml) {
      let best = Infinity;
      for (const l of ml)
        if ((l.in === inDir && l.out === outDir) || (l.in === outDir && l.out === inDir))
          best = Math.min(best, l.len);
      if (best < Infinity) return best;
    }
    return linkLength(inDir, outDir);
  }
  *tiles(): IterableIterator<{ x: number; y: number; piece: TrackPiece }> {
    for (const [k, piece] of this.pieces) yield { x: k % this.w, y: Math.floor(k / this.w), piece };
  }
  /** Anchor tiles only: every piece once, those of the stretches on every level included. */
  *anchors(): IterableIterator<{ x: number; y: number; piece: TrackPiece }> {
    for (const t of this.tiles()) if (!t.piece.unit || t.piece.unit.member === 0) yield t;
  }
  /**
   * The stored form of every piece (`TrackTuple`): health is written only when it is below 1, and
   * the distance to the next line only for a switch in a narrow block.
   */
  tuples(): TrackTuple[] {
    const out: TrackTuple[] = [];
    for (const { x, y, piece: p } of this.anchors()) {
      // a stretch is saved whole (`Stretch`), not piece by piece
      if (p.bore) continue;
      const health = Math.round(p.wear.health * 1e4) / 1e4;
      const near = p.kind === 'switch' && isNear(CLASS_N[p.cls], p.form) ? joinSpan(p.form) : null;
      const salvage = p.wear.salvage;
      if (p.eased)
        out.push([x, y, p.kind, p.rot, p.cls, p.cls2 ?? null, health, near, salvage ?? null, 1]);
      else if (salvage !== undefined)
        out.push([x, y, p.kind, p.rot, p.cls, p.cls2 ?? null, health, near, salvage]);
      else if (near) out.push([x, y, p.kind, p.rot, p.cls, null, health, near]);
      else if (health < 1) out.push([x, y, p.kind, p.rot, p.cls, p.cls2 ?? null, health]);
      else out.push([x, y, p.kind, p.rot, p.cls, p.cls2]);
    }
    return out;
  }
  /** Place a stored piece with the health it was saved with. Returns the tiles written. */
  placeTuple([x, y, kind, rot, cls, cls2, health, near, salvage, eased]: TrackTuple): {
    x: number;
    y: number;
  }[] {
    const tiles = this.place(
      x,
      y,
      kind,
      rot,
      cls ?? 'branch',
      cls2,
      nearForm(kind, cls, near ?? undefined),
    );
    // one object serves every tile of the piece
    if (typeof health === 'number' && Number.isFinite(health) && tiles.length)
      this.get(tiles[0].x, tiles[0].y)!.wear.health = Math.min(1, Math.max(0, health));
    if (typeof salvage === 'number' && salvage >= 0 && salvage < 1 && tiles.length)
      this.get(tiles[0].x, tiles[0].y)!.wear.salvage = salvage;
    if (eased && tiles.length) this.get(tiles[0].x, tiles[0].y)!.eased = true;
    return tiles;
  }

  // ------------------------------------------------------------------ stretches
  /** Write a stretch's pieces, on the ground and off it, with its two mouths. No rule is asked. */
  layBore(bore: Bore): { x: number; y: number }[] {
    const { cls, path, way } = bore,
      n = path.length,
      ramp = rampOf(bore),
      off = offsetOf(levelOfStretch(bore)),
      out: { x: number; y: number }[] = [];
    path.forEach(([x, y, rot, kind], i) => {
      if (onRampOf(i, n, ramp)) {
        const piece = makePiece('straight', rot, cls);
        piece.bore = 'ramp';
        this.set(x, y, piece);
        out.push({ x, y });
        return;
      }
      for (const t of this.place(x, y + off, kind, rot, cls)) {
        this.get(t.x, t.y)!.bore = way;
        out.push(t);
      }
    });
    // each mouth is the edge of a ramp's inner tile that faces on along the ramp
    for (const [from, to, at] of [
      [0, 1, ramp - 1],
      [n - 1, n - 2, n - ramp],
    ]) {
      const d = DIRS.find(
        (d) =>
          path[from][0] + DIR_DX[d] === path[to][0] && path[from][1] + DIR_DY[d] === path[to][1],
      )!;
      const foot = this.get(path[at][0], path[at][1])!;
      foot.mouth = d;
      foot.leads = off;
    }
    this.version++;
    return out;
  }
  /** Take a stretch's pieces off. Returns the tiles cleared. */
  liftBore(bore: Bore): { x: number; y: number }[] {
    const n = bore.path.length,
      ramp = rampOf(bore),
      off = offsetOf(levelOfStretch(bore));
    return bore.path.flatMap(([x, y], i) => this.removeAt(x, onRampOf(i, n, ramp) ? y : y + off));
  }
}
