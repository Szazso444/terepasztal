/**
 * Bare rock on the steps of the land. A step that breaks out in rock is built of separate stones,
 * laid along it from a layout the world's seed gives: wide and narrow ones, tall and low, some a
 * little forward or back, in two or three courses where the step is tall. Each is drawn as a body: a
 * light top, a face in half light, a dark one, chipped edges and dark joints. Turf hangs over the
 * step in clumps, tall grass and fallen stones stand at its foot, and a run ends in single boulders
 * half sunk in the turf.
 *
 * All of it is drawn in the plane of the picture before the chunk's pixels are painted, and only on
 * the two sides of a hill the camera sees. It changes no height and it casts no shadow.
 */
import { hash2 } from '../../engine/rng';
import { Biome, Terrain, climateAtIndex } from '../../world/tiles';
import type { LandscapeMap } from '../landscapeModel';
import { surfaceNoise } from '../terrainMaterials';
import type { TerrainRelief } from '../terrainRelief';

type RGB = readonly [number, number, number];
type Point = [number, number];

/** The rock's top in the sun, its left face, its right one, and the joints. */
const TOP: RGB = [219, 210, 195],
  LEFT: RGB = [163, 152, 142],
  RIGHT: RGB = [88, 82, 90],
  JOINT: RGB = [58, 52, 55];
/** What cold country makes of it. */
const COLD: RGB = [0.96, 0.985, 1.02];

/** The share of the steps, by how many levels they are, that break out in rock: on stony land, else. */
const STONY = [0, 0.4, 0.64, 0.8, 0.88],
  GREEN = [0, 0.05, 0.42, 0.8, 0.92];
/** Tiles across a run of rock and the gap to the next, about. */
const RUN = 3.4;
/** How far below that share single boulders still stand. */
const TAIL = 0.09;
/** Tiles either side of the line between two tiles that a bank reaches. */
const BANK = 0.34;

/** What is drawn at one depth. */
interface Item {
  /** how near the camera its foot is, and the order among equals */
  depth: number;
  order: number;
  draw: () => void;
}

/** The step between tile (x, y) and the lower one at its right (`axis` 0) or left (1) front side. */
interface Step {
  x: number;
  y: number;
  axis: 0 | 1;
  lo: number;
  hi: number;
}

/** How much a step is rock: above 0 a wall of stones, down to `-TAIL` single boulders, else none. */
export function rockiness(map: LandscapeMap, levels: ArrayLike<number>, s: Step): number {
  const { w } = map,
    k = s.y * w + s.x,
    n = s.axis ? k + w : k + 1;
  let stony = false;
  for (const i of [k, n]) {
    const t = map.terrain[i],
      climate = climateAtIndex(map, i);
    if (t === Terrain.Ice || t === Terrain.Sand) return -1;
    if (climate === Biome.Mesa || climate === Biome.Desert) return -1;
    if (t === Terrain.Mountain || map.biome[i] === Biome.Mountain) stony = true;
  }
  if (map.terrain[k] === Terrain.Water) return -1;
  const rise = Math.min(4, levels[k] - levels[n]);
  if (rise <= 0) return -1;
  const wx = s.x + map.originX + (s.axis ? 0 : 0.5),
    wy = s.y + map.originY + (s.axis ? 0.5 : 0),
    own = map.seed + 5301,
    // value noise keeps to its middle: stretched so that a share of it is a share of the steps
    n1 =
      0.5 +
      1.9 *
        (0.7 * surfaceNoise(wx / RUN, wy / RUN, own) +
          0.3 * surfaceNoise(wx / 1.3, wy / 1.3, own + 1) -
          0.5);
  return (stony ? STONY : GREEN)[rise] - n1;
}

