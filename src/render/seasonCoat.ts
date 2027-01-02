import {
  Geometry,
  Mesh,
  type Rectangle,
  RendererType,
  RenderTexture,
  Shader,
  State,
  Texture,
  UniformGroup,
  type Renderer,
  type TextureSource,
} from 'pixi.js';
import type { FrameInfo } from '../engine/atlas';
import type { Season } from '../sim/weather';
import { NATIVE } from './land/woods';

/**
 * What the seasons do to everything that grows and stands: leaves turn gold and russet in autumn,
 * snow lies on boughs, stones, fences and roofs in winter, and the apple trees bloom in spring. The
 * pictures themselves are of summer. Each is drawn once more, through the shader here, whenever the
 * season turns; between turns nothing is done.
 *
 * Where snow lies is read from the painting: on what is lighter than what is round it, as light
 * falls from above, and along the upper rim. A roof is a plane, so it is told by a mask of its own
 * (`<page>-snow.png`, made by `assets/source/season-2026-12-23/roof_snow.py`).
 */
export type Coat =
  /** as painted all the year */
  | 'none'
  /** a crown that turns in autumn and is bare twigs in winter */
  | 'leaf'
  /** green all the year: snow alone */
  | 'evergreen'
  /** grass and reeds: straw from autumn */
  | 'grass'
  /** flowers: they fade in autumn and are dry stalks in winter */
  | 'flower'
  /** on the water or in the leaves' litter: gone in winter */
  | 'gone'
  /** flowers of the open ground: gone with the summer, from autumn on */
  | 'summer'
  /** rock, walls and logs */
  | 'stone'
  /** what people built: snow on its roof and its upper rim */
  | 'built'
  /** an apple tree: a leaf that blooms in spring */
  | 'bloom'
  /** a line: snow on its bed, thinner on the sleepers, and its rails run clear */
  | 'track';
const COATS: readonly Coat[] = [
  'none',
  'leaf',
  'evergreen',
  'grass',
  'flower',
  'gone',
  'stone',
  'built',
  'bloom',
  'track',
  'summer',
];

/** The kinds by name, the first that fits: `props/oak_1` is asked as `oak`. */
const PLANTS: readonly [Coat, RegExp][] = [
  // of the desert and the shore, where no snow falls, and of the water; shades and foam
  [
    'none',
    /^(cactus|palm|acacia|dryshrub|agave|sandstone|seakale|dunegrass|driftwood|rocks_weed|run_|buoy|ducks|swan|heron|fish_weir|lighthouse|mooring|raft$|pebbles|old_snow)|_(shade|foam|under)$/,
  ],
  // the grassland's own (tools/land-sprites.mjs plains)
  ['none', /^(sheep|cow|horse|butterfly|lark|molehills)/],
  ['leaf', /^(hedge|lime|rose|broom)/],
  ['grass', /^(worn|uncut)/],
  ['flower', /^thistle/],
  // under the snow, not domes of dry stalks on it
  // what flowers in the open is over by autumn
  ['summer', /^(oxeyes|anemones|bluebells|foxgloves)/],
  ['gone', /^(picnic|buttercups|yarrow|sage)/],
  ['built', /^(fold|stile|plough|rail_|gate_|post|log_trough)/],
  ['stone', /^fieldstones/],
  ['bloom', /^apple/],
  [
    'leaf',
    /^(tree|beech|birch|maple|oak|poplar|willow|larch|bush|shrub|thornbush|raspberry|bilberry)/,
  ],
  ['evergreen', /^(pine|spruce|juniper|dwarf_pine|stone_pine|mangrove)/],
  ['gone', /^(lilies|mushrooms|toadstools)/],
  ['grass', /^(fern|pale_grass|reeds?|grass|wheat|cotton)/],
  [
    'flower',
    /^(flowers|heather|alpine|gentian|moss_flowers|clover|cluster|cornflowers|edelweiss|lupins|poppies)/,
  ],
  [
    'stone',
    /^(boulder|rock|coal|log|stump|deadtree|dead_pine|crag|blocks|scree|mossy|adit|spring|fold|stone_hut|summit_cross|trail_mark|cairn|ledge|outcrop|slab|split|trio|pair|stones)/,
  ],
];
/** The wood's own things (tools/land-sprites.mjs forest) that no name above fits. */
const WOOD: readonly [Coat, RegExp][] = [
  ['bloom', /^shrub_haw/],
  // it turns to copper and rust, and is a bed of it all autumn
  ['leaf', /^bracken/],
  ['summer', /^garlic/],
  ['gone', /^leaf_drift/],
  ['stone', /^(kiln|spring|woodcutter|fallen_giant|hollow_oak|hut|moss_stones|roots)/],
];
const DRESSING: readonly [Coat, RegExp][] = [
  [
    'none',
    /^(path_|shadow_soft|jetty|doorstep|sawdust|campfire|yard_cobble|rowing_boat|lamp_|gate_)/,
  ],
  ['leaf', /^(tree_(autumn|birch|green)|yard_tree|shrub_)/],
  ['evergreen', /^(box_hedge|hedge_|topiary)/],
  ['flower', /^(flower_round|rose_bed|planter|tub_|yard_flowers|cabbage_bed|crop_cabbage)/],
  ['grass', /^crop_/],
  ['stone', /^(rocks_|stone_blocks|fallen_tree|timber_|log_stack|wall_|yard_compost)/],
  ['built', /./],
];

