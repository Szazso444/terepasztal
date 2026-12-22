/**
 * The boats, swans and ducks on the water, drawn as sprites among the things that stand on the map:
 * boats that sail follow their course (sailing.ts) with a short wake behind them, the others lie at
 * anchor, and the birds paddle to and fro. A harbour's boats lie at its jetty and sail from there
 * (harbourBoats.ts). At night a boat's lantern burns and the lamp of a lighthouse turns.
 * riverBankView.ts says what floats on which tile.
 */
import { Container, Graphics, Sprite } from 'pixi.js';
import type { AtlasRegistry } from '../engine/atlas';
import { hash2 } from '../engine/rng';
import { depthKey } from '../engine/iso';
import type { Harbour } from '../sim/harbour';
import type { GameMap } from '../world/tiles';
import type { BankPiece } from './riverBank';
import { moored, outward, planHarbour } from './harbourBoats';
import { Jetties, jettyBehind } from './harbourView';
import type { AfloatView } from './water/parts';
import { BOATS, BOAT_HEADINGS, headingOf, planVoyages, voyageAt, type Voyage } from './sailing';

export interface FloatHost {
  atlas: AtlasRegistry;
  map: GameMap;
  /** where standing things go (sorted by depth) */
  objects: Container;
  /** the ground layer the foam and the wake lie on */
  ground: Container;
  /** the additive layer the lanterns shine into */
  lights: Container;
  surface(x: number, y: number): { x: number; y: number };
  tint(): number;
  /** the tile is in sight and nothing is built on it */
  clear(x: number, y: number): boolean;
  /** what lies in the water of tile `i`: a rock or a reed bed that stays, or pads and the like */
  lies(i: number): 'fixed' | 'loose' | null;
}

/** The birds that paddle about, and the way their picture faces: 1 right, -1 left, 0 either way. */
const PADDLE: Readonly<Record<string, number>> = { swan: 1, swan_family: -1, ducks: 0 };
/** How far a bird goes from the middle of its place, in tiles, and its pace in rounds a second. */
const PADDLE_REACH = 0.42,
  PADDLE_PACE = 0.028;
/** What burns at night: a boat's lantern and its light on the water, and the lighthouse's lamp. */
const LANTERN = { tint: 0xffd27a, alpha: 0.95, scale: 0.17 },
  GLIMMER = { tint: 0xffa347, alpha: 0.34, scale: 0.55 },
  LIGHTHOUSE = { tint: 0xfff0c0, alpha: 1, scale: 0.42, height: 33 };
/** The lighthouse's beam: its reach in tiles, half its angle, and its turns a second. */
const BEAM = { reach: 5.5, half: 0.13, pace: 0.055 };
/** Strokes on each side of a wake, and the tiles between them. */
const WAKE = 4,
  WAKE_STEP = 0.24;
/** Seconds a boat takes to come into sight on a new course. */
const APPEAR = 1.2;
/** World pixels outside the view a boat is still moved in. */
const MARGIN = 90;

interface Floater {
  id: string;
  /** its place, in map tiles */
  x: number;
  y: number;
  phase: number;
  body: Sprite;
  foam: Sprite | null;
  heading: number;
  voyage: Voyage | null;
  wake: Sprite[];
  lamp: { lantern: Sprite; glimmer: Sprite } | null;
  beam: Container | null;
  shownFor: number;
  /** a boat at a jetty is drawn over the quay before it, whatever its depth */
  over: number;
  /** the tile it belongs to */
  tile: number;
  /** it makes room for a harbour's boats: a bird, or a boat at anchor */
  loose: boolean;
}
interface Port {
  harbour: Harbour;
  boats: Floater[];
}

/** Whether a piece of waterLife.ts is drawn here rather than as one of the bank's still pieces. */
export const floats = (id: string) => id in BOATS || id in PADDLE || id === 'lighthouse';

