import { Container, Graphics, Mesh, Sprite, Texture, type MeshGeometry } from 'pixi.js';
import { tileToWorld, type Vec2 } from '../engine/iso';
import type { Bore } from '../world/below';
import type { TrackClass } from '../world/track';
import { ownTint, setOwnTint } from './atmosphere';
import { multiplyTint } from './ghostTint';
import { UP_TILE_PX } from '../sim/body';
import { cutGeometry, cutMesh, hullOf } from './cutPicture';
import {
  paintTrough,
  troughOutline,
  pastWindow,
  rampBed,
  rampWindow,
  troughLength,
} from './belowArt';
import { drawBore, LOOKS, REVEALED, type BoreLayers, type BoreLook } from './belowLook';
import {
  bedLevel,
  eitherSide,
  belowPath,
  nearerMouth,
  outside,
  placeOn,
  type BelowPath,
  type Mouth,
} from './belowPath';
import type { Ground } from './slope';
import { stretchFrames, type SpanView } from './spanView';
import { layTrack, type TrackTile } from './trackLay';
import { VIADUCT } from './viaductArt';

/*
 * The stretches of line below the ground: the sunk ramps, the bore seen through the water and, while
 * it is revealed, through what stands over it, and the trains in it. A car on a ramp stays among the
 * things that stand on the map and is cut by the ramp's window; what of it has gone in shows, where
 * the bore does, as a twin of its picture in the bore. Everything here lies under what stands.
 */

/** What the view reads of the world. */
export interface BoreHost {
  /** the picture of a piece of track by its frame's name; null where there is none */
  track?(frame: string, x: number, y: number, level: number): TrackTile | null;
  /** the layer the trains stand in: the masks need a place in the scene */
  readonly objects: Container;
  /** the ground's level under a tile, and the world px a level is high */
  levelAt(x: number, y: number): number;
  levelPx(): number;
  water(x: number, y: number): boolean;
  /** does a platform, or a track, lie over the water of the tile */
  decked?(x: number, y: number): boolean;
  /** the night's colour of the concrete on a tile */
  tint(x: number, y: number): number;
}

/** The tiles round a wet column whose water the bore may show through. */
const ROUND = 2;
/** How far past a car's own end its picture may reach, tiles. */
const SPARE = 0.3;
const SS = 4;

/** The picture of a trough, its portal in the middle, made once for each kind there is. */
const troughs = new Map<string, { texture: Texture; geometry: MeshGeometry }>();
/** The trough at mouth `m` of a line whose ramps take `ramp` tiles, with the track it holds. */
function trough(
  m: Mouth,
  cls: TrackClass,
  ramp: number,
  snow: boolean,
  tiles: readonly TrackTile[],
): Mesh | null {
  if (typeof document === 'undefined') return null;
  const key = [m.dir, m.away, cls, ramp, snow, ...tiles.map((t) => t.frame)].join();
  let t = troughs.get(key);
  if (!t) {
    const outline = troughOutline(m.dir, m.away, cls, ramp),
      x = Math.floor(Math.min(...outline.map((p) => p.x))),
      y = Math.floor(Math.min(...outline.map((p) => p.y))),
      w = Math.ceil(Math.max(...outline.map((p) => p.x))) - x,
      h = Math.ceil(Math.max(...outline.map((p) => p.y))) - y,
      cv = document.createElement('canvas');
    cv.width = w * SS;
    cv.height = h * SS;
    const c = cv.getContext('2d')!;
    c.scale(SS, SS);
    c.translate(-x, -y);
    const out = m.away ? 1 : -1,
      half = cls === 'maglev' || cls === 'hyperloop' ? 0 : VIADUCT[cls].inner;
    paintTrough(c, m.dir, m.away, cls, ramp, snow, () => {
      if (!tiles.length) return;
      layTrack(
        c,
        tiles,
        0,
        ramp,
        half,
        m,
        (s, v) => (m.dir ? { x: m.x + out * s, y: m.y + v } : { x: m.x + v, y: m.y + out * s }),
        (s) => rampBed(cls, ramp, s) * UP_TILE_PX,
      );
    });
    t = {
      texture: Texture.from({ resource: cv, autoGenerateMipmaps: true }),
      geometry: cutGeometry({ x, y, w, h }, hullOf(outline))!,
    };
    troughs.set(key, t);
  }
  return cutMesh(t.texture, t.geometry);
}

