import { Dir, opposite, type Vec2 } from '../engine/iso';

/** Edge midpoints in tile space relative to the tile centre. */
export const EDGE_MID: Record<Dir, Vec2> = {
  [Dir.N]: { x: 0, y: -0.5 },
  [Dir.E]: { x: 0.5, y: 0 },
  [Dir.S]: { x: 0, y: 0.5 },
  [Dir.W]: { x: -0.5, y: 0 },
};

export function isCurveLink(a: Dir, b: Dir) {
  return (a + 2) % 4 !== b;
}

/** Length in tile units of a one-tile link path. */
export function linkLength(a: Dir, b: Dir) {
  return isCurveLink(a, b) ? Math.PI / 4 : 1;
}

/**
 * Sample the path through a single tile from edge a to edge b (tile-space, relative to the tile
 * centre). Straights are a line through the centre; curves are quarter circles of radius 0.5
 * around the shared corner.
 */
export function linkPoints(a: Dir, b: Dir, samples = 8): Vec2[] {
  const A = EDGE_MID[a];
  const B = EDGE_MID[b];
  const out: Vec2[] = [];
  if (!isCurveLink(a, b)) {
    for (let i = 0; i <= samples; i++) {
      const t = i / samples;
      out.push({ x: A.x + (B.x - A.x) * t, y: A.y + (B.y - A.y) * t });
    }
    return out;
  }
  const corner = { x: A.x + B.x, y: A.y + B.y };
  const a0 = Math.atan2(A.y - corner.y, A.x - corner.x);
  let a1 = Math.atan2(B.y - corner.y, B.x - corner.x);
  let d = a1 - a0;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  a1 = a0 + d;
  for (let i = 0; i <= samples; i++) {
    const t = a0 + (a1 - a0) * (i / samples);
    out.push({ x: corner.x + 0.5 * Math.cos(t), y: corner.y + 0.5 * Math.sin(t) });
  }
  return out;
}

/**
 * Speed factor on a curve of radius R (tiles): `min(1, k * sqrt(R))`. `k` is expressed through the
 * regular-curve factor so the existing tuning value keeps its meaning: R = 0.5 gives exactly
 * `curveSpeed`, R = 1.5 gives about 0.95, straights 1.
 */
export function curveFactor(radius: number | null, curveSpeed: number) {
  if (radius === null) return 1;
  return Math.min(1, curveSpeed * Math.sqrt(2 * radius));
}

// ---------------------------------------------------------------------------- multi-tile pieces

/** One way through one tile of a multi-tile piece. */
export interface MemberLink {
  in: Dir;
  out: Dir;
  /** tile-relative points from the `in` edge to the `out` edge */
  pts: Vec2[];
  len: number;
  radius: number | null;
  /** index into UnitDef.routes */
  route: number;
}
export interface UnitMember {
  dx: number;
  dy: number;
  links: MemberLink[];
  /** no rail runs within RAIL_CLEARANCE of this tile: the block reserves it, but it may be built on */
  clear: boolean;
}

/**
 * How far (tiles) the rail itself reaches either side of its centre line: half the longest
 * sleeper (Trunk Line, 0.51) plus a sliver. A member tile no route comes this close to is clear.
 */
export const RAIL_CLEARANCE = 0.26;

/** Distance from a point to the square of the tile centred on (tx, ty). */
function toTile(p: Vec2, tx: number, ty: number) {
  return Math.hypot(Math.max(Math.abs(p.x - tx) - 0.5, 0), Math.max(Math.abs(p.y - ty) - 0.5, 0));
}
export interface UnitDef {
  n: number;
  /** block size in tiles after rotation; members run row by row, index `dy * w + dx` */
  w: number;
  h: number;
  members: UnitMember[];
  /** every route, entry to exit: its member index sequence and its whole line (block coordinates) */
  routes: { members: number[]; length: number; diverging: boolean; pts: Vec2[] }[];
}

const unitCache = new Map<string, UnitDef>();

/** Pieces that span several tiles: a curve, a switch or a three-way switch. */
export type UnitKind = 'curve' | 'switch' | 'switch3';

