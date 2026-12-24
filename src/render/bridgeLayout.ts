/**
 * Which parts each tile of a textured bridge draws (bridgeMeshes.ts builds them). Pure: no Pixi,
 * so it runs under Node.
 *
 * A deck covers its whole tile, so decks of neighbouring bridge tiles always meet at the tile seam.
 * Under narrow gauge it pulls in on its free edges (`ACROSS`, `NARROW`) and still meets its
 * neighbours at the seam and the bank at its ends. Two bridge tiles that share an edge merge into one bridge when they are of one material,
 * their decks meet at the same height all along the edge and, when both are spans (straight rail
 * or a road), they run the same way: parallel lines on adjacent bridge tiles make one wide
 * bridge. A merged edge has no parapet, and the supports under it are shared: one pier wall, post
 * line or arched wall stands under the seam instead of one under each tile.
 *
 * A deck carries rail or a road, and spans merge whatever each carries: a road deck beside a rail
 * deck of one material, on the same axis and at the same height, makes one wide bridge with the
 * rail on one half and the road on the other, its parapets on the two outer long edges only. A
 * pad under curved or switched rail has no axis of its own, so it merges with rail only.
 */
import { railLevel, type RailBed } from '../world/railProfile';
import type { TrackClass, TrackItem } from '../world/track';
import type { SwitchForm } from '../world/trackGeom';

export type BridgeMaterial = 'wood' | 'stone';
/** What a deck carries: `road` is a platform with a road and no rail on it. */
export type BridgeCarries = 'rail' | 'road';

/** Along offsets (tile units from the tile centre) at which a deck's height is sampled. */
export const DECK_SAMPLES = [-0.5, -0.25, 0, 0.25, 0.5] as const;
/** World px two deck heights may differ by and still meet. */
const MEET = 0.5;

/** A piece of track on a pad; of a wide one, `member` is the number of the tile's own part. */
export interface BridgePiece extends TrackItem {
  rot: number;
  form?: SwitchForm;
  member?: number;
}
export interface BridgeSite {
  x: number;
  y: number;
  material: BridgeMaterial;
  /** Rail when absent, as every deck was before roads went on bridges. */
  carries?: BridgeCarries;
  /** 1 along x, 0 along y, null a square pad under a curve, switch or crossing. */
  axis: 0 | 1 | null;
  /**
   * Deck top (the rail level, or a road deck's `roadDeckSamples`) in world px up at each of
   * DECK_SAMPLES along the axis. A pad's deck is level: its first sample stands for all.
   */
  deck: readonly number[];
  /**
   * Per edge (N, E, S, W), whether a track crosses it, or on a road deck the road runs on through
   * it: a pad keeps those free of parapets, and over water a deck's end there rests on the bank.
   */
  open?: readonly boolean[];
  /** Raised by the player above the ground or water: a viaduct's tall supports stand under it. */
  raised?: boolean;
  /** It carries narrow gauge only: its free edges pull in (`NARROW`). */
  narrow?: boolean;
  /** The line on it; a stone deck is filled with that line's ballast. None on a bare platform. */
  line?: TrackClass;
  /** The curve, switch or crossing on a pad (`axis` null), or the tile's part of it: a timber pad draws it. */
  piece?: BridgePiece;
  /**
   * Per edge (N, E, S, W), whether a line on the ground runs along it, level with the deck: of two
   * lines side by side the one whose bridge starts later. No parapet stands between the two.
   */
  beside?: readonly boolean[];
  /**
   * Per edge (N, E, S, W), whether the deck across it stands higher (`steppedDecks`), where one of
   * two lines side by side comes down first. The higher one's wall is the only one between them.
   */
  below?: readonly boolean[];
  /**
   * Per edge (N, E, S, W), whether the rail on it ends there over open water: a bridge that is not
   * finished yet. No bank covers that end, so it shows its face.
   */
  loose?: readonly boolean[];
  /** Per edge (N, E, S, W), how far off its middle a road on this deck crosses it, tiles. */
  lane?: readonly number[];
}

