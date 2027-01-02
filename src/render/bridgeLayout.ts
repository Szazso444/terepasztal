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
import { tilePaths } from '../art/trackIllustrated';
import type { Vec2 } from '../engine/iso';
import { CLASS_N, type TrackClass, type TrackItem } from '../world/track';
import { unitDef, unitRailPaths, type SwitchForm, type UnitKind } from '../world/trackGeom';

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
/** The corners of a tile in offsets from its middle: corner `k` lies between edges `k` and `k + 1`. */
export const CORNERS: readonly Vec2[] = [
  { x: 0.5, y: -0.5 },
  { x: 0.5, y: 0.5 },
  { x: -0.5, y: 0.5 },
  { x: -0.5, y: -0.5 },
];
/** How far from the middle of every track something may stand on a wide deck, tiles. */
const ROOM = 0.68;
/** How far from the middle of a track its deck has to reach: over the ballast to the parapet, tiles. */
const NEEDED = 0.47;

/** The roads of a piece as they cross its tile, or this tile of it, in offsets from the tile's middle. */
export function piecePaths({ member, ...piece }: BridgePiece) {
  if (member === undefined) return tilePaths(piece, piece.rot);
  const kind = piece.kind as UnitKind,
    n = CLASS_N[piece.cls],
    own = unitDef(kind, n, piece.rot, piece.form).members[member];
  return unitRailPaths(kind, n, piece.rot, piece.form).map((points) => ({
    points: points.map((q) => ({ x: q.x - own.dx, y: q.y - own.dy })),
    cls: piece.cls,
  }));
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
  /** The corner (CORNERS) this pad goes without: its deck ends on the slant there (`trimmedDecks`). */
  cut?: number;
  /**
   * The slant bows out between its ends, as the camera sees one end of it and not its face: round in
   * stone, in timber with one bend (`trimmedDecks`).
   */
  bow?: Bow;
  /** Per edge, the class of the line on the deck across it where that is another one than its own. */
  mixes?: readonly (TrackClass | undefined)[];
  /**
   * Per edge (N, E, S, W) a line leaves the bridge by, whether on each side of it, toward -x or -y
   * and toward +x or +y, another line runs on beside it; none: on both sides (`trimmedDecks`).
   */
  flanks?: readonly (readonly [boolean, boolean] | null)[];
  /**
   * Per edge (N, E, S, W) of a platform with a railing, whether that ends at its end toward -x or -y
   * and at the other, with no wall there that goes on from it.
   */
  turns?: readonly (readonly [boolean, boolean] | null)[];
  /** Per edge (N, E, S, W) of a narrow deck, whether its railing ends toward +x or +y: with a post. */
  stops?: readonly boolean[];
  /** Per edge (N, E, S, W), whether one of `posts` stands where its railing starts, toward -x or -y. */
  bare?: readonly boolean[];
  /** A place on a wide deck far from every track (`trimmedDecks`), in offsets from its middle. */
  room?: Vec2;
  /** The posts this tile draws where walls meet at a corner or one ends in the open (`trimmedDecks`). */
  posts?: readonly Post[];
  /**
   * Per edge (N, E, S, W), how far below this deck the deck or the line across it lies at the start,
   * the middle and the end of the edge, world px, where the two part: no parapet stands there.
   */
  above?: readonly (readonly number[] | null)[];
  /**
   * Per edge (N, E, S, W), whether the same bridge goes on past one tile of land (`linkedDecks`):
   * its walls run on over that.
   */
  onward?: readonly boolean[];
  /**
   * Per edge (N, E, S, W), whether the rail on it ends there over open water: a bridge that is not
   * finished yet. No bank covers that end, so it shows its face.
   */
  loose?: readonly boolean[];
  /** Per edge (N, E, S, W), how far off its middle a road on this deck crosses it, tiles. */
  lane?: readonly number[];
}

/** A post at a corner of the walls, in offsets from its tile's middle; `near`: in front of the trains. */
export interface Post extends Vec2 {
  near: boolean;
  /** No deck lies before it: toward the camera it stands on the edge. */
  brink: boolean;
}
/**
 * World px two lines side by side may lie apart for the ballast to run down from one to the other;
 * past that a wall holds the higher one.
 */
