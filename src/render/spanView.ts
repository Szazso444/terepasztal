import { Container, Graphics, Texture, type Mesh, type MeshGeometry } from 'pixi.js';
import { paintBeamRun, MAGLEV_BEAM } from '../art/trackIllustrated';
import { tubePainter, UP } from '../art/tubeArt';
import { depthKey, tileToWorld, type Vec2 } from '../engine/iso';
import { levelOfStretch, onRampOf, rampOf, type Bore } from '../world/below';
import { lowerTop } from '../world/clearance';
import { boreColumns, type TrackClass } from '../world/track';
import { setOwnTint } from './atmosphere';
import { bedLevel, eitherSide, placeOn, type BelowPath } from './belowPath';
import { cutGeometry, cutMesh, hullOf } from './cutPicture';
import { snowTint } from './guidewayExtras';
import { nearAlpha, tubePart, type TubePart, type TubeSite } from './hyperTube';
import { BEAM_UNDER } from './raisedBeam';
import type { Ground } from './slope';
import { bothBelow } from './rideDepth';
import {
  depthsOf,
  outerOf,
  placeAt,
  planSpan,
  spanBelow,
  type SpanGround,
  type SpanPiece,
  type SpanPlan,
} from './spanPlan';
import { layTrack, type TrackTile } from './trackLay';
import {
  archOf,
  LAP,
  PIER,
  pierTop,
  SLAB,
  VIADUCT,
  viaductPainter,
  type RailLine,
  type Stone,
} from './viaductArt';

/*
 * The bridges (`Stretch`, way `over`) of every line, among what stands on the map: a viaduct for the
 * railways, the beam for the guideway, the glass for the tube. Each is stood piece by piece
 * (`spanPlan.ts`), and each piece in parts, for things sort between them: what holds it up stands
 * among what runs and stands beside it; its body lies over what is under it, and under the trains on
 * it; its front, the near parapet or the near half of the tube, over those.
 */

export interface SpanHost extends SpanGround {
  /** the layer the trains stand in, and the one the shadows on the ground lie in */
  readonly objects: Container;
  readonly shade: Container;
  /** the night's colour of stone and concrete on a tile */
  tint(x: number, y: number): number;
  /** the stone of the game's bridges; null until it is loaded */
  stone(): Stone | null;
  /** the picture of a piece of track on `level` by its frame's name, as worn as it is; or null */
  track(frame: string, x: number, y: number, level: number): TrackTile | null;
}

/** The layer of a pier on its own place. */
const PIER_LAYER = 6;
const SS = 4;
/** How far past a bridge's edge its pictures reach, tiles. */
const ROOM = 0.05;
/** How far past its last tile a car on the ground may already reach onto a ramp, tiles. */
const AHEAD = 2;

interface Picture {
  texture: Texture;
  geometry: MeshGeometry;
  used: number;
}
interface Part {
  sprite: Container;
  /** its picture's name, for what is made here */
  key?: string;
}
interface Stood {
  piece: SpanPiece;
  /** all of it in one picture, while no train is on it: it is drawn once, not part over part */
  whole: Part | null;
  /** what holds it up, body, front, snow on either, light */
  posts: Part[];
  body: Part | null;
  front: Part | null;
  snow: (Part | null)[];
  glow: Part | null;
  bodyZ: number;
  frontZ: number;
  frontNow: number;
  /** make its picture as one, where it may be one, or in parts; `loose` are the piers of those */
  join?: () => void;
  parts?: () => void;
  loose?: Part[];
  /** lay the snow on it */
  whiten?: () => void;
}
interface Standing {
  bore: Bore;
  made: string;
  plan: SpanPlan;
  pieces: Stood[];
  shade: Graphics;
}

/** The bridges by the layer the trains stand in, so that they find them. */
export const layerSpans = new WeakMap<Container, SpanView>();

/** The frames of the track of a stretch, in the order of its columns. */
export function stretchFrames(bore: Bore) {
  const off = levelOfStretch(bore),
    ramp = rampOf(bore);
  return boreColumns(bore).flatMap((tiles, i) => {
    const [, , rot, kind] = bore.path[i];
    return tiles.map(({ x, y }, k) => ({
      x,
      y,
      level: onRampOf(i, bore.path.length, ramp) ? 0 : off,
      frame:
        kind === 'straight'
          ? `track/straight_${bore.cls}_${rot % 2}`
          : `track/${kind}_${bore.cls}_${rot}${tiles.length > 1 ? `_m${k}` : ''}`,
    }));
  });
}

