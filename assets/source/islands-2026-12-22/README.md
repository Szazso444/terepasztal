# Islands and beaches (2026-12-22)

Eight sheets painted with Gemini, from the look of the loading picture and of the shore sheet in `../lineside-2026-12-22/`
(prompt and run record beside each).

- `palms-a1.png`: 3 x 3 cells, palms alone and in groups, a sea almond, banana plants.
- `strand-a1.png`: 4 x 4 cells, shrubs, dune grass, creepers, driftwood, seaweed, shells, a crab, terns.
- `rocks-a1.png`: 3 x 3 cells, sea rocks in groups, wet and weedy at the foot.
- `places-a1.png`: 3 x 3 cells, a hut, a sun shelter, nets, boats pulled up, a wreck, a fire, lobster pots, a signpost.
- `knolls-a1.png`: 2 x 2 cells, the high rocks of the larger islands, with turf on their ledges.
- `wonders-a1.png`: 3 x 3 cells, one find to an island: a whale's bones, an anchor, a ruined tower, cannons, a bell...
- `palms2-a1.png`: 3 x 3 cells, more palms by age and lean, seedlings, a pandanus, a fallen trunk, a stump.
- `turf-a1.png`: 4 x 3 cells, dune grass in clumps and strips, wrack lines, pebbles, roots, low plants.

`node tools/isle-sprites.mjs` cuts them, draws the shadow each throws, the foot of the rocks under water and their foam, and
packs `public/assets/isle.{png,json}`; `--check` compares only. `src/render/isle.ts` says where each piece stands.
