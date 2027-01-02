import { Graphics, Sprite, type Container } from 'pixi.js';
import type { AtlasRegistry } from '../engine/atlas';
import { PERSON_PX } from './assetScale';
import { Terrain, type GameMap } from '../world/tiles';
import { depthKey, tileToWorld, worldToTile } from '../engine/iso';
import { lot } from './lifeMotion';
import { setOwnTint } from './atmosphere';
import { animalFrame, COATS, type AnimalPose } from '../art/animals';

/**
 * Ambient life: a few grazing animals by each farm, a flag and a figure or two on each station
 * (the birds and the wild animals are wildlife.ts). It is picture only: nothing here is in the simulation or the save, and every
 * position comes from the map's seed and the structure's id, so the same save always shows the
 * same life. It is off with "Building life" (the player's less-motion setting).
 */

/** The most animals and figures alive at once. */
export const MAX_ANIMALS = 40;
const MAX_FIGURES = 12;

/** A stable 0..1 from a string and a salt, so a farm's animals do not change from run to run. */
export function lotOf(id: string, salt: number) {
  let h = 17;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0;
  return lot(h & 0xffff, (h >>> 16) & 0xffff, salt);
}

/**
 * How much of its colour an animal keeps at full night. The night colour multiplies every object
 * and the ground alike (`AtmosphereTint`, the ground's own multiply layer), so the animals take the
 * night as the grass does; but their coats are the lightest paint in the scene, a white sheep
 * three times as bright as the grass, and a multiply alone leaves them standing out of the dark.
 * They are dimmed further, in step with the night, until a coat is no brighter than the ground.
 */
export const ANIMAL_NIGHT_DIM = 0.5;

/** The tint an animal is given at `night` (0 day .. 1 deep night): white by day, dimmed by night. */
export function animalTint(night: number) {
  const n = Math.max(0, Math.min(1, night)),
    v = Math.round(255 * (1 - (1 - ANIMAL_NIGHT_DIM) * n));
  return (v << 16) | (v << 8) | v;
}

/** What an animal does all day: graze with its head going down and up, stand and look about, or lie. */
export type Habit = 'graze' | 'stand' | 'lie';

/**
 * The habit of animal `k` of structure `id`: most graze, some stand, a few lie down. A function of
 * the id alone, so a farm's herd is the same on every run.
 */
export function habitOf(id: string, k: number): Habit {
  const r = lotOf(id, 120 + k);
  return r < 0.15 ? 'lie' : r < 0.32 ? 'stand' : 'graze';
}

const CYCLE = ['up', 'lower', 'graze', 'graze', 'chew', 'graze'] as const;

/**
 * The pose of an animal at time `t`: a grazer raises its head, lowers it, grazes for twice as long,
 * chews, and goes round again, flicking its ear and tail now and then in place of the first raised
 * moment; a standing one looks about and flicks; a lying one does not move. `ph` is where in the
 * round it begins, `every` how long a round of three steps takes.
 */
export function poseAt(
  habit: Habit,
  t: number,
  ph: number,
  every: number,
  seed: number,
): AnimalPose {
  if (habit === 'lie') return 'lie';
  const n = Math.floor((t + ph * every) / (every / 3)),
    step = ((n % 6) + 6) % 6,
    round = Math.floor(n / 6),
    flick = lot(round, seed & 0xffff, 3) < (habit === 'stand' ? 0.5 : 0.3);
  if (habit === 'stand') return flick && step < 2 ? 'flick' : 'up';
  const pose = CYCLE[step];
  return pose === 'up' && flick ? 'flick' : pose;
}

/** The coat of animal `k` and the way it faces, from the id alone. */
export function coatOf(id: string, k: number, kind: 'sheep' | 'cow') {
  return {
    coat: Math.min(COATS[kind] - 1, Math.floor(lotOf(id, 100 + k) * COATS[kind])),
    facing: lotOf(id, 110 + k) < 0.5 ? ('l' as const) : ('r' as const),
  };
}

interface Grazer {
  s: Sprite;
  kind: 'sheep' | 'cow';
  coat: number;
  facing: 'l' | 'r';
  habit: Habit;
  seed: number;
  /** the frame it shows now, so a still animal is not given its texture again */
  shown: string;
  /** seconds between lowering and raising the head, and where in that it begins */
  every: number;
  ph: number;
  /** the tile it stands on, checked again now and then */
  tx: number;
  ty: number;
  /** whether its tile is still open ground */
  ok: boolean;
}
interface Site {
  /** what it was made for: the frame and the body's place, so the same call again changes nothing */
  made: string;
  grazers: Grazer[];
  flag: Sprite | null;
  figures: Sprite[];
  /** each figure's ground shadow, its resting height and its bob's phase */
  shades: { g: Graphics; y: number; ph: number }[];
  /** whether the cap left it with fewer than it should have */
  short: boolean;
}