/** The shore's stones and reeds (tools/searock-sprites.mjs); the rocks out at sea stay bare. */
const SHORE: readonly [Coat, RegExp][] = [
  ['none', /_under$/],
  ['grass', /^(reeds_|rushes)/],
  ['stone', /^wet_/],
];

const LISTS: Readonly<Record<string, readonly [Coat, RegExp][]>> = {
  props: PLANTS,
  banks: PLANTS,
  dressing: DRESSING,
  searocks: SHORE,
  land_forest: [...WOOD, ...PLANTS],
};

/** What the seasons do to the picture with this key (`props/oak_1`). */
export function coatOf(key: string): Coat {
  const slash = key.indexOf('/'),
    group = key.slice(0, slash),
    name = key.slice(slash + 1);
  if (group === 'structures') return 'built';
  // the shade of one crown on another
  if (name.endsWith('_rim')) return 'none';
  // the boards of a level crossing are swept with the road
  if (group === 'track') return name.startsWith('level_crossing') ? 'none' : 'track';
  // a biome's own pictures (tools/land-sprites.mjs) are asked as the wild plants are
  const list = LISTS[group] ?? (group.startsWith(LAND) ? PLANTS : []);
  return list.find(([, of]) => of.test(name))?.[0] ?? 'none';
}

/** The pages whose frames are drawn from the page itself. */
const PAGES = new Set(['props', 'dressing', 'banks', 'searocks']);
/** What the names of the biomes' own groups start with. */
const LAND = 'land_';
/** The pages with a mask of the roofs (assets/source/season-2026-12-23). */
const MASKED = new Set(['structures']);

/** How far each season has come over the pictures, 0..1: autumn's leaves, snow, blossom. */
type Look = readonly [autumn: number, winter: number, bloom: number];
export const SEASON_LOOK: Record<Season, Look> = {
  spring: [0, 0, 1],
  summer: [0, 0, 0],
  autumn: [1, 0, 0],
  winter: [0, 1, 0],
};
/** Seconds a season takes to come over the pictures, and in how many steps they are drawn. */
const TURN = 6,
  STEPS = 12;

/** The hue of a crown that is still half green in autumn (`hueOf`). */
const LATE = 4,
  /** and that of dead bracken: brown copper, duller than any leaf */
  BRACKEN = 5,
  /** and that of a bush whose pale flowers are dark berries by then */
  ELDER = 6,
  /** and that of dead wood and stones with moss on them, which is olive by then */
  MOSSY = 7;

const VERTEX = `#version 300 es
in vec2 aPosition;
in vec2 aUV;
in vec4 aBox;
in vec2 aCoat;
in vec2 aMask;
out vec2 vUV;
out vec2 vMask;
flat out vec4 vBox;
flat out vec2 vCoat;
uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;
void main() {
  vUV = aUV;
  vBox = aBox;
  vCoat = aCoat;
  vMask = aMask;
  mat3 m = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix;
  gl_Position = vec4((m * vec3(aPosition, 1.0)).xy, 0.0, 1.0);
}`;
const is = (...coats: Coat[]) =>
  `(${coats.map((c) => `kind == ${COATS.indexOf(c)}`).join(' || ')})`;
