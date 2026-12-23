# Boats, rendered 2026-12-22

Five small boats at 24 headings each (15 degrees apart, 6 columns by 4 rows, transparent), modelled
and rendered in Blender by `tools/asset-pipeline/boats/render.py`: every hull, cabin and mast is made
in that script, no outside model or picture is used.

| Sheet               | Boat                        | Where                |
| ------------------- | --------------------------- | -------------------- |
| `fishing_brown.png` | brown fishing boat          | shallow and open sea |
| `fishing_blue.png`  | blue and white fishing boat | shallow sea          |
| `tug.png`           | harbour tug                 | open sea             |
| `dinghy.png`        | sailing dinghy              | lakes and sea        |
| `barge.png`         | canal barge                 | lakes                |

`<boat>_lit.png` (`render.py --lit`) is the light of its lantern and of the night sky on it, added over it at night.
`boats.json` holds the cell size and the anchor (the waterline's middle) of each boat. `tools/boat-sprites.mjs` packs the
sheets into `public/assets/boats.png` and `.json`; `src/render/sailing.ts` plans the courses and
`src/render/boatView.ts` draws the boats.