export class SpanView {
  private standing: Standing[] = [];
  /** the bridges by the columns of their high part, and by the tiles of their ramps and before them */
  private readonly high = new Map<string, Standing[]>();
  private readonly low = new Map<string, Standing>();
  private readonly pictures = new Map<string, Picture>();
  private night = 0;
  private snowed = 0;
  private car: Standing | undefined;
  private readonly wanted = new Map<Stood, number>();
  private readonly moved = new Set<Stood>();
  /** the pieces trains are on this frame, and those that are in parts for it */
  private readonly ridden = new Set<Stood>();
  private readonly apart = new Set<Stood>();
  private opened: Vec2 | null = null;

  constructor(private readonly host: SpanHost) {
    layerSpans.set(host.objects, this);
  }

  /** Stand what `bores` has now; a bridge nothing changed about, or under, keeps its pictures. */
  sync(bores: readonly Bore[]) {
    const old = this.standing,
      stone = !!this.host.stone();
    const over = bores.filter((b) => b.way === 'over'),
      plans = new Map<Bore, SpanPlan>();
    // the lower ones first: how deep they are drawn is what the others go over
    for (const tier of [1, 2])
      for (const b of over)
        if ((b.tier ?? 1) === tier) plans.set(b, planSpan(b, this.site([...plans.values()])));
    this.standing = over.map((bore) => {
      const plan = plans.get(bore)!,
        made = JSON.stringify([
          stone,
          bore.cls,
          bore.path,
          plan.path.rise,
          plan.path.mouths[0].level,
          plan.tier,
          plan.joints.map((j) => [j.held, j.foot, j.wet, j.housed]),
          plan.pieces.map((p) => [p.body, p.under, p.below]),
          this.host.levelPx(),
          stretchFrames(bore).map((f) => this.host.track(f.frame, f.x, f.y, f.level)?.frame),
        ]),
        same = old.findIndex((s) => s.made === made);
      if (same < 0) return this.put(bore, made, plan);
      const [s] = old.splice(same, 1);
      s.bore = bore;
      return s;
    });
    for (const s of old) this.takeDown(s);
    this.high.clear();
    this.low.clear();
    for (const s of this.standing) {
      for (const k of s.plan.path.columns.keys())
        if (s.plan.path.ramps.has(k)) this.low.set(k, s);
        else this.high.set(k, [...(this.high.get(k) ?? []), s]);
      for (const end of [0, s.plan.path.length]) {
        const { x, y, way } = placeAt(s.plan.path, end),
          out = end ? 1 : -1;
        for (let d = 0.5; d < AHEAD; d++) {
          const k = `${Math.round(x + way.x * out * d)},${Math.round(y + way.y * out * d)}`;
          if (!this.low.has(k)) this.low.set(k, s);
        }
      }
    }
    this.tidy();
  }
  /** The ground a bridge is planned over, with `plans` standing on it. */
  private site(plans: readonly SpanPlan[]): SpanGround {
    const { host } = this;
    return {
      levelAt: (x, y) => host.levelAt(x, y),
      levelPx: () => host.levelPx(),
      water: (x, y) => host.water(x, y),
      under: (x, y, tier) => host.under(x, y, tier),
      lines: (x, y, tier) => host.lines(x, y, tier),
      below: (x, y, tier) =>
        plans
          .filter((p) => p.tier < tier)
          .map((p) => spanBelow(p, x, y, host.levelPx()))
          .reduce(bothBelow, host.below?.(x, y, tier)),
    };
  }
  /** Give back the pictures no piece shows any more. */
  private tidy() {
    for (const [k, p] of this.pictures)
      if (p.used <= 0) {
        p.texture.destroy(true);
        p.geometry.destroy();
        this.pictures.delete(k);
      }
  }
  get paths(): readonly { bore: Bore; path: BelowPath }[] {
    return this.standing.map((s) => ({ bore: s.bore, path: s.plan.path }));
  }
  /** Is a ramp of a bridge on tile (x, y)? */
  ramp(x: number, y: number) {
    return !!this.low.get(`${x},${y}`)?.plan.path.ramps.has(`${x},${y}`);
  }
  /** Does a bridge run over the column of (x, y)? */
  covers(x: number, y: number) {
    return this.high.has(`${x},${y}`);
  }

  // ------------------------------------------------------------------ the pictures