const FRAGMENT = `#version 300 es
precision highp float;
in vec2 vUV;
in vec2 vMask;
flat in vec4 vBox;
flat in vec2 vCoat;
out vec4 finalColor;
uniform sampler2D uTexture;
uniform sampler2D uMask;
uniform vec4 uLook;
const vec3 LUMA = vec3(0.299, 0.587, 0.114);
const vec3 SNOW = vec3(0.93, 0.96, 1.0);
// the light over a patch of 2^n texels round this one
float around(float n) {
  vec4 q = textureLod(uTexture, vUV, n);
  return dot(q.rgb, LUMA) / max(q.a, 0.02);
}
// how much stands (x, y) texels from here in the same picture
float at(vec2 d) {
  vec2 p = vUV + d / vec2(textureSize(uTexture, 0));
  return p.x < vBox.x || p.y < vBox.y || p.x > vBox.z || p.y > vBox.w
    ? 0.0
    : textureLod(uTexture, p, 0.0).a;
}
// the lit head of a rail, (x, y) texels from here: the one thing of a line both pale and warm
float head(float x, float y) {
  vec2 p = clamp(vUV + vec2(x, y) / vec2(textureSize(uTexture, 0)), vBox.xy, vBox.zw);
  vec4 q = textureLod(uTexture, p, 0.0);
  float warm = q.r - q.b;
  return smoothstep(0.76, 0.84, dot(q.rgb, LUMA)) * smoothstep(0.07, 0.10, warm)
    // rusted, on a worn line
    + smoothstep(0.50, 0.56, dot(q.rgb, LUMA)) * smoothstep(0.24, 0.29, warm);
}
// a line's bed at (x, y) world px from the middle of its tile: how thick the snow lies, the same
// on both sides of every tile's edge
float drift(vec2 at) {
  vec2 t = vec2(at.y / 32.0 + at.x / 64.0, at.y / 32.0 - at.x / 64.0) * 6.2831853;
  return 0.5 + 0.2 * sin(t.x + 2.0 * t.y) + 0.17 * sin(2.0 * t.x - t.y + 1.7)
    + 0.13 * sin(5.0 * t.x + 3.0 * t.y + 0.6);
}
vec3 toned(vec3 paint, float light) {
  return paint * light / dot(paint, LUMA);
}
void main() {
  vec4 p = textureLod(uTexture, vUV, 0.0);
  finalColor = p;
  int kind = int(vCoat.x + 0.5);
  float autumn = uLook.x, winter = uLook.y, bloom = uLook.z;
  if (kind == 0 || p.a < 0.004 || autumn + winter + bloom <= 0.0) return;
  if (${is('summer')}) {
    finalColor = p * (1.0 - max(autumn, winter));
    return;
  }
  if (${is('gone')}) {
    finalColor = p * (1.0 - winter);
    return;
  }
  vec3 c = p.rgb / p.a;
  float light = dot(c, LUMA), near = around(1.0), wide = around(5.0);
  if (${is('track')}) {
    // a rail is its head and what lies up to seven texels under it
    float rail = max(max(head(2.5, 0.0), head(-2.5, 0.0)), head(0.0, 1.5));
    for (int i = 0; i < 8; i++) rail = max(rail, head(0.0, -float(i)));
    // at the tile's upper edges the head over it is on the next tile: look for it further along the
    // rail, which crosses either edge square
    if (abs(vMask.x) / 32.0 - vMask.y / 16.0 > 0.7)
      for (int i = 0; i < 8; i++)
        rail = max(rail, head(vMask.x < 0.0 ? 8.0 : -8.0, 4.0 - float(i)));
    float dark = smoothstep(0.03, 0.16, wide - light),
      snow = (0.96 - 0.22 * smoothstep(0.35, 0.8, drift(vMask))) * (1.0 - 0.42 * dark);
    c = mix(c, SNOW * clamp(0.93 + 0.5 * (light - wide), 0.72, 1.0),
      snow * (1.0 - clamp(rail, 0.0, 1.0)) * winter);
    finalColor = vec4(c * p.a, p.a);
    return;
  }
  // leaves: green or olive, never a trunk's brown
  // nor a birch's bark, which has next to no colour
  float most = max(c.r, max(c.g, c.b)), least = min(c.r, min(c.g, c.b));
  float green = smoothstep(0.0, 0.06, min(c.g - c.r * 0.82, c.g - c.b * 1.04))
    * smoothstep(0.14, 0.26, (most - least) / max(most, 0.05));
  if (int(vCoat.y + 0.5) == ${ELDER} && autumn + winter > 0.0) {
    // what is pale on it is its blossom
    float petal = smoothstep(0.42, 0.6, light) * smoothstep(0.34, 0.5, least / max(most, 0.05)) * (autumn + winter);
    c = mix(c, toned(vec3(0.34, 0.36, 0.17), 0.3 + 0.2 * light), petal);
    light = dot(c, LUMA);
    green = max(green, petal);
  }
  float leafy = green;
  vec2 q = (vUV - vBox.xy) * vec2(textureSize(uTexture, 0));
  if (autumn > 0.0 && ${is('leaf', 'bloom', 'grass', 'flower')}) {
    vec3 paint = vec3(0.86, 0.72, 0.36);
    if (${is('leaf', 'bloom')}) {
      int hue = int(vCoat.y + 0.5);
      paint = hue == 0 ? vec3(0.98, 0.72, 0.22) : hue == 1 ? vec3(0.93, 0.52, 0.16)
        : hue == 2 ? vec3(0.78, 0.36, 0.18) : hue == 3 || hue == ${ELDER} ? vec3(0.80, 0.66, 0.20)
        : hue == ${BRACKEN} ? vec3(0.62, 0.42, 0.25) : vec3(0.54, 0.52, 0.22);
      // the crown turns in patches
      float patchy = 0.5 + 0.5 * sin(q.x * 0.045 + 2.0 * sin(q.y * 0.031 + vCoat.y))
        * sin(q.y * 0.05 + 1.7 * sin(q.x * 0.027));
      paint = mix(paint, vec3(0.90, 0.70, 0.24), 0.35 * patchy);
      // the shaded side is a deep tone of the same leaves and no black: copper under gold, russet under
      // copper, wine under rust, umber under olive; between them lies a middle one
      vec3 deep = hue == 0 ? vec3(0.66, 0.42, 0.18) : hue == 1 ? vec3(0.58, 0.31, 0.17)
        : hue == 2 ? vec3(0.52, 0.24, 0.20) : hue == 3 || hue == ${ELDER} ? vec3(0.54, 0.43, 0.20)
        : hue == ${BRACKEN} ? vec3(0.44, 0.29, 0.20) : vec3(0.36, 0.38, 0.20);
      float sunlit = smoothstep(0.16, 0.5, light), shaded = 1.0 - sunlit;
      paint = mix(deep, paint, sunlit);
      // leaves are told apart in it, and a little light comes up from the ground under the crown
      light += shaded * (0.055 + 2.2 * (light - around(2.5))
        + 0.05 * (1.0 - at(vec2(2.0, 9.0))));
      light = max(light, 0.13);
    }
    float amount = ${is('flower')} ? 0.55 : green;
    if (int(vCoat.y + 0.5) == ${LATE}) amount *= clamp(1.5 * (0.5 + 0.5 * sin(q.x * 0.04 + 1.8 * sin(q.y * 0.03))) + 0.1, 0.62, 0.9);
    c = mix(c, clamp(toned(paint, light) * 1.12, 0.0, 1.0), amount * 0.92 * autumn);
  }
  if (autumn > 0.0 && int(vCoat.y + 0.5) == ${MOSSY}) {
    float dull = smoothstep(0.0, 0.08, c.g - c.r * 0.94) * autumn;
    c = mix(c, toned(vec3(0.47, 0.42, 0.22), light * 0.8), dull * 0.85);
  }
  if (bloom > 0.0 && ${is('bloom')}) {
    float lit = smoothstep(-0.02, 0.3, (near - wide) / max(wide, 0.12));
    c = mix(c, vec3(1.0, 0.9, 0.93) * clamp(0.9 + 0.5 * (near - wide), 0.0, 1.0), lit * green * bloom * 0.9);
  }
  if (winter > 0.0) {
    if (${is('leaf', 'bloom')}) {
      // what is left of a crown is its twigs, a red one's too
      leafy = max(green, smoothstep(0.30, 0.42, (c.r - c.g) / max(c.r, 0.05)));
      c = mix(c, toned(vec3(0.62, 0.50, 0.42), light), leafy * 0.9 * winter);
    } else if (${is('grass', 'flower')}) {
      float dry = ${is('flower')} ? 1.0 : green;
      c = mix(c, toned(vec3(0.82, 0.70, 0.46), light), dry * 0.9 * winter);
    }
    float snow, shine;
    if (${is('built')}) {
      float roof = vMask.x < 0.0 ? 0.0 : texture(uMask, vMask).r;
      snow = clamp(1.0 - at(vec2(-2.0, -7.0)) + roof * 0.95, 0.0, 1.0);
      shine = clamp(0.62 + 0.54 * wide + 0.36 * light + 0.5 * (near - wide), 0.6, 1.0);
    } else {
      vec3 span = ${is('leaf', 'bloom')} ? vec3(0.0, 0.34, 0.55)
        : ${is('evergreen')} ? vec3(-0.05, 0.30, 0.55)
        : ${is('stone')} ? vec3(0.02, 0.30, 0.70) : vec3(0.10, 0.50, 0.32);
      float lit = smoothstep(span.x, span.y, (near - wide) / max(wide, 0.12));
      // where each leaf has a light of its own it would lie on every one of them as a speck: there it lies in
      // caps on whole boughs, and only its rim follows the leaves
      if (vMask.x > 1.5)
        lit = smoothstep(-0.02, 0.16,
          (around(3.5) - around(5.6) + 0.3 * (near - wide)) / max(wide, 0.12));
      snow = clamp(lit + (1.0 - at(vec2(-5.0, -9.0))) * span.z, 0.0, 1.0);
      if (${is('leaf', 'bloom', 'evergreen')}) {
        // a trunk stays bare
        float up = (vBox.w - vUV.y) / (vBox.w - vBox.y);
        snow *= max(leafy * 0.9, smoothstep(0.22, 0.42, up));
      }
      shine = clamp(0.90 + 0.55 * (near - wide), 0.62, 1.0);
    }
    // none on a soft shadow on the ground
    snow *= smoothstep(0.55, 0.9, p.a);
    c = mix(c, SNOW * shine, snow * 0.95 * winter);
  }
  finalColor = vec4(clamp(c, 0.0, 1.0) * p.a, p.a);
}`;

