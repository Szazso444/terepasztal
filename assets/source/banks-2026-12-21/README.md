# River banks and small plants (2026-12-21)

Painted with Nano Banana from the look of `public/assets/loading-1.png` and `loading-2.png`
(prompts: `sheet-prompt.txt`, `plants-prompt.txt`; the run records are beside the pictures).

- `sheet-a1.png`: 4 x 4 cells, rock groups, reeds, fern, flowering shrubs.
- `stones-a1.png` (2026-12-22): 4 x 4 cells, loose natural stones, stones with grass, flowers, reeds and
  fern between them, and four with snow (not packed: no water lies that high). The first sheet's blocks alone looked like pieces of wall.
- `plants-a1.png`: 4 x 2 cells, bushes, cactus, flower clumps.

`node tools/bank-sprites.mjs` packs `public/assets/banks.{png,json}` and repaints the reeds, bushes,
flowers, rocks, boulders and cacti of the props atlas (same keys, sizes and anchors). Run it after
`tools/illustrated-sprites.mjs` and before `tools/finish-fields.mjs`. `--check` compares only.