export class Floaters {
  private readonly tiles = new Map<number, Floater[]>();
  private readonly ports = new Map<string, Port>();
  private readonly jetties: Jetties;
  /** the courses are to be laid again: what floats, or what is built on the water, has changed */
  private stale = false;
  private night = 0;
  /** the water the harbours' boats sail: birds, pads and boats at anchor keep off it */
  lanes: ReadonlySet<number> = new Set();
  /** seconds sailed; it stands still while the game is paused */
  private sailed = 0;
  /** what floats in view, for the water's shader: the first `afloatCount` of the list */
  readonly afloat: AfloatView[] = [];
  afloatCount = 0;

  constructor(private readonly host: FloatHost) {
    this.jetties = new Jetties(host);
  }

  /** Everything that floats: by the tile it belongs to, then the harbours' boats. */
  private *all(): Generator<Floater> {
    for (const list of this.tiles.values()) yield* list;
    for (const port of this.ports.values()) yield* port.boats;
  }

  /** The piles of the harbours' jetties, a new list when they change; and their lanterns. */
  get piles() {
    return this.jetties.piles;
  }
  get lanterns() {
    return this.jetties.lanterns;
  }

  /** Boats under way, for the tests and the console. */
  get sailing() {
    let n = 0;
    for (const f of this.all()) if (f.voyage) n++;
    return n;
  }
  get count() {
    let n = this.jetties.count;
    for (const f of this.all())
      n += 1 + (f.foam ? 1 : 0) + f.wake.length + (f.lamp ? 2 : 0) + (f.beam ? 1 : 0);
    return n;
  }

  /** Lay the courses again before the next frame. */
  invalidate() {
    this.stale = true;
  }

  drop(i: number) {
    const list = this.tiles.get(i);
    if (!list) return;
    for (const f of list) this.clear(f);
    this.tiles.delete(i);
    this.stale = true;
  }
  private clear(f: Floater) {
    for (const s of [f.body, f.foam, ...f.wake, f.lamp?.lantern, f.lamp?.glimmer]) s?.destroy();
    f.beam?.destroy({ children: true });
  }

  /** The harbours on the map: their jetties, and the boats that belong there. */
  setHarbours(harbours: readonly Harbour[]) {
    const key = (h: Harbour) => `${h.x},${h.y},${h.rot}`,
      keep = new Set(harbours.map(key));
    if (keep.size === this.ports.size && [...keep].every((k) => this.ports.has(k))) return;
    for (const [k, port] of this.ports)
      if (!keep.has(k)) {
        for (const f of port.boats) this.clear(f);
        this.ports.delete(k);
      }
    for (const h of harbours) {
      if (this.ports.has(key(h))) continue;
      // where the water lies on the camera's side, the boats lie before the quay
      const over = !jettyBehind(h.rot) ? depthKey(h.x + h.w - 1, h.y + h.h - 1, 21) : -Infinity,
        boats: Floater[] = [];
      for (const b of moored(h)) {
        const f = this.make(b.id, b.x, b.y, headingOf(b.angle), true, over);
        if (f) boats.push(f);
      }
      this.ports.set(key(h), { harbour: h, boats });
    }
    this.jetties.set(harbours);
    this.stale = true;
  }

  /** What floats on tile `i`; false for a piece whose picture is missing. */
  add(i: number, piece: BankPiece): boolean {
    const { map } = this.host;
    const boat = piece.id in BOATS;
    const wx = Math.round((piece.x + map.originX) * 16),
      wy = Math.round((piece.y + map.originY) * 16);
    const heading = boat ? Math.floor(hash2(wx, wy, map.seed + 2143) * 24) : 0;
    const f = this.make(piece.id, piece.x, piece.y, heading);
    if (!f) return false;
    const list = this.tiles.get(i);
    if (list) list.push(f);
    else this.tiles.set(i, [f]);
    this.stale = true;
    return true;
  }

