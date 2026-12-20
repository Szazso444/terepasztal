/**
 * What a rebuilt play UI takes over from the one it replaces. A change of language builds every
 * panel, screen and menu again against the running game (`createPlayUi`), so every text is made
 * by the same code in the new language; the pieces here carry across what the player had up.
 */

/** A listener put on the window or the document while a UI was built, kept to take it off again. */
interface Held {
  target: EventTarget;
  type: string;
  listener: EventListenerOrEventListenerObject;
  options?: boolean | AddEventListenerOptions;
}

/**
 * Run `build` and note every listener it (or the code it calls) puts on the window or the
 * document; the returned function takes them off, as the UI they belonged to goes.
 */
export function trackListeners<T>(build: () => T): { value: T; release: () => void } {
  const held: Held[] = [];
  const targets: EventTarget[] = [window, document];
  const originals = targets.map((t) => t.addEventListener);
  targets.forEach((target, i) => {
    target.addEventListener = function (
      type: string,
      listener: EventListenerOrEventListenerObject | null,
      options?: boolean | AddEventListenerOptions,
    ) {
      if (listener) held.push({ target, type, listener, options });
      return originals[i].call(target, type, listener, options);
    } as typeof target.addEventListener;
  });
  try {
    return {
      value: build(),
      release: () => {
        for (const h of held) h.target.removeEventListener(h.type, h.listener, h.options);
        held.length = 0;
      },
    };
  } finally {
    targets.forEach((target, i) => {
      target.addEventListener = originals[i];
    });
  }
}

/** Copy the named fields of a panel or screen to its replacement: its tab, its pick, its filter. */
export function carryFields(from: object, to: object, fields: readonly string[]) {
  const a = from as Record<string, unknown>;
  const b = to as Record<string, unknown>;
  for (const f of fields) if (f in a) b[f] = a[f];
}

/**
 * The fields of each screen that make up where the player was in it, by the screen's id: the tab,
 * the picked row, the filters. A screen is drawn again from these when it comes back.
 */
export const SCREEN_FIELDS: Readonly<Record<string, readonly string[]>> = {
  market: ['tab', 'picked', 'pickInView'],
  crafting: ['kind', 'tier', 'filter', 'search'],
  contracts: ['tab', 'focused'],
  roster: ['kind', 'rarity', 'sort', 'freeOnly', 'size', 'focus'],
  guide: ['pageId', 'query'],
  settings: ['tab'],
  saved: ['tab'],
  train: ['tab', 'picked'],
  depot: ['scope', 'reveal'],
  inspect: ['defId'],
  content: ['tab'],
  newgame: [],
};
