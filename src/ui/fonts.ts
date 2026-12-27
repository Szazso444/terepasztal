/**
 * The shipped fonts (style.css, `@font-face`), fetched as the interface is built. The page asks for
 * a font when a text needs it, but the map's lettering is drawn into pictures once and would keep
 * the stand-in it was drawn with, so the boot waits for these (`fontsOrTimeout`) before it builds
 * the game.
 */
const FACES = ['700 16px Pagella', "400 13px 'PT Sans'", "700 13px 'PT Sans'"];

/** Settles once every shipped face is loaded; a face that fails is skipped, so it never rejects. */
export function loadFonts(): Promise<void> {
  if (typeof document === 'undefined' || !document.fonts?.load) return Promise.resolve();
  return Promise.all(
    // both files of a family: plain Latin and the Hungarian ő and ű
    FACES.map((f) => document.fonts.load(f, 'Aő').catch(() => undefined)),
  ).then(() => undefined);
}

/** `loadFonts`, but given up after `ms`: a slow or missing font never holds the game back longer. */
export function fontsOrTimeout(ms: number): Promise<void> {
  return Promise.race([loadFonts(), new Promise<void>((resolve) => setTimeout(resolve, ms))]);
}