  private make(id: string, x: number, y: number, heading: number, berth = false, over = -Infinity) {
    const { map } = this.host,
      key = id in BOATS ? `boats/${id}_${heading}` : `banks/${id}`;
    if (!this.host.atlas.has(key)) return null;
    const foam = this.sprite(`${key}_foam`, this.host.ground);
    const body = this.sprite(key, this.host.objects)!;
    body.tint = this.host.tint();
    const wx = Math.round((x + map.originX) * 16),
      wy = Math.round((y + map.originY) * 16);
    const f: Floater = {
      id,
      x,
      y,
      phase: hash2(wx, wy, map.seed + 2141) * Math.PI * 2,
      body,
      foam,
      heading,
      voyage: null,
      wake: [],
      lamp: null,
      beam: null,
      shownFor: APPEAR,
      over,
      tile: Math.round(y) * map.w + Math.round(x),
      loose: !berth && id !== 'lighthouse',
    };
    return f;
  }

  private sprite(key: string, parent: Container) {
    if (!this.host.atlas.has(key)) return null;
    const s = new Sprite({ cullable: true, eventMode: 'none' });
    this.wear(s, key);
    parent.addChild(s);
    return s;
  }
  private wear(s: Sprite, key: string) {
    const f = this.host.atlas.get(key);
    s.texture = f.texture;
    s.anchor.set(f.anchorX, f.anchorY);
  }

  setTint(tint: number) {
    for (const f of this.all()) f.body.tint = tint;
    this.jetties.setTint(tint);
  }
  /** The night, 0 day to 1 deep night. */
  setNight(night: number) {
    this.night = night;
    this.jetties.setNight(night);
  }

  /** Gives every boat its course, or none. One that keeps its course sails on without a jump. */
  private plan() {
    this.stale = false;
    const { map, clear, lies } = this.host,
      boats: Floater[] = [],
      still = new Set<number>(),
      towers = new Set<number>();
    for (const [i, list] of this.tiles)
      for (const f of list)
        if (f.id in BOATS) boats.push(f);
        else {
          still.add(i);
          if (f.id === 'lighthouse') towers.add(i);
        }
    const open = (loose: boolean) => (x: number, y: number) => {
      const lying = lies(y * map.w + x);
      return clear(x, y) && lying !== 'fixed' && (loose || !lying);
    };
    // a harbour's boats have the first choice of the water before it
    const taken = new Set<number>();
    for (const { harbour, boats: own } of this.ports.values()) {
      const plan = planHarbour(map, harbour, towers, taken, open(true));
      own.forEach((f, n) => this.send(f, plan.get(n) ?? null));
    }
    this.lanes = new Set(taken);
    for (const { harbour } of this.ports.values())
      for (const t of harbour.water) still.add(t.y * map.w + t.x);
    const plan = planVoyages(map, boats, still, open(false), taken);
    boats.forEach((f, n) => this.send(f, plan.get(n) ?? null));
  }
  private send(f: Floater, next: Voyage | null) {
    const was = f.voyage;
    if (was?.length === next?.length && was?.points[1].x === next?.points[1].x) return;
    f.voyage = next;
    f.shownFor = 0;
    for (const s of f.wake) s.destroy();
    f.wake = [];
    if (next && this.host.atlas.has('boats/wake'))
      for (let k = 0; k < WAKE * 2; k++) f.wake.push(this.sprite('boats/wake', this.host.ground)!);
  }

  /**
   * One frame. `sail` seconds pass for what goes about (none while the game is paused); `clock` is
   * the water's own time, for the swell; `near` false hides everything, and without `moving` it all
   * lies still.
   */
  update(
    sail: number,
    dt: number,
    clock: number,
    near: boolean,
    moving: boolean,
    view: { x: number; y: number; w: number; h: number } | null,
  ) {
    if (this.stale) this.plan();
    if (moving) this.sailed += sail;
    this.jetties.show(near);
    this.afloatCount = 0;
    for (const f of this.all()) {
      f.shownFor = Math.min(APPEAR, f.shownFor + dt);
      this.move(f, clock, near, moving, view);
    }
  }

