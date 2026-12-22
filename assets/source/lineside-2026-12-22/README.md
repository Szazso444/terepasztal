# Shore, desert, wood and mountain; lineside; works yards (2026-12-22)

Three sheets of 4 x 4 cells, painted with Gemini from the look of the loading pictures (prompt and run record beside each).

- `shore-a1.png`: `node tools/bank-sprites.mjs` packs it into `public/assets/banks.{png,json}`; `src/render/meadow.ts` says
  where each piece stands.
- `lineside-a1.png` (telegraph pole, sleepers, water crane, platelayers' hut and more) and `works-a1.png` (mine tub, log and
  board stacks, ore and stone heaps, barrels, derrick and more) are not in the game yet: they are for the dressing kit
  (`tools/yard-props.mjs`, `src/render/dressingRules.ts`).
