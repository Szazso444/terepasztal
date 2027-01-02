import { Container, Sprite } from 'pixi.js';
import { CouplingSprites, type LinkKind } from './couplingSprites';
import { SurfaceAssets, windowSprite } from './surfaceAssets';
import { setOwnTint } from './atmosphere';
import { SwingSprite } from './swingSprite';
import type { AtlasRegistry, FrameInfo } from '../engine/atlas';
import type { VehicleTextures } from '../engine/vehicleTextures';
import { tileToWorld, depthKey } from '../engine/iso';
import type { Train } from '../sim/trains';
import type { TrackClass } from '../world/track';
import { cargoDef } from '../sim/cargo';
import { CLASS_LINE, classOf } from '../sim/compat';
import type { WheelFit } from '../data/content';
import { PAL, hex, type RGB } from '../art/palette';
import {
  locoFrame,
  wagonFrame,
  loadKind,
  loadFrame,
  loadTint,
  bogieFrame,
  bogieStyleOf,
} from '../art/frames';
import { FrameKeys, type KeysByFacing } from './frameKeys';
import { LEVEL_GRADE, heightOf, type Bend } from './bodyPitch';
import { pitchOnRail, LEVEL_GROUND, type Ground } from './slope';
import { PhaseCounter, WheelRolls, phaseIndex, phaseKey } from './runningGear';
import { layerPortals, type TunnelPortals } from './tunnelPortals';
import { layerTubes, type HyperTubes } from './hyperTube';
import { layerBeams, type RaisedBeams } from './raisedBeam';
import { layerBores, type BoreView } from './boreView';
import { layerSpans, type SpanView } from './spanView';
import { BEAM_RIDE } from '../art/trackIllustrated';
import { seatRigid } from './rigidSeat';
import { bodyStrips, depthOn, layerSlices, type BodyStrip, type Slices } from './slices';
import { TUBE_FLOOR_PX } from '../art/tubeArt';
import { advanceSpin, DistanceGlide, spinPhase } from './wheelSpin';
import { spriteFacing, snapTrainPixel } from './spriteFacing';
import type { ShadowBody, TrainShadows } from './trainShadow';
import type { OverheadLines } from './overheadLines';
import type { ScreenBody } from './powerLines';
import { pantographsOf, Pantographs } from './pantograph';
import {
  facingOf,
  DRAWN_FACINGS,
  mirrorFacing,
  residualRotation,
  ROTATION_SHARE,
  UP_TILE_PX,
  type VehicleSpec,
  type VehiclePose,
} from '../sim/body';

interface Sprites<S> {
  parts: S[];
  undercarriage: Container;
  bogies: S[];
  load: S | null;
  /** the further overlays of a long wagon's load (`LoadFit.copies`), after `load` */
  loadMore: S[];
  spec: VehicleSpec;
}
/** A vehicle on the generated or painted sprites: 48 facings, wheel phases by `_w<k>` frames. */
interface PlainVehicle extends Sprites<Sprite> {
  stem: null;
}
/** A vehicle with a rendered model: it draws its own sprite sets, `stem` being what they start with. */
interface ModelVehicle extends Sprites<SwingSprite> {
  stem: string;
}
type VehicleSprites = PlainVehicle | ModelVehicle;

/** Where a drawn body part stood this frame: its centre on the rail, axis, length and depths. */
interface DrawnEnd {
  x: number;
  y: number;
  angle: number;
  L: number;
  /** at its back and at its front, along `angle` */
  z: [number, number];
  visible: boolean;
  /** the level it is on (`Train.levelAt`) */
  level: number;
}

/** How a rendered model's sprite was last placed: what its window light is placed like. */
interface Placed {
  key: string;
  frame: FrameInfo;
  flip: boolean;
}

/** The wagon at a place in the consist; null for an engine and for a push-pull set's tail car. */
function wagonAt(t: Train, i: number) {
  return t.wagons[i - t.locos.length] ?? null;
}
/** The engine at a place in the consist, a push-pull set's tail car included; null for a wagon. */
function engineAt(t: Train, i: number) {
  if (i < t.locos.length) return t.locos[i].def;
  return wagonAt(t, i) ? null : t.tailDef;
}
/** One of a train's vehicles by its place in the consist. */
function vehicleDef(t: Train, i: number) {
  return engineAt(t, i) ?? t.wagons[i - t.locos.length].def;
}
/**
 * The stem of a vehicle's rendered model (`rolling/loco_<id>`, `rolling/wagon_<id>`), or null for
 * a vehicle without one (no row in gear.json and locoFit.json): every model branch hangs on it.
 */
function modelStem(t: Train, i: number): string | null {
  const def = vehicleDef(t, i);
  if (!def.spriteGear) return null;
  return `rolling/${engineAt(t, i) ? 'loco' : 'wagon'}_${def.id}`;
}

/** The light in an engine's cab against a coach's: dim and warm. */
export const CAB_LIGHT = 0x7a6248;

/**
 * Depth-sorted rigid segments, with independently swivelling bogies beneath the raised decks
 * and cargo overlays above loaded wagons. Bodies use 48 facings and a small residual rotation; a
 * rendered model instead shows its nearest rendered heading intact, with trucks and turning wheels
 * of its own, and tilts as a whole on a grade.
 */