  /** The picture `key` of what `paint` draws inside `outline`, world px from its own origin. */
  private picture(
    key: string,
    outline: readonly Vec2[],
    paint: (c: CanvasRenderingContext2D) => void,
  ): Mesh {
    let p = this.pictures.get(key);
    if (!p) {
      const x = Math.floor(Math.min(...outline.map((q) => q.x))),
        y = Math.floor(Math.min(...outline.map((q) => q.y))),
        w = Math.ceil(Math.max(...outline.map((q) => q.x))) - x,
        h = Math.ceil(Math.max(...outline.map((q) => q.y))) - y,
        cv = document.createElement('canvas');
      cv.width = w * SS;
      cv.height = h * SS;
      const c = cv.getContext('2d')!;
      c.scale(SS, SS);
      c.translate(-x, -y);
      c.lineJoin = 'round';
      paint(c);
      p = {
        texture: Texture.from({ resource: cv, autoGenerateMipmaps: true }),
        geometry: cutGeometry({ x, y, w, h }, hullOf(outline))!,
        used: 0,
      };
      this.pictures.set(key, p);
    }
    p.used++;
    return cutMesh(p.texture, p.geometry);
  }

  private put(bore: Bore, made: string, plan: SpanPlan): Standing {
    const shade = this.host.shade.addChild(this.shadow(plan)),
      s: Standing = { bore, made, plan, pieces: [], shade };
    s.pieces = this.stand(bore, plan, this.host.objects);
    for (const p of s.pieces) this.dressPiece(s, p);
    return s;
  }

