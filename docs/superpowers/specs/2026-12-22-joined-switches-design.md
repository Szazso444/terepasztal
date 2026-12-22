# Two switches that face each other join (2026-12-22)

The author's wish: with two lines closer than two switch turns can bridge (his case: Main Line, 3
tiles apart), two ordinary switches laid beside each other, facing, connect by their middle legs.
No new track piece, and the see-through preview shows the join before the click.

## What the player sees

- A switch held near a standing one of the same line that it faces moves to the place where the two
  join. The held switch shows with its leg swung towards the other, and the standing switch swings
  its leg too, in the preview's colour. A click lays it.
- Anything laid at a side exit of either switch parts them: both turn alone again. Taking it away
  joins them. Removing one leaves the other a plain switch.
- Lines this works for, in tiles between the two lines:

  | Line        | Joined on the slant | Turn meets turn, as before |
  | ----------- | ------------------- | -------------------------- |
  | Branch Line | 2                   | 3                          |
  | Main Line   | 3, 4                | 5                          |
  | Trunk Line  | 4, 5, 6             | 7                          |
  | Maglev      | 5, 6, 7, 8          | 9                          |

  Closer than that the second line runs through the first switch's block. Narrow Gauge switches are
  one tile and join as before.

## How it works

- A switch already had two forms chosen by the track around it: `turn` and `parallel`. `join<d>` is a
  third kind (`src/world/trackGeom.ts`), for a facing switch on a line `d` tiles over. It is not
  saved, so there is no new save version: a loaded game chooses the forms again.
- The two blocks stand end to end along the lines. Each lane is one arc of angle `2 atan(d / 2n)`
  that ends on the edge between them, half way across; the two halves are the same arc turned round,
  so the S has no kink, and its radius is larger than the turn's. With an odd `d` the middle of the S
  is a tile corner, so the lane passes it by a hundredth of a tile.
- `TrackGraph.joinAt` decides: same line, facing turns, nothing at either switch's own exits, both on
  one level and on the same side of a tunnel's wall (`mayJoin`, set by the builder).
- `snapSwitch` offers the places; a switch held in a line of its own leaves that line only for a
  place that carries a line on as well.
- The pictures of a pair are drawn when a pair first needs them (`JoinSet`), so they cost nothing at
  the start: a Trunk Line alone has 384 of them.
- No tile that could hold a building beside a switch before loses that.

## Checked by

`src/sim/switchJoin.test.ts`: every line, distance and turn, both hands; the smooth middle; trains'
routes both ways; parting and joining again; levels; loading; the preview's place.
