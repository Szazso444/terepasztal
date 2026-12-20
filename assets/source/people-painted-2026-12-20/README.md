# Painted villagers (preview, waiting for the author's yes)

The `people` atlas file (`public/assets/people.png` + `.json`, partial) replaces the code-drawn
walkers of `src/art/people.ts`: the six professions from the front and the back, walking and
carrying, and the four plain `walker_` outfits. The path and road tiles stay generated.

## Where the paint comes from

Nothing was generated for this. The 28 walk strips were painted by Codex for issue 331 and never
merged: `origin/art/331-people`, `assets/source/people-2026-10-11/` (read at `181834ab`). That
folder's `finish-report.json` notes one weak cycle: `pump-hand-front-carry` repeats frame 0 as
frame 2. It is used as painted.

`walker_0` to `walker_3` are the four other passengers (`passenger-variant-01` to `-04`), front
walk, passing pose then contact pose.

## Cutting

```text
python -I assets/source/people-painted-2026-12-20/build.py
node tools/pack-atlas.mjs people --src assets/source/people-painted-2026-12-20/frames
```

`build.py` (needs Pillow and numpy) lays the four frames of a cycle over each other by the upper
body, puts the anchor on the ground point, shrinks the 360 px figure to 36 texels (4 per world
pixel, so 9 px as `PERSON_PX`), and adds the lower-and-side contour and, for the professions, a
soft ground shadow.

The figures are cut a third wider than painted (`WIDEN`), with a two-texel contour and brighter
colour: in their painted proportions they were threads that the grass swallowed at 1x. They are
still finer than the chunky code-drawn figures at that zoom.

## Known limits

- A walker going left is the right-going picture mirrored, so its light comes from the upper right
  (the code-drawn figures did the same).
- Passengers are one person, as before. The other four painted passengers show only as the plain
  `walker_` outfits; giving each passenger walker one of them needs a change in
  `src/render/peopleRenderer.ts`.
