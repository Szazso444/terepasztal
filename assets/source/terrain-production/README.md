# Production terrain material

`rock-surface.png`: flat illustrated rock material generated with the built-in
ImageGen tool. Approved `base-v1/terrain-mountain.png` and `terrain-hill.png` were
style references. Exact request is in `rock-prompt.json`.

`rock-painted.png`: the rock material the painter reads since 2026-12-20 (cells `rock` and `mountain`
of `terrain-surfaces.png`), painted in one cool grey-violet stone family, flat even light, soft slabs.
Made with the Codex image tool; the request is in `rock-painted.json`. `rock-painted-high.png` is the
same picture turned over its diagonal, for the `high-rock` cell of `wild-surfaces.png`. The older
photographic `rock-surface.png` is kept as the record of the first version.

`foundation-reference.png`: user-provided red markup showing the narrow model-base
contact strip requested during implementation. Reference only; not a runtime asset.

The runtime pack is built by `npm run art:terrain`. The generated hill board remains
a separate concept in `../terrain-v4`; the game uses shared-corner geometry, texture
samples, and sparse original illustrated summit caps.