export class TrainRenderer {
  private surfaces = new SurfaceAssets();
  private windowLights = new Map<Container, Sprite>();
  /** A rendered model's window lights: images posed as its own are, by the part they light. */
  private modelLights = new Map<Container, SwingSprite>();
  /** A body part's or a truck's layer of turning wheels, by the sprite that owns it. */
  private wheelLayers = new Map<Container, SwingSprite>();
  /** How far through its cycle each wheel layer is (0..1), by the same owner. */
  private spin = new Map<Container, number>();
  /** The track each train has covered, glided between sim ticks (`wheelSpin.ts`). */
  private glide = new DistanceGlide();
  private night = 0;
  setWindowNight(night: number) {
    this.night = night;
    for (const light of this.windowLights.values()) light.alpha = night * 0.9;
    for (const light of this.modelLights.values()) light.alpha = night * 0.9;
    this.shadows?.setNight(night);
  }
  private cars = new Map<number, VehicleSprites[]>();
  /** Each train's couplings: one drawn link per joint between two rendered models, in joint order. */
  private links = new Map<number, CouplingSprites[]>();
  /** train under the cursor (bright outline pulse) and the selected one (steady tint) */
  hoverId: number | null = null;
  selectedId: number | null = null;
  /** told where each model stands, to keep its pictures on the card; none when absent */
  textures: VehicleTextures | null = null;
  /**
   * The trains out of view, by id, and since when (`clock`). Their sprites are kept as last drawn
   * and not rendered, with all that moves of them: wheels, rolls, pantographs.
   */
  private readonly offView = new Map<
    number,
    { train: Train; since: number; tube: boolean; guideway: boolean }
  >();
  /** seconds the train being drawn has been out of view; 0 for one that was not */
  private away = 0;
  /** the shadow the trains lay on the ground (trainShadow.ts); none when absent */
  shadows: TrainShadows | null = null;
  /** whether a place is under the ground, where no light throws one */
  shadeless: ((x: number, y: number) => boolean) | null = null;
  /**
   * The train being drawn floats on a guideway: what `ground` and `shadeless` go by where a railway
   * crosses one on the level, as only the maglev rides at the beam's height there.
   */
  onGuideway = false;
  /** The train being drawn is a pod in the Hyperloop Tube, high over the ground. */
  private onTube = false;
  /** The depth of the body being drawn in its tube or on its beam; null for one on the ground. */
  private podZ: number | null = null;
  /** How much of its shadow each body part throws now: it comes and goes softly at a portal. */
  private shade = new WeakMap<Container, number>();
  /** The overhead line (overheadLines.ts), which sorts over the trains; none when absent. */
  private lines: OverheadLines | null = null;
  private pantographs: Pantographs | null = null;
  /** The vehicles of the last frame on the screen, for the wires that thin over them. */
  readonly bodies: ScreenBody[] = [];
  /** Tell the trains what hangs over them; `winter` makes the collectors spark more. */
  setOverhead(lines: OverheadLines, winter: () => boolean) {
    this.lines = lines;
    this.pantographs = new Pantographs(this.layer, lines, this.atlas);
    this.pantographs.winter = winter;
  }
  /** seconds since the last draw, for what moves by its own time */
  private dt = 0;
  /** vehicles standing inside an engine shed are not drawn */
  hideAt: ((x: number, y: number) => boolean) | null = null;
  /**
   * Is there a track piece on tile (x, y)? A vehicle whose centre is on a tile without one stands on
   * the virtual run a train is laid along behind its gate (`Train.spawnAt`), over bare ground, so
   * none of it is drawn until it rolls onto track. Bridge and tunnel floors are track pieces, so
   * they count. Null: every vehicle is drawn.
   */
  trackAt: ((x: number, y: number) => boolean) | null = null;
  /** How much of the night the vehicle being drawn takes, set per vehicle. */
  private share = NIGHT_SHARE;
  /** The vehicle being drawn stands off the track: set per vehicle, read when a part is posed. */
  private offTrack = false;
  private readonly frameKeys: FrameKeys;
  /** The portals in the layer: a car near one is masked, and one inside is hidden. */
  private readonly portals: TunnelPortals | undefined;
  /** The stretches of line below the ground, where one can be. */
  private readonly bores: BoreView | undefined;
  /** The bridges in the layer (`spanView.ts`), which any line's trains may be on. */
  private readonly spans: SpanView | undefined;
  /** The next pictures are of vehicle `i`: it may be on one of those stretches. */
  private enter(t: Train, i: number) {
    const p = t.poses?.[i];
    if (p) this.enterAt(p.x, p.y, t.levelAt?.(i) ?? 0);
  }
  /** The level of what is being drawn: 0 the ground and the ramps, -1 below, 1 and 2 on bridges. */
  private level = 0;
  private enterAt(x: number, y: number, level: number) {
    this.level = level;
    this.bores?.enter(x, y, level);
    this.spans?.enter(x, y, level);
  }
  private leave() {
    this.level = 0;
    this.bores?.leave();
    this.spans?.leave();
  }
  /** The tubes in the layer, which the pods ride in. */
  private readonly tubes: HyperTubes | undefined;
  /** The raised guideway in the layer, which the maglevs ride on. */
  private readonly beams: RaisedBeams | undefined;
  /** The layer's pictures drawn in strips: a car is longer than a tile, and one depth is not enough. */
  private readonly slices: Slices | undefined;
  /** The strips of the body being drawn; null when it is drawn whole. */
  private strips: BodyStrip[] | null = null;
  private hoverSince = 0;
  private clock = 0;
  /** wheel-phase frames per still frame, and each train's wheel roll (`runningGear.ts`) */
  private readonly phases: PhaseCounter;
  private readonly rolls = new WheelRolls();
  /** Whether a model's pages were ever asked for: only then is there anything to give back. */
  private pagesAsked = false;
  setHover(id: number | null) {
    if (id === this.hoverId) return;
    this.hoverId = id;
    this.hoverSince = this.clock;
  }
  constructor(
    private readonly atlas: AtlasRegistry,
    private readonly layer: Container,
    /** The rail at a tile position; trains climb hills on it. Level when absent. */
    private readonly rail: (x: number, y: number, axis?: 'x' | 'y') => Ground = () => LEVEL_GROUND,
  ) {
    this.frameKeys = new FrameKeys(atlas);
    this.phases = new PhaseCounter(atlas);
    this.portals = layerPortals.get(layer);
    this.tubes = layerTubes.get(layer);
    this.beams = layerBeams.get(layer);
    this.bores = layerBores.get(layer);
    this.spans = layerSpans.get(layer);
    this.slices = layerSlices.get(layer);
    layer.on('destroyed', () => this.surfaces.destroy());
  }

  /** The axis a maglev or a pod runs along, whose line may pass over another there. */
  private axis: 'x' | 'y' | undefined;
  private heads(angle: number) {
    this.axis =
      this.onTube || this.onGuideway ? (Math.abs(Math.cos(angle)) > 0.7 ? 'x' : 'y') : undefined;
  }
  /** What the train being drawn runs on at a tile position: the rail, or the floor of the tube. */
  private ground(x: number, y: number): Ground {
    const below = this.bores?.ground(x, y) ?? this.spans?.ground(x, y),
      g = !below
        ? this.rail(x, y, this.axis)
        : this.onGuideway
          ? { ...below, dz: below.dz - BEAM_RIDE * UP_TILE_PX }
          : below;
    return this.onTube ? { ...g, dz: g.dz - TUBE_FLOOR_PX } : g;
  }

  /** The sprites of vehicle `i`, each made by `blank`: the parts, then the bogies, then the load. */
  private build<S extends Container>(train: Train, i: number, blank: () => S): Sprites<S> {
    const spec = train.vehicleSpecs[i];
    const make = () => this.layer.addChild(blank());
    const parts = spec.segments.map(make);
    const undercarriage = new Container({ sortableChildren: true });
    this.layer.addChild(undercarriage);

    const bogies: S[] = [];
    if (spec.drawBogies)
      for (const s of spec.segments)
        for (let b = 0; b < s.nb; b++) bogies.push(undercarriage.addChild(blank()));
    let load: S | null = null;
    const loadMore: S[] = [];
    const wagon = wagonAt(train, i);
    if (wagon && loadKind(wagon.def) !== 'none') {
      load = make();
      for (let k = 1; k < (wagon.def.load?.copies ?? 1); k++) loadMore.push(make());
    }
    return { parts, undercarriage, bogies, load, loadMore, spec };
  }

  /** Where each car stands in the layer (world px), for what must not hide a train. */
  *positions(): Iterable<{ x: number; y: number }> {
    for (const [id, cars] of this.cars)
      if (!this.offView.has(id)) for (const c of cars) if (c.parts[0]?.visible) yield c.parts[0];
    // a train out of view still stands among its trees: they are as they should be when it is seen
    for (const { train, tube, guideway } of this.offView.values())
      for (let i = 0; i < train.poses.length; i++) {
        const at = this.standsAt(train, i, tube, guideway);
        if (at) yield at;
      }
  }

  /**
   * Where car `i` of a train that is not drawn stands in the layer, as it would be drawn: on the
   * ground, a bridge, a guideway or in its tube; null where nothing of it would show (below the
   * ground, in a shed or a mountain, off the track).
   */
  private standsAt(t: Train, i: number, tube: boolean, guideway: boolean) {
    const { x, y, heading } = t.poses[i];
    // `ground` goes by the train it is asked about, here as while it draws
    const was = { tube: this.onTube, guideway: this.onGuideway, axis: this.axis };
    this.onTube = tube;
    this.onGuideway = guideway;
    this.heads(heading);
    this.enter(t, i);
    let at: { x: number; y: number } | null = null;
    const level = this.level;
    if (
      level >= 0 &&
      !this.hideAt?.(Math.floor(x + 0.5), Math.floor(y + 0.5)) &&
      // a stretch has its track there, over the ground
      !(!level && this.trackAt && !this.trackAt(Math.round(x), Math.round(y))) &&
      (this.spans?.riding || !this.portals?.inside(x, y))
    ) {
      const w = tileToWorld(x, y);
      at = { x: snapTrainPixel(w.x), y: snapTrainPixel(w.y) + this.ground(x, y).dz };
    }
    this.leave();
    this.onTube = was.tube;
    this.onGuideway = was.guideway;
    this.axis = was.axis;
    return at;
  }

  /**
   * A train that is not drawn still takes the bridges it is on apart (`SpanView.ride`). Pieces of one
   * shape share a picture, painted by the first of them that wants it, so what a bridge looks like
   * goes by where its trains have run; that is not to differ with where the camera was, or with how
   * soon the pictures of the trains were in.
   */
  private rideUnseen(t: Train) {
    if (!this.spans || !t.poses) return;
    for (let i = 0; i < t.poses.length; i++) {
      const { x, y } = t.poses[i];
      this.enter(t, i);
      if (this.spans.riding) this.spans.ride(x, y, t.vehicleSpecs[i].L / 2, depthKey(x, y, 15));
    }
    this.leave();
  }

  /** Stop rendering a train that has left the view; it stays as it is until it is back. */
  private hide(t: Train) {
    if (this.offView.has(t.id)) return;
    const since = this.clock - this.dt;
    this.offView.set(t.id, { train: t, since, tube: this.onTube, guideway: this.onGuideway });
    this.setRendered(t.id, false);
  }