/** The stones of one chunk. */
export class Outcrops {
  /** whether any is on the chunk */
  any = false;
  /** per pixel: the rock's colour, and 255 where it is rock */
  private px = new Uint8Array(0);
  /** per pixel: what the ground there is multiplied by, in hundredths (0: nothing) */
  private shade = new Uint8Array(0);
  /** per pixel: 1 on a stone's flat top */
  private tops = new Uint8Array(0);
  private width = 0;
  private height = 0;
  private scale = 1;
  /** the picture's corner in world px */
  private left = 0;
  private top = 0;
  private readonly items: Item[] = [];
  private cold = 0;

  /**
   * Lays the stones of map rectangle (x, y, w, h) into a picture `width` x `height` with (left, top)
   * at its corner and `scale` pixels to a world pixel. `heightAt` is the surface, and `free` says
   * whether a step may carry rock: nothing is laid where something is built.
   */
  begin(
    map: LandscapeMap,
    relief: TerrainRelief,
    area: { x: number; y: number; w: number; h: number },
    picture: { left: number; top: number; width: number; height: number; scale: number },
    heightAt: (x: number, y: number) => number,
    free: (tile: number) => boolean,
  ) {
    this.any = false;
    const levels = relief.tiles;
    if (!levels) return;
    const { step } = relief.style;
    this.width = picture.width;
    this.height = picture.height;
    this.scale = picture.scale;
    this.left = picture.left;
    this.top = picture.top;
    this.items.length = 0;
    // a stone stands before what lies up to its own height behind it
    for (let y = Math.max(0, area.y - 2); y < Math.min(map.h - 1, area.y + area.h + 3); y++)
      for (let x = Math.max(0, area.x - 2); x < Math.min(map.w - 1, area.x + area.w + 3); x++)
        for (const axis of [0, 1] as const) {
          const k = y * map.w + x,
            n = axis ? k + map.w : k + 1;
          if (levels[k] <= levels[n]) continue;
          const s: Step = { x, y, axis, lo: levels[n] * step, hi: levels[k] * step },
            much = rockiness(map, levels, s);
          if (much <= -TAIL || !free(k) || !free(n)) continue;
          this.cold = climateAtIndex(map, k) === Biome.Taiga ? 1 : 0;
          this.lay(map, s, much, levels[k] - levels[n], heightAt);
        }
    if (!this.items.length) return;
    this.any = true;
    const size = this.width * this.height;
    if (this.tops.length < size) {
      this.px = new Uint8Array(size * 4);
      this.shade = new Uint8Array(size);
      this.tops = new Uint8Array(size);
    } else {
      this.px.fill(0, 0, size * 4);
      this.shade.fill(0, 0, size);
      this.tops.fill(0, 0, size);
    }
    this.items.sort((a, b) => a.depth - b.depth || a.order - b.order);
    for (const i of this.items) i.draw();
    this.items.length = 0;
  }