export class AmbientLife {
  enabled = true;
  private readonly sites = new Map<string, Site>();
  /**
   * What each farm and station was placed with, so a short one can be made again. In the order
   * first placed, which is the order they are refilled in.
   */
  private readonly placed = new Map<string, { body: Sprite; frame: string }>();
  private t = 0;
  private figures = 0;
  /** whether this frame looks again at the animals' tiles: about once a second */
  private checkNow = false;
  private frames = 0;
  private animals = 0;
  /** the figures' own time: it runs on while the game is paused */
  private sky = 0;
  private lastNow = 0;
  /** the night the animals are tinted for, and its step, so they are only touched when it moves */
  private night = 0;
  private nightStep = -1;

  constructor(
    private readonly atlas: AtlasRegistry,
    private readonly layer: Container,
    private readonly map: GameMap,
    /** Whether a tile has track or a road on it: no animal stands there. */
    private readonly blocked: (x: number, y: number) => boolean = () => false,
  ) {}

  /** Structure `id` shows `frame` on `body`: give it what lives there; a different one loses it. */
  place(id: string, body: Sprite, frame: string) {
    const farm = /^structures\/farm/.test(frame),
      station = /^structures\/station_/.test(frame);
    if (farm || station) this.placed.set(id, { body, frame });
    else this.placed.delete(id);
    const made = `${frame}|${body.x}|${body.y}|${body.scale.x}`;
    if (this.sites.get(id)?.made === made) return;
    const freed = this.drop(id);
    if (farm || station) this.build(id, body, frame, made);
    // it takes its own room back first; what it no longer needs goes to the short ones
    if (freed) this.refill();
  }

  /** Make what lives on a farm or a station, as far as the caps allow. */
  private build(id: string, body: Sprite, frame: string, made: string) {
    const farm = /^structures\/farm/.test(frame),
      site: Site = { made, grazers: [], flag: null, figures: [], shades: [], short: false },
      sx = body.scale.x,
      add = (key: string) => {
        if (!this.atlas.has(key)) return null;
        const f = this.atlas.get(key),
          s = new Sprite({ texture: f.texture, cullable: true });
        s.anchor.set(f.anchorX, f.anchorY);
        s.eventMode = 'none';
        this.layer.addChild(s);
        return s;
      };
    if (farm) {
      let herd: { x: number; y: number } | null = null;
      const n = 4 + Math.floor(lotOf(id, 1) * 2),
        foot = worldToTile(body.x, body.y);
      for (let k = 0; k < n; k++) {
        if (this.animals >= MAX_ANIMALS) {
          site.short = true;
          break;
        }
        const kind = lotOf(id, 2 + k) < 0.55 ? 'sheep' : 'cow',
          { coat, facing } = coatOf(id, k, kind),
          habit = habitOf(id, k),
          s = add(animalFrame(kind, coat, habit === 'lie' ? 'lie' : 'up', facing));
        if (!s) continue;
        // the yard: tiles up to two from the farm's front, never track, road or water
        let spot: { x: number; y: number } | null = null;
        for (let tries = 0; tries < 8 && !spot; tries++) {
          // a loose herd: the first animal picks a tile, the others graze within a tile of it
          const near: number = herd ? 2 : 4,
            cx: number = herd ? herd.x : Math.round(foot.x),
            cy: number = herd ? herd.y : Math.round(foot.y),
            tx: number = cx + Math.round((lotOf(id, 10 + k * 8 + tries) - 0.5) * near),
            ty: number = cy + Math.round((lotOf(id, 80 + k * 8 + tries) - 0.5) * near);
          if (this.open(tx, ty))
            spot = { x: tx + lotOf(id, 20 + k) - 0.5, y: ty + lotOf(id, 30 + k) - 0.5 };
        }
        if (!spot) {
          s.destroy();
          continue;
        }
        const w = tileToWorld(spot.x, spot.y);
        s.position.set(Math.round(w.x), Math.round(w.y + (body.y - tileToWorld(foot.x, foot.y).y)));
        // drawn at the size it is shown: the picture's own pixels, times the building's scale
        s.scale.set(sx);
        setOwnTint(s, animalTint(this.night));
        herd ??= { x: Math.round(spot.x), y: Math.round(spot.y) };
        s.zIndex = depthKey(Math.round(spot.x), Math.round(spot.y), 12);
        site.grazers.push({
          s,
          kind,
          coat,
          facing,
          habit,
          seed: Math.floor(lotOf(id, 130 + k) * 65536),
          shown: '',
          every: 2.5 + lotOf(id, 40 + k) * 3,
          ph: lotOf(id, 50 + k) * 6,
          tx: Math.round(spot.x),
          ty: Math.round(spot.y),
          ok: true,
        });
        this.animals++;
      }
    } else {
      const top = body.y - body.anchor.y * body.texture.height * sx;
      site.flag = add('fx/flag_0');
      if (site.flag) {
        site.flag.position.set(body.x + (lotOf(id, 3) - 0.5) * 16 * sx, top + 8 * sx);
        site.flag.scale.set(Math.max(0.8, sx));
        site.flag.zIndex = body.zIndex + 5;
      }
      const n = 1 + Math.floor(lotOf(id, 4) * 2);
      for (let k = 0; k < n; k++) {
        if (this.figures >= MAX_FIGURES) {
          site.short = true;
          break;
        }
        const s = add(`people/walker_${Math.floor(lotOf(id, 50 + k) * 4)}_f0`);
        if (!s) continue;
        const f = this.atlas.get(`people/walker_0_f0`);
        // two heights, and a soft shadow on the ground that the feet stand in
        const tall = lotOf(id, 60 + k) < 0.5 ? 1 : 1.18;
        s.scale.set((PERSON_PX * tall) / f.h);
        s.position.set(body.x + (k ? 18 : -14) * sx, body.y + 8 * sx);
        s.zIndex = body.zIndex + 1;
        const g = new Graphics();
        g.ellipse(0, 0, 3.6 * tall, 1.5).fill({ color: 0x14181c, alpha: 0.34 });
        g.position.set(s.x + 0.8, s.y);
        g.zIndex = s.zIndex - 0.5;
        g.eventMode = 'none';
        this.layer.addChild(g);
        site.shades.push({ g, y: s.y, ph: lotOf(id, 70 + k) * 6 });
        site.figures.push(s);
        this.figures++;
      }
    }
    this.sites.set(id, site);
  }