/** One picture on a sheet, in texels, with what the seasons do to it and where its mask lies. */
export interface CoatFrame {
  x: number;
  y: number;
  w: number;
  h: number;
  coat: Coat;
  /** which of the autumn colours it takes, 0..7 */
  hue: number;
  /**
   * its box in the mask, 0..1 of the mask's size; null without one. A piece of track: its box in
   * world px from the middle of its tile. 2 all round marks a crown set from single leaves, whose snow
   * lies in caps on its boughs.
   */
  mask: readonly [x0: number, y0: number, x1: number, y1: number] | null;
}

/**
 * The trees of a wood by their autumn: gold, copper, rust, olive, and some that are still dark green.
 * Shapes that come to stand side by side (`shapeOf` in land/woods.ts) are never of one colour.
 */
const WOOD_HUES: Readonly<Record<string, number>> = {
  ...{ beech_tall: 1, beech_b: 0, beech_c: 2, beech_g: 3, beech_d: 1 },
  ...{ beech_h: 3, beech_l: LATE, beech_m: 0, beech_n: 1, beech_o: 2, beech_p: 1, beech_k: 2 },
  ...{
    birch_group: 0,
    birch_b: 0,
    birch_tall: 0,
    birch_side: 0,
    birch_w: 0,
    birch_x: 0,
    birch_y: 0,
    beech_glade: 1,
    beech_y: 3,
    ...{ beech_q: 1, beech_r: 3, beech_s: 0, beech_t: 2, beech_u: 1 },
    beech_z: 0,
    beech_x: 1,
    maple_t: 3,
    maple_w: 2,
    maple_x: 1,
    maple_y: 1,
    maple_z: 2,
    birch_c: 0,
    birch_d: 0,
    maple_young: 2,
    maple_b: 1,
  },
  ...{ oak_old: 3, oak_b: 3, oak_c: 2, oak_h: 0, oak_l: 1, oak_m: 3, oak_n: 2, oak_o: 0 },
  ...{ oak_r: 3, oak_s: 1, oak_t: 2, oak_k: LATE, oak_king: 0, beech_king: 2 },
  ...{
    bracken: BRACKEN,
    bracken_b: BRACKEN,
    bracken_rust: BRACKEN,
    shrub_hazel: 3,
    shrub_hazel_b: 0,
    shrub_haw_b: 1,
  },
  ...{
    shrub_bramble: LATE,
    shrub_bramble_b: 3,
    shrub_elder: ELDER,
    fallen_giant: MOSSY,
    log_ivy: MOSSY,
    stump_moss: MOSSY,
    stump_d: MOSSY,
    moss_stones: MOSSY,
    roots: MOSSY,
    hollow_oak: MOSSY,
    spring: MOSSY,
    shrub_haw: 2,
  },
};
/** An autumn colour of its own for each picture, the same every time. */
export function hueOf(key: string) {
  const own = WOOD_HUES[key.slice('land_forest/'.length)];
  if (own !== undefined && key.startsWith('land_forest/')) return own;
  // it goes red, low among the yellow grass
  if (key === 'banks/bilberry') return 2;
  let n = 7;
  for (let i = 0; i < key.length; i++) n = (n * 31 + key.charCodeAt(i)) >>> 0;
  return (n >>> 3) % 4;
}