/** One way a bore shows, with the trains in it. */
interface Shown extends BoreLayers {
  root: Container;
  cars: Container;
  glow: Graphics;
  look: BoreLook;
}
interface Standing {
  bore: Bore;
  /** what it was made from */
  made: string;
  path: BelowPath;
  /** through the water; null where none lies over it */
  water: Shown | null;
  revealed: Shown | null;
  /** the troughs of its ramps, and what shows on a ramp and past its portal */
  ramps: Mesh[];
  windows: [Graphics, Graphics];
  past: [Graphics, Graphics];
}
const key = (x: number, y: number) => `${x},${y}`;
type Picture = Container & Partial<Pick<Mesh, 'geometry' | 'texture'>>;

/** The stretches below by the layer the trains stand in, so that they find them. */
export const layerBores = new WeakMap<Container, BoreView>();

export class BoreView {
  /** under all that stands, and over it */
  readonly under = new Container({ label: 'below' });
  /** what shows through the water: under whatever stands or lies over that */
  readonly wet = new Container({ label: 'below water' });
  readonly over = new Container({ label: 'below over' });
  private standing: Standing[] = [];
  private shownOf: (bore: Bore) => boolean = () => false;
  private night = 0;
  private snow = false;
  /** the masks stand among the objects, for their transforms, and are never drawn themselves */
  private readonly masks = new Container();
  private readonly twins = new Map<Picture, { twin: Picture; seen: number; tint: number }>();
  private frame = 0;
  /** the stretch the car being drawn is in, and whether it is below the ground there */
  private car: Standing | undefined;
  /** the look of a revealed line; `REVEALED` but for tests and pictures */
  look: BoreLook = REVEALED;

  /** The bridges, which `ghost` and `mark` pass on what is theirs to. */
  bridges: SpanView | null = null;

  constructor(private readonly host: BoreHost) {
    this.masks.includeInBuild = false;
    this.masks.measurable = false;
    this.masks.zIndex = -1e9;
    host.objects.addChild(this.masks);
    layerBores.set(host.objects, this);
  }

  /** Stand what `bores` has now; a stretch nothing changed about keeps its pictures. */
  sync(bores: readonly Bore[]) {
    const old = this.standing;
    this.standing = bores
      .filter((b) => b.way !== 'over')
      .map((bore) => {
        const path = belowPath(bore, (x, y) => this.host.levelAt(x, y)),
          wet = [...path.columns.keys()].filter((k) => {
            const [x, y] = k.split(',').map(Number);
            return this.host.water(x, y);
          }),
          // the water it shows through reaches past its own columns
          lit = wet.length ? this.lit(path) : [],
          made = JSON.stringify([
            bore.path,
            path.mouths,
            lit,
            this.host.levelPx(),
            [0, 1].map((end) => this.track(bore, path, end as 0 | 1).map((t) => t.frame)),
          ]),
          same = old.find((s) => s.made === made && s.bore.cls === bore.cls);
        if (same) {
          old.splice(old.indexOf(same), 1);
          same.bore = bore;
          return same;
        }
        return this.put(bore, made, path, lit);
      });
    for (const s of old) this.takeDown(s);
    this.showAll();
  }
  /** The stretches there are, for what else follows them. */
  get paths(): readonly { bore: Bore; path: BelowPath; revealed: boolean }[] {
    return this.standing.map((s) => ({
      bore: s.bore,
      path: s.path,
      revealed: this.shownOf(s.bore),
    }));
  }

  /**
   * The water tiles round a line, that it shows through: each with its level, and whether something
   * lies over it that its light keeps off.
   */
  private lit(path: BelowPath) {
    const roofed = (x: number, y: number) =>
        [0, 1].some((a) => [0, 1].some((b) => this.host.decked?.(x + a, y + b))),
      out: { x: number; y: number; level: number; roofed: boolean }[] = [],
      done = new Set<string>();
    for (const k of path.columns.keys()) {
      const [cx, cy] = k.split(',').map(Number);
      for (let y = cy - ROUND; y <= cy + ROUND; y++)
        for (let x = cx - ROUND; x <= cx + ROUND; x++) {
          if (done.has(key(x, y)) || !this.host.water(x, y)) continue;
          done.add(key(x, y));
          out.push({ x, y, level: this.host.levelAt(x, y), roofed: roofed(x, y) });
        }
    }
    return out;
  }

