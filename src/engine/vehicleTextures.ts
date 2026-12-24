import type { TextureSource, WebGLRenderer } from 'pixi.js';
import type { AtlasImage, PagePager, PageSource } from './atlas';
import { tileToWorld } from './iso';
import { installLevels, releaseRenderTarget, residentLevel } from './mipLevels';
import {
  DROP_AFTER_MS,
  STANDIN_LEVEL,
  levelFor,
  nearer,
  nextWork,
  sight,
  wantedArea,
  type Candidate,
  type Look,
  type Rect,
  type Sighting,
} from './residency';

/** Cuts of sheets that are finer than needed done in one frame; a cut is a copy on the card. */
const CUTS_A_FRAME = 4;

/** One sheet of a vehicle. */
interface Page {
  stem: string;
  file: string;
  picture: AtlasImage;
  /** what the vehicle's textures are drawn from */
  source: TextureSource;
  /** makes the finished picture again, whole, from the file's image */
  make: () => TextureSource;
  /** drawn for another season, or lost with the graphics context */
  stale: boolean;
  /** since when the card has held it finer than needed */
  spareSince: number | null;
}

/** A vehicle whose sheets are being loaded, one at a time. */
interface Load {
  stem: string;
  files: string[];
  read: (file: string) => Promise<AtlasImage | string>;
  make: (page: AtlasImage, file: string) => TextureSource;
  pages: Page[];
  done: (result: PageSource[] | string) => void;
}

type Job = Candidate & {
  prepare: () => Promise<unknown>;
  apply: (prepared: unknown) => void;
  failed: (error: unknown) => void;
};

/** Where the camera is, as the game tells it each frame. */
export interface Eye {
  view: Rect;
  zoom: number;
  targetZoom: number;
  /** device pixels a CSS pixel */
  resolution: number;
  /** tiles a second of play a tile a second of a train makes: the clock's speed */
  speed: number;
}

/**
 * Keeps on the graphics card as much of each vehicle's sheets as the screen reads of them
 * (`residency.ts`): the whole levels for the vehicles in view, a stand-in for the rest. Sheets are
 * loaded and made finer one at a time, those in view first; a frame does at most one of these and a
 * few cuts.
 */
export class VehicleTextures implements PagePager {
  private readonly pages = new Set<Page>();
  private readonly loads = new Set<Load>();
  /** sheets of the resident pictures waiting to be drawn again for the season */
  private readonly redraws = new Map<TextureSource, () => void>();
  /** where each model was seen, by stem: in the last whole drawing of the trains, and in this one */
  private seen = new Map<string, Sighting>();
  private seeing = new Map<string, Sighting>();
  private area: Rect = { x: 0, y: 0, w: 0, h: 0 };
  private scale = 1;
  private speed = 0;
  private last: { x: number; y: number; time: number } | null = null;
  /** the one sheet under way: its apply waits for a frame once it is prepared */
  private working: { ready: (() => void) | null } | null = null;

  constructor(
    private readonly renderer: WebGLRenderer,
    private readonly now: () => number = () => performance.now(),
  ) {}

  /** The camera of this frame; called before the trains are drawn. */
  look({ view, zoom, targetZoom, resolution, speed }: Eye) {
    const time = this.now(),
      x = view.x + view.w / 2,
      y = view.y + view.h / 2,
      dt = this.last ? (time - this.last.time) / 1000 : 0,
      pan: Look = { view, zoom, targetZoom, panX: 0, panY: 0 };
    if (this.last && dt > 0) {
      pan.panX = (x - this.last.x) / dt;
      pan.panY = (y - this.last.y) / dt;
    }
    this.last = { x, y, time };
    this.area = wantedArea(pan);
    // screen pixels a world pixel, at the closest of where the zoom is and where it goes
    this.scale = Math.max(zoom, targetZoom) * resolution;
    this.speed = speed;
  }

  /** The trains are about to be drawn: `see` says where each model is. */
  begin() {
    this.seeing = new Map();
  }

  /**
   * A vehicle stands on tile (x, y), its train at `speed` tiles a second; `stem` is its model, or
   * null for one without sheets of its own. Returns whether it is in or near the view.
   */
  see(x: number, y: number, speed: number, stem: string | null): boolean {
    const at = tileToWorld(x, y);
    const s = sight(at.x, at.y, speed * this.speed, this.area);
    if (stem) {
      this.seeing.set(stem, nearer(this.seeing.get(stem), s));
      // a load asked for while this drawing is under way goes by what is known of it now
      if (!this.seen.has(stem)) this.seen.set(stem, s);
    }
    return s.inView;
  }

  end() {
    this.seen = this.seeing;
  }

  load(
    stem: string,
    files: string[],
    read: Load['read'],
    make: Load['make'],
  ): Promise<PageSource[] | string> {
    return new Promise((done) => {
      this.loads.add({ stem, files, read, make, pages: [], done });
    });
  }

  drop(stem: string) {
    for (const p of this.pages) if (p.stem === stem) this.pages.delete(p);
  }