/** The frames of a page `w` x `h` as the pass draws them: each box once, whatever its names. */
export function coatFrames(
  frames: Record<string, { x: number; y: number; w: number; h: number }>,
  w: number,
  h: number,
  masked: boolean,
): CoatFrame[] {
  const seen = new Set<string>(),
    out: CoatFrame[] = [];
  for (const [key, f] of Object.entries(frames)) {
    const at = `${f.x},${f.y},${f.w},${f.h}`;
    if (seen.has(at)) continue;
    seen.add(at);
    out.push({
      x: f.x,
      y: f.y,
      w: f.w,
      h: f.h,
      coat: coatOf(key),
      hue: hueOf(key),
      mask: masked
        ? [f.x / w, f.y / h, (f.x + f.w) / w, (f.y + f.h) / h]
        : NATIVE.test(key)
          ? [2, 2, 2, 2]
          : null,
    });
  }
  return out;
}

/**
 * The quads of `frames` on a sheet `w` x `h`: 12 numbers a corner. Drawn where they lie on the
 * sheet, or as far from the corner `from`.
 */
export function coatVertices(
  frames: readonly CoatFrame[],
  w: number,
  h: number,
  from: { x: number; y: number } = { x: 0, y: 0 },
) {
  const vertices = new Float32Array(frames.length * 4 * 12),
    indices = new Uint32Array(frames.length * 6);
  frames.forEach((f, i) => {
    for (let k = 0; k < 4; k++) {
      const right = k === 1 || k === 2,
        low = k > 1,
        x = f.x + (right ? f.w : 0),
        y = f.y + (low ? f.h : 0),
        m = f.mask;
      vertices.set(
        [
          x - from.x,
          y - from.y,
          x / w,
          y / h,
          f.x / w,
          f.y / h,
          (f.x + f.w) / w,
          (f.y + f.h) / h,
          COATS.indexOf(f.coat),
          f.hue,
          m ? m[right ? 2 : 0] : -1,
          m ? m[low ? 3 : 1] : -1,
        ],
        (i * 4 + k) * 12,
      );
    }
    indices.set(
      [0, 1, 2, 0, 2, 3].map((n) => n + i * 4),
      i * 6,
    );
  });
  return { vertices, indices };
}