/**
 * Which way a switch's diverging lane is laid: `turn` leaves through the side of the block,
 * `parallel` bends back into an S and leaves through the far end, one track over, and `join<d>`
 * is half of an S to a switch that faces this one on a line `d` tiles over: it leaves through the
 * far end on the slant and runs straight into the other's lane, which is laid the same way. On
 * lines closer than the switch is wide (`isNear`) the block is only as wide as its half of the S,
 * so that the other line runs past it.
 */
export type SwitchForm = 'turn' | 'parallel' | JoinForm;
export type JoinForm = `join${number}`;

/** How many tiles apart the lines of a `join` form lie; null for the other forms. */
export function joinSpan(form: SwitchForm | undefined): number | null {
  return form?.startsWith('join') ? Number(form.slice(4)) : null;
}
/**
 * The line distances at which two facing switches of block size `n` join by a `join` form: every one
 * from neighbouring lines up to `2n - 2`. At `2n - 1` and more the two turns meet as they are.
 */
export function joinSpans(n: number): number[] {
  return Array.from({ length: 2 * n - 2 }, (_, i) => i + 1);
}
/**
 * Is this the form of a switch on a line closer to the next one than the switch is wide? Its block
 * is narrow. The switch is laid in it and stays so, while the other forms come and go with the track
 * around it.
 */
export function isNear(n: number, form: SwitchForm | undefined): boolean {
  const d = joinSpan(form);
  return d !== null && d < n;
}
/** The tiles between the toes of two joined switches along their lines, both ends counted. */
const joinLength = (n: number, d: number) => (d < n && d % 2 ? 2 * n - 1 : 2 * n);

/** Block size at rotation 0: a three-way switch is `2n - 1` wide and `n` deep, the rest `n × n`. */
export function unitSize(
  kind: UnitKind,
  n: number,
  form: SwitchForm = 'turn',
): { w: number; h: number } {
  if (kind === 'switch' && isNear(n, form)) return { w: Math.floor(joinSpan(form)! / 2) + 1, h: n };
  return kind === 'switch3' ? { w: 2 * n - 1, h: n } : { w: n, h: n };
}
/** From a block's own coordinates at rotation 0 to those it has turned to `rot`, both from its anchor. */
function turned(base: { w: number; h: number }, rot: number, mirror: boolean) {
  return (p: Vec2): Vec2 => {
    let x = mirror ? base.w - 1 - p.x : p.x;
    let y = p.y;
    let w = base.w;
    let h = base.h;
    for (let s = 0; s < rot % 4; s++) {
      const rx = x - (w - 1) / 2;
      const ry = y - (h - 1) / 2;
      x = -ry + (h - 1) / 2;
      y = rx + (w - 1) / 2;
      [w, h] = [h, w];
    }
    return { x, y };
  };
}
const switchFrame = (n: number, rot: number, form: SwitchForm) =>
  turned(unitSize('switch', n, form), rot, rot >= 4);
/**
 * Where the switch stands that faces one of block size `n` and rotation `rot` over `d` tiles: the
 * offset of its anchor, and its rotation. Their blocks touch end to end along the lines; on lines an
 * odd number of tiles apart and closer than the block is wide they touch side by side.
 */
export function facingSwitch(n: number, rot: number, d: number) {
  const form: SwitchForm = `join${d}`,
    other = ((rot + 2) % 4) + (rot >= 4 ? 4 : 0),
    toe = switchFrame(n, rot, form)({ x: d, y: joinLength(n, d) - 1 }),
    own = switchFrame(n, other, form)({ x: 0, y: 0 });
  return { dx: toe.x - own.x, dy: toe.y - own.y, rot: other };
}
/**
 * From the anchor of a switch `n` wide to the anchor of the same switch in the narrow block of
 * `join<d>`, on the same line with its toe on the same tile.
 */
