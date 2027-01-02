/**
 * The picture across the top of an event's or a situation's pop-up, one per id: a small scene
 * drawn as an inline SVG string from shared pieces (sky, hills, track, a few props). DOM-free, so
 * Node tests read it; UI/UX only mounts it. A painted picture takes a scene's place once its file
 * `public/assets/event_<id>.webp` exists and its id is in `PAINTED_BANNERS`.
 */

/** The drawing's own size; the mount scales it to its width. */
export const BANNER_W = 440;
export const BANNER_H = 110;

/** Ids with a painted `public/assets/event_<id>.webp`; `eventBanners.test.ts` holds it to the files. */
export const PAINTED_BANNERS: ReadonlySet<string> = new Set<string>([
  'festival',
  'storm_line',
  'rush_order',
  'halt_request',
  'fog_morning',
  'farmers_market',
  'late_contract',
  'inspector',
  'scrap_buyer',
  'snow_day',
  'depot_strike',
  'flood',
  'snowdrift',
]);

/** The painted picture's URL, or null while the id has only its drawn scene. */
export function paintedBannerUrl(
  id: string,
  base: string = import.meta.env.BASE_URL,
): string | null {
  return PAINTED_BANNERS.has(id) ? `${base}assets/event_${id}.webp` : null;
}

// ---------------------------------------------------------------- pieces

const g = (x: number, y: number, body: string, scale = 1) =>
  `<g transform="translate(${x} ${y})${scale === 1 ? '' : ` scale(${scale})`}">${body}</g>`;
const rect = (x: number, y: number, w: number, h: number, fill: string) =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}"/>`;
const path = (d: string, fill: string) => `<path d="${d}" fill="${fill}"/>`;
const line = (d: string, stroke: string, width: number) =>
  `<path d="${d}" fill="none" stroke="${stroke}" stroke-width="${width}"/>`;
const dot = (x: number, y: number, r: number, fill: string) =>
  `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}"/>`;

interface Sky {
  top: string;
  bottom: string;
  hills: string;
  ground: string;
}
const DAY: Sky = { top: '#7fa9b8', bottom: '#dfe3c4', hills: '#6f8c5c', ground: '#4d6b3a' };
const DUSK: Sky = { top: '#6a5a6e', bottom: '#e9b070', hills: '#5a5a48', ground: '#3d4a30' };
const STORM: Sky = { top: '#2e3a44', bottom: '#75858a', hills: '#3d4f44', ground: '#2f4032' };
const FOG: Sky = { top: '#a7b1ae', bottom: '#d8dad0', hills: '#93a096', ground: '#6d7d66' };
const WINTER: Sky = { top: '#7990a0', bottom: '#d3dee2', hills: '#b9cad1', ground: '#e6edef' };

/** Where the rails lie: everything that stands on the ground stands near it. */
const RAIL_Y = 88;

const hills = (s: Sky) =>
  path('M0 62 Q70 34 150 56 T300 48 T440 58 V110 H0z', s.hills) +
  path('M0 74 Q120 62 240 72 T440 70 V110 H0z', s.ground);
/** The near track, straight across the foot of the picture. */
const track = (bed = '#6b5a42') => {
  let sleepers = '';
  for (let x = 4; x < BANNER_W; x += 14) sleepers += rect(x, RAIL_Y + 1, 7, 7, '#3c2c1c');
  return (
    rect(0, RAIL_Y, BANNER_W, 9, bed) +
    sleepers +
    rect(0, RAIL_Y + 1, BANNER_W, 1.6, '#c8c6b4') +
    rect(0, RAIL_Y + 6, BANNER_W, 1.6, '#c8c6b4')
  );
};
/** A steam engine facing right; its wheels stand on y = 0. */
const ENGINE =
  rect(0, -36, 24, 28, '#2c4438') +
  rect(-3, -39, 30, 4, '#1c2a22') +
  rect(5, -31, 12, 10, '#e8c27a') +
  rect(24, -26, 42, 18, '#35523f') +
  rect(34, -26, 3, 18, '#c08a3e') +
  rect(54, -26, 3, 18, '#c08a3e') +
  rect(53, -39, 8, 13, '#1c2a22') +
  rect(51, -41, 12, 4, '#c08a3e') +
  path('M38 -26 a5 5 0 0 1 10 0z', '#c08a3e') +
  rect(0, -9, 70, 4, '#8e2f26') +
  path('M66 -9 L76 0 H66z', '#8e2f26') +
  [8, 26, 44].map((x) => dot(x, -6, 6, '#151c18') + dot(x, -6, 2, '#b9ad8c')).join('') +
  dot(60, -4, 4, '#151c18');