  /** Whether an animal may stand on tile (x, y): on the map, dry, off the rails and the roads. */
  open(x: number, y: number) {
    if (x < 0 || y < 0 || x >= this.map.w || y >= this.map.h) return false;
    const t = this.map.terrain[y * this.map.w + x];
    return t !== Terrain.Water && t !== Terrain.Mountain && !this.blocked(x, y);
  }

  /** The tiles structure `id`'s animals stand on. */
  grazerTiles(id: string): [number, number][] {
    return (this.sites.get(id)?.grazers ?? []).map((g) => [g.tx, g.ty]);
  }

  /** Structure `id` is gone, and the room it had goes to the sites the cap left short. */
  remove(id: string) {
    this.placed.delete(id);
    if (this.drop(id)) this.refill();
  }

  /** Take away what lives at `id`; whether that freed any room under the caps. */
  private drop(id: string) {
    const site = this.sites.get(id);
    if (!site) return false;
    for (const g of site.grazers) g.s.destroy();
    site.flag?.destroy();
    for (const s of site.figures) s.destroy();
    for (const h of site.shades) h.g.destroy();
    this.animals -= site.grazers.length;
    this.figures -= site.figures.length;
    this.sites.delete(id);
    return site.grazers.length > 0 || site.figures.length > 0;
  }

  /** Make the short sites again, from the start, so they look as if they had had room. */
  private refill() {
    for (const [id, { body, frame }] of this.placed) {
      const site = this.sites.get(id);
      if (!site?.short) continue;
      // a destroyed body has no place to read any more
      if (body.destroyed) {
        this.placed.delete(id);
        continue;
      }
      const farm = /^structures\/farm/.test(frame);
      if (farm ? this.animals >= MAX_ANIMALS : this.figures >= MAX_FIGURES) continue;
      this.drop(id);
      this.build(id, body, frame, `${frame}|${body.x}|${body.y}|${body.scale.x}`);
    }
  }

  /** `night` 0..1; `dt` is 0 while the game is paused. */
  update(dt: number, night: number) {
    const on = this.enabled;
    this.t += dt;
    // the figures do not stop with the clock
    const now = typeof performance === 'undefined' ? 0 : performance.now() / 1000;
    this.sky += this.lastNow ? Math.min(0.1, now - this.lastNow) : 0;
    this.lastNow = now;
    this.checkNow = ++this.frames % 60 === 0;
    this.dim(night);
    for (const site of this.sites.values()) {
      for (const g of site.grazers) {
        if (this.checkNow) g.ok = this.open(g.tx, g.ty);
        g.s.visible = on && g.ok;
        if (!on) continue;
        // up, lowering, grazing (twice as long), chewing, and round again
        const frame = animalFrame(
          g.kind,
          g.coat,
          poseAt(g.habit, this.t, g.ph, g.every, g.seed),
          g.facing,
        );
        if (frame !== g.shown && this.atlas.has(frame)) {
          g.s.texture = this.atlas.get(frame).texture;
          g.shown = frame;
        }
      }
      if (site.flag) {
        site.flag.visible = on;
        if (on) site.flag.texture = this.atlas.get(`fx/flag_${Math.floor(this.t * 4) % 3}`).texture;
      }
      site.figures.forEach((s, n) => {
        s.visible = on;
        const h = site.shades[n];
        if (!h) return;
        h.g.visible = on;
        // a slow weight shift: half a pixel up and down, each figure on its own beat
        if (on) s.y = h.y - Math.max(0, Math.sin(this.sky * 5 + h.ph)) * 0.8;
      });
    }
  }

  /** Dim the animals for `night`, in thirty-second steps. */
  private dim(night: number) {
    this.night = night;
    const step = Math.round(Math.max(0, Math.min(1, night)) * 32);
    if (step === this.nightStep) return;
    this.nightStep = step;
    const tint = animalTint(step / 32);
    for (const site of this.sites.values()) for (const g of site.grazers) setOwnTint(g.s, tint);
  }
}