  /** The pieces of a bridge as sprites in `layer`. */
  private stand(bore: Bore, plan: SpanPlan, layer: Container): Stood[] {
    if (typeof document === 'undefined') return [];
    const { path, pieces, joints } = plan,
      { cls } = path,
      px = this.host.levelPx(),
      bed = (s: number) => bedLevel(path, s) * px,
      depths = depthsOf(pieces),
      frames = stretchFrames(bore),
      stone = this.host.stone(),
      rail = cls !== 'maglev' && cls !== 'hyperloop' ? cls : null,
      /** does piece `q` go over open ground, and those beside it: nothing comes between its parts */
      whole = (q: number) =>
        !depths[q]?.raised &&
        [q - 1, q, q + 1].every((k) => !pieces[k] || pieces[k].under === 'open'),
      /**
       * how deep what stands towards the camera from a line below has to be to stand before its
       * trains: what holds up piece `q`, `beside` it, under a deck; none where nothing runs there
       */
      before = (q: number, beside: readonly number[]) => {
        if (pieces[q].under !== 'open') return -Infinity;
        const own = depthKey(pieces[q].mid.x, pieces[q].mid.y);
        return Math.max(
          -Infinity,
          ...beside.flatMap((k) => {
            const p = pieces[k];
            return p?.below && depthKey(p.mid.x, p.mid.y) < own ? [p.below.z + 0.5] : [];
          }),
        );
      };
    return pieces.map((piece, i): Stood => {
      const own = depthKey(piece.mid.x, piece.mid.y),
        { body: bodyZ, front: frontZ } = depths[i],
        out: Stood = {
          piece,
          posts: [],
          whole: null,
          body: null,
          front: null,
          snow: [null, null],
          glow: null,
          bodyZ,
          frontZ,
          frontNow: frontZ,
        },
        add = (part: Part | null, z: number): Part | null => {
          if (!part) return null;
          part.sprite.zIndex = z;
          layer.addChild(part.sprite);
          return part;
        };
      if (cls === 'hyperloop') {
        const dir = Math.abs(placeAt(path, (piece.from + piece.to) / 2).way.x) > 0.7 ? 1 : 0,
          up = dir
            ? pieces.at(-1)!.mid.x > pieces[0].mid.x
            : pieces.at(-1)!.mid.y > pieces[0].mid.y,
          heights = Array.from({ length: 9 }, (_, k) =>
            bed(piece.from + ((piece.to - piece.from) * (up ? k : 8 - k)) / 8),
          ),
          tile = { x: Math.round(piece.mid.x), y: Math.round(piece.mid.y) },
          site: TubeSite = {
            dir,
            heights,
            foot: this.host.levelAt(tile.x, tile.y) * px,
            wet: this.host.water(tile.x, tile.y),
          },
          footed = piece.under === 'open' && (dir ? tile.x : tile.y) % 2 === 0,
          part = (name: TubePart): Part | null => {
            const sprite = tubePart(site, name, tileToWorld(piece.mid.x, piece.mid.y));
            return sprite && { sprite };
          };
        if (footed) {
          const post = add(
            part(site.wet ? 'wet' : 'pylon'),
            Math.max(own + PIER_LAYER - 80, before(i, [i - 1, i + 1])),
          );
          if (post) out.posts.push(post);
        }
        out.body = add(part(footed ? 'farCollar' : 'far'), bodyZ);
        out.front = add(part(footed ? 'nearCollar' : 'near'), frontZ);
        out.snow[1] = add(part('snow'), frontZ + 0.2);
        out.glow = add(part('glow'), frontZ + 0.1);
        if (out.glow) {
          out.glow.sprite.label = 'emissive';
          out.glow.sprite.blendMode = 'add';
        }
        return out;
      }
      if (rail && !stone) return out;
      const o = tileToWorld(piece.mid.x, piece.mid.y),
        base = bed((piece.from + piece.to) / 2),
        looks = [0, 0.25, 0.5, 0.75, 1].map((u) => piece.from + (piece.to - piece.from) * u),
        outer = outerOf(cls),
        place = (s: number) => placeAt(path, s),
        /** `v` tiles beside the line at `s`, `z` world px over the sea, from the picture's origin */
        at = (s: number, v: number, z: number): Vec2 => {
          const p = place(s),
            q = tileToWorld(p.x - piece.mid.x - p.way.y * v, p.y - piece.mid.y + p.way.x * v);
          return { x: q.x, y: q.y - (z - base) };
        },
        shape = looks
          .map((s) => {
            const p = place(s);
            return [
              round(p.x - piece.mid.x),
              round(p.y - piece.mid.y),
              round(p.way.x),
              (bed(s) - base).toFixed(1),
            ].join();
          })
          .join(';'),
        wide = outer + ROOM,
        up = rail ? 0.2 * UP : (MAGLEV_BEAM.top + MAGLEV_BEAM.kerbUp) * UP + 2,
        /** the outline of what reaches from `down` under the bed to `up` over it */
        along = (down: (s: number) => number, sides = [-wide, wide]) =>
          looks.flatMap((s) => sides.flatMap((v) => [at(s, v, bed(s) + up), at(s, v, down(s))])),
        put = (
          name: string,
          outline: readonly Vec2[],
          z: number,
          paint: (c: CanvasRenderingContext2D) => void,
        ) => {
          const key = [name, cls, piece.body, shape].join('|'),
            sprite = this.picture(key, outline, paint);
          sprite.position.set(o.x, o.y - base);
          return add({ sprite, key }, z)!;
        },
        painter = (c: CanvasRenderingContext2D) =>
          viaductPainter(
            c,
            { cls: rail!, place, bed: (s) => bed(s) - base, origin: piece.mid },
            stone!,
          );

      // ---------------------------------------------------------------- what holds it up
      const posts = [...new Set(piece.joints)].flatMap((k) => {
        const j = joints[k],
          beside = [k - 1, k].filter((q) => pieces[q]);
        // of the two pieces on a joint the one behind has its pier, and the other is drawn over it
        if (i !== beside.reduce((a, b) => (depths[b].body < depths[a].body ? b : a))) return [];
        const top = rail
          ? pierTop(
              j.s,
              bed,
              beside.map((q) => pieces[q]),
            )
          : bed(j.s) + BEAM_UNDER * UP;
        if (j.held === 'none' || j.held === 'bank' || top - j.foot < 1.5) return [];
        const p = place(j.s),
          held = j.held,
          half = (rail ? PIER + 0.06 : 0.2) + (j.wet ? 0.12 : 0),
          w = (rail ? wide : 0.2) + (j.wet ? 0.12 : 0),
          e = p.way,
          m = tileToWorld(p.x - piece.mid.x, p.y - piece.mid.y),
          deck = Math.min(...beside.map((q) => depths[q].body - 0.5)),
          own = Math.min(depthKey(p.x, p.y) + PIER_LAYER, deck),
          line = beside.find((q) => pieces[q].below),
          // before a line that is itself up it is in two: the upper part before that line's trains,
          // the foot under what stands on the ground before it
          split = (line === undefined ? j.foot : pieces[line].below!.bed) - 0.3 * UP,
          apart = split > j.foot + 4 && split < top,
          over =
            // in one piece it stays under a house that stands before it
            j.housed && !apart
              ? own
              : Math.min(deck, Math.max(own, ...beside.map((q) => before(q, beside)))),
          cuts =
            over > own && apart
              ? [
                  { from: j.foot - 1, to: split, z: own },
                  { from: split, to: top + 1, z: over },
                ]
              : [{ from: j.foot - 1, to: top + 1, z: over }];
        return cuts.map(({ from, to, z }) => ({
          s: j.s,
          outline: [-half, half].flatMap((a) =>
            [-w, w].flatMap((v) => {
              const q = tileToWorld(e.x * a - e.y * v, e.y * a + e.x * v);
              return [from, to].map((z) => ({
                x: m.x + q.x,
                y: m.y + q.y - (z - base),
              }));
            }),
          ),
          key: [
            (from - base).toFixed(1),
            (to - base).toFixed(1),
            held,
            j.wet,
            round(j.s - piece.from),
            (j.foot - base).toFixed(1),
            (top - base).toFixed(1),
          ].join(),
          /**
           * all that stands on it goes over open ground: it may be one picture with its piece. The
           * slim posts of a beam have only air between them: they stay their own
           */
          joined: !!rail && beside.every((q) => whole(q)),
          // among what stands beside it, before what runs behind it, and under what it carries
          z,
          paint: (c: CanvasRenderingContext2D) => {
            if (rail) painter(c).pier(j.s, held, j.foot - base, top - base, j.wet);
            else
              tubePainter(c, Math.abs(e.x) > 0.7 ? 1 : 0, m.x, m.y - (j.foot - base)).post(
                j.wet,
                (top - j.foot) / UP,
                [0.085, 0.17],
              );
          },
        }));
      });

      // ---------------------------------------------------------------- the bed and its parapets
      const near = new Set(piece.tiles),
        // on a curve a piece may lie on a tile its middle line only touches
        tiles = !rail
          ? []
          : frames.flatMap((f) =>
              near.has(`${f.x},${f.y}`) || Math.hypot(f.x - piece.mid.x, f.y - piece.mid.y) < 1.3
                ? (this.host.track(f.frame, f.x, f.y, f.level) ?? [])
                : [],
            ),
        feet = piece.joints.map((k) => joints[k].foot),
        ground = (s: number) =>
          feet[0] + (feet[1] - feet[0]) * ((s - piece.from) / (piece.to - piece.from)),
        spring = piece.body === 'arch' ? archOf(piece.from, piece.to, bed).spring : 0,
        low = (s: number) =>
          !rail
            ? bed(s) + BEAM_UNDER * UP - 2
            : piece.body === 'bank'
              ? ground(s) - 1
              : piece.body === 'arch'
                ? spring - 2
                : bed(s) - (SLAB + 0.1) * UP,
        beam = (what: 'whole' | 'snow') => (c: CanvasRenderingContext2D) => {
          const n = Math.max(6, Math.round((piece.to - piece.from) * 16)),
            run = Array.from(
              { length: n + 1 },
              (_, k) => piece.from + ((piece.to - piece.from) * k) / n,
            );
          paintBeamRun(
            c,
            run.map(place).map((p) => ({ x: p.x - piece.mid.x, y: p.y - piece.mid.y })),
            run.map((s) => bed(s) - base),
            what,
          );
        },
        body = (c: CanvasRenderingContext2D) => {
          if (!rail) return beam('whole')(c);
          painter(c).body(
            piece.from,
            piece.to,
            piece.body,
            (s) => ground(s) - base,
            () =>
              layTrack(
                c,
                tiles,
                piece.from - LAP,
                piece.to + LAP,
                VIADUCT[rail].inner,
                piece.mid,
                (s, v) => {
                  const p = place(s);
                  return { x: p.x - p.way.y * v, y: p.y + p.way.x * v };
                },
                (s) => bed(s) - base,
              ),
          );
        },
        front = (c: CanvasRenderingContext2D) => painter(c).front(piece.from, piece.to),
        looksTo = looks.map((s) => place(s).way).map((w) => w.x - w.y),
        // the side the front is on; on a bend towards the camera it is on both
        nearSides = looksTo.every((v) => v > 0.2)
          ? [outer - 0.12, wide]
          : looksTo.every((v) => v < -0.2)
            ? [-wide, 0.12 - outer]
            : [-wide, wide],
        named = `${piece.body === 'bank' ? feet.map((f) => (f - base).toFixed(1)).join() : ''}|${tiles.map((t) => t.frame).join()}`,
        separate = posts.filter((q) => !q.joined),
        joined = posts.filter((q) => q.joined);
      for (const q of separate) out.posts.push(put(`post${q.key}`, q.outline, q.z, q.paint));
      out.parts = () => {
        for (const q of joined) out.posts.push(put(`post${q.key}`, q.outline, q.z, q.paint));
        out.body = put(`body${named}`, along(low), bodyZ, body);
        if (rail)
          out.front = put(
            'front',
            along((s) => bed(s) - SLAB * UP - 1, nearSides),
            out.frontNow,
            front,
          );
      };
      if (whole(i))
        out.join = () => {
          out.whole = put(
            `whole${joined.map((q) => q.key).join(';')}${named}`,
            [...along(low), ...joined.flatMap((q) => q.outline)],
            bodyZ,
            (c) => {
              for (const q of joined) q.paint(c);
              body(c);
              if (rail) front(c);
            },
          );
        };
      const cover = along((s) => bed(s) - 1);
      out.whiten = () => {
        if (out.whole)
          out.snow = [
            put('snowWhole', cover, bodyZ + 0.4, (c) => {
              if (!rail) return beam('snow')(c);
              painter(c).snow(piece.from, piece.to, false);
              painter(c).snow(piece.from, piece.to, true);
            }),
            null,
          ];
        else
          out.snow = [
            put('snow', cover, bodyZ + 0.4, (c) =>
              rail ? painter(c).snow(piece.from, piece.to, false) : beam('snow')(c),
            ),
            rail
              ? put('snowFront', cover, out.frontNow + 0.2, (c) =>
                  painter(c).snow(piece.from, piece.to, true),
                )
              : null,
          ];
      };
      if (out.join) out.join();
      else out.parts();
      return out;
    });
  }