  private put(
    bore: Bore,
    made: string,
    path: BelowPath,
    water: ReturnType<BoreView['lit']>,
  ): Standing {
    const mask = (m: Mouth, pts: { x: number; y: number }[]) => {
      const g = new Graphics().poly(pts).fill(0xffffff);
      const at = this.placeOf(m);
      g.position.set(at.x, at.y);
      return this.masks.addChild(g);
    };
    const [a, b] = path.mouths,
      both = (of: (m: Mouth) => Graphics): [Graphics, Graphics] => [of(a), of(b)];
    const s: Standing = {
      bore,
      made,
      path,
      water: water.length ? this.show(path, LOOKS.water) : null,
      revealed: null,
      ramps: [],
      windows: both((m) => mask(m, rampWindow(m.dir, m.away, path.cls))),
      past: both((m) => mask(m, pastWindow(m.dir, m.away))),
    };
    if (s.water) {
      // it shows through the water alone, to the shore
      const lit = new Graphics(),
        // its light is drawn over the tracks, and so keeps off what lies over the water there
        shine = new Graphics();
      for (const { x, y, level, roofed } of water) {
        const p = tileToWorld(x, y),
          up = level * this.host.levelPx();
        for (const g of roofed ? [lit] : [lit, shine])
          g.poly([
            { x: p.x, y: p.y - up - 16.5 },
            { x: p.x + 32.5, y: p.y - up },
            { x: p.x, y: p.y - up + 16.5 },
            { x: p.x - 32.5, y: p.y - up },
          ]).fill(0xffffff);
      }
      s.water.root.addChild(lit, shine);
      s.water.root.mask = lit;
      s.water.glow.mask = shine;
    }
    this.stand(s);
    return s;
  }
  /** The track in the trough at a mouth, of a railway: a beam or a tube has its own pictures. */
  private track(bore: Bore, path: BelowPath, end: 0 | 1): TrackTile[] {
    if (path.cls === 'maglev' || path.cls === 'hyperloop') return [];
    return stretchFrames(bore).flatMap((f) =>
      path.ramps.get(key(f.x, f.y)) === end
        ? (this.host.track?.(f.frame, f.x, f.y, f.level) ?? [])
        : [],
    );
  }
  private stand(s: Standing) {
    for (const r of s.ramps) r.destroy();
    s.ramps = s.path.mouths.flatMap((m, i) => {
      const r = trough(
        m,
        s.path.cls,
        s.path.ramp,
        this.snow,
        this.track(s.bore, s.path, i ? 1 : 0),
      );
      if (!r) return [];
      const at = this.placeOf(m);
      r.position.set(at.x, at.y);
      r.tint = this.host.tint(Math.round(m.x), Math.round(m.y));
      return [this.under.addChild(r)];
    });
  }
  private placeOf(m: Mouth) {
    const p = tileToWorld(m.x, m.y);
    return { x: p.x, y: p.y - m.level * this.host.levelPx() };
  }
  private show(path: BelowPath, look: BoreLook): Shown {
    const root = new Container(),
      cars = new Container({ sortableChildren: true }),
      back = new Graphics(),
      front = new Graphics(),
      lamps = new Graphics(),
      glow = new Graphics();
    if (look.veil)
      root.addChild(
        new Graphics().rect(-4e4, -4e4, 8e4, 8e4).fill({ color: 0x0a1420, alpha: look.veil }),
      );
    drawBore({ back, front, lamps, glow }, path, look, this.host.levelPx());
    // among what stands, under all of it: only there a light keeps its own colour by night
    glow.blendMode = 'add';
    glow.label = 'emissive';
    glow.zIndex = -1e8;
    this.host.objects.addChild(glow);
    root.addChild(back, lamps, cars, front);
    (look === LOOKS.water ? this.wet : look.over ? this.over : this.under).addChild(root);
    const shown = { root, cars, back, front, lamps, glow, look };
    this.shade(path, shown);
    return shown;
  }
  /**
   * The bore takes the night as concrete does, the trains in it a little: its lamps burn then, and
   * light them.
   */
  private shade(path: BelowPath, { root, back, front, cars, lamps, glow, look }: Shown) {
    const [m] = path.mouths,
      colour = this.host.tint(Math.round(m.x), Math.round(m.y));
    back.tint = front.tint = colour;
    cars.tint = ((colour >> 2) & 0x3f3f3f) + 0xbfbfbf;
    lamps.alpha = 0.6 + 0.4 * this.night;
    glow.alpha = this.night * look.shine;
    glow.visible = root.visible && this.night > 0.02;
  }
  private takeDown(s: Standing) {
    if (this.car === s) this.car = undefined;
    for (const shown of [s.water, s.revealed]) this.drop(shown);
    for (const g of [...s.ramps, ...s.windows, ...s.past]) g.destroy();
  }
  private drop(shown: Shown | null) {
    if (!shown) return;
    for (const [s, { twin }] of this.twins) if (twin.parent === shown.cars) this.twins.delete(s);
    shown.root.mask = shown.glow.mask = null;
    shown.glow.destroy();
    shown.root.destroy({ children: true });
  }