  /** Lays out one step. */
  private lay(
    map: LandscapeMap,
    s: Step,
    much: number,
    rise: number,
    heightAt: (x: number, y: number) => number,
  ) {
    const wx = s.x + map.originX,
      wy = s.y + map.originY,
      roll = (n: number) =>
        hash2(wx * 7 + s.axis * 3 + n * 13, wy * 7 - n * 5, map.seed + 5311 + n),
      /** the map point `t` tiles along the step from its middle and `o` out from the line */
      at = (t: number, o: number): Point =>
        s.axis ? [s.x + t, s.y + 0.5 + o] : [s.x + 0.5 + o, s.y + t],
      height = (t: number, o: number) => heightAt(...at(t, o)),
      /** how far out the surface comes down to height `z` there */
      out = (t: number, z: number) => {
        let o = -BANK;
        while (o < BANK && height(t, o) > z) o += 0.04;
        return o;
      },
      tall = s.hi - s.lo,
      cold = this.cold,
      put = (
        t: number,
        o: number,
        order: number,
        draw: (x: number, y: number) => void,
        z?: number,
      ) => {
        const [x, y] = at(t, o),
          up = z ?? heightAt(x, y),
          X = (x - y) * 32,
          Y = (x + y) * 16 - up;
        this.items.push({
          depth: x + y,
          order: order + hash2(wx * 3 + s.axis, wy * 3, 5317),
          draw: () => {
            this.cold = cold;
            draw(X, Y);
          },
        });
      };
    if (much <= 0) {
      // the run ends: one or two boulders, half sunk, the further out the smaller
      const n = roll(1) < 0.45 + much * 4 ? 2 : 1;
      for (let i = 0; i < n; i++) {
        const t = (roll(2 + i) - 0.5) * 0.8,
          size = (0.3 + 0.16 * roll(4 + i)) * (1 + (much / TAIL) * 0.45);
        this.stone(
          put,
          s,
          t,
          out(t, s.lo + tall * 0.45) + 0.02,
          size,
          size * (13 + 9 * roll(6 + i)),
          {
            roll: (q) => roll(200 + i * 60 + q),
            sunk: 0.42,
            order: 2,
          },
        );
      }
      return;
    }
    const // a tall step stands in one or two courses of broad stones, not in many of small ones
      courses = rise >= 2 ? (roll(8) < 0.3 ? 1 : 2) : roll(8) < 0.3 ? 2 : 1,
      // the lower on a mountain the larger
      large = (rise > 2 ? 1.75 : rise > 1 ? 1.35 : 1) * Math.max(0.7, 1.16 - (0.045 * s.hi) / 10),
      each = tall / courses;
    // the dark of the joints behind the stones of a tall step; on a low one turf shows between them
    if (rise > 1) {
      const upper: Point[] = [],
        lower: Point[] = [],
        z1 = s.hi - 2,
        z0 = s.lo + 1;
      for (let i = 0; i <= 6; i++) {
        const t = i / 6 - 0.5;
        for (const [z, to] of [
          [z1, upper],
          [z0, lower],
        ] as const) {
          const [x, y] = at(t, out(t, z));
          to.push([(x - y) * 32, (x + y) * 16 - z]);
        }
      }
      this.items.push({
        depth: at(0, -BANK).reduce((a, b) => a + b) - 0.5,
        order: 0,
        draw: () => {
          this.cold = cold;
          for (let i = 0; i < 6; i++)
            this.fill([upper[i], upper[i + 1], lower[i + 1], lower[i]], tint(JOINT, 1.3));
        },
      });
    }
    // the side that looks away from the sun lies in half light, more of it the taller the step
    const side = s.axis ? 1.03 : rise > 2 ? 0.78 : rise > 1 ? 0.82 : 0.9,
      // a buttress: a mass as tall as the step, its shoulders lower and a little before it
      massive = rise > 1 && roll(9) < (rise > 2 ? 0.86 : 0.55);
    if (massive) {
      const mid = (roll(10) - 0.5) * 0.3,
        wide = (0.62 + 0.4 * roll(11)) * (rise > 2 ? 1.12 : 0.95),
        high = tall * (0.98 + 0.16 * roll(12)) + 7 * roll(13) ** 2,
        parts: [number, number, number, number][] = [[mid, 0, wide, high]];
      for (const way of [-1, 1]) {
        const r = (q: number) => roll(way * 7 + 90 + q),
          w = 0.3 + 0.34 * r(0);
        parts.push([
          mid + way * (wide / 2 + w * 0.22),
          0.05 + 0.05 * r(1),
          w,
          high * (0.42 + 0.4 * r(2)),
        ]);
      }
      if (roll(14) < 0.6)
        parts.push([
          mid + (roll(15) - 0.5) * wide,
          0.12,
          0.2 + 0.18 * roll(16),
          high * (0.2 + 0.2 * roll(17)),
        ]);
      parts.forEach(([t, o, w, h], i) =>
        this.stone(put, s, t, out(t, s.lo + tall * 0.16) + o, w, h, {
          roll: (q) => roll(1500 + i * 400 + q),
          sunk: 0.05,
          order: 1,
          z: s.lo - 0.5,
          tone: side,
          mossy: roll(18 + i) < 0.35,
        }),
      );
    }
    for (let c = massive ? -1 : courses - 1; c >= 0; c--) {
      const foot = s.lo + each * c,
        last = c === courses - 1;
      let t = -0.52 + 0.14 * roll(20 + c),
        i = 0;
      while (t < 0.5 - 0.07 * large) {
        const r = (q: number) => roll(300 + c * 400 + i * 40 + q),
          // mostly middling, now and then a broad one or a splinter
          wide = (0.15 + 0.45 * r(0) ** 1.6) * large,
          mid = t + wide / 2,
          gone = r(1) < (rise > 1 ? 0.05 : 0.12);
        if (!gone) {
          const high =
              each * (0.72 + 0.62 * r(2)) + (last ? 0.5 + 8 * r(3) ** 2 : 4 + 3 * r(3)) - 0.5,
            o = out(mid, foot + each * 0.2) + (r(4) - 0.45) * 0.09;
          this.stone(put, s, mid, o, wide * 1.06, high, {
            roll: r,
            sunk: c ? 0.06 : 0.12,
            order: 1,
            z: foot + (c ? 0 : -0.5),
            mossy: last && r(9) < 0.3,
            tone: side,
          });
        }
        t += wide * (0.9 + 0.08 * r(5));
        i++;
      }
    }
    // turf over the upper edge, in clumps
    const clumps = 1 + Math.floor(roll(40) * 3);
    for (let i = 0; i < clumps; i++) {
      const t = (roll(41 + i) - 0.5) * 0.96,
        o = out(t, s.hi - 1.5) + 0.02,
        wide = 4 + 5 * roll(45 + i);
      put(
        t,
        o + 0.12,
        6,
        (X, Y) => this.clump(X, Y - 1, wide, (q) => roll(500 + i * 30 + q)),
        s.hi + 2.5,
      );
    }
    // tall grass at the foot, and what has fallen: the largest nearest
    const low = (t: number) => out(t, s.lo + 0.8);
    for (let i = 0; i < 3; i++) {
      if (roll(50 + i) > 0.5) continue;
      const t = (roll(53 + i) - 0.5) * 0.95;
      put(t, low(t) + 0.13, 7, (X, Y) =>
        this.grass(X, Y, 5 + 5 * roll(56 + i), (q) => roll(600 + i * 30 + q)),
      );
    }
    const stones = Math.floor(roll(60) * (rise > 1 ? 5 : 3.4));
    for (let i = 0; i < stones; i++) {
      const far = (i + roll(61 + i)) / 5,
        t = (roll(66 + i) - 0.5) * 1.1,
        o = Math.min(0.95, low(t) + 0.16 + far * 0.55),
        [x, y] = at(t, o);
      // it lies on the level ground below, not on the next step
      if (Math.abs(heightAt(x, y) - s.lo) > 0.6) continue;
      const size = (0.2 - 0.12 * far) * (0.8 + 0.5 * roll(71 + i)) * (rise > 1 ? 1.35 : 1);
      this.stone(put, s, t, o, size, size * (24 + 14 * roll(76 + i)), {
        roll: (q) => roll(700 + i * 60 + q),
        sunk: 0.2,
        order: 3,
      });
    }
  }

