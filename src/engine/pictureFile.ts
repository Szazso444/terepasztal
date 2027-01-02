/**
 * The pictures of `public/assets` that ship as lossless WebP and have no PNG beside them, listed
 * when the server or build starts (`vite.config.ts`); undefined where nothing defines it, such as
 * the Node tests.
 */
declare const __WEBP_FILES__: readonly string[] | undefined;
const WEBP: ReadonlySet<string> = new Set(
  typeof __WEBP_FILES__ === 'undefined' ? [] : __WEBP_FILES__,
);

/**
 * The file of the picture `stem` under `assets/` (`structures`, `loading-1`), so
 * that only a file that is there is asked for. A PNG wins over a WebP: the art tools write PNGs, so
 * one that is present is the newer picture (`tools/webp-assets.mjs` turns it into the WebP).
 */
export function pictureFile(stem: string, webp: ReadonlySet<string> = WEBP) {
  return `${stem}.${webp.has(`${stem}.webp`) ? 'webp' : 'png'}`;
}