  /** Take piece `p` apart, for a train to stand between its bed and its front; or join it again. */
  private split(p: Stood, apart: boolean) {
    if (!p.join || apart === !p.whole) return;
    const kept = p.posts.filter((q) => !p.loose?.includes(q)),
      { whole, body, front, snow } = p;
    this.discard([whole, body, front, ...snow, ...(p.loose ?? [])]);
    p.whole = p.body = p.front = null;
    p.snow = [null, null];
    // its own list: `parts` adds to it, and what it adds is what a joining takes away
    p.posts = [...kept];
    p.loose = undefined;
    if (apart) {
      p.parts!();
      p.loose = p.posts.filter((q) => !kept.includes(q));
    } else {
      p.frontNow = p.frontZ;
      p.join();
    }
    const of = this.standing.find((s) => s.pieces.includes(p));
    if (of) this.dressPiece(of, p);
  }
  private discard(parts: readonly (Part | null)[]) {
    for (const part of parts) {
      if (!part) continue;
      const made = part.key !== undefined && this.pictures.get(part.key);
      if (made) made.used--;
      part.sprite.destroy();
    }
  }

  /** The soft shadow on the ground, thrown further the higher the bed is. */
  private shadow(plan: SpanPlan): Graphics {
    const g = new Graphics({ cullable: true }),
      { path, pieces, joints } = plan,
      px = this.host.levelPx(),
      outer = outerOf(path.cls);
    /** the line at `v` tiles beside the middle one, as its shadow falls */
    const edge = (v: number) =>
      pieces.flatMap((p) =>
        [0, 1, 2, 3, 4].map((k) => {
          const s = p.from + ((p.to - p.from) * k) / 4,
            at = placeAt(path, s),
            foot =
              joints[p.joints[0]].foot +
              ((joints[p.joints[1]].foot - joints[p.joints[0]].foot) * k) / 4,
            high = Math.max(0, bedLevel(path, s) * px - foot) / UP,
            q = tileToWorld(at.x - at.way.y * v, at.y + at.way.x * v);
          return { x: q.x + 9 * high, y: q.y + 1.5 * high - foot };
        }),
      );
    // the dark of it, and its soft edge to either side
    const [a, b, c, d] = [-outer - 0.16, -outer - 0.05, outer + 0.05, outer + 0.16].map(edge);
    for (const [from, to, alpha] of [
      [b, c, 0.19],
      [a, b, 0.08],
      [c, d, 0.08],
    ] as const)
      g.poly([...from, ...[...to].reverse()]).fill({ color: 0x1c2a16, alpha });
    return g;
  }

