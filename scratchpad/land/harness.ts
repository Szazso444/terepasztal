// Runs the ground painter (landscape.worker.ts) under Node and writes what it paints as a PNG; see
// paint.mjs, which bundles this file and says how to call it.
import { PNG } from 'pngjs';
import fs from 'node:fs';
import { generateMap } from '@src/world/mapgen';
import { buildRelief, reliefHeight } from '@src/render/terrainRelief';
import { BIOME_DEFS } from '@src/sim/biomes';
import { SEASON_FX } from '@src/sim/weather';
import { levelAt } from '@src/world/elevation';
import { hueOf } from '@src/render/seasonCoat';
import { bankFor } from '@src/render/riverBank';
import * as meadow from '@src/render/meadow';
import { scatterFor } from '@src/render/scatter';
import { isleFor, clearOfSpots, onIsle, palmAt } from '@src/render/isle';
import * as model from '@src/render/landscapeModel';
import { isTree, TREE_SCALE } from '@src/render/assetScale';
import * as places from '@src/render/land/places';
import * as woods from '@src/render/land/woods';
import * as under from '@src/render/land/under';
import * as crownRim from '@src/render/land/crownRim';
import * as fieldTrees from '@src/render/land/fieldTrees';

const ASSETS = process.env.LAND_ASSETS!;
const read = (f: string) => PNG.sync.read(fs.readFileSync(`${ASSETS}/${f}`));
type Any = any; // eslint-disable-line @typescript-eslint/no-explicit-any

/** As much of a canvas as the painter uses: ovals and polygons over what is there. */
class Ctx {
  data = new Uint8ClampedArray(0);
  fillStyle = '';
  globalCompositeOperation = '';
  k = 1;
  path: number[] = [];
  constructor(
    readonly w: number,
    readonly h: number,
    readonly sheet: Uint8ClampedArray,
  ) {}
  drawImage() {}
  getImageData() {
    return { data: this.data.length ? this.data : new Uint8ClampedArray(this.sheet) };
  }
  putImageData(img: { data: Uint8ClampedArray }) {
    this.data = img.data;
  }
  setTransform(k: number) {
    this.k = k;
  }
  beginPath() {
    this.path = [];
  }
  ellipse(x: number, y: number, a: number, b: number, turn: number) {
    for (let i = 0; i < 14; i++) {
      const t = (i / 14) * Math.PI * 2,
        u = Math.cos(t) * a,
        v = Math.sin(t) * b;
      this.path.push(x + u * Math.cos(turn) - v * Math.sin(turn));
      this.path.push(y + u * Math.sin(turn) + v * Math.cos(turn));
    }
  }
  moveTo(x: number, y: number) {
    this.path.push(x, y);
  }
  lineTo(x: number, y: number) {
    this.path.push(x, y);
  }
  closePath() {}
  fill() {
    const p = this.path.map((v) => v * this.k),
      [r, g, b, a] = this.fillStyle.match(/[\d.]+/g)!.map(Number),
      xs = p.filter((_, i) => i % 2 === 0),
      ys = p.filter((_, i) => i % 2 === 1);
    for (
      let y = Math.max(0, Math.floor(Math.min(...ys)));
      y <= Math.min(this.h - 1, Math.max(...ys));
      y++
    )
      for (
        let x = Math.max(0, Math.floor(Math.min(...xs)));
        x <= Math.min(this.w - 1, Math.max(...xs));
        x++
      ) {
        let hit = 0;
        for (const [ox, oy] of [
          [0.25, 0.25],
          [0.75, 0.25],
          [0.25, 0.75],
          [0.75, 0.75],
        ]) {
          let ins = false;
          for (let i = 0, j = xs.length - 1; i < xs.length; j = i++)
            if (
              ys[i] > y + oy !== ys[j] > y + oy &&
              x + ox < ((xs[j] - xs[i]) * (y + oy - ys[i])) / (ys[j] - ys[i]) + xs[i]
            )
              ins = !ins;
          if (ins) hit += 0.25;
        }
        const k = (y * this.w + x) * 4,
          s = hit * a;
        if (!s || !this.data[k + 3]) continue;
        this.data[k] += (r - this.data[k]) * s;
        this.data[k + 1] += (g - this.data[k + 1]) * s;
        this.data[k + 2] += (b - this.data[k + 2]) * s;
      }
  }
}
const sheets: Record<string, PNG> = {
  terrain: read('terrain-surfaces.png'),
  wild: read('wild-surfaces.png'),
  stone: read('land_stone.png'),
};
let loading = sheets.terrain;
const g = globalThis as Any;
g.OffscreenCanvas = class {
  ctx: Ctx;
  constructor(
    public width: number,
    public height: number,
  ) {
    this.ctx = new Ctx(width, height, loading.data as Any);
  }
  getContext() {
    return this.ctx;
  }
};
g.ImageData = class {
  constructor(
    public data: Uint8ClampedArray,
    public width: number,
    public height: number,
  ) {}
};
g.fetch = async (url: string) => {
  loading = url.includes('wild')
    ? sheets.wild
    : url.includes('land_stone')
      ? sheets.stone
      : sheets.terrain;
  return {
    ok: true,
    blob: async () => null,
    json: async () => JSON.parse(fs.readFileSync(`${ASSETS}/${url.split('/').pop()}`, 'utf8')),
  };
};
g.createImageBitmap = async () => ({ width: loading.width, height: loading.height, close() {} });
const replies: Any[] = [];
g.self = { postMessage: (m: Any) => replies.push(m) };
await import('@src/render/landscape.worker');
const send = (data: Any) => g.self.onmessage({ data });
await send({ url: 'terrain-surfaces.png' });

