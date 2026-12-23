# Shore, desert, wood and mountain; lineside; works yards (2026-12-22)

Three sheets of 4 x 4 cells, painted with Gemini from the look of the loading pictures (prompt and run record beside each).

- `shore-a1.png`: `node tools/bank-sprites.mjs` packs it into `public/assets/banks.{png,json}`; `src/render/meadow.ts` says
  where each piece stands.
- `lineside-a1.png` and `works-a1.png`: `tools/yard-props.mjs` cuts them into the dressing kit, `src/render/dressingRules.ts`
  sets the pieces out at depots, warehouses, lumber camps and quarries (`worksYard`, `layoutSite`). Not cut yet: telegraph
  pole, water crane, water tank, lamp, distance stone, buffer stop, rail trolley, loading ramp, vegetable patch, sentry box;
  mine tub, ore heap.