  /** Which stretches are revealed: while one is built or it or a train in it is selected. */
  reveal(of: (bore: Bore) => boolean) {
    this.shownOf = of;
    this.showAll();
  }
  /** The revealed stretches as last shown; moves when they do. */
  shown = '';
  private showAll() {
    for (const s of this.standing) {
      const on = this.shownOf(s.bore);
      if (on && !s.revealed) s.revealed = this.show(s.path, this.look);
      else if (!on && s.revealed) {
        this.drop(s.revealed);
        s.revealed = null;
      }
      if (s.water) {
        s.water.root.visible = !s.revealed;
        this.shade(s.path, s.water);
      }
    }
    this.shown = this.standing
      .filter((s) => s.revealed)
      .map((s) => s.made)
      .join();
  }

  setNight(night: number) {
    this.night = night;
    for (const s of this.standing) {
      s.ramps.forEach((r, i) => {
        const m = s.path.mouths[i];
        r.tint = this.host.tint(Math.round(m.x), Math.round(m.y));
      });
      for (const shown of [s.water, s.revealed])
        if (shown) {
          this.shade(s.path, shown);
        }
    }
  }
  private marked: Bore | null = null;
  /** Show the stretch `bore` in `tint`: it would be taken up. */
  mark(bore: Bore | null, tint: number) {
    this.bridges?.mark(bore, tint);
    if (bore === this.marked) return;
    this.marked = bore;
    for (const s of this.standing) {
      const own = s.bore === bore ? tint : 0xffffff;
      if (s.revealed) s.revealed.root.tint = own;
      s.ramps.forEach((r, i) => {
        const m = s.path.mouths[i];
        r.tint = s.bore === bore ? tint : this.host.tint(Math.round(m.x), Math.round(m.y));
      });
    }
  }
  /** Snow lies on the kerbs of the ramps, or none. */
  setSnow(snow: boolean) {
    if (snow === this.snow) return;
    this.snow = snow;
    for (const s of this.standing) this.stand(s);
  }