  private move(
    f: Floater,
    clock: number,
    near: boolean,
    moving: boolean,
    view: { x: number; y: number; w: number; h: number } | null,
  ) {
    let { x, y } = f,
      far = 0,
      pace = 1,
      turn = 1,
      angle = f.heading * ((2 * Math.PI) / BOAT_HEADINGS);
    const facing = PADDLE[f.id];
    if (f.voyage) {
      const { port } = f.voyage;
      if (port) ({ far, pace } = outward(f.voyage, port, this.sailed));
      else far = f.voyage.start + this.sailed * BOATS[f.id].speed;
      const at = voyageAt(f.voyage, far);
      x = at.x;
      y = at.y;
      angle = at.angle;
      f.heading = headingOf(at.angle);
    } else if (facing !== undefined) {
      // across the screen and back, a little nearer on the way out: a slim round
      const t = this.sailed * PADDLE_PACE * 2 * Math.PI + f.phase,
        across = Math.sin(t) * PADDLE_REACH,
        deep = Math.cos(t) * PADDLE_REACH * 0.3;
      x += across + deep;
      y += -across + deep;
      // it turns about at the ends of its way
      if (facing) turn = facing * Math.max(-1, Math.min(1, Math.cos(t) * 5));
    }
    const at = this.host.surface(x, y),
      shown =
        near &&
        !(f.loose && !f.voyage && this.lanes.has(f.tile)) &&
        (!view ||
          (at.x > view.x - MARGIN &&
            at.x < view.x + view.w + MARGIN &&
            at.y > view.y - MARGIN &&
            at.y < view.y + view.h + MARGIN)),
      alpha = f.shownFor / APPEAR;
    f.body.visible = shown;
    if (f.foam) f.foam.visible = shown;
    for (const s of f.wake) s.visible = shown;
    this.shine(f, at, shown ? alpha : 0, x, y);
    if (!shown) return;
    const boat = BOATS[f.id],
      drawn = (this.afloat[this.afloatCount++] ??= {
        x: 0,
        y: 0,
        angle: 0,
        speed: 0,
        half: 0,
        lamp: 0,
        alpha: 0,
      });
    drawn.x = x;
    drawn.y = y;
    // a lighthouse heads the way its beam does
    drawn.angle = f.beam ? this.beamAngle(f) : angle;
    drawn.speed = f.voyage && boat ? boat.speed * pace : 0;
    drawn.half = boat?.half ?? 0;
    drawn.lamp = boat?.lamp ?? (f.id === 'lighthouse' ? LIGHTHOUSE.height : 0);
    drawn.alpha = alpha;
    const px = Math.round(at.x * 4) / 4,
      py = Math.round(at.y * 4) / 4,
      swell = f.id !== 'lighthouse' && moving;
    if (f.id in BOATS) {
      const key = `boats/${f.id}_${f.heading}`;
      this.wear(f.body, key);
      if (f.foam) this.wear(f.foam, `${key}_foam`);
      f.body.rotation = swell ? 0.022 * Math.sin(clock * 1.05 + f.phase * 1.7) : 0;
    }
    f.body.position.set(px, py + (swell ? 0.7 * Math.sin(clock * 1.4 + f.phase) : 0));
    f.body.scale.x = turn;
    f.body.alpha = alpha;
    f.body.zIndex = depthKey(x, y, 10);
    if (!f.voyage || pace === 0) f.body.zIndex = Math.max(f.body.zIndex, f.over);
    if (f.foam) {
      f.foam.position.set(px, py);
      f.foam.scale.x = turn;
      f.foam.alpha = alpha * (moving ? 0.8 + 0.2 * Math.sin(clock * 1.1 + f.phase) : 0.9);
    }
    if (f.voyage && f.wake.length) {
      // a boat at the jetty or backing out leaves no wake, and one under way draws it out slowly
      const { port } = f.voyage,
        drawn = !port ? 1 : pace <= 0 ? 0 : Math.min(1, (far - port.astern) / 1.6);
      this.trail(f, f.voyage, far, clock, alpha * drawn * (pace < 1 ? 0.5 : 1));
    }
  }

