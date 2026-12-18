import { Sprite, type Container } from 'pixi.js';
import type { AtlasRegistry } from '../engine/atlas';
import { PERSON_PX } from './assetScale';
import { worldToTileInt } from '../engine/iso';
import { Terrain, type GameMap } from '../world/tiles';
import { lot } from './lifeMotion';

/**
 * Ambient life: birds over the forest, a few grazing animals by each farm, a flag and a figure or
 * two on each station. It is picture only: nothing here is in the simulation or the save, and every
 * position comes from the map's seed and the structure's id, so the same save always shows the
 * same life. It is off with "Building life" (the player's less-motion setting).
 */

/** The most birds, animals and figures alive at once. */
export const MAX_BIRDS = 8;
export const MAX_ANIMALS = 24;
const MAX_FIGURES = 12;
/** A bird's orbit is picked in cells of this many world px; a cell over forest may hold a flock. */
const CELL = 640;
const BIRD_Z = 1e7;
const WING_HZ = 5;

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
}
interface Site {
  /** what it was made for: the frame and the body's place, so the same call again changes nothing */
  made: string;
  grazers: Grazer[];
  flag: Sprite | null;
  figures: Sprite[];
}

export class AmbientLife {
  enabled = true;
  private readonly sites = new Map<string, Site>();
  private readonly birds: Sprite[] = [];
  private t = 0;
  private figures = 0;
  private animals = 0;

  constructor(
    private readonly atlas: AtlasRegistry,
    private readonly layer: Container,
    private readonly map: GameMap,
  ) {}

  /** Structure `id` shows `frame` on `body`: give it what lives there; a different one loses it. */
  place(id: string, body: Sprite, frame: string) {
    const made = `${frame}|${body.x}|${body.y}|${body.scale.x}`;
    if (this.sites.get(id)?.made === made) return;
    this.remove(id);
    const farm = /^structures\/farm/.test(frame),
      station = /^structures\/station_/.test(frame);
    if (!farm && !station) return;
    const site: Site = { made, grazers: [], flag: null, figures: [] },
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
      const n = 2 + Math.floor(lotOf(id, 1) * 2);
      for (let k = 0; k < n && this.animals < MAX_ANIMALS; k++) {
        const kind = lotOf(id, 2 + k) < 0.55 ? 'sheep' : 'cow',
          s = add(`fx/${kind}_0`);
        if (!s) continue;
        const a = lotOf(id, 10 + k) * Math.PI * 2,
          r = 46 + lotOf(id, 20 + k) * 34;
        s.position.set(body.x + Math.cos(a) * r * 1.3, body.y + 14 + Math.sin(a) * r * 0.45);
        s.scale.set(sx);
        s.zIndex = body.zIndex + (s.y > body.y ? 1 : -1);
        site.grazers.push({
          s,
          kind,
          every: 2.5 + lotOf(id, 30 + k) * 3,
          ph: lotOf(id, 40 + k) * 6,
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
        const s = add(`people/walker_${Math.floor(lotOf(id, 50 + k) * 6)}_f0`);
        if (!s) continue;
        const f = this.atlas.get(`people/walker_0_f0`);
        s.scale.set(PERSON_PX / f.h);
        s.position.set(body.x + (k ? 18 : -14) * sx, body.y + 8 * sx);
        s.zIndex = body.zIndex + 1;
        site.figures.push(s);
        this.figures++;
      }
    }
    this.sites.set(id, site);
  }

  remove(id: string) {
    const site = this.sites.get(id);
    if (!site) return;
    for (const g of site.grazers) g.s.destroy();
    site.flag?.destroy();
    for (const s of site.figures) s.destroy();
    this.animals -= site.grazers.length;
    this.figures -= site.figures.length;
    this.sites.delete(id);
  }

  /** `view` is in world px; `night` 0..1; `dt` is 0 while the game is paused. */
  update(dt: number, view: { x: number; y: number; w: number; h: number }, night: number) {
    const on = this.enabled;
    this.t += dt;
    for (const site of this.sites.values()) {
      for (const g of site.grazers) {
        g.s.visible = on;
        if (!on) continue;
        const head = Math.floor((this.t + g.ph * g.every) / g.every) % 2;
        g.s.texture = this.atlas.get(`fx/${g.kind}_${head}`).texture;
      }
      if (site.flag) {
        site.flag.visible = on;
        if (on) site.flag.texture = this.atlas.get(`fx/flag_${Math.floor(this.t * 4) % 3}`).texture;
      }
      for (const s of site.figures) s.visible = on;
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
          if (lot(cx, cy, this.map.seed % 997) > 0.5) continue;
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
          for (let b = 0; b < 2 && n < MAX_BIRDS; b++, n++) {
            const s = this.bird(n),
              w = 0.35 + 0.2 * lot(cx, cy, 5 + b),
              a = this.t * w + lot(cx, cy, 7 + b) * 6.28,
              r = 70 + 70 * lot(cx, cy, 9 + b);
            s.position.set(wx + Math.cos(a) * r, wy - 120 + Math.sin(a) * r * 0.45);
            s.scale.x = Math.sin(a) > 0 ? -1 : 1;
            s.texture = this.atlas.get(`fx/bird_${Math.floor(this.t * WING_HZ + b) % 2}`).texture;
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
      this.layer.addChild(s);
      this.birds[i] = s;
    }
    return s;
  }
}
