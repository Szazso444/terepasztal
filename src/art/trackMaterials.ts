/**
 * Painted track materials (specs/codex-track-lines.txt, packed by tools/track-materials.mjs into
 * public/assets/track-materials): per line a ballast bed and a shoulder edge that repeat along the
 * track every tile, one sleeper, and for some lines grass tufts or a kilometre post. The track
 * generator lays them along each rail line (`drawStrip`, `drawSprite`) where they are loaded; it
 * draws its own procedural look where they are not (tests, or a missing file). Each line that wears
 * has a set of the same pictures per worn state (specs/codex-track-wear.txt), loaded when first
 * needed.
 */
import type { Vec2 } from '../engine/iso';
import type { WearState } from '../sim/wear';
import type { TrackClass } from '../world/track';

export type MaterialImage = CanvasImageSource & { width: number; height: number };
export interface LineMaterials {
  /** the ballast bed, `pxPerTile` long, its height the bed's width */
  bed?: MaterialImage;
  /** the shoulder along the bed's top edge (the bottom row touches the bed); mirrored below */
  edge?: MaterialImage;
  /** one sleeper lying across the track: its width the sleeper's length */
  sleeper?: MaterialImage;
  /** how many sleepers `sleeper` holds side by side, where it is more than one */
  sleeperCells?: number;
  /** grass tufts in square cells side by side */
  tufts?: MaterialImage;
  /** a kilometre post */
  post?: MaterialImage;
  /** the first and last row of the bed and of the edge painted solid, inside their soft fades */
  solid?: Partial<Record<'bed' | 'edge', [number, number]>>;
}
export interface TrackMaterials {
  pxPerTile: number;
  lines: Partial<Record<TrackClass, LineMaterials>>;
}
export const NO_MATERIALS: TrackMaterials = { pxPerTile: 256, lines: {} };

/**
 * Lines whose painted bed is laid thinner and fainter than it was painted, as [width, strength]
 * (the author's pick of 2026-12-12: the bed was too big, most of all on Narrow Gauge; Main and Trunk
 * stay as painted).
 */
export const BED_SLIM: Partial<Record<TrackClass, readonly [number, number]>> = {
  narrow: [0.72, 0.8],
  branch: [0.86, 0.9],
};

/**
 * Which rows of a bed `height` px across stay when it is laid at `width` of its size: the painting
 * is never squeezed, its middle rows are cut out, so both soft edges and the stones keep their size.
 * `solid` (first and last solid row) follows the cut.
 */
export function slimRows(height: number, width: number, solid?: [number, number]) {
  const kept = Math.max(2, Math.min(height, Math.round(height * width))),
    top = Math.ceil(kept / 2),
    bottom = kept - top,
    cut = height - kept;
  return {
    height: kept,
    top,
    bottom,
    solid:
      solid && ([Math.min(solid[0], top - 1), Math.max(top, solid[1] - cut)] as [number, number]),
  };
}

/** A line's materials with the bed thinned (`slimRows`) and the bed and its shoulders faded. */
function slimmed(mat: LineMaterials, [width, strength]: readonly [number, number]): LineMaterials {
  const fade = (img: MaterialImage, rows?: ReturnType<typeof slimRows>) => {
    const canvas = document.createElement('canvas');
    canvas.width = img.width;
    canvas.height = rows?.height ?? img.height;
    const c = canvas.getContext('2d');
    if (!c) return img;
    c.globalAlpha = strength;
    if (!rows) c.drawImage(img, 0, 0);
    else {
      c.drawImage(img, 0, 0, img.width, rows.top, 0, 0, img.width, rows.top);
      c.drawImage(
        img,
        0,
        img.height - rows.bottom,
        img.width,
        rows.bottom,
        0,
        rows.top,
        img.width,
        rows.bottom,
      );
    }
    return canvas as MaterialImage;
  };
  if (!mat.bed) return mat;
  const rows = slimRows(mat.bed.height, width, mat.solid?.bed);
  return {
    ...mat,
    bed: fade(mat.bed, rows),
    edge: mat.edge && fade(mat.edge),
    solid: mat.solid && { ...mat.solid, bed: rows.solid },
  };
}

