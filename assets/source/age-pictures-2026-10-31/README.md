# Pictures of the six ages, painted 2026-10-31

One painting for each age (`steam`, `diesel`, `electric`, `nuclear`, `magnetic`, `hyper`): an
elevated three-quarter view of a railway of its age in warm morning light, the train facing the
lower right, hazy hills and a narrow sky behind it. The author accepted Steam, Magnetic and Hyper,
and Electric as adequate with imperfections he knows of; the track behind the Diesel train (its
last revision) and the Nuclear one were still waiting for his review when these were copied. They
are 1024 x 576, opaque, with no text and no people. The paintings themselves are not kept in the repository: they
stand on the author's machine in `renders/ui-assets/ages/`, with the review notes of each round.

The game ships them as `public/assets/ages/<id>.webp`, 640 x 360, 100 to 125 KB each, read through
`AGE_PICTURE` in `src/ui/ageNews.ts`. The era tooltip shows them at 96 x 54, the Guide's Ages page
at 320 x 180 and the screen where an age is entered (`src/ui/ageScreen.ts`) at about 390 x 220.

## How the copies were made

The repository has no WebP encoder (pngjs reads and writes PNG only), so the encoding was done
once in Chrome, the way `../resource-icons-2026-10-29/README.md` decodes its sheet there:

1. Scale each painting to 640 x 360 with `lanczos` from `tools/resource-icons.mjs` (Lanczos 3 in
   premultiplied alpha); write it as a PNG.
2. Draw that PNG on a 640 x 360 canvas in headless Chrome (real GPU, sRGB) and read it back with
   `canvas.toBlob(callback, 'image/webp', 0.9)`.

`src/ui/guideContent.test.ts` holds the result to its contract: a WebP of 640 x 360 under 150 KB
for every age in `AGE_DEFS`.
