# Two switches that face each other join (2026-12-22)

The author's wish: two ordinary switches laid beside each other, facing, connect by their middle
legs at every distance, from neighbouring lines up to the sum of the two turns' widths less one. No
new track piece, and the see-through preview shows the join before the click.

## What the player sees

- A switch held near a standing one of the same line that it faces moves to the place where the two
  join. The held switch shows with its leg swung towards the other, and the standing switch swings
  its leg too, in the preview's colour. A click lays it.
- Lines this works for, in tiles from one line to the other (1: side by side):

  | Line        | Narrow block | Full block, on the slant | Turn meets turn, as before |
  | ----------- | ------------ | ------------------------ | -------------------------- |
  | Branch Line | 1            | 2                        | 3                          |
  | Main Line   | 1, 2         | 3, 4                     | 5                          |
  | Trunk Line  | 1 to 3       | 4, 5, 6                  | 7                          |
  | Maglev      | 1 to 4       | 5, 6, 7, 8               | 9                          |

  Narrow Gauge switches are one tile and join as before.

- In full blocks, anything laid at a side exit of either switch parts them: both turn alone again.
  Taking it away joins them. Removing one leaves the other a plain switch.
- On lines closer than a switch is wide, a switch takes only its own line and its half of the S, so
  the other line runs past it. The first one laid beside such a line shows its half of the S and
  waits; a tip says for what. It keeps that shape when the other is taken away.
- A switch in its full block that a second one is laid to face on a closer line gives up the rest of
  its block, as worn as it was. An undo gives it back.
- As before, a switch goes on tiles free of track: the straights in its place are removed first.

## How it works

- A switch already had two forms chosen by the track around it: `turn` and `parallel`. `join<d>` is a
  third kind (`src/world/trackGeom.ts`), for a facing switch on a line `d` tiles over. The forms of
  a full block are not saved: a loaded game chooses them again.
- With `d` less than the block's width `n` the form is a property of the switch (`isNear`): it is
  chosen when the switch is laid (`TrackGraph.switchPlace`, `nearPartner`), never again, and stored
  as the last field of its `TrackTuple`. Older saves have no such switch, so the save version stays.
  The block is `floor(d / 2) + 1` tiles wide; its anchor differs from the full block's, by which the
  player holds the switch (`nearAnchor`).
- Such a lane leads into the lane of the switch it faces and into nothing else (`connected`).
- The two blocks stand end to end along the lines. Each lane is one arc of angle `2 atan(d / 2n)`
  that ends on the edge between them, half way across; the two halves are the same arc turned round,
  so the S has no kink, and its radius is larger than the turn's. With an odd `d` the middle of the S
  is a tile corner, so the lane passes it by a hundredth of a tile. In narrow blocks an odd S is one
  tile shorter instead, and its middle lies on the edge between two tiles side by side: so neither
  half needs a tile of the other line.
- `TrackGraph.joinAt` decides: same line, facing turns, nothing at either switch's own exits, both on
  one level and on the same side of a tunnel's wall (`mayJoin`, set by the builder).
- `snapSwitch` offers the places; a switch held in a line of its own leaves that line only for a
  place that carries a line on as well.
- The pictures of a pair are drawn when a pair first needs them (`JoinSet`), so they cost nothing at
  the start: a Trunk Line alone has 384 of them.
- No tile that could hold a building beside a switch before loses that.
- A flat S runs its bed over a tile of neither switch; the member beside it draws that part
  (`spillTiles`), between neighbouring lines only as far as the other line's sleepers.

## Checked by

`src/sim/switchJoin.test.ts`: every line, distance and turn, both hands; the smooth middle; trains'
routes both ways; parting and joining again; levels; loading; the preview's place.