  private takeDown(s: Standing) {
    if (this.car === s) this.car = undefined;
    this.drop(s.pieces);
    s.shade.destroy();
  }
  private drop(pieces: readonly Stood[]) {
    for (const p of pieces) {
      this.discard(partsOf(p));
      this.apart.delete(p);
      this.moved.delete(p);
      this.wanted.delete(p);
    }
  }

  // ------------------------------------------------------------------ night, snow and choice

  private marked: Bore | null = null;
  private markTint = 0xffffff;
  private dressPiece(s: Standing, p: Stood) {
    const marked = s.bore === this.marked,
      tint = marked
        ? this.markTint
        : this.host.tint(Math.round(p.piece.mid.x), Math.round(p.piece.mid.y)),
      open =
        this.opened && s.bore.cls === 'hyperloop'
          ? nearAlpha(Math.hypot(p.piece.mid.x - this.opened.x, p.piece.mid.y - this.opened.y))
          : 1;
    if (this.snowed > 0 && !p.snow[0] && p.whiten) p.whiten();
    for (const part of [...p.posts, p.whole, p.body, p.front])
      if (part) setOwnTint(part.sprite, tint);
    if (p.front) p.front.sprite.alpha = open;
    for (const [i, part] of p.snow.entries()) {
      if (!part) continue;
      setOwnTint(part.sprite, snowTint(tint));
      part.sprite.alpha = this.snowed * (i ? open : 1);
      part.sprite.visible = this.snowed > 0;
    }
    if (p.glow) {
      p.glow.sprite.alpha = this.night * 0.85;
      p.glow.sprite.visible = this.night > 0;
    }
  }
  private dressAll() {
    for (const s of this.standing) for (const p of s.pieces) this.dressPiece(s, p);
  }
  setNight(night: number) {
    this.night = night;
    this.dressAll();
  }
  /** How much snow lies, 0 to 1. */
  setSnow(snow: number) {
    if (snow === this.snowed) return;
    this.snowed = snow;
    this.dressAll();
  }
  /** Show the bridge `bore` in `tint`: it is chosen, or would be taken down; null for none. */
  mark(bore: Bore | null, tint: number) {
    if (bore === this.marked && tint === this.markTint) return;
    this.marked = bore;
    this.markTint = tint;
    this.dressAll();
  }
  /** Open the near half of the tube round `at` (the selected pod), or close it again with null. */
  open(at: Vec2 | null) {
    if (!at && !this.opened) return;
    this.opened = at;
    for (const s of this.standing)
      if (s.bore.cls === 'hyperloop') for (const p of s.pieces) this.dressPiece(s, p);
  }

