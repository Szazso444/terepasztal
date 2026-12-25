import type { TextureSource, WebGLRenderer } from 'pixi.js';
import type { AtlasImage, MakePicture, PagePager, PageSource } from './atlas';
import type { BitmapSheets, SheetUpload } from './bitmapSheets';
import { tileToWorld } from './iso';
import { installLevels, releaseRenderTarget, residentLevel } from './mipLevels';
import {
  DROP_AFTER_MS,
  STANDIN_LEVEL,
  exactLevel,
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

/**
 * Sheets taken up ahead of their apply, their files fetched and decoded: so many of all the work,
 * and so many again of the work in view, which never waits for the rest. No more than twice this
 * many decoded pictures stand waiting.
 */
export const SHEETS_AHEAD = 4;
/**
 * The time of a frame given to applying prepared sheets; one step is taken however long it takes
 * (ms). A step is a sheet, or a strip of one.
 */
export const APPLY_BUDGET_MS = 8;
/**
 * The same while the sheet in hand is of a vehicle not drawn at all until it is in: the loading of a
 * game is over sooner, at fewer frames a second meanwhile (ms).
 */
export const LOAD_BUDGET_MS = 32;
/** Cuts of sheets that are finer than needed done in one frame; a cut is a copy on the card. */
const CUTS_A_FRAME = 4;

/** One sheet of a vehicle. */
interface Page {
  stem: string;
  file: string;
  picture: AtlasImage;
  /** what the vehicle's textures are drawn from */
  source: TextureSource;
  /** makes the finished picture again, whole, from the file's image or from texels given */
  make: (from?: TextureSource) => TextureSource;
  /** drawn for another season, or lost with the graphics context */
  stale: boolean;
  /** since when the card has held it finer than needed */
  spareSince: number | null;
  /** it is taken up and waits to be applied */
  preparing: boolean;
  /** it could not be drawn again: left as it is */
  broken: boolean;
}

/** A vehicle whose sheets are being loaded. */
interface Load {
  stem: string;
  files: string[];
  read: (file: string) => Promise<AtlasImage | string>;
  make: MakePicture;
  /** by the place of their file; null until it is applied */
  pages: (Page | null)[];
  /** files taken up so far, in their order */
  taken: number;
  done: (result: PageSource[] | string) => void;
}

/** One sheet of work: file `index` of a load, or a page to be drawn again. */
type Job = { load: Load; index: number; page?: undefined } | { page: Page; load?: undefined };

/** A job under way: `ready` once its picture is here, to be applied in a frame. */
interface Item {
  job: Job;
  ready: boolean;
  /** the file's picture, or why it cannot be used */
  picture?: AtlasImage | string;
  /** that picture decoded, where sheets go up from bitmaps */
  bitmap?: ImageBitmap;
  /** that bitmap on its way to the card */
  upload?: SheetUpload;
}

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
 * loaded and made finer with those in view first: several files are fetched at once, and a frame
 * takes the steps that fit its budget, one at least, and makes a few cuts.
 *
 * With `bitmaps`, a sheet is decoded off the main thread and goes up from the bitmap, a strip at a
 * time (`bitmapSheets.ts`); one sheet is on its way at once, and is finished before the next. Without, the upload of its image element decodes it, in the apply.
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
  /** the sheets being prepared or waiting to be applied */
  private readonly items = new Set<Item>();
  /** the one whose bitmap is going up */
  private uploading: Item | null = null;

  /** set once it is known that bitmaps give the element's texels here */
  bitmaps: BitmapSheets | null = null;

  constructor(
    private readonly renderer: WebGLRenderer,
    private readonly now: () => number = () => performance.now(),
  ) {
    renderer.runners?.contextChange.add(this);
  }

  /** The renderer has a new graphics context: what was drawn into the sheets is gone. */
  contextChange() {
    // strips already up are gone: that sheet starts over
    this.uploading?.upload?.destroy();
    if (this.uploading) this.uploading.upload = undefined;
    this.uploading = null;
    for (const p of this.pages) p.stale = true;
    for (const load of this.loads) for (const p of load.pages) if (p) p.stale = true;
  }

  /** The camera of this frame; called before the trains are drawn. */
  look({ view, zoom, targetZoom, resolution, speed }: Eye) {
    const time = this.now(),
      x = view.x + view.w / 2,
      y = view.y + view.h / 2,
      dt = this.last ? (time - this.last.time) / 1000 : 0,
      pan: Look = { view, zoom, targetZoom, panX: 0, panY: 0 };
    const last = this.last;
    // a jump of the camera, more than a view in one frame, is no movement to look ahead of
    if (last && dt > 0 && Math.abs(x - last.x) <= view.w && Math.abs(y - last.y) <= view.h) {
      pan.panX = (x - last.x) / dt;
      pan.panY = (y - last.y) / dt;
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
   * null for one without sheets of its own, `shown` whether its train is drawn now. Returns
   * whether it is in or near the view.
   */
  see(x: number, y: number, speed: number, stem: string | null, shown = false): boolean {
    const at = tileToWorld(x, y);
    const s = sight(at.x, at.y, speed * this.speed, this.area, shown);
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
      const pages = files.map(() => null);
      this.loads.add({ stem, files, read, make, pages, taken: 0, done });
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
        if (p?.source === target) {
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
    const start = this.now();
    for (let work = this.applyNext(); work !== null; work = this.applyNext())
      if (this.now() - start >= (work === 'load' ? LOAD_BUDGET_MS : APPLY_BUDGET_MS)) break;
    this.fetchAhead();
  }

  /**
   * Draw a waiting resident sheet, or take a step with the most urgent prepared one. Returns the
   * kind of work it was, or null when there was none.
   */
  private applyNext(): Candidate['work'] | null {
    for (const [target, draw] of this.redraws) {
      this.redraws.delete(target);
      if (target.destroyed) continue;
      draw();
      return 'redraw';
    }
    const item = this.uploading ?? this.nextReady();
    if (!item) return null;
    const now = this.standing(item.job);
    // gone while its strips went up
    if (!now) {
      this.settle(item);
      return 'redraw';
    }
    if (item.bitmap && this.bitmaps && !this.putUp(item)) return now.work;
    this.apply(item);
    this.settle(item);
    return now.work;
  }

  /** The most urgent of the prepared sheets still wanted; the others are given up. */
  private nextReady(): Item | undefined {
    const ready: (Candidate & { item: Item })[] = [];
    for (const item of this.items) {
      if (!item.ready) continue;
      // how urgent it is, and whether it is still wanted at all, as things stand now
      const now = this.standing(item.job);
      if (now) ready.push({ ...now, item });
      else this.settle(item);
    }
    return nextWork(ready)?.item;
  }

  /** Put up the next strip of an item's bitmap; true once it is all up, or cannot go up. */
  private putUp(item: Item): boolean {
    try {
      item.upload ??= this.bitmaps!.upload(item.bitmap!);
      if (item.upload.step()) return true;
      this.uploading = item;
      return false;
    } catch (error) {
      console.warn(`Atlas: a sheet goes up from its image: ${String(error)}`);
      item.upload?.destroy();
      item.upload = undefined;
      return true;
    }
  }

  /** Take an item off the queue and let go of what it holds. */
  private settle(item: Item) {
    this.items.delete(item);
    if (this.uploading === item) this.uploading = null;
    if (item.job.page) item.job.page.preparing = false;
    item.upload?.destroy();
    item.bitmap?.close();
  }

  /** How urgent a job is now; null when its vehicle or the need for it is gone. */
  private standing({ load, page }: Job): Candidate | null {
    if (load) return this.loads.has(load) ? this.candidate(load.stem, 'load') : null;
    if (!this.pages.has(page) || page.source.destroyed || page.broken) return null;
    const have = residentLevel(this.renderer, page.source);
    const soft = have > this.wanted(page.stem, page.source, page.picture);
    if (!soft && !page.stale) return null;
    return this.candidate(page.stem, soft ? 'refine' : 'redraw');
  }

  private candidate(stem: string, work: Candidate['work']): Candidate {
    const at = this.seen.get(stem);
    return { work, inView: !!at?.inView, distance: at?.distance ?? Infinity };
  }

  /** Take up the most urgent jobs that are not under way, as far as there is room for them. */
  private fetchAhead() {
    const waiting: (Candidate & { job: Job })[] = [];
    for (const load of this.loads)
      for (let index = load.taken; index < load.files.length; index++)
        waiting.push({ ...this.candidate(load.stem, 'load'), job: { load, index } });
    for (const page of this.pages) {
      if (page.preparing) continue;
      const now = this.standing({ page });
      if (now) waiting.push({ ...now, job: { page } });
    }
    let inView = 0;
    for (const { job } of this.items)
      if (this.seen.get((job.load ?? job.page).stem)?.inView) inView++;
    for (let next = nextWork(waiting); next; next = nextWork(waiting)) {
      if ((next.inView ? inView : this.items.size) >= SHEETS_AHEAD) return;
      waiting.splice(waiting.indexOf(next), 1);
      if (next.inView) inView++;
      this.prepare(next.job);
    }
  }

  /** Fetch a job's picture and decode it off the main thread, where sheets go up from bitmaps. */
  private prepare(job: Job) {
    const item: Item = { job, ready: false };
    this.items.add(item);
    if (job.load) job.load.taken++;
    else job.page.preparing = true;
    void this.fetch(item).then(
      () => (item.ready = true),
      (error) => {
        item.picture = String(error);
        item.ready = true;
      },
    );
  }

  private async fetch(item: Item) {
    const { job } = item;
    if (job.load) item.picture = await job.load.read(job.load.files[job.index]);
    const picture = job.page ? job.page.picture : item.picture;
    if (!this.bitmaps || typeof picture !== 'object') return;
    // a file that will not decode this way is left to its element
    item.bitmap = await this.bitmaps
      .decode(picture.image as HTMLImageElement)
      .catch(() => undefined);
  }

  private apply({ job, picture, upload }: Item) {
    try {
      if (job.load) this.add(job.load, job.index, picture!, upload);
      else this.renew(job.page, upload);
    } catch (error) {
      if (job.load) return this.fail(job.load, String(error));
      console.warn(`Atlas: ${job.page.file} was not drawn again: ${String(error)}`);
      job.page.broken = true;
    }
  }

  /** The level a sheet is wanted at, from where its vehicle is. */
  private wanted(stem: string, source: TextureSource, picture: AtlasImage) {
    if (!this.seen.get(stem)?.inView) return STANDIN_LEVEL;
    const blended = source.style.mipmapFilter === 'linear';
    const level = levelFor(this.scale / (picture.resolution ?? 1), blended);
    return blended ? exactLevel(level, source.pixelWidth, source.pixelHeight) : level;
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

  /** Make one sheet of a load and cut it to what is wanted; the last one finishes the load. */
  private add(load: Load, index: number, picture: AtlasImage | string, upload?: SheetUpload) {
    if (typeof picture === 'string') return this.fail(load, picture);
    const file = load.files[index];
    const make = (from?: TextureSource) => load.make(picture, file, from);
    const source = this.whole(picture, make, upload);
    source.autoGarbageCollect = false;
    load.pages[index] = {
      stem: load.stem,
      file,
      picture,
      source,
      make,
      stale: false,
      spareSince: null,
      preparing: false,
      broken: false,
    };
    // whole on the card first, its mipmaps made; then cut to the level
    this.renderer.texture.initSource(source);
    releaseRenderTarget(this.renderer, source);
    installLevels(this.renderer, source, source, this.wanted(load.stem, source, picture));
    const pages = load.pages.filter((p) => p !== null);
    if (pages.length < load.files.length) return;
    this.loads.delete(load);
    for (const p of pages) this.pages.add(p);
    load.done(pages.map((p) => ({ page: p.picture, source: p.source })));
  }

  private fail(load: Load, why: string) {
    this.loads.delete(load);
    for (const p of load.pages) p?.source.destroy();
    load.done(why);
  }

  /** A sheet's finished picture, whole and with its mipmaps. */
  private whole(picture: AtlasImage, make: Page['make'], upload?: SheetUpload): TextureSource {
    const mipmaps = (picture.resolution ?? 1) > 1;
    const from = upload?.draw(mipmaps ? 'linear' : 'nearest', mipmaps);
    const source = make(from);
    // a picture no tone was drawn over is the drawn bitmap itself, its mipmaps still to be made
    if (from && source === from && mipmaps) source.updateMipmaps();
    return source;
  }

  /** Draw a sheet again from its image and put the wanted levels behind its source. */
  private renew(p: Page, upload?: SheetUpload) {
    const whole = this.whole(p.picture, p.make, upload);
    this.renderer.texture.initSource(whole);
    installLevels(this.renderer, p.source, whole, this.wanted(p.stem, p.source, p.picture));
    whole.destroy();
    p.stale = false;
  }
}