  /** A train is drawn: the seconds it was out of view, 0 when it was not. */
  private reveal(id: number): number {
    const gone = this.offView.get(id);
    if (!gone) return 0;
    this.offView.delete(id);
    this.setRendered(id, true);
    // the track run meanwhile is not rolled through in one frame
    this.glide.drop(id);
    return this.clock - this.dt - gone.since;
  }

  /** Show or keep from the screen all a train has in the layer; what is `visible` stays so. */
  private setRendered(id: number, on: boolean) {
    const set = (s: Container | null | undefined) => {
      if (s) s.renderable = on;
    };
    for (const c of this.cars.get(id) ?? []) {
      for (const s of c.parts) {
        set(s);
        set(this.windowLights.get(s));
        set(this.modelLights.get(s));
        set(this.wheelLayers.get(s));
        this.pantographs?.setRendered(s, on);
        // under a portal it comes and goes softly: out of view it is simply as it should be
        this.shade.delete(s);
      }
      set(c.undercarriage);
      set(c.load);
      for (const s of c.loadMore) set(s);
    }
    for (const g of this.links.get(id) ?? []) set(g);
  }

  private ensure(train: Train): VehicleSprites[] {
    let list = this.cars.get(train.id);
    const specs = train.vehicleSpecs;
    const n = specs.length;
    if (!list) {
      list = [];
      this.cars.set(train.id, list);
    }
    // rebuild when the consist changed shape
    if (
      list.length !== n ||
      list.some(
        (c, i) =>
          c.stem !== modelStem(train, i) ||
          c.spec.plan !== specs[i].plan ||
          c.spec.L !== specs[i].L ||
          c.spec.segments.some(
            (s, k) => s.nb !== specs[i].segments[k]?.nb || s.bogie !== specs[i].segments[k]?.bogie,
          ),
      )
    ) {
      for (const c of list) this.destroyCar(c);
      list.length = 0;
      for (let i = 0; i < n; i++) {
        const stem = modelStem(train, i);
        if (stem) list.push({ ...this.build(train, i, () => new SwingSprite()), stem });
        else
          list.push({
            ...this.build(train, i, () => new Sprite({ cullable: true })),
            stem: null,
          });
      }
    }
    return list;
  }
  private destroyCar(c: VehicleSprites) {
    for (const s of c.parts) {
      this.windowLights.get(s)?.destroy();
      this.windowLights.delete(s);
      this.modelLights.get(s)?.destroy();
      this.modelLights.delete(s);
      this.wheelLayers.get(s)?.destroy();
      this.wheelLayers.delete(s);
      this.spin.delete(s);
      this.pantographs?.drop(s);
      s.destroy();
    }
    for (const b of c.bogies) {
      this.wheelLayers.delete(b);
      this.spin.delete(b);
    }
    c.undercarriage.destroy({ children: true });
    c.load?.destroy();
    for (const s of c.loadMore) s.destroy();
  }

  remove(trainId: number) {
    this.offView.delete(trainId);
    for (const c of this.cars.get(trainId) ?? []) this.destroyCar(c);
    this.cars.delete(trainId);
    this.rolls.drop(trainId);
    for (const g of this.links.get(trainId) ?? []) g.destroy();
    this.links.delete(trainId);
    this.glide.drop(trainId);
  }

  /**
   * Place a sprite for a tile-space heading: pick the facing, mirror when needed, rotate the rest.
   * With a wheel `roll` (tiles, signed by the part's own nose) it shows the still frame's wheel
   * phase for it, when the atlas has phases. Returns the still frame's key either way.
   */
  private pose(
    s: Sprite,
    keys: KeysByFacing,
    x: number,
    y: number,
    angle: number,
    layer: number,
    roll?: number,
    ground = this.ground(x, y),
    half = 0,
  ) {
    const f = facingOf(angle);
    const drawn = DRAWN_FACINGS.has(f);
    const key = keys[drawn ? f : mirrorFacing(f)];
    const fr = this.atlas.get(
      roll === undefined ? key : phaseKey(key, phaseIndex(roll, this.phases.count(key))),
    );
    s.texture = fr.texture;
    s.anchor.set(fr.anchorX, fr.anchorY);
    s.scale.set(drawn ? 1 : -1, 1);
    s.rotation = residualRotation(angle, f) * ROTATION_SHARE;
    const wp = tileToWorld(x, y);
    // Each body part and bogie stands on the rail under it, pitched along its own heading only
    // (the rail is level across the track) and upright: its height does not change with the grade.
    const g = ground,
      cos = Math.cos(angle),
      sin = Math.sin(angle),
      along = g.sgx * cos + g.sgy * sin;
    pitchOnRail(s, snapTrainPixel(wp.x), snapTrainPixel(wp.y), g.dz, along, cos, sin);
    s.zIndex = this.podZ ?? depthKey(x, y, layer);
    s.visible =
      !this.offTrack && !(this.hideAt && this.hideAt(Math.floor(x + 0.5), Math.floor(y + 0.5)));
    if (this.spans?.riding) s.mask = null;
    else this.portals?.dress(s, x, y, half, angle);
    this.bores?.dress(s, x, y, half);
    return key;
  }

  /** The pitch `poseModel` last placed a sprite with. */
  private bend: Bend = { length: 1, width: 1, height: 1, cos: 1, sin: 0, grade: 0, turn: 0 };
  /** The box of each rendered body part, by its part's name. */
  private boxes = new Map<string, Box>();

  /** The box of `body`, its height read off the first picture of it that is shown, `frame`. */
  private boxOf(body: Body, frame: FrameInfo, cos: number, sin: number): Box {
    let box = this.boxes.get(body.stem);
    if (!box) {
      const { length } = body,
        width = body.narrow ? NARROW_WIDTH : BODY_WIDTH,
        height = heightOf(frame.anchorY * frame.h, length, width, cos, sin);
      box = { length, width, height };
      this.boxes.set(body.stem, box);
    }
    return box;
  }

  /**
   * Place a rendered model's sprite at the nearest rendered heading. Prefer a real rear/other-side
   * frame; a set with 48 headings uses a mirrored twin when that heading is absent. It is placed in
   * sixths of a pixel: each sprite of a vehicle is placed on its own (a body, its trucks, a tender),
   * so on whole pixels they stepped at different moments and jolted against each other.
   */
  private poseModel(
    s: SwingSprite,
    frameFor: (f: number) => string,
    x: number,
    y: number,
    angle: number,
    layer: number,
    ground = this.ground(x, y),
    facings = 48,
    half = 0,
    exact = false,
    body?: Body,
  ): Placed {
    const f = spriteFacing(angle, facings);
    const drawn = (facings === 48 && DRAWN_FACINGS.has(f)) || this.atlas.has(frameFor(f));
    const twin = (((facings / 4 - f) % facings) + facings) % facings;
    const key = frameFor(drawn ? f : twin);
    const fr = this.atlas.get(key);
    const wp = tileToWorld(x, y);
    // Each body part and truck stands on the rail under it, pitched along its own heading only (the
    // rail is level across the track).
    const g = ground,
      cos = Math.cos(angle),
      sin = Math.sin(angle),
      along = g.sgx * cos + g.sgy * sin;
    // a picture drawn at 48 headings beside a body at 192 (a cargo overlay) is turned the rest of
    // the way, as the generated vehicles are, instead of stepping 7.5° at a time against the body
    const turn = exact && facings === 48 ? residualRotation(angle, f) : 0;
    const bend = this.bend,
      box = body ? this.boxOf(body, fr, cos, sin) : TRUCK_BOX;
    bend.length = box.length;
    bend.width = box.width;
    bend.height = box.height;
    bend.cos = cos;
    bend.sin = sin;
    bend.grade = -along / UP_TILE_PX;
    // on level rail the picture is turned as it is; on a grade it is turned before it is pitched
    const level = Math.abs(bend.grade) <= LEVEL_GRADE;
    bend.turn = level ? 0 : turn;
    s.rotation = level ? turn : 0;
    s.show(fr, !drawn, bend);
    s.position.set(snapTrainPixel(wp.x), snapTrainPixel(wp.y) + g.dz);
    s.zIndex = this.podZ ?? depthKey(x, y, layer);
    s.visible =
      !this.offTrack && !(this.hideAt && this.hideAt(Math.floor(x + 0.5), Math.floor(y + 0.5)));
    if (this.spans?.riding) s.mask = null;
    else this.portals?.dress(s, x, y, half, angle);
    this.bores?.dress(s, x, y, half);
    return { key, frame: fr, flip: !drawn };
  }