  private find(x: number, y: number) {
    const k = `${Math.round(x)},${Math.round(y)}`;
    return this.standing.find((s) => s.path.columns.has(k));
  }
  /** The bed on `level` at (x, y), 0 a ramp, world px over the sea; undefined where there is none. */
  bedAt(x: number, y: number, level: number): number | undefined {
    if (!this.standing.length || level > 0) return undefined;
    return eitherSide(x, y, (x, y) => {
      const s = this.find(x, y);
      if (!s || s.path.ramps.has(key(Math.round(x), Math.round(y))) !== (level === 0))
        return undefined;
      const at = placeOn(s.path, x, y);
      return at === undefined ? undefined : bedLevel(s.path, at) * this.host.levelPx();
    });
  }
  /**
   * What a line's own picture on ramp tile (x, y) shows in, an outline in the layer of the trains;
   * null off the ramps.
   */
  shapeAt(x: number, y: number): Vec2[] | null {
    const s = this.standing.length ? this.find(x, y) : undefined,
      end = s?.path.ramps.get(`${x},${y}`);
    if (!s || end === undefined) return null;
    const m = s.path.mouths[end],
      at = this.placeOf(m);
    return rampWindow(m.dir, m.away, s.path.cls).map((p) => ({ x: p.x + at.x, y: p.y + at.y }));
  }
  /** The ramp on (x, y): where its bed lies at a place along its axis, for `RailBed.sink`. */
  rampAt(x: number, y: number) {
    const s = this.standing.length ? this.find(x, y) : undefined,
      end = s?.path.ramps.get(`${x},${y}`);
    if (!s || end === undefined) return null;
    const m = s.path.mouths[end],
      along = m.dir ? x - m.x : y - m.y;
    return {
      cls: s.path.cls,
      axis: m.dir ? ('x' as const) : ('y' as const),
      at: m.dir ? m.x : m.y,
      out: along > 0 ? (1 as const) : (-1 as const),
      /** is the ground open on this tile */
      open: Math.abs(along) - 0.5 < troughLength(s.path.cls, s.path.ramp),
      ramp: s.path.ramp,
    };
  }

  // ------------------------------------------------------------------ the trains

  /** A frame's cars come next. */
  begin() {
    this.frame++;
  }
  /** The next car drawn has its middle over (x, y) on `level` (`Train.levelAt`). */
  enter(x: number, y: number, level: number) {
    this.car = undefined;
    if (!this.standing.length || level > 0) return;
    const s = this.find(x, y);
    if (s && (level < 0 || s.path.ramps.has(`${Math.round(x)},${Math.round(y)}`))) this.car = s;
  }
  leave() {
    this.car = undefined;
  }
  /** Is the car being drawn on a stretch? */
  get within() {
    return !!this.car;
  }
  /** The line of the stretch the car is in under (x, y); null where that is not on it. */
  ground(x: number, y: number): Ground | null {
    const path = this.car?.path,
      s = path && placeOn(path, x, y);
    if (!path || s === undefined) return null;
    const px = this.host.levelPx(),
      d = 0.05,
      a = Math.max(0, s - d),
      b = Math.min(path.length, s + d),
      grade = (-(bedLevel(path, b) - bedLevel(path, a)) / (b - a)) * px;
    // the way the line runs there
    let i = 1;
    while (i < path.along.length - 1 && path.along[i] < s) i++;
    const p = path.points[i - 1],
      q = path.points[i],
      l = Math.hypot(q.x - p.x, q.y - p.y) || 1;
    return {
      dz: -bedLevel(path, s) * px,
      sgx: (grade * (q.x - p.x)) / l,
      sgy: (grade * (q.y - p.y)) / l,
    };
  }
  /** Is there track of the car's stretch under (x, y)? */
  on(x: number, y: number) {
    return !!this.car?.path.columns.has(`${Math.round(x)},${Math.round(y)}`);
  }
  /**
   * The last word on the picture `s` of a car part, `half` long either way of (x, y): cut by its
   * ramp's window, put away once it is below, and with a twin in the bore where that shows.
   */
  dress(s: Picture, x: number, y: number, half = 0) {
    const car = this.car,
      at = car && placeOn(car.path, x, y);
    if (!car || at === undefined) return;
    const { path } = car,
      out = outside(path, at),
      end = nearerMouth(path, at),
      reach = half + SPARE;
    if (out < -reach) {
      s.visible = false;
      if (s.mask) s.mask = null;
    } else {
      s.visible = true;
      if (s.mask !== car.windows[end]) s.mask = car.windows[end];
    }
    const shown = car.revealed ?? car.water;
    if (!shown || out > reach) return;
    this.twin(s, shown, car.revealed && out > -reach ? car.past[end] : null);
  }
  private twin(s: Picture, { cars, look }: Shown, mask: Graphics | null) {
    if (!s.texture) return;
    let kept = this.twins.get(s);
    if (kept && kept.twin.parent !== cars) {
      kept.twin.destroy();
      kept = undefined;
    }
    if (!kept) {
      const twin: Picture = s.geometry
        ? new Mesh({ geometry: s.geometry, texture: s.texture })
        : new Sprite(s.texture);
      cars.addChild(twin);
      this.twins.set(s, (kept = { twin, seen: 0, tint: 0xffffff }));
    }
    const { twin } = kept;
    kept.seen = this.frame;
    kept.tint = look.car.tint;
    twin.texture = s.texture;
    if (s.geometry) twin.geometry = s.geometry;
    else (twin as Sprite).anchor.copyFrom((s as Sprite).anchor);
    twin.position.copyFrom(s.position);
    twin.scale.copyFrom(s.scale);
    twin.skew.copyFrom(s.skew);
    twin.rotation = s.rotation;
    twin.alpha = look.car.alpha;
    if (twin.mask !== mask) twin.mask = mask;
  }
  /** The frame's cars are in: the twins of those that came out, or went, go. */
  end() {
    this.car = undefined;
    for (const [s, { twin, seen, tint }] of this.twins)
      if (seen !== this.frame || s.destroyed) {
        twin.mask = null;
        twin.destroy();
        this.twins.delete(s);
      } else {
        // a part is sorted among the others and tinted only once it is posed
        if (twin.zIndex !== s.zIndex) twin.zIndex = s.zIndex;
        setOwnTint(twin, multiplyTint(tint, ownTint(s)));
      }
  }