/**
 * How much lighter every line's bed and shoulder are laid than they were painted (0 to 1 of a warm
 * off-white over them), so the line reads as a light band against grass at every zoom (the art
 * critic's round 1, ART-09). Their transparency is kept; only the value moves.
 */
export const BED_LIFT = 0.45;
const LIFT_COLOUR = '255, 246, 222';
function lifted(img: MaterialImage): MaterialImage {
  const canvas = document.createElement('canvas');
  canvas.width = img.width;
  canvas.height = img.height;
  const c = canvas.getContext('2d');
  if (!c) return img;
  c.drawImage(img, 0, 0);
  c.globalCompositeOperation = 'source-atop';
  c.fillStyle = `rgba(${LIFT_COLOUR}, ${BED_LIFT})`;
  c.fillRect(0, 0, canvas.width, canvas.height);
  return canvas as MaterialImage;
}

/** How much darker the painted sleepers are laid, so the rail on them stands clear (ART-09). */
export const SLEEPER_DARKEN = 0.14;
function darkened(img: MaterialImage): MaterialImage {
  const canvas = document.createElement('canvas');
  canvas.width = img.width;
  canvas.height = img.height;
  const c = canvas.getContext('2d');
  if (!c) return img;
  c.drawImage(img, 0, 0);
  c.globalCompositeOperation = 'source-atop';
  c.fillStyle = `rgba(12, 8, 4, ${SLEEPER_DARKEN})`;
  c.fillRect(0, 0, canvas.width, canvas.height);
  return canvas as MaterialImage;
}

const NAMES = ['bed', 'edge', 'sleeper', 'tufts', 'post'] as const;

/** What materials.json says about one set of a line. */
type SetIndex = Record<string, unknown> & Pick<LineMaterials, 'solid' | 'sleeperCells'>;

/**
 * Load the packed materials of one wear state; anything missing is left out, and nothing at all is
 * no materials.
 */
export async function loadTrackMaterials(
  base: string,
  state: WearState = 'healthy',
): Promise<TrackMaterials> {
  try {
    const res = await fetch(`${base}assets/track-materials/materials.json`, { cache: 'no-cache' });
    if (!res.ok) return NO_MATERIALS;
    const index = (await res.json()) as {
      pxPerTile: number;
      lines: Record<string, SetIndex & Partial<Record<WearState, SetIndex>>>;
    };
    const lines: TrackMaterials['lines'] = {};
    await Promise.all(
      Object.entries(index.lines).map(async ([line, sound]) => {
        const files = state === 'healthy' ? sound : sound[state];
        if (!files) return;
        const dir = state === 'healthy' ? line : `${line}/${state}`;
        const got: LineMaterials = { solid: files.solid, sleeperCells: files.sleeperCells };
        await Promise.all(
          NAMES.filter((n) => n in files).map(async (n) => {
            const image = new Image();
            const ok = await new Promise<boolean>((done) => {
              image.onload = () => done(true);
              image.onerror = () => done(false);
              image.src = `${base}assets/track-materials/${dir}/${n}.png`;
            });
            if (ok) got[n] = image;
          }),
        );
        const slim = BED_SLIM[line as TrackClass];
        const set = slim ? slimmed(got, slim) : got;
        lines[line as TrackClass] = set.bed
          ? {
              ...set,
              bed: lifted(set.bed),
              edge: set.edge && lifted(set.edge),
              sleeper: set.sleeper && darkened(set.sleeper),
            }
          : set;
      }),
    );
    return { pxPerTile: index.pxPerTile, lines };
  } catch {
    return NO_MATERIALS;
  }
}

/** The tile-to-frame projection, world px: x' = ox + 32 (x - y), y' = oy + 16 (x + y). */
export interface Projection {
  ox: number;
  oy: number;
}

/**
 * Set `c`'s transform (on top of `base`) so that image px (sx, sy) lands at tile point
 * `origin + along * sx * perPxAlong + across * sy * perPxAcross`, projected.
 */