  /**
   * The layer of turning wheels over (or under) the sprite that owns them: the frame for how far
   * its wheels have turned, posed exactly as its owner. `rolled` is the track covered since the
   * last frame, towards the owner's own front. A fast train's wheels are held to a third of a cycle
   * a frame, so they never seem to stand or run backwards. A wheel layer of its own (`w.layer`, a
   * body's coupled wheels and rods) holds only what shows of them over the body: at a heading where
   * the body hides them all it has no frame and is not drawn.
   */
  private turnWheels(
    owner: SwingSprite,
    parent: Container,
    stem: string,
    w: WheelFit | undefined,
    rolled: number,
    angle: number,
    facings: number,
    tint: number,
    place: (s: SwingSprite, frameFor: (f: number) => string) => void,
  ): SwingSprite | null {
    let ws = this.wheelLayers.get(owner) ?? null;
    if (!w || w.integrated || (!w.layer && !this.atlas.has(`${stem}_w0_f0`))) {
      if (ws) ws.visible = false;
      return null;
    }
    if (!ws) {
      ws = new SwingSprite();
      parent.addChild(ws);
      this.wheelLayers.set(owner, ws);
    }
    const u = advanceSpin(this.spin.get(owner) ?? 0, rolled, w.cycle);
    this.spin.set(owner, u);
    const phase = spinPhase(u, w.phases);
    // a facing in which the owner covers its wheels entirely has no frame
    let f0: number;
    if (facings === 48) {
      f0 = facingOf(angle);
      if (!DRAWN_FACINGS.has(f0)) f0 = mirrorFacing(f0);
    } else f0 = spriteFacing(angle, facings);
    if (!this.atlas.has(`${stem}_w${phase}_f${f0}`)) {
      ws.visible = false;
      return ws;
    }
    place(ws, (f) => `${stem}_w${phase}_f${f}`);
    setOwnTint(ws, tint, this.share);
    ws.visible = owner.visible;
    return ws;
  }

  /**
   * A rigid body rests on its end bogies: its height and pitch are the chord between the rail
   * under the first and the last, so on a vertical curve it follows the rail it rides instead of
   * the slope under its own centre.
   */
  private bodyGround(
    seg: VehiclePose['segments'][number],
    prev: VehiclePose['segments'][number] | undefined,
    alpha: number,
    x: number,
    y: number,
  ): Ground {
    const n = seg.bogies.length;
    // one that floats stands on no bogies: it lies along what it rides as well as a rigid body can
    if (this.onGuideway || this.onTube) {
      const angle = prev ? lerpAngle(prev.angle, seg.angle, alpha) : seg.angle;
      this.heads(angle);
      const track = this.trackAt,
        on = track
          ? (px: number, py: number) =>
              !!this.bores?.on(px, py) ||
              !!this.spans?.under(px, py) ||
              track(Math.round(px), Math.round(py))
          : undefined;
      return seatRigid(this.ground.bind(this), x, y, angle, seg.L / 2, on);
    }
    if (n < 2) return this.ground(x, y);
    const first = seg.bogies[0],
      last = seg.bogies[n - 1],
      pf = prev?.bogies[0],
      pl = prev?.bogies[n - 1],
      ax = pf ? lerp(pf.drawX, first.drawX, alpha) : first.drawX,
      ay = pf ? lerp(pf.drawY, first.drawY, alpha) : first.drawY,
      bx = pl ? lerp(pl.drawX, last.drawX, alpha) : last.drawX,
      by = pl ? lerp(pl.drawY, last.drawY, alpha) : last.drawY,
      ga = this.ground(ax, ay),
      gb = this.ground(bx, by),
      dx = bx - ax,
      dy = by - ay,
      len2 = dx * dx + dy * dy;
    if (len2 < 1e-6) return this.ground(x, y);
    const t = ((x - ax) * dx + (y - ay) * dy) / len2,
      rise = (gb.dz - ga.dz) / len2;
    // Rise per tile along each axis, so the body pitches along the chord.
    return { dz: lerp(ga.dz, gb.dz, t), sgx: rise * dx, sgy: rise * dy };
  }

  /**
   * What to do with a train. Its rendered models' pages load on demand: this asks for them, and a
   * train whose models are not all in yet is 'gone' (its sprites, if any, go) until they are, a
   * frame or a few later. A model train not on the map yet asks for nothing.
   *
   * With `textures`, a train with no vehicle in or near the view is 'off': only its vehicles'
   * centres are read, and the bodies (`vehiclePoses`) are worked out for drawn trains alone.
   */
  private standing(t: Train): 'draw' | 'off' | 'gone' {
    const textures = this.textures;
    const placed = textures ? t.poses.length > 0 : t.vehiclePoses.some(Boolean);
    let ready = true;
    let inView = !textures;
    // a model still of the season the screen has left is not shown: it is off until it is made
    let held = false;
    // one that is drawn stays so a little further out, or it would come and go at the edge
    const shown = this.cars.has(t.id) && !this.offView.has(t.id);
    for (let i = 0; i < t.vehicleSpecs.length; i++) {
      const stem = modelStem(t, i);
      const at = textures && t.poses[i];
      if (at && textures.see(at.x, at.y, t.speed, stem, shown)) inView = true;
      if (!stem) continue;
      this.pagesAsked = true;
      if (textures && !textures.usable(stem)) held = true;
      ready = placed && this.atlas.want(stem) && ready;
    }
    if (!ready || !placed) return 'gone';
    return inView && !held ? 'draw' : 'off';
  }

  /** Update sprites; alpha interpolates between the last two sim poses. */
  update(trains: Iterable<Train>, alpha: number, dt = 0) {
    this.clock += dt;
    this.dt = dt;
    this.pantographs?.update(dt);
    this.lines?.begin();
    this.bodies.length = 0;
    const seen = new Set<number>();
    this.shadows?.begin();
    this.textures?.begin();
    this.tubes?.begin();
    this.bores?.begin();
    this.spans?.begin();
    for (const t of trains) {
      this.onTube = CLASS_LINE[classOf(vehicleDef(t, 0))] === 'hyperloop';
      this.onGuideway = t.locoDef?.gauge === 'maglev';
      this.axis = undefined;
      const standing = this.standing(t);
      if (standing !== 'draw') this.rideUnseen(t);
      if (standing === 'gone') continue;
      seen.add(t.id);
      if (standing === 'off') {
        this.hide(t);
        continue;
      }
      this.away = this.reveal(t.id);
      const list = this.ensure(t);
      // a hovered train flashes bright for a moment; the selected one stays lit
      let tint = 0xffffff;
      if (t.id === this.hoverId) {
        const age = this.clock - this.hoverSince;
        const pulse = age < 0.9 ? 0.5 + 0.5 * Math.abs(Math.sin(age * 9)) : 0.25;
        tint = mix(0xffffff, 0x9be8ff, pulse);
      } else if (t.id === this.selectedId) tint = 0xc8f0ff;
      // the wheels turn with the distance run, backwards while the train runs tail first
      const roll = this.rolls.advance(t.id, t.distance, t.reversed);
      // track covered since the last frame, nose first (a consist running tail first rolls back)
      const moved = this.glide.advance(t.id, t.distance, alpha);
      const rolled = t.reversed ? -moved : moved;
      /** each rendered model's drawn parts this frame, for the couplings between them */
      const drawn = list.map((c, i): DrawnEnd[] => {
        // at night a wagon's bright paint is taken down further: blue stays vivid under a blue night
        this.enter(t, i);
        const own = i < t.locos.length ? tint : mix(tint, WAGON_NIGHT, this.night);
        if (c.stem !== null) return this.drawModel(t, i, c, alpha, rolled, own);
        this.drawPlain(t, i, c, alpha, roll, own);
        return [];
      });
      this.leave();
      this.couple(t, drawn, tint);
      this.coverOverhead(t, list, alpha);
      this.throwShadow(t, list, alpha, dt);
    }
    this.textures?.end();
    this.shadows?.end();
    this.tubes?.end();
    this.bores?.end();
    this.spans?.end();
    this.onTube = false;
    this.lines?.end();
    this.lines?.glint(this.bodies);
    this.pantographs?.settle();
    for (const id of [...this.cars.keys(), ...this.offView.keys()])
      if (!seen.has(id)) this.remove(id);
    // vehicles no longer shown give their pages back after a while
    if (this.pagesAsked) this.atlas.sweep();
  }

