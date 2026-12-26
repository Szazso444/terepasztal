# Icons of the Nuclear Age's goods, 2026-12-24

`uranium` (ore lumps with acid-green faces) and `fuel_rod` (three steel rods with glowing green ends
in a dark clamp). Each is one file of 512 x 512 on real transparency, in the look of the other
resource icons: dark outline, light from the upper left, no ground shadow, no text.

`python3 make.py` draws both. The uranium is the painted `iron_ore` of
`../resource-icons-2026-10-31/` with its rust turned green and its grey rock left as it is, so the
three ores are one family. The fuel rods are an SVG drawn by Chrome.

`node tools/resource-icons.mjs` lays them into `public/assets/icons.{png,json}` with the others.