export function nearAnchor(n: number, rot: number, d: number) {
  const wide = switchFrame(n, rot, 'turn')({ x: 0, y: 0 }),
    near = switchFrame(n, rot, `join${d}`)({ x: 0, y: 0 });
  return { dx: wide.x - near.x, dy: wide.y - near.y };
}
/** How many tiles a tile of a switch's full block lies from the switch's own line. */
export function tilesOffLine(n: number, rot: number, dx: number, dy: number) {
  const toe = switchFrame(n, rot, 'turn')({ x: 0, y: 0 });
  return Math.abs(rot % 2 ? dy - toe.y : dx - toe.x);
}

/**
 * Geometry of a curve or switch block (`n × n`; a three-way switch is `2n - 1` wide by `n` deep).
 * Rotation 0 enters the anchor row from the north; the curve leaves eastward with radius `n - 0.5`
 * centred on the block corner, the switch also runs straight through to the south. Switch
 * rotations 4..7 are the mirror family (diverging west). A `parallel` switch's diverging lane is an
 * S ending at the south edge of tile (1, n-1), a `join` switch's the first half of a longer one
 * (`joinLeg`). A three-way switch enters the middle column and
 * runs straight (route 0), turns east (route 1) or west (route 2); its top corners stay empty.
 * Rotating turns the block about its centre and swaps its width and depth, the anchor staying the
 * top-left tile. Every route is sampled densely, then clipped to the tiles it crosses so each
 * member tile gets its own polyline and edge pair.
 */
export function unitDef(
  kind: UnitKind,
  n: number,
  rot: number,
  form: SwitchForm = 'turn',
): UnitDef {
  const key = `${kind}:${n}:${rot}:${kind === 'switch' ? form : 'turn'}`;
  const hit = unitCache.get(key);
  if (hit) return hit;
  const R = n - 0.5;
  const base = unitSize(kind, n, form);
  const steps = rot % 4;
  const xf = turned(base, rot, kind === 'switch' && rot >= 4);
  const odd = steps % 2 === 1;
  const W = odd ? base.h : base.w;
  const H = odd ? base.w : base.h;
  const SAMPLES = 96;
  const routes: { pts: Vec2[]; radius: number | null; diverging: boolean }[] = [];
  /** the quarter circle of a turn leaving column `x0`, `side` 1 eastward and -1 westward */
  const arcFrom = (x0: number, side: 1 | -1) => {
    const out: Vec2[] = [];
    for (let i = 0; i <= SAMPLES; i++) {
      const t = Math.PI - (Math.PI / 2) * (i / SAMPLES);
      out.push(xf({ x: x0 + side * (n - 0.5 + R * Math.cos(t)), y: -0.5 + R * Math.sin(t) }));
    }
    return out;
  };
  const straightFrom = (x0: number) => {
    const out: Vec2[] = [];
    for (let i = 0; i <= SAMPLES; i++) out.push(xf({ x: x0, y: -0.5 + n * (i / SAMPLES) }));
    return out;
  };
  if (kind === 'switch3') {
    const x0 = n - 1;
    routes.push({ pts: straightFrom(x0), radius: null, diverging: false });
    routes.push({ pts: arcFrom(x0, 1), radius: R, diverging: true });
    routes.push({ pts: arcFrom(x0, -1), radius: R, diverging: true });
  } else if (kind === 'switch') {
    routes.push({ pts: straightFrom(0), radius: null, diverging: false });
    if (form === 'parallel') {
      const s = sCurve(n);
      routes.push({ pts: s.pts.map(xf), radius: s.radius, diverging: true });
    } else if (joinSpan(form) !== null) {
      const leg = joinLeg(n, joinSpan(form)!, steps < 2);
      routes.push({ pts: leg.pts.map(xf), radius: leg.radius, diverging: true });
    } else routes.push({ pts: arcFrom(0, 1), radius: R, diverging: true });
  } else routes.push({ pts: arcFrom(0, 1), radius: R, diverging: false });

  const members: UnitMember[] = [];
  for (let dy = 0; dy < H; dy++)
    for (let dx = 0; dx < W; dx++) members.push({ dx, dy, links: [], clear: false });
  const memberIndex = (dx: number, dy: number) => dy * W + dx;
  const def: UnitDef = { n, w: W, h: H, members, routes: [] };
  routes.forEach((r, ri) => {
    const clipped = clipRoute(r.pts);
    const seq: number[] = [];
    let length = 0;
    for (const ct of clipped) {
      const mi = memberIndex(ct.tx, ct.ty);
      let len = 0;
      for (let i = 1; i < ct.pts.length; i++)
        len += Math.hypot(ct.pts[i].x - ct.pts[i - 1].x, ct.pts[i].y - ct.pts[i - 1].y);
      members[mi].links.push({
        in: ct.in,
        out: ct.out,
        pts: ct.pts.map((p) => ({ x: p.x - ct.tx, y: p.y - ct.ty })),
        len,
        radius: r.radius,
        route: ri,
      });
      seq.push(mi);
      length += len;
    }
    def.routes.push({ members: seq, length, diverging: r.diverging, pts: r.pts });
  });
  for (const m of members)
    m.clear =
      !m.links.length &&
      routes.every((r) => r.pts.every((p) => toTile(p, m.dx, m.dy) >= RAIL_CLEARANCE));
  unitCache.set(key, def);
  return def;
}