  /** Sort the overhead line over the bodies of one train, where they were just drawn. */
  private coverOverhead(t: Train, list: VehicleSprites[], alpha: number) {
    // a pod runs over every wire, inside its tube
    if (!this.lines || this.onTube) return;
    for (let i = 0; i < list.length; i++) {
      const previous = t.prevVehiclePoses[i]?.segments;
      t.vehiclePoses[i]?.segments.forEach((seg, k) => {
        const s = list[i].parts[k],
          ps = previous?.[k];
        if (!s?.visible) return;
        const x = ps ? lerp(ps.x, seg.x, alpha) : seg.x,
          y = ps ? lerp(ps.y, seg.y, alpha) : seg.y,
          angle = ps ? lerpAngle(ps.angle, seg.angle, alpha) : seg.angle;
        const own = depthKey(x, y, 15),
          strips = s.zIndex === own ? this.stripsOf(x, y, angle, seg.L) : null;
        for (const p of strips ?? [{ along: 0, half: seg.L / 2, under: 0 }])
          this.lines!.cover(
            x + p.along * Math.cos(angle),
            y + p.along * Math.sin(angle),
            angle,
            p.half,
            s.zIndex - p.under,
            t.levelAt?.(i) ?? 0,
          );
        const dx = (Math.cos(angle) * seg.L) / 2,
          dy = (Math.sin(angle) * seg.L) / 2,
          dz = s.y - tileToWorld(x, y).y,
          from = { x: x - dx, y: y - dy },
          to = { x: x + dx, y: y + dy },
          a = tileToWorld(from.x, from.y),
          b = tileToWorld(to.x, to.y);
        a.y += dz;
        b.y += dz;
        const under = Math.max(0, ...(strips ?? []).map((p) => p.under));
        this.bodies.push({ a, b, z: s.zIndex - under, from, to });
      });
    }
  }

  /**
   * The pantographs that stand on segment `si` of vehicle `i`, whose picture `s` shows the heading
   * `angle` of the vehicle's front at (x, y). Their places are given from the vehicle's middle.
   */
  private drawPantographs(
    t: Train,
    i: number,
    si: number,
    s: Container,
    x: number,
    y: number,
    angle: number,
    ground: Ground,
    tint: number,
    speed: number,
  ) {
    const engine = engineAt(t, i);
    if (!this.pantographs || !engine) return;
    const fitted = pantographsOf(engine.id);
    if (!fitted.length) return;
    const spec = t.vehicleSpecs[i],
      seg = spec.segments[si],
      // the arc from the vehicle's front to each foot; a segment holds those over its length
      here = fitted.flatMap((fit) => {
        const d = spec.L / 2 - fit.at;
        const on = spec.segments.findIndex((q) => d <= q.front + q.L);
        if ((on < 0 ? spec.segments.length - 1 : on) !== si) return [];
        const from = seg.front + seg.L / 2 - d;
        return [{ ...fit, at: seg.mirror ? -from : from }];
      });
    if (!here.length) return;
    this.pantographs.draw(
      s,
      { x, y, angle, ground },
      here,
      {
        collector: engine.collector,
        level: this.level,
        visible: s.visible,
        speed,
        z: this.depthOn(s.zIndex, 0),
        // over every part of the roof its picture lies on
        zAt: this.strips
          ? (at) => this.depthOn(s.zIndex, seg.mirror !== t.reversed ? -at : at, PANTOGRAPH_REACH)
          : undefined,
        tint,
        night: this.night,
      },
      this.dt,
      this.away,
    );
  }

  /** The shadow of one train, from where its bodies were just drawn. */
  private throwShadow(t: Train, list: VehicleSprites[], alpha: number, dt: number) {
    if (!this.shadows) return;
    const bodies: ShadowBody[] = [],
      grounds: Ground[] = [];
    list.forEach((c, i) => {
      const cur = t.vehiclePoses[i],
        previous = t.prevVehiclePoses[i]?.segments,
        narrow = vehicleDef(t, i).gauge === 'narrow';
      this.enter(t, i);
      cur?.segments.forEach((seg, k) => {
        const ps = previous?.[k],
          s = c.parts[k],
          x = ps ? lerp(ps.x, seg.x, alpha) : seg.x,
          y = ps ? lerp(ps.y, seg.y, alpha) : seg.y,
          angle = ps ? lerpAngle(ps.angle, seg.angle, alpha) : seg.angle,
          shown =
            s?.visible && !s.mask && !this.spans?.riding && !this.onTube && !this.shadeless?.(x, y)
              ? 1
              : 0,
          was = this.shade.get(s) ?? shown,
          strength = was + Math.sign(shown - was) * Math.min(Math.abs(shown - was), dt * 4),
          box = c.stem === null ? undefined : this.boxes.get(`${c.stem}_${seg.part}`);
        this.shade.set(s, strength);
        bodies.push({
          x,
          y,
          angle,
          length: seg.L,
          width: box?.width ?? (narrow ? NARROW_WIDTH : BODY_WIDTH),
          height: box?.height ?? (narrow ? 0.4 : 0.55),
          strength,
        });
        grounds.push(this.bodyGround(seg, ps, alpha, x, y));
      });
    });
    this.leave();
    this.shadows.add(bodies, grounds);
  }

  /** The depth of a body inside its tube or on its beam (`ride`); null for any other vehicle. */
  private rideDepth(x: number, y: number, angle: number, half: number) {
    this.heads(angle);
    const bridge = this.spans?.ride(x, y, half, depthKey(x, y, 15)) ?? null;
    if (bridge !== null) return bridge;
    const under = this.onTube ? this.tubes : this.onGuideway ? this.beams : undefined;
    return under?.ride(x, y, angle, half, depthKey(x, y, 15)) ?? null;
  }

  /**
   * The strips of a body `L` long at (x, y); a pod is drawn whole, within its tube, and so is what
   * is on a bridge or a raised guideway, which takes its depth from that (`rideDepth`).
   */
  private stripsOf(x: number, y: number, angle: number, L: number) {
    if (!this.slices || this.onTube || this.level) return null;
    if (this.podZ !== null && this.podZ !== depthKey(x, y, 15)) return null;
    return bodyStrips(x, y, angle, L, depthKey(x, y, 15), this.slices.lines);
  }
  /** The depth of the body being drawn, itself at `own`, `along` tiles ahead of its middle. */
  private depthOn(own: number, along: number, reach = 0.02) {
    return depthOn(this.strips, own, along, reach);
  }
  /** The depth under all of the body being drawn, itself at `own`. */
  private depthUnder(own: number) {
    return own - Math.max(0, ...(this.strips ?? []).map((s) => s.under));
  }

