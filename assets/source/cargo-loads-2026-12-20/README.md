# Painted wagon loads

Only the narrow crates, bales and logs are still these: `../cargo-loads-2026-12-23` draws the rest.

The `wagons` atlas file (`public/assets/wagons.png` + `.json`, partial) replaces the code-drawn
cargo overlays of `src/art/rolling.ts` (`rolling/load_heap`, `_crates`, `_bales`, `_logs`, narrow
ones included). The generated wagons and bogies stay generated. These were the only code-drawn
cargo piles in the game: stations and warehouses draw none.

## Source

`sheet.png`: one Nano Banana picture (1152x864, about $0.04, 20 December 2026), 12 parts: six rock
lumps, a crate side and lid, bark, a log end, a straw bale's side and end. `sheet.json` is the
generator's record with the prompt.

## Rendering

```text
python -I assets/source/cargo-loads-2026-12-20/build.py <frames-folder>
node tools/pack-atlas.mjs wagons --prefix rolling/ --src <frames-folder>
```

`build.py` (needs Pillow and numpy) wraps the parts on boxes and round logs, and piles the lumps
into a heap, at all 48 headings, in the projection, footprint and heights of the generated loads.
Every heading is its own picture, so none is mirrored and the light stays upper left. 2 texels per
world pixel, as the rendered wagons. The paint is kept light and nearly grey because the renderer
tints a load with its cargo's colour. The frames are not kept in the repository.

## Known limits

- One load per kind for every wagon, as before: on a long hopper it fills the middle only.
- A boxcar is closed, and its crates or bales still sit on its outside, as the generated ones did.