function frameTransform(
  c: CanvasRenderingContext2D,
  base: DOMMatrix,
  pr: Projection,
  origin: Vec2,
  along: Vec2,
  across: Vec2,
  perPxAlong: number,
  perPxAcross: number,
) {
  const ax = along.x * perPxAlong,
    ay = along.y * perPxAlong,
    nx = across.x * perPxAcross,
    ny = across.y * perPxAcross;
  c.setTransform(base);
  c.transform(
    32 * (ax - ay),
    16 * (ax + ay),
    32 * (nx - ny),
    16 * (nx + ny),
    pr.ox + 32 * (origin.x - origin.y),
    pr.oy + 16 * (origin.x + origin.y),
  );
}

/**
 * Lay a strip image along a line: `points` with unit `normals` (left of the direction of travel),
 * the strip's row 0 at `from` tiles across the line and its last row at `to`. The strip repeats
 * every `pxPerTile * stretch` px along: `stretch` fits a whole number of repeats into the line.
 * Slices far from the frame's own tile (more than `reach` tiles from the origin) are skipped.
 */
export function drawStrip(
  c: CanvasRenderingContext2D,
  pr: Projection,
  img: MaterialImage,
  points: Vec2[],
  normals: Vec2[],
  from: number,
  to: number,
  pxPerTile: number,
  stretch: number,
  reach = 1.6,
  /** px along the image at the start of `points` */
  shift = 0,
) {
  const base = c.getTransform();
  const period = img.width;
  const perTile = pxPerTile * stretch;
  let dist = shift / perTile;
  // slices: merge samples while the direction stays within a few degrees
  let i = 0;
  while (i < points.length - 1) {
    const a = points[i];
    let j = i + 1;
    const dir0 = Math.atan2(points[j].y - a.y, points[j].x - a.x);
    while (
      j + 1 < points.length &&
      Math.abs(Math.atan2(points[j + 1].y - points[j].y, points[j + 1].x - points[j].x) - dir0) <
        0.035 &&
      Math.hypot(points[j + 1].x - a.x, points[j + 1].y - a.y) < 0.35
    )
      j++;
    const b = points[j];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    if (len > 1e-9 && Math.max(Math.abs(mid.x), Math.abs(mid.y)) < reach) {
      const along = { x: (b.x - a.x) / len, y: (b.y - a.y) / len };
      const n = normals[i];
      // on a curve the slices fan out: the outer edge of the strip opens by this many px
      const c2 = points[Math.min(j + 1, points.length - 1)];
      const turn = Math.abs(
        Math.atan2(
          along.x * (c2.y - b.y) - along.y * (c2.x - b.x),
          along.x * (c2.x - b.x) + along.y * (c2.y - b.y),
        ),
      );
      const fan = Math.max(Math.abs(from), Math.abs(to)) * turn * perTile;
      const across = { x: n.x, y: n.y };
      const origin = { x: a.x + across.x * from, y: a.y + across.y * from };
      frameTransform(c, base, pr, origin, along, across, 1 / perTile, (to - from) / img.height);
      // the slice's px along the image, wrapped; a slice over the wrap is drawn in two
      let u = (dist * perTile) % period;
      let left = len * perTile;
      let at = 0;
      while (left > 1e-6) {
        const w = Math.min(left, period - u);
        // a hair of overlap closes the seams between slices
        const more = left - w > 1e-6 ? 0 : fan;
        const sw = Math.max(Math.min(w + more, period - u), 0.01);
        c.drawImage(img, u, 0, sw, img.height, at, 0, w + 0.6 + more, img.height);
        at += w;
        left -= w;
        u = 0;
      }
    }
    dist += len;
    i = j;
  }
  c.setTransform(base);
}

/**
 * Draw one image centred at tile point `at`, its width along `across` (`width` tiles) and its
 * height along `along` (`height` tiles): a sleeper lying across the track, a tuft, a post.
 */
export function drawSprite(
  c: CanvasRenderingContext2D,
  pr: Projection,
  img: MaterialImage,
  at: Vec2,
  along: Vec2,
  across: Vec2,
  width: number,
  height: number,
  sx = 0,
  sw = img.width,
) {
  const base = c.getTransform();
  const origin = {
    x: at.x - (across.x * width) / 2 - (along.x * height) / 2,
    y: at.y - (across.y * width) / 2 - (along.y * height) / 2,
  };
  frameTransform(c, base, pr, origin, across, along, width / sw, height / img.height);
  c.drawImage(img, sx, 0, sw, img.height, 0, 0, sw, img.height);
  c.setTransform(base);
}