export const BALLAST_FALL = 6.5;
/** Whether a slant bows out: round, or `bent` once in its middle, as boards and rails are straight. */
export type Bow = boolean | 'bent';
/** How far out a slant bows that the camera sees from its end, tiles. */
const BOW = 0.14;
/**
 * The slant of a pad without corner `cut`, `inset` tiles in from its deck's edge, as a line of
 * offsets from the tile's middle: straight, or bowed out as the track behind it turns.
 */
export function slantLine(cut: number, bow: Bow = false, inset = 0): Vec2[] {
  const c = CORNERS[cut],
    [a, b] = [CORNERS[(cut + 3) % 4], CORNERS[(cut + 1) % 4]];
  return (bow === 'bent' ? [0, 0.5, 1] : bow ? [0, 0.25, 0.5, 0.75, 1] : [0, 1]).map((k) => {
    const out = (4 * k * (1 - k) * (bow ? BOW : 0) - inset) * Math.SQRT2;
    return { x: a.x + (b.x - a.x) * k + c.x * out, y: a.y + (b.y - a.y) * k + c.y * out };
  });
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
    /** How far the deck across edge `d` stands over this one; null: level, or none that belongs to it. */
    const step = [N, E, S, W].map((d) => {
      const x = s.x + DX[d],
        n = x >= 0 && x < w ? at.get((s.y + DY[d]) * w + x) : undefined;
      if (!n || d % 2 === s.axis || n.axis !== s.axis || n.material !== s.material) return null;
      const own = edgeHeights(s, d),
        rise = edgeHeights(n, (d + 2) % 4).map((h, i) => h - own[i]);
      for (const up of [1, -1])
        if (rise.every((h) => h * up >= -MEET) && rise.some((h) => h * up > MEET))
          return { up, rise };
      return null;
    });
    return step.some((u) => u)
      ? {
          ...s,
          below: step.map((u) => !!u && u.up > 0),
          above: step.map((u, d) =>
            u ? (u.up < 0 ? u.rise.map((h) => Math.max(0, -h)) : null) : (s.above?.[d] ?? null),
          ),
        }
      : s;
  });
}

/**
 * The decks a bridge needs for its tracks: a wide piece owns the whole square of its tiles, but a
 * tile no track comes near to (NEEDED) has no deck, and one whose track keeps clear of a free corner
 * ends on the slant there (`cut`), so that a deck follows its curves. Fills in the posts of its walls
 * too: one at each corner of them, whichever tiles they belong to, and one where a wall ends in the open.
 */
