/**
 * The pictures of the event and situation cards: one inline SVG per concept, a single 24 by 24
 * path that takes `currentColor`, so the tone (green, red, grey) is set by CSS. DOM-free: it only
 * builds strings, so Node tests can read it. No assets, no dependency; a painted set can replace
 * these later without a code change elsewhere.
 */

/** Mirrors `NOTICE_ICONS` in `src/sim/notices.ts`: the token ids a toast can carry. */
export const EVENT_ICON_IDS = [
  'coin',
  'train',
  'speedUp',
  'speedDown',
  'clock',
  'town',
  'contract',
  'rain',
  'fog',
  'wind',
  'snow',
  'water',
  'bridge',
  'line',
  'depot',
  'crew',
  'tools',
  'shovel',
  'warning',
  'flag',
  'check',
  'cross',
] as const;
export type EventIconId = (typeof EVENT_ICON_IDS)[number];
/** The key badge on a card; it is not a notice token. */
export type EventIconName = EventIconId | 'key';

const PATHS: Record<EventIconName, string> = {
  coin: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm0 4a6 6 0 1 1 0 12 6 6 0 0 1 0-12zm0 3a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
  train:
    'M6 3h12a2 2 0 0 1 2 2v10a3 3 0 0 1-2 2.8L19.5 21H17l-1.5-2h-7L7 21H4.5L6 17.8A3 3 0 0 1 4 15V5a2 2 0 0 1 2-2zm0 3v5h12V6zm2.5 8a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3zm7 0a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3z',
  speedUp: 'M12 3l8 9h-5v9H9v-9H4z',
  speedDown: 'M12 21l-8-9h5V3h6v9h5z',
  clock: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm1 5h-2v6l4.5 2.7 1-1.6L13 12.6z',
  town: 'M2 21v-9l5-4 5 4v9zm11 0V6l4-3 4 3v15z',
  contract: 'M6 2h9l5 5v15H6zm8 1.5V8h4.5zM8 12h9v1.5H8zm0 3.5h9V17H8z',
  rain: 'M7 14a4 4 0 0 1 .5-8 5.5 5.5 0 0 1 10.5 1.5A3.5 3.5 0 0 1 17.5 14zm.5 2l-1.5 4h1.6l1.5-4zm4 0l-1.5 4h1.6l1.5-4zm4 0l-1.5 4h1.6l1.5-4z',
  fog: 'M3 6h14v2H3zm4 4.5h14v2H7zM3 15h14v2H3zm4 4.5h14v2H7z',
  wind: 'M3 8h10a3 3 0 1 0-3-3h2a1 1 0 1 1 1 1H3zm0 5h15a3 3 0 1 1-3 3h2a1 1 0 1 0 1-1H3z',
  snow: 'M11 2h2v20h-2zM3.3 7l1-1.7 17.4 10-1 1.7zM3.3 17l17.4-10 1 1.7-17.4 10z',
  water: 'M12 2s7 7.5 7 12a7 7 0 0 1-14 0c0-4.5 7-12 7-12z',
  bridge: 'M2 8h20v3h-1v8h-3v-5a6 6 0 0 0-12 0v5H3v-8H2z',
  line: 'M8 2h2v20H8zm6 0h2v20h-2zM6 6h12v2H6zm0 5h12v2H6zm0 5h12v2H6z',
  depot: 'M3 21V9l9-6 9 6v12h-6v-7H9v7z',
  crew: 'M12 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM4 21a8 8 0 0 1 16 0z',
  tools:
    'M14.5 2a5.5 5.5 0 0 0-5 7.7l-7 7a2 2 0 0 0 2.8 2.8l7-7A5.5 5.5 0 0 0 22 9.5l-3.2 3.2-3.5-1-1-3.5L17.5 5A5.5 5.5 0 0 0 14.5 2z',
  shovel: 'M15 2l7 7-2 2-2-1-5 5c-1 2.5-3 5-6 6l-3-3c1-3 3.5-5 6-6l5-5-1-2z',
  warning: 'M12 2L1 21h22zm-1 7h2v6h-2zm0 8h2v2h-2z',
  flag: 'M5 2h2v20H5zm3 1h12l-3 4.5 3 4.5H8z',
  check: 'M9 16.2L4.8 12l-1.4 1.4L9 19 21 7l-1.4-1.4z',
  cross:
    'M5.6 4.2L12 10.6l6.4-6.4 1.4 1.4-6.4 6.4 6.4 6.4-1.4 1.4-6.4-6.4-6.4 6.4-1.4-1.4 6.4-6.4-6.4-6.4z',
  key: 'M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zm1 3v12h12V6z',
};

/** The icon as an inline SVG string, 24 by 24 in `currentColor`. */
export function eventIcon(id: EventIconName): string {
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="24" height="24" ' +
    `fill="currentColor" aria-hidden="true"><path fill-rule="evenodd" d="${PATHS[id]}"/></svg>`
  );
}