/** A sheet as it is shown, and what it is drawn from. */
interface Sheet {
  target: RenderTexture;
  source: TextureSource;
  /** others draw from the source as well: it is neither unloaded nor destroyed here */
  shared: boolean;
  mesh: Mesh<Geometry, Shader>;
  /** the page its roofs' mask belongs to */
  page: string | null;
}

export class SeasonCoat {
  private readonly sheets = new Map<TextureSource, Sheet>();
  private readonly look = new UniformGroup({
    uLook: { value: new Float32Array(4), type: 'vec4<f32>' },
  });
  /** the look on its way, from `from` to `to`, and how far it has come; and the step drawn */
  private from: Look = SEASON_LOOK.summer;
  private to: Look = SEASON_LOOK.summer;
  private k = 1;
  private step = STEPS;
  private readonly masks = new Map<string, Texture | null>();

  constructor(
    private readonly renderer: Renderer,
    private readonly base: string = import.meta.env.BASE_URL,
  ) {
    renderer.runners.contextChange.add(this);
  }

  /** The sheet to draw `page` from: under the season when things grow on it, else `source`. */
  page(
    page: string,
    source: TextureSource,
    frames: Record<string, { x: number; y: number; w: number; h: number }>,
  ): TextureSource {
    if (!PAGES.has(page) && !page.startsWith(LAND)) return source;
    const { pixelWidth: w, pixelHeight: h } = source;
    return this.dress(source, coatFrames(frames, w, h, MASKED.has(page)), page);
  }