  // ------------------------------------------------------------------ heights

  private on(x: number, y: number, level: number): Standing | undefined {
    const k = `${Math.round(x)},${Math.round(y)}`;
    return level > 0
      ? this.high.get(k)?.find((s) => s.plan.tier === level)
      : level === 0
        ? this.low.get(k)
        : undefined;
  }
  /** The bed of the bridge on `level` at (x, y), 0 its ramps, world px over the sea. */
  bedAt(x: number, y: number, level: number): number | undefined {
    const at = this.spot(x, y, level);
    return at && bedLevel(at.of.plan.path, at.s) * this.host.levelPx();
  }
  /** The bridge of `level` at (x, y), 0 a ramp, and how far along it that is. */
  private spot(x: number, y: number, level: number): { of: Standing; s: number } | undefined {
    if (!this.standing.length) return undefined;
    return eitherSide(x, y, (x, y) => {
      if (level === 0 && !this.ramp(Math.round(x), Math.round(y))) return undefined;
      const of = this.on(x, y, level),
        s = of && placeOn(of.plan.path, x, y);
      return s === undefined ? undefined : { of: of!, s };
    });
  }
  /** The bridges over the column of (x, y), as what each is, its bed, world px, and its tier. */
  over(x: number, y: number): { cls: TrackClass; bed: number; tier: number }[] {
    return (this.high.get(`${Math.round(x)},${Math.round(y)}`) ?? []).map((s) => ({
      cls: s.bore.cls,
      tier: s.plan.tier,
      bed:
        bedLevel(s.plan.path, placeOn(s.plan.path, x, y) ?? s.plan.path.length / 2) *
        this.host.levelPx(),
    }));
  }
  /** The top of what runs on the highest bridge at (x, y), a ramp too; undefined off them. */
  topAt(x: number, y: number): number | undefined {
    const tops = this.over(x, y).map((o) => o.bed + lowerTop(o.cls) * UP),
      ramp = this.on(x, y, 0),
      bed = this.bedAt(x, y, 0);
    if (ramp && bed !== undefined) tops.push(bed + lowerTop(ramp.bore.cls) * UP);
    return tops.length ? Math.max(...tops) : undefined;
  }
  /** The half width between the parapets of the bridge of `level` on tile (x, y); undefined: none. */
  deckAt(x: number, y: number, level: number): number | undefined {
    const at = this.spot(x, y, level);
    if (!at) return undefined;
    const { cls } = at.of.bore;
    return cls === 'maglev' || cls === 'hyperloop' ? undefined : VIADUCT[cls as RailLine].inner;
  }
  /** The depths of the bridge of `level` at (x, y): of its body and of its front. */
  depthsAt(x: number, y: number, level: number): { body: number; front: number } | undefined {
    const at = this.spot(x, y, level),
      p = at?.of.pieces.find((q) => at.s <= q.piece.to + 1e-6);
    return p && { body: p.bodyZ, front: p.frontZ };
  }

  // ------------------------------------------------------------------ the trains