  /** The wake: strokes that spread and fade behind the stern, along the way it came. */
  private trail(f: Floater, v: Voyage, far: number, clock: number, alpha: number) {
    const { half } = BOATS[f.id];
    for (let k = 0; k < WAKE; k++) {
      // the strokes lie on the water and the boat leaves them behind
      const drift = ((far / WAKE_STEP) % 1) * WAKE_STEP,
        back = half * 0.75 + k * WAKE_STEP + drift,
        at = voyageAt(v, far - back),
        out = 0.07 + (back - half * 0.75) * 0.2,
        fade = 1 - (back - half * 0.75) / (WAKE * WAKE_STEP);
      for (const side of [-1, 1]) {
        const s = f.wake[k * 2 + (side + 1) / 2],
          a = at.angle + side * 0.2,
          p = this.host.surface(
            at.x - Math.sin(at.angle) * side * out,
            at.y + Math.cos(at.angle) * side * out,
          );
        s.position.set(p.x, p.y);
        s.rotation = Math.atan2((Math.cos(a) + Math.sin(a)) / 2, Math.cos(a) - Math.sin(a));
        s.scale.set(0.9 + 0.5 * (1 - fade), 0.9);
        s.alpha =
          alpha *
          (Math.min(1, fade * 1.1) * Math.min(1, (back - half * 0.7) * 8) * 0.75 +
            0.05 * Math.sin(clock * 2 + k));
      }
    }
  }

  private glow(k: { tint: number; scale: number }, parent: Container, emissive: boolean) {
    const s = this.sprite('fx/glow', parent)!;
    s.blendMode = 'add';
    s.tint = k.tint;
    s.scale.set(k.scale);
    if (emissive) s.label = 'emissive';
    return s;
  }

  /** The lights of a boat or a lighthouse whose waterline is at `at`. */
  private shine(f: Floater, at: { x: number; y: number }, alpha: number, x: number, y: number) {
    const tower = f.id === 'lighthouse',
      height = tower ? LIGHTHOUSE.height : BOATS[f.id]?.lamp,
      on = this.night > 0.05 && alpha > 0;
    if (!height || (!on && !f.lamp) || !this.host.atlas.has('fx/glow')) return;
    const lantern = tower ? LIGHTHOUSE : LANTERN;
    f.lamp ??= {
      lantern: this.glow(lantern, this.host.objects, true),
      glimmer: this.glow(GLIMMER, this.host.lights, false),
    };
    const { lantern: lamp, glimmer } = f.lamp;
    lamp.visible = glimmer.visible = on;
    if (tower && !f.beam) this.host.lights.addChild((f.beam = beamOf()));
    if (f.beam) f.beam.visible = on;
    if (!on) return;
    lamp.position.set(at.x, at.y - height);
    lamp.zIndex = depthKey(x, y, 10.5);
    lamp.alpha = alpha * this.night * lantern.alpha;
    glimmer.position.set(at.x, at.y + 3);
    glimmer.alpha = alpha * this.night * GLIMMER.alpha;
    if (f.beam) {
      f.beam.position.set(at.x, at.y);
      f.beam.alpha = this.night * alpha;
      f.beam.children[0].rotation = this.beamAngle(f);
    }
  }
  private beamAngle(f: Floater) {
    return (this.sailed * BEAM.pace + f.phase) * 2 * Math.PI;
  }
}

/** A lighthouse's beam on the water: a wedge of light that fades out, laid flat by the 2:1 camera. */
function beamOf() {
  const flat = new Container({ cullable: false, eventMode: 'none' }),
    wedge = new Graphics(),
    r = BEAM.reach * 45,
    steps = 9;
  for (let k = 0; k < steps; k++) {
    const far = (r * (k + 1)) / steps;
    for (const way of [0, Math.PI])
      wedge
        .moveTo(0, 0)
        .lineTo(far * Math.cos(way - BEAM.half), far * Math.sin(way - BEAM.half))
        .lineTo(far * Math.cos(way + BEAM.half), far * Math.sin(way + BEAM.half))
        .closePath()
        .fill({ color: 0xffe4a0, alpha: 0.004 + 0.022 * (1 - k / steps) ** 1.5 });
  }
  wedge.blendMode = 'add';
  flat.scale.y = 0.5;
  flat.addChild(wedge);
  return flat;
}
