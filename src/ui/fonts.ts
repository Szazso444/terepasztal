/**
 * The shipped fonts (style.css, `@font-face`), fetched as the interface is built. The page asks for
 * a font when a text needs it, but the map's lettering is drawn into pictures once and would keep
 * the stand-in it was drawn with.
 */
export function loadFonts() {
  if (typeof document === 'undefined' || !document.fonts?.load) return;
  for (const f of ['700 16px Pagella', "400 13px 'PT Sans'", "700 13px 'PT Sans'"])
    // both files of a family: plain Latin and the Hungarian ő and ű
    void document.fonts.load(f, 'Aő').catch(() => undefined);
}
