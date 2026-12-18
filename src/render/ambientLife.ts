import { Graphics, Sprite, type Container } from 'pixi.js';
import type { AtlasRegistry } from '../engine/atlas';
import { PERSON_PX } from './assetScale';
import { Terrain, type GameMap } from '../world/tiles';
import { depthKey, tileToWorld, worldToTile, worldToTileInt } from '../engine/iso';
import { lot } from './lifeMotion';

/**
 * Ambient life: birds over the forest, a few grazing animals by each farm, a flag and a figure or
 * two on each station. It is picture only: nothing here is in the simulation or the save, and every
 * position comes from the map's seed and the structure's id, so the same save always shows the
 * same life. It is off with "Building life" (the player's less-motion setting).
 */

/** The most birds, animals and figures alive at once. */
export const MAX_BIRDS = 14;
export const MAX_ANIMALS = 40;
const MAX_FIGURES = 12;
/** A bird's orbit is picked in cells of this many world px; a cell over forest may hold a flock. */
const CELL = 320;
const BIRD_Z = 1e7;
const WING_HZ = 6;

/** A stable 0..1 from a string and a salt, so a farm's animals do not change from run to run. */
export function lotOf(id: string, salt: number) {
  let h = 17;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0;
  return lot(h & 0xffff, (h >>> 16) & 0xffff, salt);
}

interface Grazer {
  s: Sprite;
  kind: 'sheep' | 'cow';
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
}

export class AmbientLife {
  enabled = true;
  private readonly sites = new Map<string, Site>();
  private readonly birds: Sprite[] = [];
  private t = 0;
  private figures = 0;
  /** whether this frame looks again at the animals' tiles: about once a second */
  private checkNow = false;
  private frames = 0;
  private animals = 0;
  /** the birds' own time: it runs on while the game is paused */
  private sky = 0;
  private lastNow = 0;

  constructor(
    private readonly atlas: AtlasRegistry,
    private readonly layer: Container,
    private readonly map: GameMap,
    /** Whether a tile has track or a road on it: no animal stands there. */
    private readonly blocked: (x: number, y: number) => boolean = () => false,
  ) {}

  /** Structure `id` shows `frame` on `body`: give it what lives there; a different one loses it. */
  place(id: string, body: Sprite, frame: string) {
    const made = `${frame}|${body.x}|${body.y}|${body.scale.x}`;
    if (this.sites.get(id)?.made === made) return;
    this.remove(id);
    const farm = /^structures\/farm/.test(frame),
      station = /^structures\/station_/.test(frame);
    if (!farm && !station) return;
    const site: Site = { made, grazers: [], flag: null, figures: [], shades: [] },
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
      for (let k = 0; k < n && this.animals < MAX_ANIMALS; k++) {
        const kind = lotOf(id, 2 + k) < 0.55 ? 'sheep' : 'cow',
          s = add(`fx/${kind}_0`);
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
        s.scale.set(sx * 1.4);
        herd ??= { x: Math.round(spot.x), y: Math.round(spot.y) };
        s.zIndex = depthKey(Math.round(spot.x), Math.round(spot.y), 12);
        site.grazers.push({
          s,
          kind,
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
      for (let k = 0; k < n && this.figures < MAX_FIGURES; k++) {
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

  remove(id: string) {
    const site = this.sites.get(id);
    if (!site) return;
    for (const g of site.grazers) g.s.destroy();
    site.flag?.destroy();
    for (const s of site.figures) s.destroy();
    for (const h of site.shades) h.g.destroy();
    this.animals -= site.grazers.length;
    this.figures -= site.figures.length;
    this.sites.delete(id);
  }

  /** `view` is in world px; `night` 0..1; `dt` is 0 while the game is paused. */
  update(dt: number, view: { x: number; y: number; w: number; h: number }, night: number) {
    const on = this.enabled;
    this.t += dt;
    // the sky does not stop with the clock: a paused game's birds keep flying, or they sit on the
    // grass like dark holes
    const now = typeof performance === 'undefined' ? 0 : performance.now() / 1000;
    this.sky += this.lastNow ? Math.min(0.1, now - this.lastNow) : 0;
    this.lastNow = now;
    this.checkNow = ++this.frames % 60 === 0;
    for (const site of this.sites.values()) {
      for (const g of site.grazers) {
        if (this.checkNow) g.ok = this.open(g.tx, g.ty);
        g.s.visible = on && g.ok;
        if (!on) continue;
        // up, lowering, grazing (twice as long), chewing, and round again
        const step = Math.floor((this.t + g.ph * g.every) / (g.every / 3)) % 6,
          head = [0, 1, 2, 2, 3, 2][step];
        g.s.texture = this.atlas.get(`fx/${g.kind}_${head}`).texture;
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
    this.flock(on ? view : null, night);
  }

  /** Birds circle over forest cells in view, at most MAX_BIRDS of them. */
  private flock(view: { x: number; y: number; w: number; h: number } | null, night: number) {
    let n = 0;
    if (view && night < 0.7 && this.atlas.has('fx/bird_0')) {
      const x0 = Math.floor(view.x / CELL) - 1,
        x1 = Math.floor((view.x + view.w) / CELL) + 1,
        y0 = Math.floor(view.y / CELL) - 1,
        y1 = Math.floor((view.y + view.h) / CELL) + 1;
      for (let cy = y0; cy <= y1 && n < MAX_BIRDS; cy++)
        for (let cx = x0; cx <= x1 && n < MAX_BIRDS; cx++) {
          if (lot(cx, cy, this.map.seed % 997) > 0.4) continue;
          const wx = (cx + 0.5) * CELL,
            wy = (cy + 0.5) * CELL,
            tile = worldToTileInt(wx, wy);
          if (
            tile.x < 0 ||
            tile.y < 0 ||
            tile.x >= this.map.w ||
            tile.y >= this.map.h ||
            this.map.terrain[tile.y * this.map.w + tile.x] !== Terrain.Forest
          )
            continue;
          // a flock of three to five crosses the cell's sky from one side to the other and comes
          // round again, each bird a little behind and beside the one before
          const size = 3 + Math.floor(lot(cx, cy, 4) * 3),
            dir = lot(cx, cy, 6) < 0.5 ? -1 : 1,
            u = (this.sky * (0.012 + 0.008 * lot(cx, cy, 8)) + lot(cx, cy, 7)) % 1;
          for (let b = 0; b < size && n < MAX_BIRDS; b++, n++) {
            const s = this.bird(n),
              along = (u - 0.5) * 3 * CELL * dir - b * 22 * dir;
            s.position.set(wx + along, wy - 150 + along * 0.25 + (b % 2 ? 1 : -1) * b * 9);
            s.scale.x = dir > 0 ? 2 : -2;
            s.scale.y = 2;
            s.texture = this.atlas.get(
              `fx/bird_${[0, 1, 2, 1][Math.floor(this.sky * WING_HZ + b) % 4]}`,
            ).texture;
            s.alpha = 1 - night / 0.7;
            s.visible = true;
          }
        }
    }
    for (let i = n; i < this.birds.length; i++) this.birds[i].visible = false;
  }

  private bird(i: number) {
    let s = this.birds[i];
    if (!s) {
      const f = this.atlas.get('fx/bird_0');
      s = new Sprite({ texture: f.texture, cullable: true });
      s.anchor.set(f.anchorX, f.anchorY);
      s.eventMode = 'none';
      s.zIndex = BIRD_Z;
      s.scale.set(2);
      this.layer.addChild(s);
      this.birds[i] = s;
    }
    return s;
  }
}