const maps = new Map<number, Any>();
let version = 0,
  shown = '';
async function world(seed: number, season: keyof typeof SEASON_FX, flat: number[], mesa = false) {
  const own = mesa ? -seed : seed;
  let m = maps.get(own);
  if (!m) {
    m = generateMap(seed, { w: 160, h: 160 } as Any);
    // the red country in the desert's place, while the generator does not make it
    if (mesa) {
      (model.BIOME_MATERIAL as number[])[10] = 22;
      for (const plane of [m.biome, m.climate])
        for (let i = 0; i < plane.length; i++) if (plane[i] === 2) plane[i] = 10;
    }
    // a hill of its own on a level meadow, to look at a cliff alone: PROOF=x,y is its near corner
    if (process.env.PROOF) {
      const [px, py] = process.env.PROOF.split(',').map(Number);
      const put = (x0: number, y0: number, x1: number, y1: number, level: number) => {
        for (let y = y0; y <= y1; y++)
          for (let x = x0; x <= x1; x++) {
            m.generatedLevel[y * m.w + x] = level;
            m.biome[y * m.w + x] = 9;
          }
      };
      put(px - 9, py - 8, px, py + 2, 1);
      put(px - 4, py - 7, px, py, 3);
      for (const k of [...m.props.keys()])
        if (Math.abs((k % m.w) - px) < 12 && Math.abs(Math.floor(k / m.w) - py) < 12)
          m.props.delete(k);
    }
    maps.set(own, m);
  }
  const key = `${own} ${season} ${flat.length}`,
    relief = buildRelief(m, new Set(flat));
  if (key === shown) return { map: m, relief };
  shown = key;
  const fx = SEASON_FX[season];
  await send({
    map: { ...m, props: undefined },
    relief,
    version: ++version,
    tint: fx.ground,
    snow: fx.snow,
    season,
    city: [],
    bed: false,
    snowLevels: BIOME_DEFS.map((d) => d.snowLevel),
  });
  return { map: m, relief };
}
const chunks = new Map<string, Any>();
async function chunk(x: number, y: number, scale: number, pools: number[] = []) {
  const key = `${shown} ${x} ${y} ${scale} ${pools.length}`;
  let r = chunks.get(key);
  if (r) return r;
  replies.length = 0;
  await send({ id: 'c', x, y, w: 8, h: 8, version, scale, pools: new Float32Array(pools) });
  r = replies[0];
  if (r.error) throw Error(r.error + '\n' + r.stack);
  chunks.set(key, r);
  return r;
}

