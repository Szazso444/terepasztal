# The buildings drawn from their 3D models

Codex's paintings of the buildings' 3D models at the game camera (2026-10-28: painted over the
bare model, the textured model as the start picture, the original art for the style), one
picture per building, packed into `public/assets/structures.*` by `tools/illustrated-sprites.mjs`
(`MODELS`). They replaced the plain renders of the same models (2026-10-27) on 2026-10-29. On
2026-10-30 Codex repainted the 49 views whose walls ran at other angles than the tiles' lines
(the author noticed the depot); the walls now turn off the model's 2:1 edges by 1% of the width
at most, and the quarry's picture shows no door the game finds.

Sizes: each building at its real size measured against the walker (9 px = 1.75 m, so a tile is
about 7.6 m), except the power plant (fitted to 3 x 2), the ironworks and the substation (today's
size, one tile) and the wire mill (fitted to 2 x 2). On 2026-10-29 the author asked for every
picture to sit on its tiles ("ne nagyon lógjanak le róluk és ha lehet töltsék ki azt a teret",
10-15% at most): each size is that real size times one factor of 0.85 to 1.15 (`fit` in
`models.json`), so that the ground plan fills the tiles and the whole plan (eaves, cranes)
overhangs them by 10% at most.

- Each picture is at the atlas density (4 texels per world px) and its building's size: it is
  drawn at scale 1 (`MODEL_FAMILIES` in `src/render/assetScale.ts`).
- Its anchor (`ax`, `ay` in `models.json`, texels) is where the footprint's centre is on the
  ground, where the game stands every station and works: the middle of the model's plan, moved
  towards the middle of its ground plan by 15% of the span at most.
- Every level of a building shows the same picture (`frames`). The depot has a picture per
  rotation (`depot-r0` to `depot-r3`), as have those named below; every other building shows one at
  any rotation, though each has its four painted views outside the repository.
- The house (`townhouse`) is no 3D model's picture: its levels 2 to 6 and two more cottages were
  painted over a flat block-out on the cottage's footprint (2026-12-22, four sheets), 15% larger
  than the cottage's plan (the two cottages about its size), so that a town shows how far its
  houses have grown. Each level has two looks (`townhouse_2`,
  `townhouse_22`) and the first level three, and the house's tile decides which one stands there
  (`HOUSE_LOOKS`, `src/sim/houses.ts`). They pack like the models
  (`MODEL_FRAMES` in `src/render/assetScale.ts`); level 1 keeps the cottage of `base-v1`.
- The Reactor, the Fuel Works, the Uranium Mine, the Workshop and the Electronics Works (2026-12-24,
  painted with Nano Banana over their own 3D models) have their four views too, `<id>-r0` to `-r3`,
  for every level. A free colour script brought each building level with the power plant and the
  ironworks, one setting for its four views. Beside each view lies `<id>-r<k>-snow.png`: what of the
  model faces the sky, for the snow on its roofs (`assets/source/season-2026-12-23`).
- The Tube Terminal (2026-12-26) is painted the same way over its own model, one painting a turn, cut
  into two layers as the model has them: `tube_terminal-r<k>` under the pods and
  `tube_terminal-front-r<k>` over them, its glass laid thinner than it was painted so that the pods
  show. The game draws the tube through it (`src/art/tubeArt.ts`: the model carries the same axis
  height and radius, so change both together).
- The Plastics Works and the Luxury Works (2026-12-25, their other three views 2027-01-02) are painted
  the same way, `<id>-r0` to `-r3` with their `-snow.png`, for every level. The lawn and the paved
  strip of the Luxury Works were laid in by a script, as the game shades bare ground there nearly
  black.
- Of all these from our own models (the seven works and the Terminal) the glass is known too:
  `src/art/buildingWindows.json` holds its panes in every picture, for the light in the windows at
  night. A new picture needs new ones; `src/art/buildingWindows.test.ts` tells.
- `page` is the sheet a picture is packed on where the first one is full: `2` is
  `public/assets/structures-2.*`.
- `scale` is the factor on the model's own tile units (`fit` included); `span` the footprint the
  author chose.
- The water tower, the coaling stage and the Fuel Pump (2026-10-31) have their four views
  (`<id>-r0` to `-r3`, the frames `structures/<id>` and `_r1` to `_r3`), because they turn to face
  the track. Their anchor is the middle of what stands on the ground: the spout, chute or hose
  reaches out over the track on purpose. Sizes: the model's own height (14.6 m, 8.8 m), the
  coaling stage 0.88 so that its ground plan fits one tile.

Made outside the repository by
`renders/building-models/tools/game_frames.py <out> --painted --fit` (the fuel buildings by
`decor_frames.py <out>` beside it)
from the painted views `views/<building>/game/<building>-r<k>.png` (placed on the game canvas by
`tools/bm_views.py place`) and `logs/final_sizes.json`.