  /** The texture to draw the copy `texture` of atlas frame `key` from, under the season. */
  picture(key: string, f: FrameInfo, texture: Texture): Texture {
    const coat = coatOf(key);
    if (coat === 'none') return texture;
    const page = key.slice(0, key.indexOf('/')),
      { pixelWidth: w, pixelHeight: h } = texture.source,
      r = f.texture.frame,
      { width: pw, height: ph } = f.texture.source,
      source = this.dress(
        texture.source,
        [
          {
            x: 0,
            y: 0,
            w,
            h,
            coat,
            hue: hueOf(key),
            mask: MASKED.has(page)
              ? [r.x / pw, r.y / ph, (r.x + r.width) / pw, (r.y + r.height) / ph]
              : null,
          },
        ],
        page,
      );
    if (source === texture.source) return texture;
    return new Texture({ source, orig: texture.orig });
  }

  /** Each piece of track under the season, by its own texture, for as long as the game runs. */
  private readonly tracks = new Map<Texture, Texture>();
  /**
   * Track frame `key` under the season: a picture of its own, as its page holds the frames of every
   * line and a map shows a few dozen of them.
   */
  track(key: string, f: FrameInfo): Texture {
    const known = this.tracks.get(f.texture);
    if (known) return known;
    const coat = coatOf(key),
      { source, frame: r, orig } = f.texture;
    let own = f.texture;
    if (coat !== 'none' && this.renderer.type === RendererType.WEBGL) {
      // world px from the middle of the tile, for the drifts (`drift`)
      const px = orig.width / r.width,
        x0 = -f.anchorX * orig.width,
        y0 = -f.anchorY * orig.height,
        frame: CoatFrame = {
          x: r.x,
          y: r.y,
          w: r.width,
          h: r.height,
          coat,
          hue: 0,
          mask: [x0, y0, x0 + r.width * px, y0 + r.height * px],
        };
      own = new Texture({ source: this.dress(source, [frame], 'track', r), orig });
    }
    this.tracks.set(f.texture, own);
    return own;
  }