const wagon = (body: string, load = '') =>
  load +
  rect(0, -24, 44, 17, body) +
  rect(0, -24, 44, 2, '#0002') +
  rect(21, -24, 2, 17, '#0003') +
  dot(9, -4, 4, '#151c18') +
  dot(35, -4, 4, '#151c18') +
  rect(44, -9, 6, 2, '#151c18');
const smoke = (fill = '#eee9da') =>
  `<g opacity="0.8">${dot(0, 0, 6, fill)}${dot(-12, -8, 9, fill)}${dot(-29, -14, 12, fill)}</g>`;
/** Engine and wagons, the engine's back at `x`. */
const train = (x: number, wagons: readonly string[] = [], smokeFill?: string) =>
  g(x + 56, RAIL_Y - 46, smoke(smokeFill)) +
  wagons.map((w, i) => g(x - 50 * (i + 1), RAIL_Y + 1, w)).join('') +
  g(x, RAIL_Y + 1, ENGINE);
/** A house: its foot on y = 0. */
const house = (wall: string, roof: string, w = 30) =>
  rect(0, -22, w, 22, wall) +
  path(`M-4 -21 L${w / 2} -38 L${w + 4} -21z`, roof) +
  rect(w / 2 - 3, -11, 7, 11, '#4a3422') +
  rect(4, -17, 5, 6, '#e8c27a') +
  rect(w - 9, -17, 5, 6, '#e8c27a');
const town = (roof = '#8e4a34') =>
  house('#d8c9a4', roof) +
  g(36, 2, house('#c7b48c', roof, 26)) +
  g(70, 0, rect(0, -44, 14, 44, '#cdbd98') + path('M-3 -43 L7 -62 L17 -43z', '#5c6a5a')) +
  g(92, 3, house('#e0d3b0', roof));
const pine = (leaf: string) =>
  rect(-2, -6, 4, 6, '#4a3422') +
  path('M0 -44 L11 -22 H-11z', leaf) +
  path('M0 -32 L15 -5 H-15z', leaf);
const tent = (a: string, b: string) =>
  path('M0 0 V-18 L20 -34 L40 -18 V0z', a) +
  path('M10 0 V-26 L20 -34 V0z', b) +
  path('M30 0 V-26 L40 -18 V0z', b);
const crate = rect(0, -13, 15, 13, '#a3763f') + line('M0 -13 L15 0 M15 -13 L0 0', '#6f4d27', 1.6);
/** A person, the feet on y = 0. */
const person = (coat: string, hat = '#2d2a24') =>
  rect(-4, -16, 8, 11, coat) +
  rect(-4, -6, 3, 6, '#2d2a24') +
  rect(1, -6, 3, 6, '#2d2a24') +
  dot(0, -20, 3.6, '#e0b48c') +
  rect(-5, -24, 10, 2, hat) +
  rect(-3, -27, 6, 4, hat);
/** A station clock on a post, its hands at `hour` and `minute`. */
const clock = (hourAngle: number, minuteAngle: number) =>
  rect(-2, -40, 4, 40, '#26332b') +
  dot(0, -50, 17, '#26332b') +
  dot(0, -50, 14, '#f0e8d0') +
  `<path d="M0 -50 V-58" stroke="#26332b" stroke-width="3" transform="rotate(${hourAngle} 0 -50)"/>` +
  `<path d="M0 -50 V-61" stroke="#26332b" stroke-width="2" transform="rotate(${minuteAngle} 0 -50)"/>`;