/** Per edge, in iso Dir order (N -y, E +x, S +y, W -x): it meets a bridge tile it merges with. */
export type Joins = [boolean, boolean, boolean, boolean];
const N = 0,
  E = 1,
  S = 2,
  W = 3;
const DX = [0, 1, 0, -1],
  DY = [-1, 0, 1, 0];

/**
 * A straight bridge tile's deck samples: the rail level of its line (`bed`, centred at `centre`
 * along the axis) at each of DECK_SAMPLES, in world px up (`step` px a level). The deck top then
 * follows the rail across the tile and meets the next tile's deck where the rail does.
 */
export function deckSamples(bed: RailBed, centre: number, step: number): number[] {
  return DECK_SAMPLES.map((l) => railLevel(bed, centre + l) * step);
}

/**
 * A road deck's samples (#506), in world px up: a road has no rail profile, so its deck runs
 * straight from the ground `from` where its run of road decks leaves one bank, at along coordinate
 * `start`, to the ground `to` where it reaches the other, at `end`, and the road on each bank runs
 * on to it at its own height. Read at DECK_SAMPLES about the tile centre `centre`, never below
 * `floor` (over water, the waterline's deck).
 */
export function roadDeckSamples(
  centre: number,
  start: number,
  from: number,
  end: number,
  to: number,
  floor = -Infinity,
): number[] {
  return DECK_SAMPLES.map((l) => {
    const t = end > start ? Math.max(0, Math.min(1, (centre + l - start) / (end - start))) : 0.5;
    return Math.max(floor, from + (to - from) * t);
  });
}

/** Deck height (world px up) at along offset `l` in [-0.5, 0.5]. */
export function deckAt(site: Pick<BridgeSite, 'axis' | 'deck'>, l: number): number {
  const d = site.deck;
  if (site.axis === null || d.length < DECK_SAMPLES.length) return d[0];
  const t = (Math.max(-0.5, Math.min(0.5, l)) + 0.5) * (d.length - 1),
    i = Math.min(d.length - 2, Math.floor(t));
  return d[i] + (d[i + 1] - d[i]) * (t - i);
}
/** Deck height at a point given in tile offsets from the tile centre. */
export function deckAtOffset(site: Pick<BridgeSite, 'axis' | 'deck'>, dx: number, dy: number) {
  return deckAt(site, site.axis === 0 ? dy : dx);
}

/** Deck heights along edge `d`, at its start, middle and end in increasing map coordinate. */
function edgeHeights(s: BridgeSite, d: number): number[] {
  return [-0.5, 0, 0.5].map((v) =>
    d === N || d === S
      ? deckAtOffset(s, v, d === N ? -0.5 : 0.5)
      : deckAtOffset(s, d === W ? -0.5 : 0.5, v),
  );
}

/** Whether tile `a` merges with tile `b` across `a`'s edge `d`. */
export function merges(a: BridgeSite, b: BridgeSite, d: number): boolean {
  if (a.material !== b.material) return false;
  const road = a.carries === 'road' || b.carries === 'road';
  if (road && (a.axis === null || b.axis === null)) return false;
  if (a.axis !== null && b.axis !== null && a.axis !== b.axis) return false;
  const ha = edgeHeights(a, d),
    hb = edgeHeights(b, (d + 2) % 4);
  return ha.every((h, i) => Math.abs(h - hb[i]) <= MEET);
}

/** The merged edges of every bridge tile, by tile index (y * w + x). */
export function bridgeJoins(sites: readonly BridgeSite[], w: number): Map<number, Joins> {
  const at = new Map(sites.map((s) => [s.y * w + s.x, s])),
    out = new Map<number, Joins>();
  for (const s of sites) {
    const j: Joins = [false, false, false, false];
    for (let d = 0; d < 4; d++) {
      const nx = s.x + DX[d],
        ny = s.y + DY[d],
        n = nx >= 0 && nx < w ? at.get(ny * w + nx) : undefined;
      j[d] = !!n && merges(s, n, d);
    }
    out.set(s.y * w + s.x, j);
  }
  return out;
}