  /** `part` draws that box of the source alone, on a target of its size; the source is shared then. */
  private dress(
    source: TextureSource,
    frames: CoatFrame[],
    page: string,
    part?: Rectangle,
  ): TextureSource {
    if (this.renderer.type !== RendererType.WEBGL) return source;
    const { pixelWidth: sw, pixelHeight: sh } = source,
      w = part?.width ?? sw,
      h = part?.height ?? sh,
      target = RenderTexture.create({
        width: w,
        height: h,
        resolution: 1,
        scaleMode: source.scaleMode,
        autoGenerateMipmaps: source.autoGenerateMipmaps,
      }),
      { vertices, indices } = coatVertices(frames, sw, sh, part),
      attribute = (at: number, format: 'float32x2' | 'float32x4') => ({
        buffer: vertices,
        format,
        stride: 48,
        offset: at * 4,
      }),
      state = State.for2d();
    // each texel is written once, as it is
    state.blend = false;
    // the pass reads the light round a texel from the smaller copies
    source.autoGenerateMipmaps = true;
    target.source.autoGarbageCollect = false;
    const sheet: Sheet = {
      target,
      source,
      shared: !!part,
      page: MASKED.has(page) ? page : null,
      mesh: new Mesh({
        geometry: new Geometry({
          attributes: {
            aPosition: attribute(0, 'float32x2'),
            aUV: attribute(2, 'float32x2'),
            aBox: attribute(4, 'float32x4'),
            aCoat: attribute(8, 'float32x2'),
            aMask: attribute(10, 'float32x2'),
          },
          indexBuffer: indices,
        }),
        shader: Shader.from({
          gl: { vertex: VERTEX, fragment: FRAGMENT, name: 'season-coat' },
          resources: {
            uTexture: source,
            uMask: this.mask(MASKED.has(page) ? page : null).source,
            look: this.look,
          },
        }),
        state,
      }),
    };
    this.sheets.set(target.source, sheet);
    this.draw(sheet);
    if (this.step === STEPS && !part) source.unload();
    target.source.once('destroy', () => {
      this.sheets.delete(target.source);
      sheet.mesh.geometry.destroy(true);
      sheet.mesh.shader?.destroy();
      sheet.mesh.destroy();
      if (!part) source.destroy();
    });
    return target.source;
  }

  /** The season turns to `season`: over a few seconds, or `atOnce`. */
  turn(season: Season, atOnce = false) {
    const to = SEASON_LOOK[season];
    if (to === this.to && !atOnce) return;
    this.from = this.now();
    this.to = to;
    this.k = atOnce ? 1 : 0;
    this.step = -1;
    this.update(0);
  }

  /** `dt` real seconds later: the pictures are drawn again when they have come a step further. */
  update(dt: number) {
    if (this.step === STEPS) return;
    this.k = Math.min(1, this.k + dt / TURN);
    const step = Math.floor(this.k * STEPS);
    if (step === this.step) return;
    this.step = step;
    this.look.uniforms.uLook.set(this.now());
    this.look.update();
    for (const sheet of this.sheets.values()) {
      if (sheet.page) sheet.mesh.shader!.resources.uMask = this.mask(sheet.page).source;
      this.draw(sheet);
      // between turns only the picture is kept, not its copy on the GPU
      if (step === STEPS && !sheet.shared) sheet.source.unload();
    }
  }

  /** The look at the step drawn. */
  private now(): Look {
    const k = Math.max(0, this.step) / STEPS;
    return [0, 1, 2].map((i) => this.from[i] + (this.to[i] - this.from[i]) * k) as unknown as Look;
  }

  /** The roofs' mask of `page`, read when the first of its pictures asks; empty until it is here. */
  private mask(page: string | null): Texture {
    if (!page) return Texture.EMPTY;
    const known = this.masks.get(page);
    if (known !== undefined) return known ?? Texture.EMPTY;
    this.masks.set(page, null);
    const image = new Image();
    image.onload = () => {
      this.masks.set(page, Texture.from({ resource: image, scaleMode: 'linear' }, true));
      // the winter there is by now is drawn again with it
      if (this.now()[1] > 0 || this.to[1] > 0) this.step = Math.min(this.step, STEPS - 1);
    };
    image.src = `${this.base}assets/${page}-snow.png`;
    return Texture.EMPTY;
  }

  /** Called by the renderer when it has a new graphics context: the pictures drawn are gone. */
  contextChange() {
    if (this.sheets.size)
      requestAnimationFrame(() => {
        for (const sheet of this.sheets.values()) this.draw(sheet);
      });
  }

  private draw({ target, mesh }: Sheet) {
    this.renderer.render({ container: mesh, target, clear: true, clearColor: [0, 0, 0, 0] });
    if (target.source.autoGenerateMipmaps) target.source.updateMipmaps();
  }
}