/**
 * An S from the anchor's north edge (0, -0.5) heading south to (1, n - 0.5) heading south: two
 * reverse arcs of one radius meeting at the block centre, one track over in n tiles. With
 * R(1 − cos θ) = 0.5 and R sin θ = n/2, R = n²/4 + 1/4 (1.25 for a 2×2 block).
 */
function sCurve(n: number): { pts: Vec2[]; radius: number } {
  const half = n / 2;
  const R = half * half + 0.25;
  const theta = Math.asin(half / R);
  const HALF = 48;
  const first: Vec2[] = [];
  for (let i = 0; i <= HALF; i++) {
    const a = theta * (i / HALF);
    first.push({ x: R - R * Math.cos(a), y: -0.5 + R * Math.sin(a) });
  }
  // the second arc is the first turned half round the block centre
  const mid = { x: 0.5, y: (n - 1) / 2 };
  const second = first
    .slice(0, -1)
    .reverse()
    .map((p) => ({ x: 2 * mid.x - p.x, y: 2 * mid.y - p.y }));
  return { pts: [...first, ...second], radius: R };
}

/** How far (tiles) a `join` lane over an odd span keeps off the corner its middle would run through. */
const OFF_CORNER = 0.01;

/**
 * Half the S between two facing switches on lines `d` apart, their blocks end to end: from the
 * anchor's north edge heading south, one arc to the middle of the S, on the block's far edge, where
 * the other switch's half takes over in the same direction. Over 2n tiles, two arcs of one radius
 * give tan(θ/2) = d/2n and R sin θ = n. With an odd `d` the middle is a tile corner, so the two
 * halves meet a hair beside it: `long` says on which side, and the two of a pair differ. Closer than
 * the block is wide an odd S is one tile shorter instead: its middle lies on the edge between two
 * tiles side by side, and neither half needs a tile of the other's line.
 */
function joinLeg(n: number, d: number, long: boolean): { pts: Vec2[]; radius: number } {
  const half = joinLength(n, d) / 2;
  const theta = 2 * Math.atan(d / (2 * half));
  const R = half / Math.sin(theta);
  const corner = d % 2 === 1 && Number.isInteger(half);
  const reach = corner ? 1 + ((long ? 1 : -1) * OFF_CORNER * 2) / d : 1;
  const STEPS = 96;
  const pts = Array.from({ length: STEPS + 1 }, (_, i) => {
    const a = theta * (i / STEPS);
    return { x: (R - R * Math.cos(a)) * reach, y: -0.5 + R * Math.sin(a) };
  });
  // exactly on the edge, as the tile across it starts there
  pts[STEPS].y = half - 0.5;
  if (!corner) pts[STEPS].x = d / 2;
  return { pts, radius: R };
}

interface ClippedTile {
  tx: number;
  ty: number;
  in: Dir;
  out: Dir;
  pts: Vec2[];
}