/** `sites` with `below` filled in: spans of one kind side by side that part where one comes down. */
export function steppedDecks<S extends BridgeSite>(sites: readonly S[], w: number): S[] {
  const at = new Map(sites.map((s) => [s.y * w + s.x, s]));
  return sites.map((s) => {
    if (s.axis === null) return s;
    const below = [N, E, S, W].map((d) => {
      const x = s.x + DX[d],
        n = x >= 0 && x < w ? at.get((s.y + DY[d]) * w + x) : undefined;
      if (!n || d % 2 === s.axis || n.axis !== s.axis || n.material !== s.material) return false;
      const own = edgeHeights(s, d),
        rise = edgeHeights(n, (d + 2) % 4).map((h, i) => h - own[i]);
      return rise.every((h) => h >= -MEET) && rise.some((h) => h > MEET);
    });
    return below.includes(true) ? { ...s, below } : s;
  });
}

/** Where a tile lies along a face of its bridge: its place in it and the face's length, tiles. */
export interface FaceRun {
  at: number;
  length: number;
  /** All of it is raised: its arches are round, not flat. */
  tall?: boolean;
}
const LONE: FaceRun = { at: 0, length: 1 };
/** The faces a tile shows the camera or stands behind: its +x (`e`) and its +y (`s`) one. */
export interface Faces {
  e?: FaceRun;
  s?: FaceRun;
}
/**
 * The long faces of every bridge, by tile index: which tiles in a row make one wall toward +x
 * (`e`) or toward +y (`s`), a span along its own side only, a pad on both. The arches of a wall are
 * laid out over the whole of it (`archRow`), so they run on across tile seams, from spans into
 * pads too. A tile that merges with the one in front of it takes that one's place: the piers of a
 * wide bridge stand in line behind each other. Only tiles that `stands` holds for have faces (those
 * on arches or trestles, not those on the bank).
 */
export function bridgeFaces<S extends BridgeSite>(
  sites: readonly S[],
  joins: ReadonlyMap<number, Joins>,
  w: number,
  stands: (site: S) => boolean = () => true,
): Map<number, Faces> {
  const at = new Map(sites.filter(stands).map((s) => [s.y * w + s.x, s])),
    out = new Map<number, Faces>(sites.map((s) => [s.y * w + s.x, {}]));
  for (const side of ['e', 's'] as const) {
    const [front, lo, hi] = side === 's' ? [S, W, E] : [E, N, S],
      step = side === 's' ? 1 : w,
      ahead = side === 's' ? w : 1,
      has = (k: number) => {
        const s = at.get(k);
        return !!s && s.axis !== (side === 's' ? 0 : 1);
      },
      // behind another tile of the same bridge, which shows its own face
      behind = (k: number) => joins.get(k)![front] && has(k + ahead),
      goesOn = (from: number, d: number, to: number) =>
        joins.get(from)![d] && has(to) && !behind(to);
    for (const k of at.keys()) {
      if (!has(k)) continue;
      let face = k;
      while (behind(face)) face += ahead;
      let before = 0,
        after = 0;
      while (goesOn(face - before * step, lo, face - (before + 1) * step)) before++;
      while (goesOn(face + after * step, hi, face + (after + 1) * step)) after++;
      let tall = true;
      for (let i = -before; i <= after; i++) tall &&= !!at.get(face + i * step)!.raised;
      out.get(k)![side] = { at: before, length: before + after + 1, tall };
    }
  }
  return out;
}

/** Tiles from pier to pier that arches are laid out for; a face takes the nearest whole number. */
const ARCH_PITCH = 1.5;
/** Half the opening of an arch, as a share of the distance from pier to pier. */
export const ARCH_OPEN = 0.36;
/**
 * The arches of a face `length` tiles long: how many, the distance from pier to pier and half an
 * opening, in tiles. One tile has one arch, a river of two one wide arch, a lake a row of them.
 */