  /** A frame's cars come next. */
  begin() {
    this.wanted.clear();
    this.ridden.clear();
  }
  /** The next car drawn has its middle over (x, y) on `level` (`Train.levelAt`). */
  enter(x: number, y: number, level: number) {
    this.car = this.standing.length ? this.on(x, y, level) : undefined;
  }
  leave() {
    this.car = undefined;
  }
  /** The bed of the bridge the car is on under (x, y); null where that is not on it. */
  ground(x: number, y: number): Ground | null {
    const path = this.car?.plan.path,
      s = path && placeOn(path, x, y);
    if (!path || s === undefined) return null;
    const px = this.host.levelPx(),
      d = 0.05,
      a = Math.max(0, s - d),
      b = Math.min(path.length, s + d),
      grade = (-(bedLevel(path, b) - bedLevel(path, a)) / (b - a)) * px,
      { way } = placeAt(path, s);
    return { dz: -bedLevel(path, s) * px, sgx: grade * way.x, sgy: grade * way.y };
  }
  /** Is there track of the car's bridge under (x, y)? */
  under(x: number, y: number) {
    return !!this.car?.plan.path.columns.has(`${Math.round(x)},${Math.round(y)}`);
  }
  /** Is the car being drawn on a bridge? */
  get riding() {
    return !!this.car;
  }
  /**
   * The depth of a car whose middle is at (x, y), `half` long either way, `own` its depth by itself:
   * over the body of every piece it reaches onto, whose fronts go over it. Null off a bridge.
   */
  ride(x: number, y: number, half: number, own: number): number | null {
    const s = this.car;
    if (!s) return null;
    const { path } = s.plan,
      at = placeOn(path, x, y) ?? before(path, x, y),
      reach = half + 0.45,
      touched = s.pieces.filter((p) => p.piece.to > at - reach && p.piece.from < at + reach);
    let z = own;
    for (const p of touched) this.ridden.add(p);
    for (const p of touched) z = Math.max(z, p.bodyZ + 1);
    for (const p of touched)
      if (p.frontZ < z + 2) this.wanted.set(p, Math.max(z + 2, this.wanted.get(p) ?? 0));
    return z;
  }
  end() {
    this.car = undefined;
    for (const p of this.apart)
      if (!this.ridden.has(p)) {
        this.moved.delete(p);
        this.split(p, false);
        this.apart.delete(p);
      }
    for (const p of this.ridden)
      if (p.join && !this.apart.has(p)) {
        this.split(p, true);
        this.apart.add(p);
      }
    for (const p of this.moved)
      if (!this.wanted.has(p)) {
        this.raise(p, p.frontZ);
        this.moved.delete(p);
      }
    for (const [p, z] of this.wanted) {
      if (p.frontNow !== z) this.raise(p, z);
      this.moved.add(p);
    }
  }
  private raise(p: Stood, z: number) {
    p.frontNow = z;
    if (p.front) p.front.sprite.zIndex = z;
    if (p.glow) p.glow.sprite.zIndex = z + 0.1;
    if (p.snow[1]) p.snow[1].sprite.zIndex = z + 0.2;
  }

  // ------------------------------------------------------------------ the bridge in hand

  private ghostRoot: Container | null = null;
  private ghostPieces: Stood[] = [];
  private ghostKey = '';
  /** The bridges a drag would build, in `tint`, standing in `layer`; none for an empty list. */
  ghost(layer: Container, bores: readonly Bore[], tint = 0xffffff) {
    const key = bores.length
      ? JSON.stringify(bores.map((b) => [b.cls, b.path, b.ramp, b.rise, b.tier]))
      : '';
    if (key !== this.ghostKey) {
      this.drop(this.ghostPieces);
      this.ghostPieces = [];
      this.ghostRoot?.destroy({ children: true });
      this.ghostRoot = null;
      this.ghostKey = key;
      this.tidy();
      if (bores.length) {
        const root = new Container({ sortableChildren: true });
        const low: SpanPlan[] = [];
        for (const bore of bores) {
          const plan = planSpan(bore, this.site([...this.standing.map((s) => s.plan), ...low]));
          low.push(plan);
          root.addChild(this.shadow(plan)).zIndex = -1e9;
          this.ghostPieces.push(...this.stand(bore, plan, root));
        }
        for (const p of this.ghostPieces) if (p.glow) p.glow.sprite.visible = false;
        root.alpha = 0.8;
        this.ghostRoot = layer.addChild(root);
      }
    }
    if (this.ghostRoot) this.ghostRoot.tint = tint;
  }
}

const round = (v: number) => (Math.abs(v) < 0.005 ? 0 : v).toFixed(2);
const partsOf = (p: Stood) =>
  [...p.posts, p.whole, p.body, p.front, ...p.snow, p.glow].filter((q) => q !== null);
/** How far along the line a place before its first tile, or past its last, is. */
function before(path: BelowPath, x: number, y: number): number {
  const at = (s: number) => {
      const p = placeAt(path, s);
      return (x - p.x) * p.way.x + (y - p.y) * p.way.y;
    },
    a = at(0),
    b = at(path.length);
  return Math.abs(a) < Math.abs(b) ? a : path.length + b;
}