/** A sheet of paper with a seal, its top left at 0, 0. */
const paper = (seal: string) =>
  rect(2, 3, 46, 58, '#0004') +
  rect(0, 0, 46, 58, '#f0e8d0') +
  rect(7, 8, 26, 4, '#7d7458') +
  [18, 25, 32].map((y) => rect(7, y, 32, 2, '#b5aa88')).join('') +
  dot(35, 46, 7, seal) +
  dot(35, 46, 3.5, '#f0e8d055');
const signal = (lamp: string) =>
  rect(-2, -48, 4, 48, '#26332b') +
  rect(-6, -62, 12, 20, '#1a221d') +
  dot(0, -56, 3.6, lamp) +
  dot(0, -47, 3.6, '#39443c') +
  dot(0, -56, 10, `${lamp}44`);
const platform = (w: number) => rect(0, -8, w, 8, '#9a9078') + rect(0, -8, w, 2, '#d8ceb0');
/** An engine shed with its gate; `shut` bars it. */
const depot = (shut: boolean) =>
  rect(0, -44, 92, 44, '#8a5238') +
  path('M-6 -43 L46 -66 L98 -43z', '#3c4640') +
  rect(26, -34, 40, 34, shut ? '#4d3a26' : '#14100c') +
  (shut ? line('M26 -34 L66 0 M66 -34 L26 0', '#c9a24a', 3) : '') +
  rect(8, -32, 10, 12, '#e8c27a') +
  rect(74, -32, 10, 12, '#e8c27a');

/** Streaks or flakes scattered by a fixed rule, so the same id is always the same picture. */
const scatter = (n: number, draw: (x: number, y: number, i: number) => string) => {
  let s = '';
  for (let i = 0; i < n; i++) s += draw((i * 137) % BANNER_W, (i * 71) % BANNER_H, i);
  return s;
};
const rain = `<g opacity="0.55">${scatter(60, (x, y) => line(`M${x} ${y} l-5 13`, '#cfe0e6', 1.2))}</g>`;
const snow = `<g opacity="0.9">${scatter(64, (x, y, i) => dot(x, y, 1 + (i % 3) * 0.5, '#ffffff'))}</g>`;
const cloud = (fill: string) =>
  dot(0, 0, 15, fill) + dot(20, -8, 20, fill) + dot(44, 0, 16, fill) + rect(0, 0, 44, 15, fill);
const mist = (y: number, opacity: number) =>
  `<rect x="-10" y="${y}" width="460" height="16" rx="8" fill="#eef0ea" opacity="${opacity}"/>`;
const coins = (n: number) => {
  let s = '';
  for (let i = 0; i < n; i++)
    s += `<ellipse cx="0" cy="${-i * 5}" rx="11" ry="4.5" fill="${i % 2 ? '#c08a3e' : '#e8c060'}"/>`;
  return s;
};

// ---------------------------------------------------------------- scenes

interface Scene {
  sky: Sky;
  /** what stands between the hills and the foot of the picture */
  body: string;
}