export function archRow(length: number) {
  const count = Math.max(1, Math.round(length / ARCH_PITCH)),
    pitch = length / count;
  return { count, pitch, open: ARCH_OPEN * pitch };
}
/** The masonry of a face's piers inside one of its tiles, as spans along it from the tile's centre. */
export function pierSpans(run: FaceRun): [number, number][] {
  const { count, pitch, open } = archRow(run.length),
    half = pitch / 2 - open,
    out: [number, number][] = [];
  for (let j = 0; j <= count; j++) {
    const from = Math.max(0, j * pitch - half - run.at),
      to = Math.min(1, j * pitch + half - run.at);
    if (to - from > 1e-6) out.push([from - 0.5, to - 0.5]);
  }
  return out;
}

/** A box footprint in tile offsets from the tile centre. */
export interface Rect {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}
export interface BridgePlan {
  /** The deck slab: the whole tile, less what a narrow deck pulls in on its free edges. */
  deck: Rect;
  /** Low walls on the deck's free edges; `near` ones (the +x and +y sides) draw over trains. */
  parapets: (Rect & { near: boolean })[];
  /** Masonry piers or square posts from the ground up to the deck's underside. */
  piers: Rect[];
  /** Timber bents along a span: a post at each end, braces and a cap, at across offset `w`. */
  trestles: number[];
  /** Arched masonry walls along a span (stone over water), at across offset `w`. */
  arches: number[];
  /** Masonry between a span's arched walls: the bulk of its piers, as much as this tile holds. */
  blocks: Rect[];
  /** The place of a span's arched walls in their face (`bridgeFaces`). */
  run: FaceRun;
  /**
   * The walls a pad shows the camera on its free edges, arched masonry or a timber trestle: along x
   * (`axis` 1) or along y (`axis` 0) at across offset `w`, each with its place in its face.
   */
  skirts: { axis: 0 | 1; w: number; run: FaceRun }[];
  /**
   * The deck's end on its +x (`e`) and +y (`s`) edge rests on the bank's abutment, so its end face
   * is not drawn: over water, where the track leaves the bridge for a tile it does not merge with,
   * or a line on the ground lies beside it.
   * The line's bed carries on there, wherever the painted water reaches past the tile.
   */
  abutments: { e: boolean; s: boolean };
  /**
   * A span's ends along its run where no bridge tile goes on: `lo` toward -x (-y along y), `hi`
   * toward +x (+y). There the bridge meets the bank and stands its end pillars. A pad has none.
   */
  ends: { lo: boolean; hi: boolean };
  /**
   * What lies past each edge (N, E, S, W): the `end` where the line runs on over land, or another
   * line on the ground `beside` it, level with the deck. Ballast fills both, whatever the painter
   * shows there; null: neither.
   */
  past: readonly ('end' | 'beside' | null)[];
  /** The long edges (N, E, S, W) where another line of the same bridge runs beside this one. */
  seams: readonly boolean[];
}

/** Across offsets from the tile centre, all in one place: a deck's edge is the tile's. */
export const ACROSS = {
  /** Half the deck. */
  deck: 0.5,
  /** Inner face of a parapet; its outer face is the deck edge. */
  parapet: 0.44,
  /** A lone bridge's outer supports. */
  support: { pier: 0.38, trestle: 0.44, arch: 0.44 },
} as const;
export const PARAPET = ACROSS.parapet;
/** The same under narrow gauge: a bridge is as wide as its track. */
export const NARROW = {
  deck: 0.3,
  parapet: 0.24,
  support: { pier: 0.2, trestle: 0.24, arch: 0.24 },
} as const;
/** How far a timber deck's last beam, the sill it rests on in the bank, reaches over its end, tiles. */
export const SILL = 0.06;
/** Along offset and half thickness of the stone piers under a span over land. */
export const PIER_AT = 0.38;
const PIER_HALF = 0.07;
/** Half side of a pad's corner pier. */
const PAD_PIER = { stone: 0.09, wood: 0.045 } as const;

/** World px of a support under a deck at `deck` over ground or water at `surface`, both px up. */
export function pierLength(deck: number, surface: number) {
  return Math.max(0, deck - surface);
}