export function trimmedDecks<S extends BridgeSite>(sites: readonly S[], w: number): S[] {
  const at = new Map(sites.map((s) => [s.y * w + s.x, s])),
    find = (x: number, y: number) => (x >= 0 && x < w ? at.get(y * w + x) : undefined),
    /** A wide piece's tile, under it alone. */
    part = (s: S) => s.axis === null && !s.narrow && s.piece?.member !== undefined,
    lines = new Map<S, Vec2[][]>(),
    linesOf = (s: S) => {
      let own = lines.get(s);
      if (!own) lines.set(s, (own = piecePaths(s.piece!).map((q) => q.points)));
      return own;
    },
    GRID = 8,
    cuts = new Map<S, boolean[]>(),
    rooms = new Map<S, Vec2 & { far: number }>();
  const kept = sites.filter((s) => {
    if (!part(s)) return true;
    const segments: [Vec2, Vec2][] = [];
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const n = find(s.x + dx, s.y + dy);
        if (!n || (n.axis === null && !n.piece)) continue;
        for (const line of n.axis === null ? linesOf(n) : [THROUGH[n.axis]])
          for (let i = 1; i < line.length; i++)
            segments.push([
              { x: line[i - 1].x + dx, y: line[i - 1].y + dy },
              { x: line[i].x + dx, y: line[i].y + dy },
            ]);
      }
    const free = [true, true, true, true];
    let any = false,
      room = { x: 0, y: 0, far: ROOM };
    for (let i = 0; i <= GRID; i++)
      for (let j = 0; j <= GRID; j++) {
        const q = { x: i / GRID - 0.5, y: j / GRID - 0.5 },
          far = Math.min(...segments.map(([a, b]) => distance(q, a, b)));
        if (far > room.far && Math.max(Math.abs(q.x), Math.abs(q.y)) < 0.3) room = { ...q, far };
        if (far >= NEEDED) continue;
        any = true;
        CORNERS.forEach((c, k) => {
          if (q.x * c.x + q.y * c.y > 1e-6) free[k] = false;
        });
      }
    if (any) cuts.set(s, free);
    if (room.far > ROOM) rooms.set(s, room);
    return any;
  });
  // A bare tile between others is filled again: a whole deck where three of its edges meet one, half
  // a deck in the crook of two, so that the slants run on over it.
  const has = new Set(kept);
  kept.push(
    ...sites.filter((s) => {
      if (has.has(s)) return false;
      const bare = [N, E, S, W].map((d) => !has.has(find(s.x + DX[d], s.y + DY[d])!)),
        free = bare.filter(Boolean).length;
      if (free < 2) return true;
      const k = bare.findIndex((f, k) => f && bare[(k + 1) % 4]);
      if (k < 0 || free > 2) return false;
      cuts.set(
        s,
        CORNERS.map((_, i) => i === k),
      );
      return true;
    }),
  );
  const joins = bridgeJoins(kept, w),
    joinsOf = (s: S) => joins.get(s.y * w + s.x)!,
    on = new Map(kept.map((s) => [s.y * w + s.x, s])),
    walls = (s: S) =>
      [N, E, S, W].map(
        (d) =>
          (s.axis === null || d % 2 !== s.axis) &&
          !joinsOf(s)[d] &&
          !(s.axis === null && s.open?.[d]) &&
          !s.beside?.[d] &&
          !s.below?.[d] &&
          !s.above?.[d],
      ),
    cutOf = (s: S) => {
      const free = cuts.get(s);
      if (!free) return undefined;
      const wall = walls(s),
        k = free.findIndex((f, k) => f && wall[k] && wall[(k + 1) % 4]);
      return k < 0 ? undefined : k;
    },
    cut = new Map(kept.map((s) => [s, cutOf(s)])),
    /** The edges of a site with a railing along them. */
    railed = (s: S) => {
      const k = cut.get(s);
      return walls(s).map((r, d) => r && !(k !== undefined && (d === k || d === (k + 1) % 4)));
    };
  /** Whether a line leaves the bridge over edge `d` of `s`. */
  const ashore = (s: S, d: number) =>
    !joinsOf(s)[d] && !s.loose?.[d] && (s.open ? s.open[d] : s.axis !== null && d % 2 === s.axis);
  // the walls that end at each corner of the map's tiles, each with the direction in from its deck's edge
  const ends = new Map<string, WallEnd<S>[]>(),
    corner = (s: S, k: number) => ({ x: s.x + CORNERS[k % 4].x, y: s.y + CORNERS[k % 4].y }),
    name = (q: Vec2) => `${q.x},${q.y}`,
    ending = (s: S, from: number, to: number, inward: Vec2, edge: number | null) => {
      for (const [k, other] of [
        [from, to],
        [to, from],
      ]) {
        const [a, b] = [corner(s, k), corner(s, other)],
          at = name(a);
        ends.set(at, [...(ends.get(at) ?? []), { s, k: k % 4, a, b, inward, edge }]);
      }
    };
  for (const s of kept) {
    if (s.narrow) continue;
    railed(s).forEach((r, d) => r && ending(s, d + 3, d, { x: -DX[d], y: -DY[d] }, d));
    const k = cut.get(s);
    if (k !== undefined) {
      const c = CORNERS[k];
      ending(s, k + 3, k + 1, { x: -c.x * Math.SQRT2, y: -c.y * Math.SQRT2 }, null);
    }
  }
  const posts = new Map<S, Post[]>(),
    posted = new Set<string>(),
    straight = new Set<string>();
  for (const [at, all] of ends) {
    const left = [...all];
    while (left.length) {
      const one = left.shift()!,
        same = left.findIndex((e) => e.s === one.s),
        two = left.length ? left.splice(Math.max(0, same), 1)[0] : null,
        turn = two ? one.inward.x * two.inward.x + one.inward.y * two.inward.y : 0;
      if (two && turn > 0.99) {
        if (one.edge === null && two.edge === null) straight.add(at);
        // one wall runs on: only the rails of a slant want a post there
        if (one.edge !== null || two.edge !== null || one.s.material === 'stone') continue;
      }
      if (!two && pillared(one, joinsOf(one.s))) continue;
      // where the middles of the two walls cross, or just inside the end of the one
      const d = (ACROSS.deck - ACROSS.parapet) / 2,
        len = Math.hypot(one.b.x - one.a.x, one.b.y - one.a.y),
        sum =
          two && turn > -0.99
            ? {
                x: (one.inward.x + two.inward.x) / (1 + turn),
                y: (one.inward.y + two.inward.y) / (1 + turn),
              }
            : {
                x: one.inward.x + ((one.b.x - one.a.x) / len) * 1.5,
                y: one.inward.y + ((one.b.y - one.a.y) / len) * 1.5,
              },
        // drawn with the wall nearest to the camera, over both
        near = (e: WallEnd<S>) =>
          e.edge === null ? cut.get(e.s) === 1 : e.edge === E || e.edge === S,
        rank = (e: WallEnd<S>) => (near(e) ? 1e6 : 0) + e.s.x + e.s.y,
        own = two && rank(two) > rank(one) ? two : one,
        before = on.get(Math.round(one.a.y + 0.25) * w + Math.round(one.a.x + 0.25));
      posted.add(at);
      posts.set(own.s, [
        ...(posts.get(own.s) ?? []),
        {
          x: one.a.x + sum.x * d - own.s.x,
          y: one.a.y + sum.y * d - own.s.y,
          near: near(own),
          brink: !before || cut.get(before) === 3,
        },
      ]);
    }
  }
  // one place to a deck for something to stand on, the widest of those near each other
  const stands = new Set<S>();
  for (const s of [...rooms.keys()].sort((a, b) => rooms.get(b)!.far - rooms.get(a)!.far))
    if (
      cut.get(s) === undefined &&
      ![...stands].some((o) => Math.abs(o.x - s.x) < 3 && Math.abs(o.y - s.y) < 3)
    )
      stands.add(s);
  return kept.map((s) => {
    const k = cut.get(s),
      own = posts.get(s),
      rails = railed(s),
      more: Partial<BridgeSite> = {};
    if (s.narrow) {
      const stops = rails.map((r, d) => {
        const on1 = d % 2 ? S : E;
        if (!r || (s.axis !== null && !joinsOf(s)[on1])) return false;
        if (!joinsOf(s)[on1]) return d % 2 === 0;
        return !railed(on.get((s.y + DY[on1]) * w + s.x + DX[on1])!)[d];
      });
      if (stops.includes(true)) more.stops = stops;
    }
    if (k !== undefined) {
      more.cut = k;
      // seen from its end, and no other slant runs on from it
      if (k % 2 === 0 && ![k + 3, k + 1].some((c) => straight.has(name(corner(s, c)))))
        more.bow = s.material === 'stone' ? true : 'bent';
    }
    if (stands.has(s)) more.room = { x: rooms.get(s)!.x, y: rooms.get(s)!.y };
    if (own) more.posts = own;
    // (where a railing starts: at the corner toward -x or -y)
    const bare = rails.map(
      (r, d) => r && !s.narrow && posted.has(name(corner(s, [3, 0, 2, 3][d]))),
    );
    if (bare.includes(true)) more.bare = bare;
    const mixes = DX.map((dx, d) => {
      const line = on.get((s.y + DY[d]) * w + s.x + dx)?.line;
      return s.line && line !== s.line ? line : undefined;
    });
    if (mixes.some(Boolean)) more.mixes = mixes;
    const flanks = [N, E, S, W].map((k) =>
      ashore(s, k)
        ? ((k % 2 ? [N, S] : [W, E]).map((d) => {
            const o = on.get((s.y + DY[d]) * w + s.x + DX[d]);
            // (one whose bridge ends later runs on beside it on its deck)
            return !o || joinsOf(o)[k] || ashore(o, k) || !!s.beside?.[d];
          }) as [boolean, boolean])
        : null,
    );
    if (flanks.some((f) => f?.includes(false))) more.flanks = flanks;
    if (s.axis === null && rails.includes(true))
      more.turns = rails.map((r, d) =>
        r
          ? ((d % 2 ? [N, S] : [W, E]).map((e) => {
              const o = on.get((s.y + DY[e]) * w + s.x + DX[e]);
              return !rails[e] && !(o && joinsOf(s)[e] && railed(o)[d]);
            }) as [boolean, boolean])
          : null,
      );
    return Object.keys(more).length ? { ...s, ...more } : s;
  });
}
/** An end of a wall at a tile's corner `k` (`a`), its other end `b`, along `edge` or a slant (null). */
interface WallEnd<S> {
  s: S;
  k: number;
  a: Vec2;
  b: Vec2;
  /** Square to it, toward its deck. */
  inward: Vec2;
  edge: number | null;
}
/** Whether the pillar of a bridge's end closes this end of a wall. */
function pillared({ s, k, edge }: WallEnd<BridgeSite>, joins: Joins) {
  if (edge === null) return false;
  // the other edge of the tile at that corner
  const d = edge === k ? (k + 1) % 4 : k;
  return !joins[d] && (s.axis !== null || (!!s.open?.[d] && !s.loose?.[d]));
}
/** The middle of a straight line across a tile, by its axis. */
const THROUGH: readonly Vec2[][] = [
  [
    { x: 0, y: -0.5 },
    { x: 0, y: 0.5 },
  ],
  [
    { x: -0.5, y: 0 },
    { x: 0.5, y: 0 },
  ],
];
/** How far `q` lies from the stretch from `a` to `b`. */
function distance(q: Vec2, a: Vec2, b: Vec2) {
  const [u, v] = [b.x - a.x, b.y - a.y],
    k = Math.max(0, Math.min(1, ((q.x - a.x) * u + (q.y - a.y) * v) / (u * u + v * v || 1)));
  return Math.hypot(q.x - a.x - k * u, q.y - a.y - k * v);
}

