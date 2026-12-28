import { Container, Graphics, Sprite, Texture } from 'pixi.js';
import { paintBeamRun, MAGLEV_BEAM } from '../art/trackIllustrated';
import { tubePainter, UP } from '../art/tubeArt';
import { depthKey, tileToWorld, type Vec2 } from '../engine/iso';
import type { Bore } from '../world/below';
import { lowerTop } from '../world/clearance';
import { boreColumns, type TrackClass } from '../world/track';
import { setOwnTint } from './atmosphere';
import { bedLevel, eitherSide, placeOn, type BelowPath } from './belowPath';
import { snowTint } from './guidewayExtras';
import { nearAlpha, tubePart, type TubePart, type TubeSite } from './hyperTube';
import { BEAM_UNDER } from './raisedBeam';
import type { Ground } from './slope';
import {
  depthsOf,
  outerOf,
  placeAt,
  planSpan,
  type SpanGround,
  type SpanPiece,
  type SpanPlan,
} from './spanPlan';
import { layTrack, type TrackTile } from './trackLay';
import {
  archOf,
  LAP,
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
  /** the picture of a piece of track by its frame's name; null where there is none */
  track(frame: string, x: number, y: number): TrackTile | null;
}

/** The layer of a pier on its own place. */
const PIER_LAYER = 6;
const SS = 4;
/** How far past its last tile a car on the ground may already reach onto a ramp, tiles. */
const AHEAD = 2;

