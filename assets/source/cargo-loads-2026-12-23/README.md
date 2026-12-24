# Wagon loads as 3D scenes

`loads3d.py` builds what lies on the open wagons as small Blender scenes and draws them at all 48
headings in the game's camera and light: heaps of lumps, stacks of logs tied with rope, straw bales,
crates and sacks. No picture service and no downloaded model is used. They replace the regular loads
of `../cargo-loads-2026-12-20`; the narrow crates, bales and logs are still those.

- A hopper's heap is made to its own opening: `heap` for the wooden hopper, `heap_steel_hopper` and
  `heap_bathtub` for the two deep steel ones and `heap_n_narrow_hopper` for the narrow one
  (`LoadFit.own` in `src/data/content.ts`), `heap_n` for
  the mine tub. The hopper's walls stand in the scene as a hole, so they hide the heap's edge.
- Logs, bales and crates are one bundle, 0.72 of a tile long, that a flat wagon carries two to four
  times, side by side and never over one another (`copies` and `spacing` in `src/data/locoFit.json`).
- The paint of heaps, logs and bales is light and nearly grey: the renderer tints a load by its cargo's
  colour in `src/art/palette.ts`. A cargo whose colour is not in the palette would be white, which a test
  refuses.

- The general goods are `crates3d.py`: three piles (`CRATE_PILES` in `src/art/frames.ts`) of crates,
  barrels, sacks and a sheeted load, in the camera, light and contours of the buildings, so that
  they look like the crates and barrels of the scene. `loadFrame` says which pile lies where.
  They have colours of their own (light and dark timber, dull teal, oat canvas), so `loadTint` in
  `src/art/frames.ts` gives them only a quarter of the cargo's colour.
- `frames.py` runs every picture through `crisp.py`: the game sharpens the pages of the vehicles
  (`src/render/ironTone.ts`) but not this atlas, and an untreated load looks blurred on its wagon.

## Rendering

```text
/opt/bpy/bin/python -I loads3d.py <pictures> heap,heap_n,heap_steel_hopper,bales,heap_bathtub,logs
/opt/bpy/bin/python crates3d.py <pictures>
python3 -I frames.py <frames> <pictures> public/assets/wagons
node tools/pack-atlas.mjs wagons --prefix rolling/ --src <frames> --max 2048 --replace
```

A picture takes about 2 seconds on one core. `loads3d.py` takes any part of the list, so four can run
side by side. `frames.py` keeps the atlas's other pictures, so one piece can be drawn alone.