/** `sites` with `onward` filled in: spans whose line comes to the next one after a tile of land. */
export function linkedDecks<S extends BridgeSite>(sites: readonly S[], w: number): S[] {
  const at = new Map(sites.map((s) => [s.y * w + s.x, s])),
    find = (x: number, y: number) => (x >= 0 && x < w ? at.get(y * w + x) : undefined);
  return sites.map((s) => {
    if (s.axis === null) return s;
    const onward = [N, E, S, W].map((d) => {
      if (d % 2 !== s.axis || !s.open?.[d] || s.loose?.[d]) return false;
      const n = find(s.x + 2 * DX[d], s.y + 2 * DY[d]);
      return (
        !!n &&
        !find(s.x + DX[d], s.y + DY[d]) &&
        n.axis === s.axis &&
        n.material === s.material &&
        n.carries === s.carries &&
        !!n.narrow === !!s.narrow &&
        !!n.open?.[(d + 2) % 4] &&
        [...edgeHeights(s, d), ...edgeHeights(n, (d + 2) % 4)].every(
          (h, _, all) => Math.abs(h - all[0]) <= MEET,
        )
      );
    });
    return onward.includes(true) ? { ...s, onward } : s;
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
        return (
          !!s &&
          s.axis !== (side === 's' ? 0 : 1) &&
          // a slant takes its edges' walls
          !(s.cut === 1 || s.cut === (side === 's' ? 2 : 0))
        );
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
export interface Parapet extends Rect {
  near: boolean;
  /**
   * No parapet, as a lower deck or line lies beside it: a `beam` or a course of stones keeps the
   * deck's edge, ballast runs down the `slope`, or a retaining `wall` holds it.
   */
  kerb?: 'beam' | 'slope' | 'wall';
  /** How far below that one lies at the start, the middle and the end of it, world px. */
  fall?: readonly number[];
  /** A railing with a post at its +x or +y end too (`BridgeSite.stops`). */
  stop?: boolean;
  /** A railing whose first post is one of the bridge's corners' (`BridgeSite.bare`). */
  bare?: boolean;
}
export interface BridgePlan {
  /** The deck slab: the whole tile, less what a narrow deck pulls in on its free edges. */
  deck: Rect;
  /** The corner (CORNERS) a pad's deck goes without: it ends on the slant from edge to edge. */
  cut?: number;
  /** That slant is bowed out (`slantLine`). */
  bow?: Bow;
  /** Low walls on the deck's free edges; `near` ones (the +x and +y sides) draw over trains. */
  parapets: Parapet[];
  /** The posts at the corners of those walls. */
  posts: readonly Post[];
  /** Per edge (N, E, S, W), whether the bridge ends there: no tile it merges with lies across it. */
  free: readonly boolean[];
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
/** The same under narrow gauge: as wide as lets both rails show over the parapet before them. */
export const NARROW = {
  deck: 0.4,
  parapet: 0.34,
  support: { pier: 0.29, trestle: 0.34, arch: 0.34 },
} as const;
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
    edge = (d: number, along: boolean) =>
      // under a higher deck it runs on to the wall of that one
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
      posts: site.posts ?? [],
      free: joins.map((j) => !j),
      piers: [],
      trestles: [],
      arches: [],
      blocks: [],
      run,
      skirts: [],
      abutments,
      past,
      ends: { lo: !joins[axis === 1 ? W : N], hi: !joins[axis === 1 ? E : S] },
    };
  const side = across.deck,
    wall = across.parapet;
  const walled = (d: number) => !joins[d] && !site.beside?.[d] && !site.below?.[d];
  const kerb = (d: number): Partial<Parapet> => {
    const fall = site.above?.[d],
      ballast = stone && !!site.line && site.carries !== 'road';
    return {
      ...(fall
        ? { kerb: !ballast ? 'beam' : Math.max(...fall) > BALLAST_FALL ? 'wall' : 'slope', fall }
        : {}),
      ...railing(site, d),
    };
  };
  if (walled(far))
    plan.parapets.push({ ...spanRect(axis, -0.5, 0.5, -side, -wall), near: false, ...kerb(far) });
  if (walled(near))
    plan.parapets.push({ ...spanRect(axis, -0.5, 0.5, wall, side), near: true, ...kerb(near) });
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

/** The posts of the railing along edge `d`. */
const railing = (site: BridgeSite, d: number): Partial<Parapet> => ({
  ...(site.stops?.[d] ? { stop: true } : {}),
  ...(site.bare?.[d] ? { bare: true } : {}),
});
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
    cut = site.cut,
    walls = [0, 1, 2, 3].map(
      (d) =>
        !joins[d] &&
        !open[d] &&
        !site.beside?.[d] &&
        !(cut !== undefined && (d === cut || d === (cut + 1) % 4)),
    ),
    stop = (d: number) => railing(site, d),
    parapets: BridgePlan['parapets'] = [];
  // Walls along x run the whole edge; walls along y stop where they meet one.
  const inner = across.parapet;
  if (walls[N])
    parapets.push({ x0: deck.x0, x1: deck.x1, y0: deck.y0, y1: -inner, near: false, ...stop(N) });
  if (walls[S])
    parapets.push({ x0: deck.x0, x1: deck.x1, y0: inner, y1: deck.y1, near: true, ...stop(S) });
  const y0 = walls[N] ? -inner : deck.y0,
    y1 = walls[S] ? inner : deck.y1;
  if (walls[W]) parapets.push({ x0: deck.x0, x1: -inner, y0, y1, near: false, ...stop(W) });
  if (walls[E]) parapets.push({ x0: inner, x1: deck.x1, y0, y1, near: true, ...stop(E) });
  const skirts: BridgePlan['skirts'] = [];
  if (!stone || water || site.raised) {
    const w = stone ? across.support.arch : across.support.trestle;
    if (walls[S] || site.loose?.[S]) skirts.push({ axis: 1, w, run: faces.s ?? LONE });
    if (walls[E] || site.loose?.[E]) skirts.push({ axis: 0, w, run: faces.e ?? LONE });
  }
  const skirted = (axis: 0 | 1) => skirts.some((k) => k.axis === axis),
    piers: Rect[] = [],
    h = PAD_PIER[stone ? 'stone' : 'wood'];
  // (the slant that faces the camera stands on a wall or posts of its own)
  for (const sx of cut === 1 ? [] : [-1, 1])
    for (const sy of [-1, 1]) {
      if ((sx < 0 && joins[W]) || (sy < 0 && joins[N])) continue;
      if (cut !== undefined && CORNERS[cut].x * sx > 0 && CORNERS[cut].y * sy > 0) continue;
      // the wall of a free edge carries the deck there
      if ((sx > 0 && skirted(0)) || (sy > 0 && skirted(1))) continue;
      // nothing of it would show under the middle of a stone platform but a foot behind an arch
      if (stone && sx > 0 && sy > 0 && joins[E] && joins[S]) continue;
      const cx = sx > 0 && joins[E] ? 0.5 : sx * across.support.pier,
        cy = sy > 0 && joins[S] ? 0.5 : sy * across.support.pier;
      piers.push({ x0: cx - h, x1: cx + h, y0: cy - h, y1: cy + h });
    }
  const ends = { lo: false, hi: false };
  return {
    deck,
    ...(cut === undefined ? {} : { cut, ...(site.bow ? { bow: site.bow } : {}) }),
    parapets,
    posts: site.posts ?? [],
    free: joins.map((j) => !j),
    piers,
    trestles: [],
    arches: [],
    blocks: [],
    run: LONE,
    skirts,
    abutments,
    ends,
    past: [null, null, null, null],
  };
}
