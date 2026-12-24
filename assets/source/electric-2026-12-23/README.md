# The posts of the electric line, rendered 2026-12-23

The pylon, the wooden pole of the Power Line, the catenary mast, the take-off of a plant and the
anchor of a mast's stay, modelled and rendered in
Blender by `tools/asset-pipeline/electric/render.py`: everything is made in that script, no outside
model or picture is used.

```text
python tools/asset-pipeline/electric/render.py --out assets/source/electric-2026-12-23
```

| Picture                            | Frame                                 | What                                                                                                                                                      |
| ---------------------------------- | ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pylon-x`, `pylon-y`               | `structures/pylon_<axis>`             | steel lattice, 17 m; the line runs along that axis, the arms stand across it                                                                              |
| `pylon_far-x`, `-y`                | `structures/pylon_far_<axis>`         | the same pylon for zoom 0.75 and farther out: stout legs, few and soft braces, no inked contours                                                          |
| `pylon_tap-0` to `-7`              | `structures/pylon_tap_<k>`            | a low arm of the pylon with three insulators for the wires to a Battery, reaching k x 45 degrees from the map's +x towards its +y; the tower is not in it |
| `power_line-x`, `-y`, `-xy`, `-yx` | `structures/power_line_<..>`          | wooden pole, 6 m, one crossarm across the line; `xy` runs towards +x and +y, down the screen, `yx` towards +x and -y, across it                           |
| `power_line_corner-<..>`           | `structures/power_line_corner_<..>`   | the same with an arm on both sides, where the line turns                                                                                                  |
| `power_line_tall-<..>`             | `structures/power_line_tall_<..>`     | on two legs, 11 m, for wires that cross a wired railway                                                                                                   |
| `mast-0` to `mast-15`              | `structures/mast_<k>`                 | mast, 8 m; its bracket reaches k x 22.5 degrees from the map's +x towards its +y: the sides of a tile are 0, 4, 8 and 12                                  |
| `mast_end-0` to `-15`              | `structures/mast_end_<k>`             | the last mast of a line: no bracket, an insulator for each wire's end, turned the way the wires leave                                                     |
| `mast_post`                        | `structures/mast_post`                | the mast without a bracket                                                                                                                                |
| `takeoff-x`, `-y`, `-xy`, `-yx`    | `structures/takeoff_<..>`             | steel gantry on concrete, 5 m wide and 4 m high, three insulators; for a plant's roof or wall, turned as the pole                                         |
| `stay_anchor`                      | `structures/stay_anchor`              | concrete block in the grass, its eye 0.5 m up                                                                                                             |
| `shed_anchor-x`, `-y`              | `structures/shed_anchor_<..>`         | the plate and two insulators a wire ends on, on a shed's gable                                                                                            |
| `service_bracket`                  | `structures/service_bracket`          | the bracket on a house for the wire from a pole                                                                                                           |
| `lv_insulators`                    | `structures/lv_insulators`            | the two insulators the low-voltage line leaves a Battery's post from                                                                                      |
| `plant_bracket-x`, `-y`            | `structures/plant_bracket_<..>`       | the steel beam with three insulators on a plant's wall its wires start from                                                                               |
| `plant_bracket_small-x`, `-y`      | `structures/plant_bracket_small_<..>` | the same for a narrow wall                                                                                                                                |

`structures/pylon`, `power_line`, `mast` and `takeoff` show the first picture of each.
The shadow on the ground is in the picture, in the light and colour of the buildings' own
(`src/render/groundFit.ts`); a mast's is fainter where it falls on the ballast of the track its
bracket reaches to.
No wire is in a picture: `src/art/electric.ts` holds in metres where wires hang. `electric.json`
has each picture's size and anchor, the middle of the foot on the ground.
`assets/source/models/models.json` names the frames, and `tools/illustrated-sprites.mjs` packs them.
In winter only a post's arms and head may carry snow (`OWN` in
`assets/source/season-2026-12-23/roof_snow.py`).