/** World px one storey of a raised timber trestle stands. */
export const STOREY = 20;
/** How many storeys of bracing a raised trestle `height` world px tall has. */
export function trestleStoreys(height: number) {
  return Math.max(1, Math.round(height / STOREY));
}

/** Tile offsets of the point `l` along and `w` across a span of the given axis. */
export function spanPoint(axis: 0 | 1, l: number, w: number) {
  return axis === 1 ? { x: l, y: w } : { x: w, y: l };
}
function spanRect(axis: 0 | 1, l0: number, l1: number, w0: number, w1: number): Rect {
  const a = spanPoint(axis, l0, w0),
    b = spanPoint(axis, l1, w1);
  return {
    x0: Math.min(a.x, b.x),
    x1: Math.max(a.x, b.x),
    y0: Math.min(a.y, b.y),
    y1: Math.max(a.y, b.y),
  };
}

/**
 * The parts one bridge tile draws, from its merged edges. `water` picks the supports that stand
 * in water (arched walls under stone, a trestle under timber) over those cut to the ground; a
 * raised stone span stands on arched walls over land too: a viaduct.
 */
export function bridgePlan(
  site: BridgeSite,
  joins: Joins,
  water: boolean,
  faces: Faces = {},
): BridgePlan {
  const stone = site.material === 'stone',
    across = site.narrow ? NARROW : ACROSS,
    // A deck reaches the seam along its span and where it merges or, as a pad, where rail leaves.
    runsOn = (d: number, along: boolean) =>
      along && !joins[d] && !!site.open?.[d] && !site.loose?.[d],
    past = [N, E, S, W].map((d) =>
      site.beside?.[d]
        ? 'beside'
        : runsOn(d, site.axis === null || site.axis === (d % 2 ? 1 : 0))
          ? 'end'
          : null,
    ),
    seams = [N, E, S, W].map((d) => joins[d] && site.axis === (d % 2 ? 0 : 1)),
    edge = (d: number, along: boolean) =>
      // a line that comes down from a raised deck falls away under a sill
      !stone && runsOn(d, along) && !site.raised
        ? 0.5 + SILL
        : // under a higher deck it runs on to the wall of that one
          site.below?.[d]
          ? 1 - across.deck
          : along || joins[d] || site.beside?.[d] || (site.axis === null && site.open?.[d])
            ? 0.5
            : across.deck,
    deck: Rect = {
      x0: -edge(W, site.axis === 1),
      x1: edge(E, site.axis === 1),
      y0: -edge(N, site.axis === 0),
      y1: edge(S, site.axis === 0),
    },
    abutment = (d: number) =>
      water && !joins[d] && (!!site.beside?.[d] || (!!site.open?.[d] && !site.loose?.[d])),
    abutments = { e: abutment(E), s: abutment(S) };
  if (site.axis === null)
    return { ...padPlan(site, joins, deck, water, faces, abutments, across), past };
  const axis = site.axis,
    run = (axis === 1 ? faces.s : faces.e) ?? LONE,
    // The span's far and near sides: -y and +y along x, -x and +x along y.
    [far, near] = axis === 1 ? [N, S] : [W, E],
    plan: BridgePlan = {
      deck,
      parapets: [],
      piers: [],
      trestles: [],
      arches: [],
      blocks: [],
      run,
      skirts: [],
      abutments,
      past,
      seams,
      ends: { lo: !joins[axis === 1 ? W : N], hi: !joins[axis === 1 ? E : S] },
    };
  const side = across.deck,
    wall = across.parapet;
  const walled = (d: number) => !joins[d] && !site.beside?.[d] && !site.below?.[d];
  if (walled(far)) plan.parapets.push({ ...spanRect(axis, -0.5, 0.5, -side, -wall), near: false });
  if (walled(near)) plan.parapets.push({ ...spanRect(axis, -0.5, 0.5, wall, side), near: true });
  // Support lines across the span: the outer ones of a lone bridge, and one under each merged
  // seam, owned by the tile on its far side so it is drawn once.
  const lines = (outer: number) => [...(joins[far] ? [] : [-outer]), joins[near] ? 0.5 : outer];
  if (!water && stone && !site.raised) {
    const w0 = joins[far] ? -0.5 : -across.support.pier,
      w1 = joins[near] ? 0.5 : across.support.pier;
    for (const l of [-PIER_AT, PIER_AT])
      plan.piers.push(spanRect(axis, l - PIER_HALF, l + PIER_HALF, w0, w1));
  } else if (stone) {
    plan.arches = lines(across.support.arch);
    const w0 = joins[far] ? -0.5 : plan.arches[0],
      w1 = plan.arches[plan.arches.length - 1];
    plan.blocks = pierSpans(run).map(([from, to]) => spanRect(axis, from, to, w0, w1));
  } else plan.trestles = lines(across.support.trestle);
  return plan;
}