  /** Lays one stone, `wide` tiles along the step and `high` world px, its foot at (t, o). */
  private stone(
    put: (
      t: number,
      o: number,
      order: number,
      draw: (x: number, y: number) => void,
      z?: number,
    ) => void,
    s: Step,
    t: number,
    o: number,
    wide: number,
    high: number,
    how: {
      roll: (n: number) => number;
      /** the share of its height that turf hides at the foot */
      sunk: number;
      order: number;
      z?: number;
      mossy?: boolean;
      /** the light of the side it stands on */
      tone?: number;
    },
  ) {
    const { roll } = how,
      j = (n: number, by: number) => (roll(n) - 0.5) * by,
      along = wide / 2,
      deep = Math.min(0.26, 0.1 + wide * 0.24),
      turn = j(10, 0.5),
      c = Math.cos(turn),
      sn = Math.sin(turn),
      // its plan: a rough box with corners knocked off, `a` along the step and `b` out from it
      plan: Point[] = [];
    [
      [1, 1],
      [-1, 1],
      [-1, -1],
      [1, -1],
    ].forEach(([a, b], q) => {
      const cut = roll(11 + q) < 0.6 ? 0.14 + 0.4 * roll(15 + q) : 0,
        ends: Point[] = cut
          ? a * b > 0
            ? [
                [a, b * (1 - cut)],
                [a * (1 - cut), b],
              ]
            : [
                [a * (1 - cut), b],
                [a, b * (1 - cut)],
              ]
          : [[a, b]];
      ends.forEach(([p, r], e) =>
        plan.push([
          p * along * (1 + j(20 + q * 2 + e, 0.24)),
          r * deep * (1 + j(30 + q * 2 + e, 0.3)),
        ]),
      );
    });
    // the long front of a broad one is broken into planes that lie at an angle to each other
    if (wide > 0.42) {
      const q = plan.reduce(
        (best, p, i) => {
          const [a, b] = p,
            [c, d] = plan[(i + 1) % plan.length];
          return b > 0 && d > 0 && Math.abs(a - c) > best[1] ? [i, Math.abs(a - c)] : best;
        },
        [0, 0],
      );
      const a = plan[q[0]],
        b = plan[(q[0] + 1) % plan.length],
        f = 0.3 + 0.4 * roll(36);
      plan.splice(q[0] + 1, 0, [
        a[0] + (b[0] - a[0]) * f,
        a[1] + (b[1] - a[1]) * f + deep * (0.12 + 0.4 * roll(37)),
      ]);
    }
    // on the picture: a map step along x goes right and down, one along y left and down
    const ring = plan.map(([a, b]): Point => {
        const p = a * c - b * sn,
          r = a * sn + b * c,
          [dx, dy] = s.axis ? [p, r] : [r, p];
        return [(dx - dy) * 32, (dx + dy) * 16];
      }),
      tilt = j(19, 0.24),
      shoulder = 0.74 + 0.14 * roll(38),
      tone = (0.92 + 0.16 * roll(39)) * (how.tone ?? 1);
    if (area(ring) < 0) ring.reverse();
    put(
      t,
      o,
      how.order,
      (X, Y) => {
        const up = (share: number, inset: number) =>
          ring.map(([x, y], q): Point => {
            const lean = high * share * (1 + (tilt * x) / 14 + j(40 + q, 0.1));
            return [X + x * inset, Y + y * inset - lean];
          });
        this.body(
          ring.map(([x, y]): Point => [X + x, Y + y]),
          up(shoulder, 0.96),
          up(1, 0.74),
          high,
          tone,
          how,
        );
      },
      how.z,
    );
  }