  /** Draw vehicle `i` of a train, one without a rendered model. */
  private drawPlain(
    t: Train,
    i: number,
    c: PlainVehicle,
    alpha: number,
    roll: number | undefined,
    tint: number,
  ) {
    const cur: VehiclePose | undefined = t.vehiclePoses[i];
    if (!cur) return;
    const prev = t.prevVehiclePoses[i];
    // one on a stretch has its track there, over or under the ground
    this.offTrack =
      !this.level && !!this.trackAt && !this.trackAt(Math.round(cur.x), Math.round(cur.y));
    this.share = nightShare(t, i);
    const flip = t.reversed ? Math.PI : 0;
    const engine = engineAt(t, i);
    let bi = 0;
    const segments = cur.segments;
    const previous = prev?.segments;
    // the lowest depth of the segments, set once: a value that is set twice marks the layer to sort
    let under = Infinity;
    for (let si = 0; si < segments.length; si++) {
      const seg = segments[si];
      const ps = previous?.[si];
      const x = ps ? ps.x + (seg.x - ps.x) * alpha : seg.x;
      const y = ps ? ps.y + (seg.y - ps.y) * alpha : seg.y;
      const angle = ps ? lerpAngle(ps.angle, seg.angle, alpha) : seg.angle;
      const shown = angle + flip + (seg.mirror ? Math.PI : 0);
      const s = c.parts[si];
      this.podZ = this.rideDepth(x, y, angle, seg.L / 2);
      this.strips = this.stripsOf(x, y, angle, seg.L);
      const middle = tileToWorld(x, y).x;
      const keys = engine
        ? this.frameKeys.loco(engine, seg.part)
        : this.frameKeys.wagon(t.wagons[i - t.locos.length].def);
      const styles = vehicleDef(t, i).bogieStyle;
      // a segment drawn back to front turns its gear the other way, and so do its bogies
      const partRoll = roll === undefined ? undefined : seg.mirror ? -roll : roll;
      const key = this.pose(
        s,
        keys,
        x,
        y,
        shown,
        15,
        partRoll,
        this.bodyGround(seg, ps, alpha, x, y),
        seg.L / 2,
      );
      const fr = this.atlas.get(key);
      // Procedural vehicle windows carry explicit amber palette pixels.
      // Illustrated replacements need their own authored mask; never light a boiler.
      if (fr.texture.frame.width / fr.w === 1) {
        let light = this.windowLights.get(s);
        if (!light) {
          light = windowSprite();
          this.layer.addChild(light);
          this.windowLights.set(s, light);
        }
        light.texture = this.surfaces.window(key, fr, true);
        light.anchor.set(fr.anchorX, fr.anchorY);
        light.alpha = this.night * 0.9;
        light.position.copyFrom(s.position);
        light.scale.copyFrom(s.scale);
        light.rotation = s.rotation;
        light.skew.copyFrom(s.skew);
        light.zIndex = s.zIndex + 0.01;
        light.visible = s.visible;
        light.mask = s.mask;
        this.slices?.carry(light, middle, this.strips);
      } else {
        const light = this.windowLights.get(s);
        if (light) light.visible = false;
      }
      // under the night's colour where the layer has one (atmosphere.ts)
      setOwnTint(s, tint, this.share);
      this.slices?.carry(s, middle, this.strips);
      under = Math.min(under, this.depthUnder(s.zIndex) - 1);
      if (c.spec.drawBogies)
        for (let k = 0; k < seg.bogies.length; k++) {
          const b = seg.bogies[k];
          const pb = ps?.bogies[k];
          // Each wheel group follows its own rail point and tangent; the raised body
          // occludes it naturally, leaving the wheels and sideways slide visible.
          const bx = pb ? pb.drawX + (b.drawX - pb.drawX) * alpha : b.drawX;
          const by = pb ? pb.drawY + (b.drawY - pb.drawY) * alpha : b.drawY;
          const ba = pb ? lerpAngle(pb.angle, b.angle, alpha) : b.angle;
          const bs = c.bogies[bi++];
          if (!bs) continue;
          if (b.hidden) {
            bs.visible = false;
            continue;
          }
          // bogies are posed in track order; a reversed vehicle or a mirrored segment meets
          // them back to front, and its styled trucks (cylinders ahead) must face its own front
          const back = t.reversed !== seg.mirror;
          const nb = seg.bogies.length;
          const style = bogieStyleOf(styles, seg.part, back ? nb - 1 - k : k);
          if (style === 'none') {
            bs.visible = false;
            continue;
          }
          const heading = ba + (back ? Math.PI : 0);
          const narrow = vehicleDef(t, i).gauge === 'narrow';
          this.pose(bs, this.frameKeys.bogie(style, b.kind, narrow), bx, by, heading, 14, partRoll);
          bs.visible &&= s.visible;
          // always just under its own body: the depth key is by position, and a bogie
          // ahead of the body centre (towards the camera) would otherwise paint over it
          bs.zIndex = s.zIndex - 1;
          setOwnTint(bs, tint, this.share);
        }
      if (c.load && si === 0) {
        const w = t.wagons[i - t.locos.length];
        if (w.cargo && w.amount > 0.5) {
          const kind = loadKind(w.def, w.cargo);
          const thin = w.def.gauge === 'narrow';
          this.pose(
            c.load,
            this.frameKeys.load(kind, thin),
            x,
            y,
            shown,
            16,
            undefined,
            this.bodyGround(seg, ps, alpha, x, y),
            seg.L / 2,
          );
          const col = (PAL as unknown as Record<string, RGB>)[cargoDef(w.cargo).color] ?? PAL.white;
          setOwnTint(c.load, hex(loadTint(kind, thin, col)), this.share);
          this.slices?.carry(c.load, middle, this.strips);
        } else c.load.visible = false;
        for (const m of c.loadMore) m.visible = false;
      }
    }
    this.podZ = null;
    c.undercarriage.zIndex = under;
    setOwnTint(c.undercarriage, 0xffffff, this.share);
  }