/**
 * A pad: parapets on the edges no track crosses and nothing merges with; toward the camera those
 * edges, and one where the rail ends over water, stand on the walls a span has, arched where stone stands in water or is raised, trestles in
 * timber. Elsewhere a pier stands near each corner, moved under the seam where an edge merges. A
 * seam corner belongs to the tile on its -x / -y side, so a block of pads stands on one grid of
 * piers.
 */
function padPlan(
  site: BridgeSite,
  joins: Joins,
  deck: Rect,
  water: boolean,
  faces: Faces,
  abutments: BridgePlan['abutments'],
  across: typeof ACROSS | typeof NARROW,
): BridgePlan {
  const open = site.open ?? [false, false, false, false],
    stone = site.material === 'stone',
    walls = [0, 1, 2, 3].map((d) => !joins[d] && !open[d] && !site.beside?.[d]),
    parapets: BridgePlan['parapets'] = [];
  // Walls along x run the whole edge; walls along y stop where they meet one.
  const inner = across.parapet;
  if (walls[N]) parapets.push({ x0: deck.x0, x1: deck.x1, y0: deck.y0, y1: -inner, near: false });
  if (walls[S]) parapets.push({ x0: deck.x0, x1: deck.x1, y0: inner, y1: deck.y1, near: true });
  const y0 = walls[N] ? -inner : deck.y0,
    y1 = walls[S] ? inner : deck.y1;
  if (walls[W]) parapets.push({ x0: deck.x0, x1: -inner, y0, y1, near: false });
  if (walls[E]) parapets.push({ x0: inner, x1: deck.x1, y0, y1, near: true });
  const skirts: BridgePlan['skirts'] = [];
  if (!stone || water || site.raised) {
    const w = stone ? across.support.arch : across.support.trestle;
    if (walls[S] || site.loose?.[S]) skirts.push({ axis: 1, w, run: faces.s ?? LONE });
    if (walls[E] || site.loose?.[E]) skirts.push({ axis: 0, w, run: faces.e ?? LONE });
  }
  const skirted = (axis: 0 | 1) => skirts.some((k) => k.axis === axis),
    piers: Rect[] = [],
    h = PAD_PIER[stone ? 'stone' : 'wood'];
  for (const sx of [-1, 1])
    for (const sy of [-1, 1]) {
      if ((sx < 0 && joins[W]) || (sy < 0 && joins[N])) continue;
      // the wall of a free edge carries the deck there
      if ((sx > 0 && skirted(0)) || (sy > 0 && skirted(1))) continue;
      const cx = sx > 0 && joins[E] ? 0.5 : sx * across.support.pier,
        cy = sy > 0 && joins[S] ? 0.5 : sy * across.support.pier;
      piers.push({ x0: cx - h, x1: cx + h, y0: cy - h, y1: cy + h });
    }
  const ends = { lo: false, hi: false };
  return {
    deck,
    parapets,
    piers,
    trestles: [],
    arches: [],
    blocks: [],
    run: LONE,
    skirts,
    abutments,
    ends,
    past: [null, null, null, null],
    seams: [false, false, false, false],
  };
}