  /**
   * How much of the light of an engine's lamps falls on what is ahead of it, 0 to 1: its middle at
   * `at`, `below` the ground there or not, its nose at `nose`, heading along `dir`. None past a
   * portal.
   */
  light(at: Vec2, nose: Vec2, dir: number, below: boolean): number {
    if (!this.standing.length) return 1;
    this.enter(at.x, at.y, below ? -1 : 0);
    const path = this.car?.path,
      s = path && placeOn(path, nose.x, nose.y);
    this.car = undefined;
    if (!path || s === undefined) return 1;
    const out = outside(path, s);
    if (below || out <= 0) return 0;
    const m = path.mouths[nearerMouth(path, s)],
      // towards the portal, or out of it
      inward = Math.cos(dir) * (m.x - at.x) + Math.sin(dir) * (m.y - at.y) > 0;
    return Math.min(1, Math.max(0, inward ? (out - 3.5) / 2 : out / 2));
  }

  // ------------------------------------------------------------------ the stretch in hand

  private ghostRoot: Container | null = null;
  private ghostKey = '';
  /** The stretches a drag would build, tunnels and bridges, in `tint`; none for an empty list. */
  ghost(stretches: Bore | readonly Bore[] | null, tint = 0xffffff) {
    const all = stretches === null ? [] : 'path' in stretches ? [stretches] : stretches,
      under = all.filter((b) => b.way !== 'over');
    this.bridges?.ghost(
      this.over,
      all.filter((b) => b.way === 'over'),
      tint,
    );
    const key = under.length ? JSON.stringify(under.map((b) => [b.cls, b.path, b.ramp])) : '';
    if (key !== this.ghostKey) {
      this.ghostRoot?.destroy({ children: true });
      this.ghostRoot = null;
      this.ghostKey = key;
      if (under.length) {
        this.ghostRoot = this.over.addChild(new Container({ alpha: 0.8 }));
        for (const bore of under) this.ghostRoot.addChild(this.ghostOf(bore));
      }
    }
    if (this.ghostRoot) this.ghostRoot.tint = tint;
  }
  private ghostOf(bore: Bore): Container {
    const path = belowPath(bore, (x, y) => this.host.levelAt(x, y)),
      root = new Container(),
      layers = { back: new Graphics(), front: new Graphics(), lamps: new Graphics() };
    drawBore(layers, path, { ...LOOKS.glass, earth: false }, this.host.levelPx());
    root.addChild(layers.back, layers.lamps, layers.front);
    for (const [i, m] of path.mouths.entries()) {
      const r = trough(m, path.cls, path.ramp, false, this.track(bore, path, i ? 1 : 0));
      if (!r) continue;
      const at = this.placeOf(m);
      r.position.set(at.x, at.y);
      root.addChild(r);
    }
    return root;
  }
}
