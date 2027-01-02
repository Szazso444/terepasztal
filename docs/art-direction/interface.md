# The look of the interface

The interface is made of the same things as the railway in the world: bottle-green lacquer with a
thin brass lining, enamel buttons, cream plates behind pictures. The map comes first, so panels are
as tall as what they show and nothing on them moves without a reason. Everything here is a token at
the top of `src/ui/style.css`; use the token, not its value.

| Part           | Rule                                                                                                                                                                   |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Size           | Laid out for 1640 x 900. A larger window scales the whole interface (`src/ui/uiScale.ts`), a smaller one keeps the size and sheds what is not a control.               |
| Type           | Two shipped families in `src/ui/fonts`: Pagella (`--font-title`) names things, PT Sans (`--font-body`) is read and counted. Weights 400 and 700 only.                  |
| Type scale     | `--fs-xs` 12 (notes, keys), `--fs-s` 13 (body), `--fs-m` 14 (names, messages), `--fs-l` 16 (section and panel titles), `--fs-xl` 21 (screen titles). No text under 12. |
| Letters        | Titles are written as words, never in spaced capitals.                                                                                                                 |
| Frame          | `.panel`: lacquer (`--lacquer-hi` to `--lacquer-lo`), one brass line (`--brass-line`) inside the edge, corner `--r`.                                                   |
| Well           | `.panel-body`, `.k-well`, inputs: `--sunk`, let into the frame. What stands in the top bar is let in too.                                                              |
| Pictures       | Vehicles and buildings stand on `--picture`, a light ground, never on black.                                                                                           |
| Button         | `--enamel`, `--raised`. Under the pointer `--enamel-hi`; pressed `--stone-dark` and `--pressed`; off at 45 % opacity.                                                  |
| Forward action | One a screen, `--gold`, at the right end. When it is off, the foot says in amber what it waits for.                                                                    |
| Selected       | An amber edge on an olive ground (a tile, a type, a depot); a tab has an amber line under it.                                                                          |
| Goods          | The painted icon and its number, 16 px or larger on tiles and 22 px in the resource bar, no plate behind it.                                                           |
| Meaning        | Amber is attention and selection, red is wrong, green is good, cyan is a link. They stay brighter than any frame, button or scenery.                                   |
| Motion         | Colour changes under the pointer; only the paused mark pulses. No blur over the map, no moving shadow.                                                                 |
| Sound          | Every press has the click sound (`onPress` in `src/ui/kit.ts`).                                                                                                        |