  private body(
    base: Point[],
    mid: Point[],
    crown: Point[],
    high: number,
    tone: number,
    how: { roll: (n: number) => number; sunk: number; mossy?: boolean },
  ) {
    const { roll } = how,
      n = base.length,
      wide = Math.max(...base.map((p) => p[0])) - Math.min(...base.map((p) => p[0]));
    // the ground darkens right where it stands, and a joint runs round it
    this.dim(grown(base, 1.6, 0.5, 1.1), 62);
    this.fill(grown(hull([...base, ...mid, ...crown]), 0.45), tint(JOINT, 1.35 * tone));
    for (let q = 0; q < n; q++) {
      const e = (q + 1) % n,
        dx = base[e][0] - base[q][0],
        dy = base[e][1] - base[q][1],
        l = Math.hypot(dx, dy) || 1,
        // the way the face looks on the picture: nothing of one that looks up is seen
        nx = dy / l,
        ny = -dx / l;
      if (ny > -0.02 === false) continue;
      const light = 0.46 - (nx > 0 ? 0.62 : 0.2) * nx + (roll(60 + q) - 0.5) * 0.16,
        face: Point[] = [base[q], base[e], mid[e], mid[q]];
      this.fill(face, this.lit(light, tone));
      // chips and stains, so that no face is one flat colour
      const chips = high * l > 60 ? 5 : 2;
      for (let i = 0; i < chips; i++) {
        const r = (k: number) => roll(200 + q * 17 + i * 3 + k),
          u = 0.05 + 0.6 * r(0),
          v = 0.05 + 0.6 * r(1),
          w = 0.14 + 0.26 * r(2),
          p = (a: number, b: number) => within(face, a, b);
        this.fill(
          [p(u, v), p(u + w, v + 0.06), p(u + w * 0.8, v + w), p(u + 0.04, v + w * 0.8)],
          this.lit(light + (hash2(i, q, 5323 + Math.floor(r(1) * 999)) - 0.5) * 0.3, tone),
        );
      }
      // a joint that runs down a broad face, never straight
      if (l > 7 && high > 8 && roll(130 + q) < 0.75) {
        const u = 0.3 + 0.4 * roll(131 + q),
          k = 0.62 / l,
          a = within(face, u, 1),
          b = within(face, u + (roll(132 + q) - 0.5) * 0.24, 0.5),
          d = within(face, u + (roll(133 + q) - 0.5) * 0.3, 0),
          to = (z: Point): Point => [z[0] + k * dx, z[1] + k * dy];
        this.fill([a, to(a), to(b), b], this.lit(light - 0.42, tone));
        this.fill([b, to(b), to(d), d], this.lit(light - 0.42, tone));
      }
      // the chipped upper edge
      this.fill([mid[q], mid[e], crown[e], crown[q]], this.lit(light + 0.24, tone));
    }
    this.fill(crown, this.lit(1.04, tone), true);
    const c = centre(crown),
      part = Math.floor(roll(150) * n),
      half: Point[] = [c];
    for (let q = 0; q <= n / 2; q++) half.push(crown[(part + q) % n]);
    this.fill(half, this.lit(0.94, tone), true);
    if (wide > 13) {
      const a = crown[part],
        b = crown[(part + (n >> 1)) % n];
      this.fill([a, [a[0] + 0.5, a[1] + 0.95], [b[0] + 0.5, b[1] + 0.95], b], this.lit(0.62, tone));
    }
    if (how.mossy) {
      // turf from the ground behind comes over its back edge
      const back = Math.min(...crown.map((p) => p[1]));
      this.clump(
        c[0] + (roll(159) - 0.5) * wide * 0.4,
        back + 0.8,
        wide * 0.24,
        (q) => roll(160 + q),
        true,
      );
    }
    this.sink(base, high * how.sunk, roll);
  }