  /**
   * Draw vehicle `i` of a train, one with a rendered model: its own sprite sets, by its own number
   * of headings, with its trucks and its turning wheels. `rolled` is the track covered since the
   * last frame. Returns where its body parts stood.
   */
  private drawModel(
    t: Train,
    i: number,
    c: ModelVehicle,
    alpha: number,
    rolled: number,
    tint: number,
  ): DrawnEnd[] {
    const ends: DrawnEnd[] = [];
    const cur: VehiclePose | undefined = t.vehiclePoses[i];
    if (!cur) return ends;
    const prev = t.prevVehiclePoses[i];
    // one on a stretch has its track there, over or under the ground
    this.offTrack =
      !this.level && !!this.trackAt && !this.trackAt(Math.round(cur.x), Math.round(cur.y));
    this.share = nightShare(t, i);
    const flip = t.reversed ? Math.PI : 0;
    const engine = engineAt(t, i);
    const vdef = vehicleDef(t, i);
    const { stem } = c;
    const facings = vdef.spriteFacings ?? 48;
    const narrow = vdef.gauge === 'narrow';
    let bi = 0;
    const previous = prev?.segments;
    // the lowest depth of the segments, set once: a value that is set twice marks the layer to sort
    let under = Infinity;
    cur.segments.forEach((seg, si) => {
      const ps = previous?.[si];
      const x = ps ? ps.x + (seg.x - ps.x) * alpha : seg.x;
      const y = ps ? ps.y + (seg.y - ps.y) * alpha : seg.y;
      const angle = ps ? lerpAngle(ps.angle, seg.angle, alpha) : seg.angle;
      const shown = angle + flip + (seg.mirror ? Math.PI : 0);
      const s = c.parts[si];
      this.podZ = this.rideDepth(x, y, angle, seg.L / 2);
      this.strips = this.stripsOf(x, y, angle, seg.L);
      const middle = tileToWorld(x, y).x;
      const partRolled = seg.mirror ? -rolled : rolled;
      // its own picture of this part, else what a plain vehicle would show
      let frameFor = (f: number) => {
        const own = `${stem}_${seg.part}_f${f}`;
        if (this.atlas.has(own)) return own;
        return engine
          ? locoFrame(this.atlas, engine, f, seg.part)
          : wagonFrame(this.atlas, t.wagons[i - t.locos.length].def, f);
      };
      const integrated = vdef.wheels?.[seg.part];
      if (integrated?.integrated) {
        const u = advanceSpin(this.spin.get(s) ?? 0, partRolled, integrated.cycle);
        this.spin.set(s, u);
        const phase = spinPhase(u, integrated.phases);
        frameFor = (f: number) => `${stem}_${seg.part}_w${phase}_f${f}`;
      }
      const ground = this.bodyGround(seg, ps, alpha, x, y);
      const body = { stem: `${stem}_${seg.part}`, length: seg.L, narrow };
      const half = seg.L / 2;
      const placed = this.poseModel(
        s,
        frameFor,
        x,
        y,
        shown,
        15,
        ground,
        facings,
        half,
        false,
        body,
      );
      const key = placed.key;
      const fr = placed.frame;
      // the heading the picture shows, which is what stands on its roof
      const face = (spriteFacing(shown, facings) * Math.PI * 2) / facings;
      // paused or standing it covers no track, whatever speed it holds
      const speed = rolled ? t.speed : 0;
      this.drawPantographs(t, i, si, s, x, y, face, ground, tint, speed);
      // A rendered model brings its window panes as a frame of its own (`…_lit_f<n>`). Procedural
      // vehicle windows carry explicit amber palette pixels. Any other illustrated replacement
      // stays dark: never light a boiler.
      const litKey = key.replace(/(?:_w\d+)?_f(\d+)$/, '_lit_f$1');
      const lit = litKey !== key && this.atlas.has(litKey) ? this.atlas.get(litKey) : null;
      const own = key.startsWith(`${stem}_`);
      if (lit || (!own && fr.texture.frame.width / fr.w === 1)) {
        let light = this.modelLights.get(s);
        if (!light) {
          light = new SwingSprite('emissive');
          light.blendMode = 'add';
          this.layer.addChild(light);
          this.modelLights.set(s, light);
        }
        // the panes' picture uses exactly the body's anchor and facing
        light.show(
          lit ?? { ...fr, texture: this.surfaces.window(key, fr, true) },
          placed.flip,
          this.bend,
        );
        // a cab is lit by its instruments, a coach by its lamps
        light.tint = key.startsWith('rolling/loco_') ? CAB_LIGHT : 0xffffff;
        light.alpha = this.night * 0.9;
        light.position.copyFrom(s.position);
        light.scale.copyFrom(s.scale);
        light.rotation = s.rotation;
        light.skew.copyFrom(s.skew);
        light.zIndex = s.zIndex + 0.01;
        light.visible = s.visible;
        light.mask = s.mask;
        this.slices?.carry(light, middle, this.strips);
      } else {
        const light = this.modelLights.get(s);
        if (light) light.visible = false;
      }
      // under the night's colour where the layer has one (atmosphere.ts)
      setOwnTint(s, tint, this.share);
      this.slices?.carry(s, middle, this.strips);
      ends.push({
        x,
        y,
        angle,
        L: seg.L,
        z: [this.depthOn(s.zIndex, -half), this.depthOn(s.zIndex, half)],
        visible: s.visible,
        level: this.level,
      });
      // wheels fixed in this part's frame (coupled wheels and their rods, a rigid tender's, a
      // two-axle wagon's): a layer of their own drawn right over the body, posed as it is
      const wheels = vdef.wheels?.[seg.part];
      const ws = this.turnWheels(
        s,
        this.layer,
        `${stem}_${wheels?.layer ?? seg.part}`,
        wheels,
        partRolled,
        shown,
        facings,
        tint,
        (w, frame) => this.poseModel(w, frame, x, y, shown, 15, ground, facings, 0, false, body),
      );
      if (ws) {
        ws.zIndex = s.zIndex + 0.005;
        this.slices?.carry(ws, middle, this.strips);
      }
      under = Math.min(under, this.depthUnder(s.zIndex) - 1);
      if (c.spec.drawBogies)
        seg.bogies.forEach((b, k) => {
          const pb = ps?.bogies[k];
          // Each wheel group follows its own rail point and tangent; the raised body
          // occludes it naturally, leaving the wheels and sideways slide visible.
          const bx = pb ? pb.drawX + (b.drawX - pb.drawX) * alpha : b.drawX;
          const by = pb ? pb.drawY + (b.drawY - pb.drawY) * alpha : b.drawY;
          const ba = pb ? lerpAngle(pb.angle, b.angle, alpha) : b.angle;
          const bs = c.bogies[bi++];
          if (!bs) return;
          if (b.hidden) {
            bs.visible = false;
            return;
          }
          // bogies are posed in track order; a reversed vehicle or a mirrored segment meets
          // them back to front, and its styled trucks (cylinders ahead) must face its own front
          const back = t.reversed !== seg.mirror;
          const nb = seg.bogies.length;
          const style = bogieStyleOf(vdef.bogieStyle, seg.part, back ? nb - 1 - k : k);
          if (style === 'none') {
            bs.visible = false;
            return;
          }
          const heading = ba + (back ? Math.PI : 0);
          // a rendered model brings each of its trucks as a sprite set of its own
          const truck = b.truck !== undefined && b.truck >= 0 ? `${seg.part}-t${b.truck}` : null;
          const mine = truck !== null && this.atlas.has(`${stem}_${truck}_f0`);
          const originOffset = mine ? (vdef.truckOffsets?.[truck] ?? 0) : 0;
          const spriteX = bx - Math.cos(heading) * originOffset;
          const spriteY = by - Math.sin(heading) * originOffset;
          const truckWheels = mine ? vdef.wheels?.[truck] : undefined;
          let truckFrame = mine
            ? (f: number) => `${stem}_${truck}_f${f}`
            : (f: number) => bogieFrame(this.atlas, style, b.kind, f, narrow);
          if (truckWheels?.integrated) {
            const u = advanceSpin(this.spin.get(bs) ?? 0, partRolled, truckWheels.cycle);
            this.spin.set(bs, u);
            const phase = spinPhase(u, truckWheels.phases);
            truckFrame = (f: number) => `${stem}_${truck}_w${phase}_f${f}`;
          }
          const headings = mine ? facings : 48;
          this.poseModel(bs, truckFrame, spriteX, spriteY, heading, 14, undefined, headings);
          bs.visible &&= s.visible;
          // always just under its own body: the depth key is by position, and a bogie
          // ahead of the body centre (towards the camera) would otherwise paint over it
          bs.zIndex = s.zIndex - 1;
          setOwnTint(bs, tint, this.share);
          if (mine) {
            const ws = this.turnWheels(
              bs,
              c.undercarriage,
              `${stem}_${truckWheels?.layer ?? truck}`,
              truckWheels,
              partRolled,
              heading,
              facings,
              tint,
              (w, frame) =>
                this.poseModel(w, frame, spriteX, spriteY, heading, 14, undefined, facings),
            );
            if (ws) ws.zIndex = bs.zIndex + 0.5;
          } else {
            const ws = this.wheelLayers.get(bs);
            if (ws) ws.visible = false;
          }
        });
      // the cargo overlay of a rendered open wagon sits as its model's `load` fit says: raised to the
      // rim of a deep body, laid several times along a long one
      if (c.load && si === 0) {
        const w = t.wagons[i - t.locos.length];
        const fit = w.def.load;
        if (w.cargo && w.amount > 0.5) {
          const kind = loadKind(w.def, w.cargo);
          const thin = w.def.gauge === 'narrow';
          const seat = fit?.lift ? { ...ground, dz: ground.dz - fit.lift } : ground;
          const col = (PAL as unknown as Record<string, RGB>)[cargoDef(w.cargo).color] ?? PAL.white;
          // laid from the far end to the near one, so that the nearer overlaps the farther
          const near = Math.cos(angle) + Math.sin(angle) < 0 ? -1 : 1;
          const own = fit?.own ? w.def.id : undefined;
          [c.load, ...c.loadMore].forEach((sprite, k, all) => {
            const d = near * (k - (all.length - 1) / 2) * (fit?.spacing ?? 0.8);
            this.poseModel(
              sprite,
              (f) => loadFrame(kind, f, thin, own, k),
              x + Math.cos(angle) * d,
              y + Math.sin(angle) * d,
              shown,
              16,
              seat,
              undefined,
              seg.L / 2,
              true,
              body,
            );
            // every copy takes the depth of the wagon's middle: placed by its own position the far ones
            // would be drawn under the body they lie on
            sprite.zIndex = this.podZ === null ? s.zIndex + 1 : s.zIndex + 0.02;
            setOwnTint(sprite, hex(loadTint(kind, thin, col)), this.share);
            this.slices?.carry(sprite, middle, this.strips);
          });
        } else {
          c.load.visible = false;
          for (const m of c.loadMore) m.visible = false;
        }
      }
    });
    this.podZ = null;
    c.undercarriage.zIndex = under;
    setOwnTint(c.undercarriage, 0xffffff, this.share);
    return ends;
  }