/** Split a dense polyline (block coordinates, tile centres at integers) into per-tile runs. */
function clipRoute(pts: Vec2[]): ClippedTile[] {
  const out: ClippedTile[] = [];
  const mid = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
  let tx = Math.round(mid.x);
  let ty = Math.round(mid.y);
  let cur: ClippedTile = { tx, ty, in: edgeOf(pts[0], tx, ty), out: Dir.N, pts: [pts[0]] };
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    // bias the rounding towards the previous point so points on an edge stay in the tile they came from
    const bx = Math.round(b.x + (a.x - b.x) * 1e-6);
    const by = Math.round(b.y + (a.y - b.y) * 1e-6);
    if (bx === tx && by === ty) {
      cur.pts.push(b);
      continue;
    }
    // crossing into a neighbouring tile: handle one axis at a time
    let p = a;
    while (bx !== tx || by !== ty) {
      let d: Dir;
      let q: Vec2;
      if (bx !== tx) {
        const edge = bx > tx ? tx + 0.5 : tx - 0.5;
        const t = (edge - p.x) / (b.x - p.x);
        q = { x: edge, y: p.y + (b.y - p.y) * t };
        d = bx > tx ? Dir.E : Dir.W;
      } else {
        const edge = by > ty ? ty + 0.5 : ty - 0.5;
        const t = (edge - p.y) / (b.y - p.y);
        q = { x: p.x + (b.x - p.x) * t, y: edge };
        d = by > ty ? Dir.S : Dir.N;
      }
      cur.pts.push(q);
      cur.out = d;
      out.push(cur);
      tx += d === Dir.E ? 1 : d === Dir.W ? -1 : 0;
      ty += d === Dir.S ? 1 : d === Dir.N ? -1 : 0;
      cur = { tx, ty, in: opposite(d), out: Dir.N, pts: [q] };
      p = q;
    }
    cur.pts.push(b);
  }
  cur.out = edgeOf(pts[pts.length - 1], tx, ty);
  out.push(cur);
  return out;
}

/** Which edge of tile (tx,ty) a point lies on. */
function edgeOf(p: Vec2, tx: number, ty: number): Dir {
  const dx = p.x - tx;
  const dy = p.y - ty;
  if (Math.abs(Math.abs(dx) - 0.5) < 1e-6 && Math.abs(dy) < 0.5 - 1e-6)
    return dx > 0 ? Dir.E : Dir.W;
  if (Math.abs(Math.abs(dy) - 0.5) < 1e-6) return dy > 0 ? Dir.S : Dir.N;
  return dx > 0 ? Dir.E : Dir.W;
}

/**
 * A whole multi-tile piece scaled into one tile, for its toolbar icon: every road's rails,
 * shrunk by the piece's size and centred on the tile.
 */
export function unitIconPaths(
  kind: UnitKind,
  n: number,
  rot: number,
  form: SwitchForm = 'turn',
): Vec2[][] {
  const { w, h } = unitDef(kind, n, rot, form);
  const size = Math.max(w, h);
  return unitRailPaths(kind, n, rot, form).map((pts) =>
    pts.map((q) => ({ x: (q.x - (w - 1) / 2) / size, y: (q.y - (h - 1) / 2) / size })),
  );
}

/**
 * The rails of a multi-tile piece as the drawing takes them: one unbroken line per road, in block
 * coordinates (the anchor tile's centre is the origin). The per-tile links repeat points at every
 * tile edge and hold a zero-length step where the S lane crosses the block's centre corner. The
 * lane of a `join` form runs on to its end in the facing switch: its bed crosses the edge between
 * them whole, on the slant, and its sleepers keep one pitch.
 */
export function unitRailPaths(
  kind: UnitKind,
  n: number,
  rot: number,
  form: SwitchForm = 'turn',
): Vec2[][] {
  const paths = unitDef(kind, n, rot, form).routes.map((r) => r.pts);
  const span = joinSpan(form);
  if (kind !== 'switch' || span === null) return paths;
  const f = facingSwitch(n, rot, span),
    rest = unitDef('switch', n, f.rot, form).routes[1].pts;
  // the other half starts at its own switch; the point where the two meet is here already
  const on = rest.slice(0, -1).map((p) => ({ x: p.x + f.dx, y: p.y + f.dy }));
  return [paths[0], [...paths[1], ...on.reverse()]];
}