  /** Turf in front of a stone's foot: a ragged edge, not a cut one. */
  private sink(base: Point[], deep: number, roll: (n: number) => number) {
    const x0 = Math.min(...base.map((p) => p[0])),
      x1 = Math.max(...base.map((p) => p[0])),
      n = Math.max(3, Math.round((x1 - x0) / 2.2));
    // the lower outline of the base, blade by blade
    const under = (x: number) => {
      let y = -Infinity;
      for (let q = 0; q < base.length; q++) {
        const a = base[q],
          b = base[(q + 1) % base.length];
        if (a[0] > x === b[0] > x) continue;
        y = Math.max(y, a[1] + ((b[1] - a[1]) * (x - a[0])) / (b[0] - a[0]));
      }
      return y;
    };
    for (let i = 0; i < n; i++) {
      const x = x0 + ((i + 0.5) / n) * (x1 - x0),
        y = under(x),
        h = 0.8 + deep * (0.35 + 1.1 * roll(170 + (i % 25)));
      if (y === -Infinity) continue;
      this.dim(
        [
          [x - 1.7, y + 1.4],
          [x + 1.7, y + 1.4],
          [x + (roll(171 + (i % 20)) - 0.5) * 2.4, y - h],
        ],
        i % 3 ? 88 : 104,
      );
    }
  }

