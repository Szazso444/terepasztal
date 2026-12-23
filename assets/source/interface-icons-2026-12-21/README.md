# Interface icons, painted 2026-12-21

The painted icons of the far map, the menu bar, the build bar and its buttons, the clock, the music
and the goal line. Three sheets of 1024 x 1024 on real transparency, one icon to a cell, painted with
Nano Banana 3 from the prompts beside them (`*-prompt.txt`), with the resource icons
(`../resource-icons-2026-10-29/icons-3.png`) as the only reference: the same thick dark outline, clean
shapes and light from the upper left.

| Sheet          | Cells | Holds                                                                                                                                                  |
| -------------- | ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `map.png`      | 3 x 3 | steam, diesel, electric and magnetic engines side on, running right; depot, warehouse, station, town, landmark                                         |
| `menu.png`     | 4 x 4 | menu, save, saved games, settings, audio, fleet, economy, view, notifications, guide, undo; the build bar's track, buildings, signals, works and roads |
| `controls.png` | 3 x 3 | repair, demolish, play, pause, next track, one step on; the goal line's done, current and open steps                                                   |

`node tools/interface-icons.mjs` cuts them out and packs them as `public/assets/signs.{png,json}`
(`signs/<name>`); redo, the track before and one step back are mirrored there. `--check` says whether
the shipped atlas is what these sheets build. Where the file does not load, the interface draws its
line icons and the map its drawn glyphs.
