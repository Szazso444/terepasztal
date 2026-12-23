# The posts of the electric line, rendered 2026-12-23

The pylon, the wooden pole of the Power Line and the catenary mast, modelled and rendered in
Blender by `tools/asset-pipeline/electric/render.py`: everything is made in that script, no outside
model or picture is used.

```text
python tools/asset-pipeline/electric/render.py --out assets/source/electric-2026-12-23
```

| Picture              | Frame                        | What                                                                             |
| -------------------- | ---------------------------- | -------------------------------------------------------------------------------- |
| `pylon-x`, `pylon-y` | `structures/pylon_<axis>`    | steel lattice, 17 m; the line runs along that axis, the arms stand across it     |
| `power_line-x`, `-y` | `structures/power_line_<..>` | wooden pole, 8 m, one crossarm, turned the same way                              |
| `mast-0` to `mast-7` | `structures/mast_<k>`        | mast, 7.2 m; its bracket reaches k x 45 degrees from the map's +x towards its +y |
| `mast_post`          | `structures/mast_post`       | the mast without a bracket                                                       |

`structures/pylon`, `structures/power_line` and `structures/mast` show the first picture of each.
No wire is in a picture: `src/art/electric.ts` holds in metres where wires hang. `electric.json`
has each picture's size and anchor, the middle of the foot on the ground.
`assets/source/models/models.json` names the frames, and `tools/illustrated-sprites.mjs` packs them.
A post carries no snow in winter (`OWN` in `assets/source/season-2026-12-23/roof_snow.py`).