  /** A clump of turf that hangs over an edge: soft and rounded, a little dark along its underside. */
  private clump(X: number, Y: number, wide: number, roll: (n: number) => number, flat = false) {
    const n = 3 + Math.floor(wide / 3);
    for (const [down, k] of [
      [1.2, 70],
      [0, 100],
      [-1.3, 110],
    ])
      for (let i = 0; i < n; i++) {
        const x = X + ((i + 0.5) / n - 0.5) * 2 * wide + (roll(i) - 0.5) * 2,
          // it follows the edge down on the side it hangs
          r = (1.6 + 1.7 * roll(10 + i)) * (1 - 0.4 * Math.abs((i + 0.5) / n - 0.5) * 2),
          y = Y + (roll(20 + i) - 0.5) * 1.6 + down * (flat ? 0.5 : 1);
        this.dim(
          [0, 1, 2, 3, 4, 5, 6].map((q): Point => {
            const a = (q / 7) * Math.PI * 2;
            return [x + Math.cos(a) * r * 1.25, y + Math.sin(a) * r * (flat ? 0.55 : 0.85)];
          }),
          k,
        );
      }
  }

  /** A tuft of tall grass. */
  private grass(X: number, Y: number, high: number, roll: (n: number) => number) {
    const n = 7 + Math.floor(roll(0) * 5);
    for (let i = 0; i < n; i++) {
      const f = (i + 0.5) / n - 0.5,
        x = X + f * 6.5,
        h = high * (1 - 1.1 * f * f) * (0.7 + 0.5 * roll(1 + i));
      this.dim(
        [
          [x - 0.75, Y + 0.6],
          [x + 0.75, Y + 0.6],
          [x + f * 9 + (roll(12 + (i % 12)) - 0.5) * 2, Y - h],
        ],
        [74, 96, 122, 108][i % 4],
      );
    }
  }

  /** The rock's colour in `light`: 0 the dark face, about 0.5 between, 1 the top. */
  private lit(light: number, tone: number): RGB {
    const l = Math.max(-0.4, Math.min(1.08, light)),
      low = l < 0 ? JOINT : l < 0.62 ? RIGHT : LEFT,
      high = l < 0 ? RIGHT : l < 0.62 ? LEFT : TOP,
      f = l < 0 ? 1 + l / 0.4 : l < 0.62 ? l / 0.62 : (l - 0.62) / 0.38,
      cold = this.cold;
    return [0, 1, 2].map(
      (c) => (low[c] + (high[c] - low[c]) * f) * tone * (cold ? COLD[c] : 1),
    ) as unknown as RGB;
  }