interface Picture {
  texture: Texture;
  used: number;
}
interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}
interface Part {
  sprite: Sprite;
  /** its picture's name, for what is made here */
  key?: string;
}
interface Stood {
  piece: SpanPiece;
  /** what holds it up, body, front, snow on either, light */
  posts: Part[];
  body: Part | null;
  front: Part | null;
  snow: (Part | null)[];
  glow: Part | null;
  bodyZ: number;
  frontZ: number;
  frontNow: number;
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
export function stretchFrames(bore: Pick<Bore, 'cls' | 'path'>) {
  return boreColumns(bore).flatMap((tiles, i) => {
    const [, , rot, kind] = bore.path[i];
    return tiles.map(({ x, y }, k) => ({
      x,
      y,
      piece: i,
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
  private opened: Vec2 | null = null;

  constructor(private readonly host: SpanHost) {
    layerSpans.set(host.objects, this);
  }

  /** Stand what `bores` has now; a bridge nothing changed about, or under, keeps its pictures. */
  sync(bores: readonly Bore[]) {
    const old = this.standing,
      stone = !!this.host.stone();
    this.standing = bores
      .filter((b) => b.way === 'over')
      .map((bore) => {
        const plan = planSpan(bore, this.host),
          made = JSON.stringify([
            stone,
            bore.cls,
            bore.path,
            plan.path.rise,
            plan.path.mouths[0].level,
            plan.tier,
            plan.joints.map((j) => [j.held, j.foot, j.wet]),
            plan.pieces.map((p) => [p.body, p.under]),
            this.host.levelPx(),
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
  /** Give back the pictures no piece shows any more. */
  private tidy() {
    for (const [k, p] of this.pictures)
      if (p.used <= 0) {
        p.texture.destroy(true);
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

  private picture(key: string, box: Box, paint: (c: CanvasRenderingContext2D) => void): Sprite {
    let p = this.pictures.get(key);
    const w = Math.ceil(box.x1 - box.x0),
      h = Math.ceil(box.y1 - box.y0);
    if (!p) {
      const cv = document.createElement('canvas');
      cv.width = w * SS;
      cv.height = h * SS;
      const c = cv.getContext('2d')!;
      c.scale(SS, SS);
      c.translate(-box.x0, -box.y0);
      c.lineJoin = 'round';
      paint(c);
      p = { texture: Texture.from({ resource: cv, autoGenerateMipmaps: true }), used: 0 };
      this.pictures.set(key, p);
    }
    p.used++;
    const s = new Sprite({ texture: p.texture, cullable: true });
    s.anchor.set(-box.x0 / w, -box.y0 / h);
    s.scale.set(1 / SS);
    return s;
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
      rail = cls !== 'maglev' && cls !== 'hyperloop' ? cls : null;
    return pieces.map((piece, i): Stood => {
      const at = depthKey(piece.mid.x, piece.mid.y),
        { body: bodyZ, front: frontZ } = depths[i],
        out: Stood = {
          piece,
          posts: [],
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
          const post = add(part(site.wet ? 'wet' : 'pylon'), at + PIER_LAYER - 80);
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
      // the joint before it, and the last one's after it too
      for (const k of i === pieces.length - 1 ? piece.joints : [piece.joints[0]]) {
        const j = joints[k],
          p = placeAt(path, j.s),
          beside = [pieces[k - 1], pieces[k]].filter(Boolean),
          top = rail ? pierTop(j.s, bed, beside) : bed(j.s) + BEAM_UNDER * UP;
        if (j.held === 'none' || j.held === 'bank' || top - j.foot < 1.5) continue;
        if (rail && !stone) continue;
        const o = tileToWorld(p.x, p.y),
          high = top - j.foot,
          w = (outerOf(cls) + 0.15) * 46 + 8,
          held = j.held,
          key = `post|${cls}|${held}|${j.wet}|${round(p.way.x)},${round(p.way.y)}|${high.toFixed(1)}`,
          sprite = this.picture(key, { x0: -w, x1: w, y0: -high - 24, y1: 26 }, (c) => {
            if (rail)
              viaductPainter(
                c,
                { cls: rail, place: () => p, bed: () => 0, origin: p },
                stone!,
              ).pier(j.s, held, 0, high, j.wet);
            else
              tubePainter(c, Math.abs(p.way.x) > 0.7 ? 1 : 0, 0, 0).post(
                j.wet,
                high / UP,
                [0.085, 0.17],
              );
          });
        sprite.position.set(o.x, o.y - j.foot);
        // among what stands beside it, and under what it carries
        const under = Math.min(
          depthKey(p.x, p.y) + PIER_LAYER,
          ...[depths[k - 1], depths[k]].flatMap((d) => (d ? d.body - 0.5 : [])),
        );
        out.posts.push(add({ sprite, key }, under)!);
      }
      const base = bed((piece.from + piece.to) / 2),
        o = tileToWorld(piece.mid.x, piece.mid.y),
        looks = [0, 0.25, 0.5, 0.75, 1].map((u) => piece.from + (piece.to - piece.from) * u),
        shape = looks
          .map((s) => {
            const p = placeAt(path, s);
            return [
              round(p.x - piece.mid.x),
              round(p.y - piece.mid.y),
              round(p.way.x),
              (bed(s) - base).toFixed(1),
            ].join();
          })
          .join(';'),
        low = bed(looks[2]) - Math.min(...looks.map(bed)),
        rise = Math.max(...looks.map(bed)) - base,
        spots = looks.map((s) => {
          const p = placeAt(path, s);
          return tileToWorld(p.x - piece.mid.x, p.y - piece.mid.y);
        }),
        side = (outerOf(cls) + 0.12) * 46,
        reach = (down: number, up: number): Box => ({
          x0: Math.min(...spots.map((p) => p.x)) - side,
          x1: Math.max(...spots.map((p) => p.x)) + side,
          y0: Math.min(...spots.map((p) => p.y)) - side / 2 - rise - up,
          y1: Math.max(...spots.map((p) => p.y)) + side / 2 + low + down,
        }),
        put = (name: string, box: Box, z: number, paint: (c: CanvasRenderingContext2D) => void) => {
          const key = [name, cls, piece.body, shape].join('|'),
            sprite = this.picture(key, box, paint);
          sprite.position.set(o.x, o.y - base);
          return add({ sprite, key }, z);
        };
      if (!rail) {
        const n = Math.max(6, Math.round((piece.to - piece.from) * 16)),
          run = (what: 'whole' | 'end' | 'snow') => (c: CanvasRenderingContext2D) => {
            const along = Array.from(
                { length: n + 1 },
                (_, k) => piece.from + ((piece.to - piece.from) * k) / n,
              ),
              at = along.map((s) => placeAt(path, s));
            paintBeamRun(
              c,
              at.map((p) => ({ x: p.x - piece.mid.x, y: p.y - piece.mid.y })),
              along.map((s) => bed(s) - base),
              what,
            );
          },
          box = reach(6, (MAGLEV_BEAM.top + MAGLEV_BEAM.kerbUp) * UP + 6);
        out.body = put('body', box, bodyZ, run('whole'));
        out.snow[0] = put('snow', box, bodyZ + 0.4, run('snow'));
        return out;
      }
      if (!stone) return out;
      const ground = (s: number) =>
          joints[piece.joints[0]].foot +
          (joints[piece.joints[1]].foot - joints[piece.joints[0]].foot) *
            ((s - piece.from) / (piece.to - piece.from)),
        painter = (c: CanvasRenderingContext2D) =>
          viaductPainter(
            c,
            {
              cls: rail,
              place: (s) => placeAt(path, s),
              bed: (s) => bed(s) - base,
              origin: piece.mid,
            },
            stone,
          ),
        near = new Set(piece.tiles),
        // on a curve a piece may lie on a tile its middle line only touches
        tiles = frames.flatMap((f) =>
          near.has(`${f.x},${f.y}`) || Math.hypot(f.x - piece.mid.x, f.y - piece.mid.y) < 1.3
            ? (this.host.track(f.frame, f.x, f.y) ?? [])
            : [],
        ),
        lay = (c: CanvasRenderingContext2D) => () =>
          layTrack(
            c,
            tiles,
            piece.from - LAP,
            piece.to + LAP,
            VIADUCT[rail].inner,
            piece.mid,
            (s, v) => {
              const p = placeAt(path, s);
              return { x: p.x - p.way.y * v, y: p.y + p.way.x * v };
            },
            (s) => bed(s) - base,
          ),
        feet = piece.joints.map((j) => joints[j].foot - base),
        down =
          piece.body === 'bank'
            ? base - Math.min(...piece.joints.map((j) => joints[j].foot))
            : piece.body === 'arch'
              ? base - archOf(piece.from, piece.to, bed).spring
              : (SLAB + 0.1) * UP;
      out.body = put(
        `body${piece.body === 'bank' ? feet.map((f) => f.toFixed(1)).join() : ''}|${tiles.map((t) => t.frame).join()}`,
        reach(Math.max(0, down - low) + 4, 0.2 * UP + 4),
        bodyZ,
        (c) => painter(c).body(piece.from, piece.to, piece.body, (s) => ground(s) - base, lay(c)),
      );
      const box = reach(SLAB * UP + 4, 0.2 * UP + 4);
      out.front = put('front', box, frontZ, (c) => painter(c).front(piece.from, piece.to));
      out.snow = [
        put('snow', box, bodyZ + 0.4, (c) => painter(c).snow(piece.from, piece.to, false)),
        put('snowFront', box, frontZ + 0.2, (c) => painter(c).snow(piece.from, piece.to, true)),
      ];
      return out;
    });
  }

  /** The soft shadow on the ground, thrown further the higher the bed is. */
  private shadow(plan: SpanPlan): Graphics {
    const g = new Graphics({ cullable: true }),
      { path, pieces, joints } = plan,
      px = this.host.levelPx(),
      outer = outerOf(path.cls);
    for (const [more, alpha] of [
      [0.16, 0.08],
      [0.05, 0.12],
    ]) {
      const sides: Vec2[][] = [[], []];
      for (const p of pieces)
        for (let k = 0; k <= 4; k++) {
          const s = p.from + ((p.to - p.from) * k) / 4,
            at = placeAt(path, s),
            foot =
              joints[p.joints[0]].foot +
              ((joints[p.joints[1]].foot - joints[p.joints[0]].foot) * k) / 4,
            high = Math.max(0, bedLevel(path, s) * px - foot) / UP;
          for (const [i, v] of [-outer - more, outer + more].entries()) {
            const q = tileToWorld(at.x - at.way.y * v, at.y + at.way.x * v);
            sides[i].push({ x: q.x + 9 * high, y: q.y + 1.5 * high - foot });
          }
        }
      g.poly([...sides[0], ...sides[1].reverse()]).fill({ color: 0x1c2a16, alpha });
    }
    return g;
  }

  private takeDown(s: Standing) {
    if (this.car === s) this.car = undefined;
    this.drop(s.pieces);
    s.shade.destroy();
  }
  private drop(pieces: readonly Stood[]) {
    for (const p of pieces) {
      for (const part of partsOf(p)) {
        const made = part.key !== undefined && this.pictures.get(part.key);
        if (made) made.used--;
        part.sprite.destroy();
      }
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
    for (const part of [...p.posts, p.body, p.front]) if (part) setOwnTint(part.sprite, tint);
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
    for (const p of touched) z = Math.max(z, p.bodyZ + 1);
    for (const p of touched)
      if (p.frontZ < z + 2) this.wanted.set(p, Math.max(z + 2, this.wanted.get(p) ?? 0));
    return z;
  }
  end() {
    this.car = undefined;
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
        for (const bore of bores) {
          const plan = planSpan(bore, this.host);
          root.addChild(this.shadow(plan)).zIndex = -1e9;
          this.ghostPieces.push(...this.stand(bore, plan, root));
        }
        for (const p of this.ghostPieces)
          for (const part of [...p.snow, p.glow]) if (part) part.sprite.visible = false;
        root.alpha = 0.8;
        this.ghostRoot = layer.addChild(root);
      }
    }
    if (this.ghostRoot) this.ghostRoot.tint = tint;
  }
}

const round = (v: number) => (Math.abs(v) < 0.005 ? 0 : v).toFixed(2);
const partsOf = (p: Stood) =>
  [...p.posts, p.body, p.front, ...p.snow, p.glow].filter((q) => q !== null);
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