const SCENES: Readonly<Record<string, Scene>> = {
  festival: {
    sky: DAY,
    body:
      g(30, 82, town()) +
      track() +
      g(212, 86, tent('#b8443a', '#f0e8d0')) +
      g(262, 86, tent('#d89a3c', '#f0e8d0'), 0.85) +
      line('M150 34 Q230 58 320 32', '#4a3422', 1.2) +
      [170, 192, 214, 236, 258, 280, 302]
        .map((x, i) =>
          path(
            `M${x} ${42 + [2, 4, 5, 5, 4, 2, -1][i]} h9 l-4.5 10z`,
            ['#b8443a', '#e8c060', '#5f8fa0'][i % 3],
          ),
        )
        .join('') +
      train(344, []),
  },
  storm_line: {
    sky: STORM,
    body:
      g(60, 26, cloud('#1f2930')) +
      g(190, 20, cloud('#28343b')) +
      g(330, 28, cloud('#1f2930')) +
      path('M262 36 L248 60 H259 L250 82 L276 52 H264 L274 36z', '#f4dd86') +
      g(36, 84, pine('#2a3c30')) +
      g(412, 84, pine('#2a3c30')) +
      track('#4c4636') +
      train(150, [wagon('#6d4a32')], '#8b949a') +
      rain,
  },
  rush_order: {
    sky: DUSK,
    body:
      g(40, 16, paper('#b8443a')) +
      g(128, 88, clock(300, 0)) +
      track() +
      train(300, [wagon('#7a5230', g(8, -22, crate) + g(23, -22, crate)), wagon('#4f6a54')]),
  },
  halt_request: {
    sky: DAY,
    body:
      g(24, 80, town('#5f6f7c')) +
      track() +
      g(170, 90, platform(112)) +
      g(188, 82, person('#5f7f9a')) +
      g(204, 82, person('#a34a3c')) +
      g(222, 82, person('#7a8f52')) +
      g(266, 82, rect(-1.5, -38, 3, 38, '#26332b') + rect(-16, -46, 32, 13, '#e8c060')) +
      train(330, []),
  },
  fog_morning: {
    sky: FOG,
    body:
      g(52, 82, pine('#7d8e84')) +
      g(92, 80, pine('#8c9c92'), 0.8) +
      g(392, 82, pine('#7d8e84')) +
      track('#857f70') +
      g(312, 88, signal('#e8aa48')) +
      train(168, [wagon('#7a6a58')], '#e2e4de') +
      mist(34, 0.55) +
      mist(56, 0.6) +
      mist(72, 0.7) +
      mist(90, 0.35),
  },
  farmers_market: {
    sky: DAY,
    body:
      [0, 1, 2, 3].map((i) => rect(0, 70 + i * 4, 190, 2, i % 2 ? '#c9a24a' : '#8a7a38')).join('') +
      g(40, 86, tent('#7a9a52', '#f0e8d0')) +
      g(92, 88, crate) +
      g(109, 88, crate) +
      g(100, 75, crate) +
      dot(97, 73, 4, '#b8443a') +
      dot(117, 73, 4, '#d8843c') +
      g(146, 88, person('#8a6a3a', '#c9a24a')) +
      track() +
      train(320, [
        wagon(
          '#7a5230',
          dot(10, -25, 6, '#c9a24a') + dot(22, -26, 7, '#d8b45a') + dot(34, -25, 6, '#c9a24a'),
        ),
      ]),
  },
  late_contract: {
    sky: DUSK,
    body:
      g(64, 88, clock(150, 270)) +
      g(112, 18, paper('#5f7f9a')) +
      g(206, 90, platform(120)) +
      g(226, 82, crate) +
      g(242, 82, crate) +
      g(234, 69, crate) +
      g(286, 82, person('#4f6a54')) +
      track(),
  },
  inspector: {
    sky: DAY,
    body:
      track() +
      train(60, [], '#eee9da') +
      g(186, 90, platform(200)) +
      g(222, 83, person('#26332b', '#26332b'), 1.7) +
      g(
        262,
        40,
        rect(0, 0, 34, 42, '#6f4d27') +
          rect(3, 5, 28, 34, '#f0e8d0') +
          rect(11, -3, 12, 7, '#b9ad8c') +
          [12, 20, 28]
            .map((y) => line(`M7 ${y} l3 3 l5 -6`, '#5f8a4a', 2) + rect(18, y, 10, 2, '#b5aa88'))
            .join(''),
      ) +
      g(344, 88, signal('#7ac06a')),
  },
  scrap_buyer: {
    sky: DUSK,
    body:
      g(20, 86, depot(false)) +
      track() +
      path('M160 92 L182 66 L206 74 L228 58 L258 78 L276 92z', '#5a4a40') +
      g(196, 78, dot(0, 0, 11, '#2a2420') + dot(0, 0, 7, '#7a5a44') + dot(0, 0, 2.5, '#2a2420')) +
      g(236, 82, dot(0, 0, 9, '#2a2420') + dot(0, 0, 5.5, '#8a6a50') + dot(0, 0, 2, '#2a2420')) +
      line('M170 84 L214 62 M222 88 L262 70', '#a0704c', 4) +
      g(312, 90, person('#7a5230', '#4a3422'), 1.4) +
      g(350, 88, coins(5)) +
      g(376, 89, coins(3)),
  },
  snow_day: {
    sky: WINTER,
    body:
      g(30, 84, town('#f4f8f9')) +
      g(396, 86, pine('#8fa8a4')) +
      g(364, 84, pine('#a3b8b4'), 0.8) +
      track('#c3ced2') +
      train(220, [wagon('#4f6a54', rect(0, -27, 44, 4, '#ffffff'))], '#ffffff') +
      snow,
  },
  snowdrift: {
    sky: WINTER,
    body:
      g(34, 84, pine('#8fa8a4')) +
      g(410, 84, pine('#8fa8a4')) +
      track('#c3ced2') +
      train(90, [], '#ffffff') +
      path('M188 100 C206 52 250 40 290 58 C326 50 352 78 366 100z', '#ffffff') +
      path('M220 100 C240 72 276 64 304 80 C322 80 332 90 338 100z', '#dbe6ea') +
      g(182, 96, person('#a34a3c')) +
      line('M187 84 L202 94', '#6f4d27', 2.4) +
      g(202, 99, person('#5f7f9a')) +
      snow,
  },
  flood: {
    sky: STORM,
    body:
      rect(0, 50, 440, 8, '#8d8672') +
      rect(0, 47, 440, 3, '#c8c6b4') +
      [40, 150, 260, 370].map((x) => rect(x, 56, 24, 44, '#7a7462')).join('') +
      [64, 174, 284]
        .map((x) => path(`M${x} 58 H${x + 86} V66 Q${x + 43} 50 ${x} 66z`, '#8d8672'))
        .join('') +
      path(
        'M0 78 Q28 70 55 78 T110 78 T165 78 T220 78 T275 78 T330 78 T385 78 T440 78 V110 H0z',
        '#3f6a78',
      ) +
      path(
        'M0 90 Q28 83 55 90 T110 90 T165 90 T220 90 T275 90 T330 90 T385 90 T440 90 V110 H0z',
        '#2f5462',
      ) +
      line('M96 84 l34 -5 M300 86 l40 4', '#5a3f28', 5) +
      line('M20 82 h16 M210 85 h20 M350 80 h14', '#b8d0d6', 1.6) +
      rain,
  },
  depot_strike: {
    sky: DUSK,
    body:
      g(40, 88, depot(true)) +
      track() +
      [196, 226, 258, 290, 322]
        .map((x, i) =>
          g(
            x,
            92 + (i % 2) * 3,
            person(['#7a5230', '#4f6a54', '#5f7f9a', '#a34a3c', '#6a5a6e'][i]),
            1.35,
          ),
        )
        .join('') +
      rect(209, 34, 2, 42, '#4a3422') +
      rect(194, 28, 32, 18, '#f0e8d0') +
      rect(199, 33, 22, 2.5, '#b8443a') +
      rect(199, 39, 15, 2.5, '#b8443a') +
      rect(305, 32, 2, 42, '#4a3422') +
      rect(290, 26, 32, 18, '#f0e8d0') +
      rect(295, 31, 22, 2.5, '#26332b') +
      rect(295, 37, 18, 2.5, '#26332b'),
  },
};
/** What an id without a scene of its own gets: a train in the country. */
const FALLBACK: Scene = { sky: DAY, body: g(40, 84, pine('#4d6b3a')) + track() + train(220) };

/** The ids with a scene of their own. */
export const BANNER_IDS: readonly string[] = Object.keys(SCENES);

/** The drawn banner of an event or a situation, as an inline SVG string. */
export function eventBanner(id: string): string {
  const { sky, body } = Object.hasOwn(SCENES, id) ? SCENES[id] : FALLBACK;
  // the gradient's id is the colours', not the event's: text from a content edit stays out of it
  const sid = `ev-sky-${sky.top.slice(1)}`;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${BANNER_W} ${BANNER_H}" ` +
    `preserveAspectRatio="xMidYMid slice" aria-hidden="true">` +
    `<defs><linearGradient id="${sid}" x1="0" y1="0" x2="0" y2="1">` +
    `<stop offset="0" stop-color="${sky.top}"/><stop offset="1" stop-color="${sky.bottom}"/>` +
    `</linearGradient></defs>` +
    `<rect width="${BANNER_W}" height="${BANNER_H}" fill="url(#${sid})"/>` +
    hills(sky) +
    body +
    `</svg>`
  );
}