const atlases = new Map<string, { png: PNG; frames: Any; res: number }>();
function frame(key: string) {
  const group = key.split('/')[0];
  if (!atlases.has(group)) {
    if (!fs.existsSync(`${ASSETS}/${group}.json`)) return null;
    const j = JSON.parse(fs.readFileSync(`${ASSETS}/${group}.json`, 'utf8'));
    atlases.set(group, { png: read(`${group}.png`), frames: j.frames, res: j.resolution ?? 1 });
    if (j.pages === 2)
      atlases.set(`${group}-2`, {
        png: read(`${group}-2.png`),
        frames: JSON.parse(fs.readFileSync(`${ASSETS}/${group}-2.json`, 'utf8')).frames,
        res: j.resolution ?? 1,
      });
  }
  const two = atlases.get(`${group}-2`),
    a = two?.frames[key] ? two : atlases.get(group)!;
  return a.frames[key] ? { ...a.frames[key], png: a.png, res: a.res } : null;
}

const TUFT: Record<number, number[]> = {
  0: [172, 175, 84],
  1: [131, 145, 70],
  3: [139, 157, 116],
  4: [128, 144, 88],
  7: [150, 156, 112],
};

async function picture(args: string[]) {
  const o: Record<string, string> = {};
  let out = 'land.png';
  for (const a of args) {
    const i = a.indexOf('=');
    if (i < 0) out = a;
    else o[a.slice(0, i)] = a.slice(i + 1);
  }
  const zoom = Number(o.zoom ?? 1.5),
    [W, H] = (o.size ?? '1600x900').split('x').map(Number),
    [ax, ay] = (o.at ?? '74,71').split(',').map(Number),
    scale = zoom > 1.4 ? 2 : 1,
    rail = o.track?.split(',').map(Number),
    { map, relief } = await world(
      Number(o.seed ?? 4242),
      (o.season ?? 'summer') as Any,
      [],
      !!o.mesa,
    ),
    cx = (ax - ay) * 32,
    cy = (ax + ay) * 16 - reliefHeight(map, relief, ax, ay),
    vw = W / zoom,
    vh = H / zoom,
    x0 = Math.floor(cx - vw / 2),
    y0 = Math.floor(cy - vh / 2),
    bw = Math.ceil(vw) * scale,
    bh = Math.ceil(vh) * scale,
    buf = new Float32Array(bw * bh * 3);
  const t = performance.now();
  let n = 0,
    ms = 0;
  const put = (x: number, y: number, r: number, gg: number, b: number, a: number) => {
    if (x < 0 || y < 0 || x >= bw || y >= bh) return;
    const j = (y * bw + x) * 3;
    buf[j] += (r - buf[j]) * a;
    buf[j + 1] += (gg - buf[j + 1]) * a;
    buf[j + 2] += (b - buf[j + 2]) * a;
  };
  // the ground is painted once it is known what throws a pool of shade on it
  const paintGround = async (pools: number[]) => {
    const tufts: number[][] = [];
    for (let y = 0; y < map.h; y += 8)
      for (let x = 0; x < map.w; x += 8) {
        const left = (x - y - 8) * 32 - 4,
          top = (x + y - 1) * 16 - 70;
        if (left > x0 + vw || left + 520 < x0 || top > y0 + vh || top + 340 < y0) continue;
        const c = await chunk(x, y, scale, pools);
        n++;
        ms += c.ms;
        const dx = (c.left - x0) * scale,
          dy = (c.top - y0) * scale;
        for (let v = Math.max(0, -dy); v < c.height && v + dy < bh; v++)
          for (let u = Math.max(0, -dx); u < c.width && u + dx < bw; u++) {
            const k = (v * c.width + u) * 4;
            if (!c.pixels[k + 3]) continue;
            const j = ((v + dy) * bw + u + dx) * 3;
            buf[j] = c.pixels[k];
            buf[j + 1] = c.pixels[k + 1];
            buf[j + 2] = c.pixels[k + 2];
          }
        for (let i = 0; i < c.grass.length; i += 4)
          tufts.push([
            c.grass[i] + c.left,
            c.grass[i + 1] + c.top,
            c.grass[i + 2],
            c.grass[i + 3],
            c.tint,
          ]);
      }
    for (const [sx, sy, len, m] of tufts) {
      const c = TUFT[m] ?? [170, 170, 90];
      for (const [b0, b1, s] of [
        [-1.2, -1.5, 0.65],
        [-0.35, -0.45, 1],
        [0.45, 0.7, 0.82],
        [1.1, 1.65, 0.5],
      ])
        for (let q = 0; q <= len * s * scale; q++) {
          const f = q / Math.max(1, len * s * scale);
          put(
            Math.round((sx - x0 + b0 + (b1 - b0) * f) * scale),
            Math.round((sy - y0) * scale - q),
            c[0],
            c[1],
            c[2],
            0.5,
          );
        }
    }
  };
  if (o.things === '0') await paintGround([]);
  if (o.things !== '0') {
    const up = (x: number, y: number) => reliefHeight(map, relief, x, y);
    interface Thing {
      key: string;
      x: number;
      y: number;
      s: number;
      flip?: boolean;
      flat?: boolean;
      a?: number;
      tint?: number;
      dx?: number;
      dy?: number;
      sx?: number;
    }
    const things: Thing[] = [],
      railed = (x: number, y: number) =>
        !!rail && y === rail[1] && x >= rail[0] && x < rail[0] + rail[2],
      ctx = {
        occupied: railed,
        paved: () => false,
        deck: () => false,
        city: () => false,
        steep: () => false,
        banks: true,
      };
    const M = 6;
    for (let y = 0; y < map.h; y++)
      for (let x = 0; x < map.w; x++) {
        const sx = (x - y) * 32,
          sy = (x + y) * 16 - levelAt(map, x, y) * 10;
        if (sx < x0 - 32 * M || sx > x0 + vw + 32 * M || sy < y0 - 16 * M || sy > y0 + vh + 32 * M)
          continue;
        const grownAt = (p: Any) => (woods as Any).woodlandAt?.(map, x, y, p) ?? null;
        for (const p of map.props.get(y * map.w + x) ?? []) {
          if (
            (places as Any).lonely?.(map, x, y, p) ||
            (woods as Any).crowded?.(map, x, y, p) ||
            (woods as Any).atRim?.(map, x, y, p)
          )
            continue;
          const palm = p.kind === 'palm',
            wood = palm ? null : grownAt(p),
            field = wood ? null : (fieldTrees as Any).fieldTree?.(map, x, y, p),
            foot = (wood && (woods as Any).footOf?.(map, x, y, p)) || p;
          things.push({
            key:
              field?.key ??
              wood?.key ??
              (palm ? `isle/${palmAt(map, x + p.ox, y + p.oy)}` : `props/${p.kind}_${p.variant}`),
            x: x + foot.ox,
            y: y + foot.oy,
            s:
              field?.sy ??
              ((isTree(p.kind) && !palm ? TREE_SCALE : 1) * (wood?.size ?? 1)) / (wood?.wide ?? 1),
            ...(wood && { sx: (isTree(p.kind) ? TREE_SCALE : 1) * wood.size * wood.wide }),
            flip: wood?.flip,
            ...(wood &&
              isTree(p.kind) &&
              (woods as Any).woodTint && {
                tint: (woods as Any).woodTint(
                  wood.kind,
                  (woods as Any).shadeIn(map, x, y, p) * ((woods as Any).depthAt?.(map, x, y) ?? 1),
                  o.season ?? 'summer',
                ),
              }),
          });
        }
        for (const p of scatterFor(map, x, y, ctx)) {
          if ((places as Any).lonely?.(map, x, y, p)) continue;
          const wood = grownAt(p),
            field = wood ? null : (fieldTrees as Any).fieldTree?.(map, x, y, p);
          things.push({
            key: field?.key ?? wood?.key ?? `props/${p.kind}_${p.variant}`,
            x: x + p.ox,
            y: y + p.oy,
            s:
              field?.sy ??
              ((isTree(p.kind) ? TREE_SCALE : 1) * (wood?.size ?? 1)) / (wood?.wide ?? 1),
            ...(wood && { sx: (isTree(p.kind) ? TREE_SCALE : 1) * wood.size * wood.wide }),
            flip: wood?.flip,
          });
        }
        const laid: Any[] = [
          ...(onIsle(map, x, y)
            ? []
            : bankFor(map, x, y, ctx).filter((p: Any) => clearOfSpots(map, p))),
          ...((meadow as Any).meadowFor?.(map, x, y, ctx) ?? []),
          ...isleFor(map, x, y, ctx),
          ...((places as Any).placesFor?.(map, x, y, ctx) ?? []),
        ];
        for (const p of laid)
          if (!p.shadow)
            things.push({
              key: p.id.includes('/') ? p.id : `banks/${p.id}`,
              x: p.x,
              y: p.y,
              s: p.scale ?? 1,
              flip: p.flip,
              flat: p.flat,
            });
      }
    const draw = (key: string, q: Thing, a = 1) => {
      const f = frame(key);
      if (!f) return;
      const px = Math.round((q.x - q.y) * 32) - x0 + (q.dx ?? 0),
        py = Math.round((q.x + q.y) * 16 - up(q.x, q.y)) - y0 + (q.dy ?? 0),
        tint = q.tint ?? 0xffffff,
        [tr, tg, tb] = [tint >> 16, (tint >> 8) & 255, tint & 255].map((v) => v / 255),
        wide = (q.sx ?? q.s) / q.s,
        k = (q.s * scale) / f.res,
        l = Math.floor(px * scale - (q.flip ? f.w - f.ax : f.ax) * k * wide),
        tp = Math.floor(py * scale - f.ay * k),
        S = Math.max(1, Math.round(1 / k));
      for (let v = 0; v <= f.h * k; v++)
        for (let u = 0; u <= f.w * k * wide; u++) {
          let r = 0,
            gg = 0,
            b = 0,
            al = 0;
          for (let j = 0; j < S; j++)
            for (let i = 0; i < S; i++) {
              let fx = Math.floor((u + (i + 0.5) / S) / k / wide);
              const fy = Math.floor((v + (j + 0.5) / S) / k);
              if (q.flip) fx = f.w - 1 - fx;
              if (fx < 0 || fy < 0 || fx >= f.w || fy >= f.h) continue;
              const c = ((f.y + fy) * f.png.width + f.x + fx) * 4,
                w = f.png.data[c + 3];
              r += f.png.data[c] * w;
              gg += f.png.data[c + 1] * w;
              b += f.png.data[c + 2] * w;
              al += w;
            }
          if (al)
            put(
              l + u,
              tp + v,
              (r / al) * tr,
              (gg / al) * tg,
              (b / al) * tb,
              (a * al) / (255 * S * S),
            );
        }
    };
    const pools: number[] = [],
      rooted = (q: Thing): Any[] => {
        const f = frame(q.key);
        return (
          (f &&
            !q.flat &&
            (under as Any).underOf?.(
              map,
              o.season ?? 'summer',
              q.key,
              q.x,
              q.y,
              (f.w / f.res) * q.s,
            )) ||
          []
        );
      };
    for (const q of things)
      for (const u of rooted(q))
        if (u.pool)
          pools.push(
            Math.round((q.x - q.y) * 32) + u.dx,
            Math.round((q.x + q.y) * 16 - up(q.x, q.y)) + u.dy,
            ...u.pool,
            ...(under as Any).leftBy(o.season ?? 'summer', u.tint),
            u.alpha,
            (under as Any).TREE.test(q.key) ? hueOf(q.key) : -1,
          );
    await paintGround(pools);
    const grown: Thing[] = [];
    for (const q of things) {
      for (const u of rooted(q)) {
        if (u.pool) continue;
        const t = {
          ...q,
          ...u,
          key: u.key,
          s: u.sy,
          sx: Math.abs(u.sx),
          flip: u.sx < 0,
          a: u.alpha,
        };
        if (u.flat) draw(u.key, t, u.alpha);
        else grown.push(t);
      }
    }
    things.push(...grown.map((t) => ({ ...t, x: t.x + 1e-4 })));
    for (const q of things) {
      if (q.key.startsWith('land_under')) continue;
      if (!/lime|_forest.(oak|beech|birch|maple)/.test(q.key)) draw(`${q.key}_shade`, q);
      if (q.key.startsWith('dressing/') && frame(q.key))
        draw('dressing/shadow_soft', { ...q, s: frame(q.key).w / frame('dressing/shadow_soft').w });
    }
    if (o.area) {
      // how much is drawn, in views: every picture's whole frame, as the graphics card fills it
      const sum: Record<string, number[]> = {};
      const count = (q: Thing, key: string) => {
        const f = frame(key);
        if (!f) return;
        const k = q.s / f.res,
          l = (q.x - q.y) * 32 - x0 - (q.flip ? f.w - f.ax : f.ax) * k,
          t = (q.x + q.y) * 16 - up(q.x, q.y) - y0 - f.ay * k,
          area =
            Math.max(0, Math.min(vw, l + f.w * k) - Math.max(0, l)) *
            Math.max(0, Math.min(vh, t + f.h * k) - Math.max(0, t));
        if (!area) return;
        const kind = key.endsWith('_shade')
            ? 'shade'
            : (/land_under.(pool|collar|skirt|uncut)/.exec(key)?.[1] ??
              (/(oak|beech|birch|maple|tree|poplar|pine)/.test(key) ? 'trees' : key.split('/')[0])),
          e = (sum[kind] ??= [0, 0]);
        e[0]++;
        e[1] += area / (vw * vh);
      };
      for (const q of things) {
        count(q, q.key);
        if (!/land_under|lime|_forest.(oak|beech|birch|maple)/.test(q.key))
          count(q, `${q.key}_shade`);
      }
      let all = 0;
      for (const [kind, [n, v]] of Object.entries(sum).sort((a, b) => b[1][1] - a[1][1])) {
        console.log(kind.padEnd(14), n, v.toFixed(3));
        all += v;
      }
      console.log('all', all.toFixed(3));
    }
    things.sort((a, b) => Number(!!b.flat) - Number(!!a.flat) || a.x + a.y - b.x - b.y);
    // the shade of one crown on those behind it, by cells
    const foot = (q: Thing) => [
        Math.round((q.x - q.y) * 32),
        Math.round((q.x + q.y) * 16 - up(q.x, q.y)),
      ],
      crowns = things.flatMap((q) => {
        const rim = frame(`${q.key}_rim`),
          [x, y] = foot(q);
        return rim ? [{ q, x, y, solid: rim.solid }] : [];
      });
    for (const q of things) {
      const rim = frame(`${q.key}_rim`);
      if (rim) {
        const [x, y] = foot(q),
          near = crowns.filter(
            (c) =>
              c.q !== q &&
              c.q.x + c.q.y < q.x + q.y &&
              Math.abs(c.x - x) < 130 &&
              Math.abs(c.y - y) < 130,
          ),
          cells = (crownRim as Any).shadedCells(x, y, rim.cells, near);
        for (let i = 0; i < cells.length; i += 2)
          for (let v = 0; v < 8 * scale; v++)
            for (let u = 0; u < 8 * scale; u++) {
              const k = 2 / scale,
                c =
                  ((rim.y + rim.ay + Math.floor(cells[i + 1] * 16 + v * k)) * rim.png.width +
                    rim.x +
                    rim.ax +
                    Math.floor(cells[i] * 16 + u * k)) *
                  4,
                d = rim.png.data;
              if (d[c + 3])
                put(
                  (x + cells[i] * 8 - x0) * scale + u,
                  (y + cells[i + 1] * 8 - y0) * scale + v,
                  d[c],
                  d[c + 1],
                  d[c + 2],
                  d[c + 3] / 255,
                );
            }
      }
      draw(q.key, q);
    }
  }
  const png = new PNG({ width: W, height: H }),
    k = scale / zoom;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const u = Math.max(0, Math.min(bw - 1.001, (x + 0.5) * k - 0.5)),
        v = Math.max(0, Math.min(bh - 1.001, (y + 0.5) * k - 0.5)),
        i = Math.floor(u),
        j = Math.floor(v),
        fu = u - i,
        fv = v - j,
        at = (j * bw + i) * 3,
        to = (y * W + x) * 4;
      for (let c = 0; c < 3; c++)
        png.data[to + c] =
          (buf[at + c] * (1 - fu) + buf[at + 3 + c] * fu) * (1 - fv) +
          (buf[at + bw * 3 + c] * (1 - fu) + buf[at + bw * 3 + 3 + c] * fu) * fv;
      png.data[to + 3] = 255;
    }
  fs.writeFileSync(out, PNG.sync.write(png));
  console.log(
    out,
    `${n} chunks, ${(ms / Math.max(1, n)).toFixed(0)} ms each, ${((performance.now() - t) / 1000).toFixed(1)} s`,
  );
}