  /** Fills an outline with rock of colour `tone`. */
  private fill(points: readonly Point[], tone: RGB, flat = false) {
    const { px, shade, tops } = this,
      [r, g, b] = tone;
    this.each(points, (p) => {
      px[p * 4] = r;
      px[p * 4 + 1] = g;
      px[p * 4 + 2] = b;
      px[p * 4 + 3] = 255;
      shade[p] = 0;
      tops[p] = flat ? 1 : 0;
    });
  }
  /** Lays the ground itself over an outline, `k` hundredths as light as it is. */
  private dim(points: readonly Point[], k: number) {
    const { px, shade, tops } = this;
    this.each(points, (p) => {
      px[p * 4 + 3] = 0;
      shade[p] = k;
      tops[p] = 0;
    });
  }
  /** Every pixel of an outline that a row crosses twice. */
  private each(points: readonly Point[], of: (p: number) => void) {
    const { width, height, scale, left, top } = this;
    let y0 = Infinity,
      y1 = -Infinity;
    for (const p of points) {
      y0 = Math.min(y0, p[1]);
      y1 = Math.max(y1, p[1]);
    }
    const from = Math.max(0, Math.ceil((y0 - top) * scale - 0.5)),
      till = Math.min(height - 1, Math.ceil((y1 - top) * scale - 0.5) - 1);
    for (let j = from; j <= till; j++) {
      const y = top + (j + 0.5) / scale;
      let a = Infinity,
        b = -Infinity;
      for (let i = 0, q = points.length - 1; i < points.length; q = i++) {
        const [ax, ay] = points[i],
          [bx, by] = points[q];
        if (ay > y === by > y) continue;
        const x = ax + ((bx - ax) * (y - ay)) / (by - ay);
        if (x < a) a = x;
        if (x > b) b = x;
      }
      const i1 = Math.min(width - 1, Math.ceil((b - left) * scale - 0.5) - 1);
      for (let i = Math.max(0, Math.ceil((a - left) * scale - 0.5)); i <= i1; i++)
        of(j * width + i);
    }
  }

  /** Whether pixel `p` is rock. */
  rock(p: number) {
    return this.any && this.px[p * 4 + 3] > 0;
  }
  /** Whether it is a stone's flat top, where snow lies. */
  flat(p: number) {
    return this.any && this.tops[p] > 0;
  }
  /** What the ground at pixel `p` is multiplied by: turf before and over the stones, their contact. */
  light(p: number) {
    return this.any && this.shade[p] ? this.shade[p] / 100 : 1;
  }
  colour(p: number, out: number[]) {
    for (let c = 0; c < 3; c++) out[c] = this.px[p * 4 + c];
  }
}

const tint = (c: RGB, k: number): RGB => [c[0] * k, c[1] * k, c[2] * k];
const centre = (points: readonly Point[]): Point => [
  points.reduce((s, p) => s + p[0], 0) / points.length,
  points.reduce((s, p) => s + p[1], 0) / points.length,
];
/** Twice the area of an outline, below 0 when it goes round the other way. */
function area(points: readonly Point[]) {
  let sum = 0;
  points.forEach(([x, y], i) => {
    const [a, b] = points[(i + 1) % points.length];
    sum += x * b - a * y;
  });
  return sum;
}
/** The point a share `u` along and `v` up a face of four corners. */
function within([a, b, c, d]: readonly Point[], u: number, v: number): Point {
  const s = Math.min(1, u),
    t = Math.min(1, v);
  return [0, 1].map(
    (k) => (a[k] * (1 - s) + b[k] * s) * (1 - t) + (d[k] * (1 - s) + c[k] * s) * t,
  ) as Point;
}
/** An outline `by` px larger all round, moved by (dx, dy). */
function grown(points: readonly Point[], by: number, dx = 0, dy = 0): Point[] {
  const c = centre(points);
  return points.map(([x, y]) => {
    const l = Math.hypot(x - c[0], y - c[1]) || 1;
    return [x + ((x - c[0]) / l) * by + dx, y + ((y - c[1]) / l) * by + dy];
  });
}
/** The outline round all of some points. */
function hull(points: Point[]): Point[] {
  const p = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]),
    half = (list: Point[]) => {
      const out: Point[] = [];
      for (const q of list) {
        while (out.length > 1) {
          const [a, b] = [out[out.length - 2], out[out.length - 1]];
          if ((b[0] - a[0]) * (q[1] - a[1]) - (b[1] - a[1]) * (q[0] - a[0]) > 0) break;
          out.pop();
        }
        out.push(q);
      }
      out.pop();
      return out;
    };
  return [...half(p), ...half(p.reverse())];
}
