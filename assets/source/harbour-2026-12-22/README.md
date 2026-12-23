# Harbour, rendered 2026-12-22

The harbour (`src/sim/harbour.ts`) in its four rotations, modelled and rendered in Blender by
`tools/asset-pipeline/harbour/render.py`: house, tower, quay and jetty are made in that script, no
outside model or picture is used.

| Picture              | What                                            | Packed by                       |
| -------------------- | ----------------------------------------------- | ------------------------------- |
| `harbour-r<k>.png`   | the house on its quay, every level one picture  | `tools/illustrated-sprites.mjs` |
| `jetty-r<k>-<n>.png` | the jetty in four pieces, from the quay outward | `tools/boat-sprites.mjs`        |
| `load-r<k>.png`      | the crate on the crane                          | `tools/boat-sprites.mjs`        |
| `lit-r<k>-*.png`     | the light on house and jetty at night, added    | `tools/boat-sprites.mjs`        |
| `water-r<k>.png`     | the shade and the light rim on the water        | `tools/boat-sprites.mjs`        |
| `yard/*-r<k>.png`    | what lies on the shore beside the house         | `tools/boat-sprites.mjs`        |

`harbour.json` holds each picture's size and anchor (the middle of the footprint on the ground), and in `glass` where the
window panes show, which `WINDOW_REGIONS` in `src/render/surfaceAssets.ts` lights at night. The jetty is drawn by
`src/render/harbourView.ts`.

`yard/` is drawn by `tools/asset-pipeline/harbour/yard.py`: a slip with a boat on it, a boat pulled up on the sand, one
keel up on trestles, and lobster pots with a net. `yard/yard.json` has their sizes and anchors; `src/render/harbourYard.ts`
says where they lie. `water-r<k>.png` shows only where the water's shader cannot run: else `src/render/water/boats.ts`
draws the water about the jetty.