/** The forty chunks the painter is timed on: every biome of the three seeds, hills, shores, open land. */
const TIMED: [number, [number, number][]][] = [
  [
    4242,
    [
      [72, 64],
      [80, 72],
      [64, 64],
      [56, 88],
      [64, 96],
      [104, 80],
      [96, 80],
      [104, 96],
      [40, 48],
      [64, 88],
      [96, 40],
      [24, 24],
      [8, 88],
      [80, 96],
    ],
  ],
  [
    777,
    [
      [8, 40],
      [16, 40],
      [8, 64],
      [16, 56],
      [112, 16],
      [120, 16],
      [104, 8],
      [120, 88],
      [104, 88],
      [40, 16],
      [48, 24],
      [32, 56],
      [88, 120],
      [104, 104],
    ],
  ],
  [
    31337,
    [
      [72, 72],
      [56, 56],
      [136, 88],
      [72, 104],
      [24, 48],
      [16, 16],
      [48, 56],
      [80, 80],
      [112, 56],
      [96, 64],
      [40, 80],
      [64, 112],
    ],
  ],
];
// ONLY=<seed>:<x>,<y>;... times those chunks alone
if (process.env.ONLY) {
  TIMED.length = 0;
  for (const part of process.env.ONLY.split(' ')) {
    const [seed, list] = part.split(':');
    TIMED.push([Number(seed), list.split(';').map((c) => c.split(',').map(Number))]);
  }
}
async function time(scale: number, season: Any) {
  const all: number[] = [],
    least = new Map<string, number>();
  for (let pass = 0; pass < (process.env.ONLY ? Number(process.env.PASSES ?? 9) : 3); pass++) {
    let sum = 0;
    for (const [seed, list] of TIMED) {
      await world(seed, season, []);
      chunks.clear();
      for (const [x, y] of list) {
        // the processor's time, not the clock's: other work on the machine does not count
        const from = process.cpuUsage().user;
        await chunk(x, y, scale);
        const ms = (process.cpuUsage().user - from) / 1000;
        sum += ms;
        const own = `${seed}:${x},${y}`;
        least.set(own, Math.min(ms, least.get(own) ?? Infinity));
      }
    }
    all.push(sum / TIMED.reduce((n, [, list]) => n + list.length, 0));
  }
  if (process.env.EACH) for (const [own, ms] of least) console.log(own, ms.toFixed(0));
  console.log(
    `scale ${scale} ${season}: ms per chunk`,
    all.map((v) => v.toFixed(1)).join(' '),
    'best',
    Math.min(...all).toFixed(1),
  );
}

const argv = process.argv.slice(2);
if (argv[0] === '--sums') {
  // a number per timed chunk that changes with any pixel of it: did a change of the code change the picture?
  for (const [seed, list] of TIMED) {
    await world(seed, (argv[2] ?? 'summer') as Any, []);
    for (const [x, y] of list) {
      let sum = 7;
      const { pixels } = await chunk(x, y, Number(argv[1] ?? 1));
      for (let i = 0; i < pixels.length; i++) sum = (Math.imul(sum, 31) + pixels[i]) | 0;
      console.log(seed, x, y, sum);
    }
  }
} else if (argv[0] === '--time') {
  for (const s of (argv[1] ?? '1,2').split(',')) await time(Number(s), argv[2] ?? 'summer');
} else if (argv[0] === '--batch') {
  for (const line of fs.readFileSync(argv[1], 'utf8').split('\n'))
    if (line.trim()) await picture(line.trim().split(/\s+/));
} else await picture(argv);