  /**
   * The couplings: a short dark link across each gap between two coupled rendered models
   * (consecutive vehicles, and an engine and its tender), from the one's coupling face to the
   * other's, at buffer height over the rail. It stretches and swings with the gap on a curve. Drawn
   * just over the farther body (whose end face is the one the camera sees) and under the nearer
   * one; under both where they stand side by side across the screen. An engine's drawbar to its
   * tender is always under both: their ends all but meet, or overlap. A vehicle without a rendered
   * model has no coupling drawn: `drawn` holds nothing for it.
   */
  private couple(t: Train, drawn: DrawnEnd[][], tint: number) {
    const pairs: [DrawnEnd[], DrawnEnd[], kind: LinkKind][] = [];
    // from far off a coupling is less than a pixel: none is shown
    const tiny = !!this.lines && this.lines.screenScale < COUPLER_SEEN;
    const specs = t.vehicleSpecs;
    for (let i = 0; i < drawn.length; i++) {
      const segs = specs[i]?.segments ?? [];
      // an engine and its tender, drawn as two bodies of one vehicle
      for (let k = 0; k + 1 < drawn[i].length; k++) {
        const a = segs[k],
          b = segs[k + 1];
        if (!a || !b || a.hinge || b.hinge) continue;
        const parts = [a.part, b.part];
        if (parts.includes('engine') && parts.includes('tender'))
          pairs.push([[drawn[i][k]], [drawn[i][k + 1]], 'bar']);
      }
      if (!drawn[i].length || !drawn[i + 1]?.length) continue;
      // a magnetic line's cars are joined inside their shells
      if (LOOSE[CLASS_LINE[classOf(vehicleDef(t, i))]]) continue;
      const coaches = gangwayed(t, i) && gangwayed(t, i + 1);
      pairs.push([drawn[i], drawn[i + 1], coaches ? 'gangway' : 'screw']);
    }
    let links = this.links.get(t.id);
    if (!links) this.links.set(t.id, (links = []));
    while (links.length > pairs.length) links.pop()!.destroy();
    while (links.length < pairs.length) {
      const g = new CouplingSprites();
      this.layer.addChild(g);
      links.push(g);
    }
    pairs.forEach(([A, B, kind], j) => {
      const g = links[j],
        drawbar = kind === 'bar';
      if (tiny) {
        g.visible = false;
        return;
      }
      // the facing ends: the nearest pair of body ends between the two
      let best: {
        ax: number;
        ay: number;
        bx: number;
        by: number;
        a: DrawnEnd;
        b: DrawnEnd;
        za: number;
        zb: number;
      } | null = null;
      let bd = Infinity;
      for (const a of A)
        for (const b of B)
          for (const sa of [-1, 1])
            for (const sb of [-1, 1]) {
              const ax = a.x + (Math.cos(a.angle) * sa * a.L) / 2,
                ay = a.y + (Math.sin(a.angle) * sa * a.L) / 2,
                bx = b.x + (Math.cos(b.angle) * sb * b.L) / 2,
                by = b.y + (Math.sin(b.angle) * sb * b.L) / 2,
                d = (ax - bx) ** 2 + (ay - by) ** 2;
              if (d < bd) {
                bd = d;
                best = { ax, ay, bx, by, a, b, za: a.z[sa > 0 ? 1 : 0], zb: b.z[sb > 0 ? 1 : 0] };
              }
            }
      if (!best || bd > COUPLER_REACH ** 2 || !best.a.visible || !best.b.visible) {
        g.visible = false;
        return;
      }
      const { ax, ay, bx, by, a, b, za, zb } = best;
      this.enterAt(a.x, a.y, a.level);
      const far = Math.min(za, zb),
        near = Math.max(za, zb),
        // a gap to see between two cars, one of them nearer the camera than the other
        between = !drawbar && near - far > 1.2;
      // a little way in under each body, so the bar meets its headstock without a seam; further in
      // under the nearer body, which hides it, so it still meets a picture whose facing is a few
      // degrees off the body's axis
      const inward = (px: number, py: number, e: DrawnEnd, z: number) => {
        const c = Math.cos(e.angle),
          s = Math.sin(e.angle),
          k = between && z === near ? COUPLER_UNDER : COUPLER_IN,
          u = (px - e.x) * c + (py - e.y) * s > 0 ? -k : k;
        return [px + c * u, py + s * u];
      };
      const lift = COUPLER_H * UP_TILE_PX;
      const screen = ([x, y]: number[]) => {
        const w = tileToWorld(x, y);
        return [w.x, w.y + this.ground(x, y).dz - lift];
      };
      const [x0, y0] = screen(inward(ax, ay, a, za)),
        [x1, y1] = screen(inward(bx, by, b, zb));
      // the sprites are built once; a frame only places them, so nothing is rebuilt
      g.position.set(x0, y0);
      g.set(x1 - x0, y1 - y0, kind);
      // under the night's colour where the layer has one (atmosphere.ts)
      setOwnTint(g, tint, NIGHT_SHARE);
      g.visible = true;
      // just over the farther body and under the nearer body and its trucks, else under both: it
      // shows in whatever gap their pictures leave
      const mid = depthKey((ax + bx) / 2, (ay + by) / 2, 15);
      g.zIndex = between ? Math.min(near - 1.05, Math.max(far + 0.02, mid)) : far - 0.01;
      // after that: a portal has the last word, or a coupling at its mouth would draw over the dark
      if (this.spans?.riding) g.mask = null;
      else this.portals?.dress(g, (ax + bx) / 2, (ay + by) / 2);
      if (this.bores?.within) this.bores.dress(g, (ax + bx) / 2, (ay + by) / 2);
      this.leave();
    });
  }
}

/**
 * How much of the night's colour a train takes: the wagons nearly all of it, as the houses do, or
 * they glow in the dark. Black iron has little light to lose: under the whole of it an engine is a
 * hole in the picture, where the player most wants to see what runs.
 */
export const NIGHT_SHARE = 0.92;
export const ENGINE_NIGHT_SHARE = 0.72;
/** A wagon's own tint in deep night, over the atmosphere's: less of its blue than of its red. */
const WAGON_NIGHT = 0xd8d0c0;
/** The share of the vehicle at a place in the consist. */
function nightShare(t: Train, i: number) {
  return i < t.locos.length ? ENGINE_NIGHT_SHARE : NIGHT_SHARE;
}
/** The size of a body as it pitches on a grade, tiles. */
type Box = Pick<Bend, 'length' | 'width' | 'height'>;
/** A body part with a rendered model: its name, its length and its gauge, for the box it pitches as. */
interface Body {
  stem: string;
  length: number;
  narrow: boolean;
}
/** A body's width over its sides, tiles (3 m; 2.1 m on the narrow gauge). */
const BODY_WIDTH = 0.48,
  NARROW_WIDTH = 0.34;
/** A truck: its wheels and frames, under the body. */
const TRUCK_BOX: Box = { length: 0.5, width: 0.36, height: 0.15 };

/** Under this screen scale (device px per world px) no coupling is drawn. */
const COUPLER_SEEN = 1;
/** The lines whose cars show no coupling. */
const LOOSE: Partial<Record<TrackClass, true>> = { maglev: true, hyperloop: true };
/** Has the vehicle at a place in the consist a corridor connection: a coach, or the mail van? */
function gangwayed(t: Train, i: number) {
  if (engineAt(t, i)) return false;
  const def = t.wagons[i - t.locos.length].def;
  return def.carries === 'people' || def.id === 'mail_van';
}
/** A coupling's height over the rail, tiles of height (about 1.06 m, buffer height). */
const COUPLER_H = 0.17;
/** How far a coupling reaches in under each body from its end, tiles. */
const COUPLER_IN = 0.03;
/** How far it reaches in under the nearer body of the two, which covers it, tiles. */
const COUPLER_UNDER = 0.15;
/** How far each way along the roof a pantograph's picture reaches, tiles. */
const PANTOGRAPH_REACH = 0.3;
/** Body ends further apart than this (tiles) are not coupled (a consist being rebuilt). */
const COUPLER_REACH = 0.6;
function lerp(a: number, b: number, t: number) {
  return a + (b - a) * t;
}

function lerpAngle(a: number, b: number, t: number) {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

function mix(a: number, b: number, t: number) {
  const ch = (v: number, sh: number) => (v >> sh) & 0xff;
  const r = Math.round(ch(a, 16) + (ch(b, 16) - ch(a, 16)) * t);
  const g = Math.round(ch(a, 8) + (ch(b, 8) - ch(a, 8)) * t);
  const bl = Math.round(ch(a, 0) + (ch(b, 0) - ch(a, 0)) * t);
  return (r << 16) | (g << 8) | bl;
}
