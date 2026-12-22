# Render check in the cloud

Builds the game twice (the base, and the base with the branches merged in locally), takes the same frames of
both in headless Chrome on the software renderer, and compares them.

    BASE=<commit, default origin/develop> bash render/check.sh <game checkout> <out dir> <branch> [<branch> ...]

Run it in the background with a log file: it takes longer than one command may last. A branch is one of
origin's, or else a local branch or commit (a `fatal: couldn't find remote ref` line for a local one is harmless).
`SHORE='[x,y]'` picks the water tile by hand. `REUSE_A=1` keeps the first build and its two runs from the last call
with the same out dir and redoes only the second: use it only with the same `BASE` and unchanged `render/` scripts.

## Time (4 cores, 2026-12-22, base 0b675360)

Full run about 7 minutes: builds 13 to 16 s, three runs side by side 351 to 362 s, then the comparison. With
`REUSE_A=1` about 4 and a half minutes (pictures 220 s). Most of it is painting the ground: the first shot waits for
the whole map (about 114 s).

## Reading the output

One line per picture: `develop twice` (the control) and `develop to pull request`: changed pixels, the largest
channel step, the box around them. `BLANK?` means a nearly one-colour picture: a failed check.
With the current scripts the control and a change that draws nothing different (pull request 943) gave `same` in all
29 pictures. So any difference is something to explain. A control that is not `same` means the tool itself lost
determinism: find the cause before reading the rest.
`<out>/b/diff/<name>.png` is base, pull request, changed pixels in red; `<name>.zoom.png` is the busiest spot
of the same, up to four spots four times as large, the strongest changes first. Look at these, and at the pictures in `<out>/a` and `<out>/b` themselves.
The page logs follow: the WebGL2 renderer, the shore tile, any `NOT PAINTED` line, console errors. The 404 lines
for atlas JSON and audio files appear on develop too.

## Planted faults (2026-12-22)

One branch with three small faults; all three showed, with the control `same` everywhere.

| Fault | Changed pictures, looked at | Strength |
| --- | --- | --- |
| Streak and foam colours, blue channel 0x1a to 0x24 lower | water, shore, stand, walk, fog-train | faint (channel step 12 to 18): hard to see by eye, plain in red |
| Coupling drawn 3 px higher | stand, walk3, fog-train | plain (step about 170) |
| Walkers 1.2 times as large | walk, fog-train | plain, but a few dozen pixels: only the zoom shows it |

The pixel counts alone do not say which fault is which: look at every spot of the zoom pictures.

## What makes two runs equal (keep these)

No `AudioContext` (the synth draws from `Math.random` at wall-clock moments), sway, smoke and rain held between
draws, the wheel phase set to zero before each shot (it depended on when sprite pages loaded), toasts and the
tooltip ring hidden, the situation chips' progress ring held at zero (`.sit-ring`, set from script: it made the
control differ in `over-cz3` and `over3` on 12-22; with it pinned, all 29 the same).

## What it does not cover

- Speed or memory on a graphics card, and small differences between a real GPU and SwiftShader.
- Sound, toasts, the tooltip's filling ring, menus and dialogs, building, levels, waterfalls, tunnels, bridges, most
  vehicles (only the MAV 375 with hoppers).
- Smoke or rain that changes only with the number of frames drawn, and a wheel phase that goes wrong over a long time.
- Not tried with a planted fault: a moved or wrong wagon sprite, tree size or drawing order, anything in the
  overview map or the interface.
- The automatic shore tile has the longest waterline, which on seed 4242 is a winding river, not a sea coast:
  pass `SHORE` for waves on a coast.
- A change that moves the random stream or the frame count shows everywhere, not only where it is.
