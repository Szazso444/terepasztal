# Sea rocks, sunken stones, reed beds and spray (2026-12-22)

Painted with Nano Banana (prompt: `searocks-prompt.txt`; the run record is beside the picture). The look comes from the
game's own art: a part of `public/assets/loading-2.png` and `assets/source/banks-2026-12-21/stones-a1.png` on white.

- `searocks-a1.png`: 4 x 5 cells. Two rows of dark rocks, large to small; a row of stones that lie below the water; a row of
  reeds and rushes; the four stages of a burst of spray.

`node tools/searock-sprites.mjs` packs `public/assets/searocks.{png,json}` and writes `src/render/water/stoneFeet.json`,
where each stone meets the water. It also takes the loose stones of `banks-2026-12-21` a second time, wet at the foot, for
those that stand in water. `--check` compares only. `src/render/seaRocks.ts` says where the pieces stand.