  /**
   * A sheet drawn by `IronTone` is to be drawn again, for the season or after a lost context.
   * Returns false when the caller is to do it now.
   */
  defer(target: TextureSource, draw: () => void, lost: boolean): boolean {
    for (const p of this.pages)
      if (p.source === target) {
        p.stale = true;
        return true;
      }
    for (const load of this.loads)
      for (const p of load.pages)
        if (p.source === target) {
          p.stale = true;
          return true;
        }
    if (lost) return false;
    this.redraws.set(target, draw);
    return true;
  }

  /** One frame's work. */
  step() {
    this.cut();
    if (this.working) {
      this.working.ready?.();
      return;
    }
    for (const [target, draw] of this.redraws) {
      this.redraws.delete(target);
      if (!target.destroyed) draw();
      return;
    }
    const job = nextWork(this.jobs());
    if (job) this.start(job);
  }

  private start(job: Job) {
    const working: NonNullable<VehicleTextures['working']> = { ready: null };
    this.working = working;
    const settle = (act: () => void) => {
      working.ready = () => {
        this.working = null;
        try {
          act();
        } catch (error) {
          job.failed(error);
        }
      };
    };
    job.prepare().then(
      (prepared) => settle(() => job.apply(prepared)),
      (error) => settle(() => job.failed(error)),
    );
  }

  /** The level a sheet is wanted at, from where its vehicle is. */
  private wanted(stem: string, source: TextureSource, picture: AtlasImage) {
    if (!this.seen.get(stem)?.inView) return STANDIN_LEVEL;
    return levelFor(this.scale / (picture.resolution ?? 1), source.style.mipmapFilter === 'linear');
  }

  /** Cut down the sheets that have been finer than needed for a while. */
  private cut() {
    const time = this.now();
    let cuts = 0;
    for (const p of this.pages) {
      const have = residentLevel(this.renderer, p.source);
      const want = this.wanted(p.stem, p.source, p.picture);
      if (have < 0 || have >= want) {
        p.spareSince = null;
        continue;
      }
      p.spareSince ??= time;
      if (cuts >= CUTS_A_FRAME || time - p.spareSince < DROP_AFTER_MS) continue;
      installLevels(this.renderer, p.source, p.source, want);
      p.spareSince = null;
      cuts++;
    }
  }

  private *jobs(): Generator<Job> {
    for (const load of this.loads) {
      const at = this.seen.get(load.stem);
      yield {
        work: 'load',
        inView: !!at?.inView,
        distance: at?.distance ?? Infinity,
        prepare: () => this.fetch(load),
        apply: (picture) => this.add(load, picture as AtlasImage | string),
        failed: (error) => this.fail(load, String(error)),
      };
    }
    for (const p of this.pages) {
      const have = residentLevel(this.renderer, p.source);
      const want = this.wanted(p.stem, p.source, p.picture);
      const soft = have > want;
      if (!soft && !p.stale) continue;
      const at = this.seen.get(p.stem);
      yield {
        work: soft ? 'refine' : 'redraw',
        inView: !!at?.inView,
        distance: at?.distance ?? Infinity,
        prepare: () => decode(p.picture),
        apply: () => this.renew(p),
        failed: (error) => {
          console.warn(`Atlas: ${p.file} was not drawn again: ${String(error)}`);
          p.stale = false;
        },
      };
    }
  }

  /** The next file of a load, its picture decoded off the main thread. */
  private async fetch(load: Load) {
    const picture = await load.read(load.files[load.pages.length]);
    if (typeof picture !== 'string') await decode(picture);
    return picture;
  }

  /** Make one sheet of a load and cut it to what is wanted; the last one finishes the load. */
  private add(load: Load, picture: AtlasImage | string) {
    if (typeof picture === 'string') return this.fail(load, picture);
    const file = load.files[load.pages.length];
    const make = () => load.make(picture, file);
    const source = make();
    source.autoGarbageCollect = false;
    const page: Page = {
      stem: load.stem,
      file,
      picture,
      source,
      make,
      stale: false,
      spareSince: null,
    };
    load.pages.push(page);
    // whole on the card first, its mipmaps made; then cut to the level
    this.renderer.texture.initSource(source);
    releaseRenderTarget(this.renderer, source);
    installLevels(this.renderer, source, source, this.wanted(load.stem, source, picture));
    if (load.pages.length < load.files.length) return;
    this.loads.delete(load);
    for (const p of load.pages) this.pages.add(p);
    load.done(load.pages.map((p) => ({ page: p.picture, source: p.source })));
  }

  private fail(load: Load, why: string) {
    this.loads.delete(load);
    for (const p of load.pages) p.source.destroy();
    load.done(why);
  }

  /** Draw a sheet again from its image and put the wanted levels behind its source. */
  private renew(p: Page) {
    if (p.source.destroyed) return;
    const whole = p.make();
    this.renderer.texture.initSource(whole);
    installLevels(this.renderer, p.source, whole, this.wanted(p.stem, p.source, p.picture));
    whole.destroy();
    p.stale = false;
  }
}

/** Decode a file's picture ahead of its upload, where it is one that can be. */
async function decode(picture: AtlasImage) {
  await (picture.image as Partial<HTMLImageElement>).decode?.();
}
