# The moving pantographs, rendered 2026-12-24

A single arm and a diamond, modelled and rendered in Blender by
`tools/asset-pipeline/electric/pantograph.py`: everything is made in that script, no outside model or
picture is used. `arm.png` holds 48 headings and 8 heights, `diamond.png` half a turn of them (it looks
the same from both ends), `base.png` the frame on four insulators for a roof with none painted. The
tables beside them give each picture's place and anchor, the middle of the feet.

```text
python tools/asset-pipeline/electric/pantograph.py --out <folder>
node tools/pantograph-sprites.mjs --from <folder>
```

The second command lays the pictures into these sheets and packs `public/assets/pantograph.{png,json}`,
giving each its dark lower contour and light upper rim on the way (`edged`).
`PANTOGRAPH` in `src/art/electric.ts` says what headings and heights the frames are.
