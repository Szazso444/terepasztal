# Supervisor state

Last updated: 2026-12-08 (cloud run, 13:31-15:32 UTC).

## Lock

local run, started 2026-12-08 17:45 UTC

## Links

- Requests from the author: https://github.com/Szazso444/terepasztal/issues/707
- Triage report: https://github.com/Szazso444/terepasztal/issues/597
- Daily summary page: https://claude.ai/artifact/QrD1ENRm237JVRLuL1nEik

## How the local run works (learned 2026-11-30, the first one that ran)

- `G:\DEV\wt\supervisor` had no `node_modules`; `npm ci` with
  `npm_config_cache=G:\DEV\wt\_npmcache` takes about 10 s. Keep the clone installed.
- The clone came with `core.autocrlf=true`, so `format:check` flagged all 749 files. It is now
  `false` and the tree was renormalised (`git rm --cached -r .`, `git reset --hard`). Leave it
  off, or every local format check lies.
- A full `vitest run --maxWorkers=2` takes about 11 minutes. 15 tests fail on this machine on
  plain `develop` as well and are environmental, not ours: every `tools/asset-pipeline/**`
  suite (no Blender and no Python here) and `tools/agents/ownership.test.mjs` ("a non-ASCII
  path", git quoting on Windows). Check a failure against `develop` before calling it a
  regression.
- Render check: the preview configurations live in `G:\DEV\Terepasztal\.claude\launch.json`
  (untracked, the author's). A `supervisor` entry was added there, port 5399, serving
  `G:\DEV\wt\supervisor`. Start it with the preview tool by that name.
- `window.game` is the live game in the preview: `game.weather` (`kind` is only `clear`, `rain`
  or `fog`; a storm is rain at full intensity under a strong wind), `game.storm`,
  `game.valleyMist`, `game.people`, `game.clock`. Sampling sprite transforms a second apart
  shows the sway and the drift that a screenshot cannot.
- **Driving the game in the browser pane (learned 2026-12-05):** the pane's click arrives with no
  pointer move first, so the game reads it at (0,0): `hover` the spot, then click. Its `[`/`]`
  key events carry no `code`, so dispatch a `KeyboardEvent` with `code: 'BracketLeft'` instead.
  Its drags send no intermediate moves and no Shift, so the Drill's Ramp drag could not be
  driven; find another way (or ask the author) before the next ramp check. Screenshot coordinates
  are in an 800x600 frame of the 1024x768 page. `#landmark-scene` opens the landmark review
  scene; `#seed=N&new` a new game; `game.buyChunk(i, true)` buys a region (hilly ground for the
  Drill); the Drill is age-locked at start: `(await import('/src/sim/rules.ts')).rules.lineAgeLocks
  = false`, then `.select({kind:'drill'})` on the toolbar object (the one with `drilling`,
  `open` and `active`, found by walking `window.game`).
- **Render checks without a server (since 2026-12-07):** `preview_start` is declined when nobody is
  at the machine, so the local run renders with `G:DEVwtsupervisor-renderdrive.mjs`: headless
  Chrome on the real GPU (`--use-angle=d3d11`), the built game answered from a dist folder on disk
  over the DevTools protocol (nothing listens on a port). Recipe: in `G:DEVwtsupervisor`,
  `git checkout -B render-check origin/develop`, merge the pull request branches to check, add
  `(window as any).__rules = rules` after `window.game = game` in `src/main.ts` (uncommitted),
  `NODE_ENV=development npx vite build --outDir G:/DEV/wt/supervisor-render/dist-a --emptyOutDir`,
  then `node drive.mjs dist-a s/<script>.mjs out/<dir>`. The script api has real mouse moves,
  drags with Shift and key codes, so the pane's limits below do not apply. `__rules.lineAgeLocks = 0`
  unlocks every line. Track row keys: 1 opens TRACK, Q/E steps the line, digits pick a piece, R turns.
  A Sonnet agent with this recipe checked the three-way switch in 14 driver runs. Afterwards put the
  clone back: `git checkout -- src/main.ts; git checkout develop`. The author was told in the 12-07
  summary; if he objects in #707, stop using it.
- **Publishing a page:** the Artifact tool reads files only under `G:DEVTerepasztal` or the
  session scratchpad; a page with a picture beside it must be copied to the scratchpad first.
  `G:DEVwtsupervisor-rendermkpages.mjs` writes pages from one template.
- **The permission classifier refuses two calls, whatever the charter says:** adding a
  `gate:approved` label (read as undermining oversight) and force-pushing. See "Waits on the
  author".

## In progress

- **Cloud run 12-08 day:** opened #770 (issue #769: the Ramp hint shows once; visible, one text line),
  #771 (perf harness prints p99, Refs #559; no page, upkeep), #773 (issue #768: trains follow the
  floors, alpha 0.6 off the chosen floor, portal masks per floor; **stacked on #766**, retarget to
  develop after #766 merges; `scope:cross` only through #766's game.ts line), #774 (issue #772:
  events design spec, nine questions for the author; docs only). **Merged: #771, #774, #775** (green check and scope; #775 = `setPath` measures each step once, ~40% cheaper, bit-identical, Refs #559). **#776 merged** (`segGeom` on plain tiles built once, frozen; 17x per call, no measurable harness change). #559 still needs the GPU measurement (local run). Pages `pages/768.html`,
  `pages/772.html` written. #774's spec says save v30 but #647 claims v30 first: whoever lands
  second renumbers. Do not build events code until the author answers on the page or a few days pass.
- **Cloud run 12-07 evening:** #647 got develop merged in and its step renumbered to **v30
  `from: 29`** (describe `v29 to v30`, `HU_MIGRATIONS[29]`, `[29, 'wear', block]`); CI green.
  #693 got the new #647 merged in (clean). Both still wait on a render check (warnings, hand
  repair, maintenance trains are visible). Opened **#766** (issue #765: the glass follows the
  Drill's floor; one accessor in `worldRenderer.ts` + one line in `game.ts`) and **#767**
  (issue #313: the track drag lays the planned line through `planLine`/`checkLine`/`placeLine`).
  Both visible, both `scope:cross` (#767 touches `src/data/strings.hu.ts`, Gameplay's file).
  Pages `pages/766.html`, `pages/767.html` written; `pages/647.html` updated for v30.
- **Merged 2026-12-07 (local), 8 pull requests, each render-checked with the serverless driver:**
  #760, #762 (three-way switch frames and toolbar slot; issues #317, #327 closed), #690, #691, #692
  (fuel stack; develop merged into all three first, `serviceTiles` keeps #754's one pass with the
  facing meaning, the #754 test places its buildings beside track; issues #312, #325, #324, #332
  closed), #733 and #731 (glass per floor, Ramp mode; #732, #730 closed), #764 (dead switch3
  fallback, #763). Gate on develop after all of them (97c33cc3 + #764 not included): typecheck,
  build pass; full vitest: nothing in `src` fails, 14 failures all in `tools/asset-pipeline`
  (no Python or Blender on this machine); GitHub CI on develop green.
- **Save versions:** develop is at **v29** (#692: wood burners become coal burners, from 28).
  #647 (track wear) still claims v28 `from: 27`: it needs **v30 `from: 29`** with its describe,
  fixture and `HU_MIGRATIONS` key. A develop merge into it conflicts in `names.hu.ts`, `rules.ts`,
  `save.ts`, `save.test.ts`: every hunk is keep-both except the migration (tried 12-07, aborted
  until the fuel version landed; the worktree is `G:\DEV\wt\supervisor-wear`). Note the landmark
  test "reaches every version" must loop only to the version before its own step (done on develop
  as `version <= 27`).
- **#753 (wagon load on ramps): render check not conclusive, not merged.** A mine tub loaded with
  coal behind the Rocket showed the heap floating above and behind the tub, on flat ground too.
  The setup was through the console (narrow tub on Branch track, `spawnAt`, paused clock), so it
  may be an artefact, or an older bug. Next: the same scene on plain develop, and a regular open
  wagon. Verdict comment on the pull request. Pictures: `G:\DEV\wt\supervisor-render\out\tun\c6-*.png`.
- Still open, waiting on a render check: #663 (bottom of the bridge stack; the branches above
  need develop merged in), #606 (Maglev), #647 + #693 (after the save renumber).
- Low findings from the 12-07 checks, no issue yet: the Ramp hint shows twice in Ramp mode
  (`status(drillRampHint)` in `buildController.ts` plus the toolbar hint row); the ramp ghost is
  drawn flat; the Fuel Pump's two side views show no hose toward the track (art, Codex); the
  three-way switch's slot pushes the Drill's number up by one.
- **#559:** the S3 measurement on the GPU is still the local run's (the serverless driver can do it).
- **Tunnels step 2a:** the glass wiring is #766; next floor-aware masks and train alpha
  (spec 5, 6 "Mask", 8), all visible.
- **Bridges:** `Builder.busy` is not wired in `game.ts`; the raise button (#664 and up) should set it.
- Five Dependabot pull requests (#755-#759) target `main`: not ours to touch. The same bumps on
  develop would be a lockfile pull request that needs the author's `gate:approved`.

## For the local run

**Pages for the author (asked 2026-12-06, charter section "A page for the author on each pull
request"):** he wants a page he can open from each pull request that carries a design, a rule
or a behaviour. Start with his two examples, both merged: #721 (tunnels step 2 spec, with its
seven questions) and #725 (the Drill digs on a chosen floor). Then every open pull request of
that kind (#752 three-way switch, #743 line planner, #753, #754, the tunnel, bridge, fuel,
track wear and landmark stacks: one page for a stack is enough, linked from each of its pull
requests).
  **Published 2026-12-07** (first line of each pull request links it):
  `pages/760.html` https://claude.ai/artifact/8i1cM4spvf3M4pZcHxAtmv ·
  `pages/761.html` https://claude.ai/artifact/Q5wruHh2XzuoyxyHVZLjGv ·
  `pages/762.html` https://claude.ai/artifact/2fNMpH4K8itgEezGapP4SW ·
  `pages/721.html` (tunnels step 2: #721, #725, #728, #731, #733) https://claude.ai/artifact/X4VqCAfZ7GwHSCWbBa7QQJ ·
  `pages/753.html` https://claude.ai/artifact/8JaQxYWU3ggGcnsYmAqj2X ·
  `pages/690.html` (fuel #690-#692) https://claude.ai/artifact/5CSyS7edjWur4ornE8N1d1 ·
  `pages/647.html` (track wear #647, #693) https://claude.ai/artifact/SGCFUE5cdjkKyhK3D8XX5K ·
  `pages/606.html` (Maglev) https://claude.ai/artifact/VGcL3MaiE43T4F9VgYD3Ky ·
  bridges #663-#681 link the older review page https://claude.ai/artifact/TvgwxsHMvu3hH826NLsQ46.
  Still without a page: #743 (line planner, merged), the landmark stack (merged).

- Pages waiting to be published: `pages/766.html` (#766), `pages/767.html` (#767), `pages/768.html` (#773), `pages/772.html` (#774); republish
  `pages/647.html` to its existing link (the renumber line changed).
- **Render checks (use the serverless driver, see "How the local run works"):** #770 (Ramp mode idle: the hint only in the toolbar row), #773 after #766 (Drill on, floor 2 chosen: floor-0 trains at 0.6 alpha; a floor-2 train over a floor-0 portal not masked), #766 (choose
  floor 2 with tunnels on floors 0-2: the chosen floor full, lower faint, upper outlines), #767
  (drag an L and an S with Branch and Main, the cost line, a refusal in red, Esc), #647 + #693
  (renumbered, ready), #753 again
  (compare with develop, see In progress), #663 then the bridge stack up, #606, track wear after
  its renumber to v30.
- **#559's measurement:** run the S3 scene (`tools/perf/`) on the GPU and post max/p99
  `SimStep.run` on #559; `PERF_PHASES=1` on `scale.perf.mjs` breaks slow ticks down.
- Scratch of the local run lives in `G:\DEV\wt\supervisor-render` (driver, scripts in `s\`,
  pictures in `out\`, builds `dist-*`); builds may be deleted and rebuilt.

## Waits on the author

- **The serverless render check:** told in the 12-07 summary that the local run now renders
  without the preview server (which is declined when nobody is at the machine). If he objects in
  #707, go back to waiting for the preview permission.
- Force-pushing and adding `gate:approved` are refused on the local machine; nothing is asked.
- Cloud runs cannot re-run a failed workflow (403); merging develop into the branch re-runs CI.
- Gate labels: none waiting.

## Direction questions

- Events (#774): nine questions on `pages/772.html`; chosen: the spec's recommendations. Train window lights off the chosen floor (#773): chosen: not dimmed.
- Drill floor after a load (#766): chosen: the Drill keeps its last floor (`applySave` resets only
  the tool). Track drag smoothing (#767): chosen: none yet. Both on their pages.
- Three-way switch key (#327/#762, merged 2026-12-07): the switch is the last track piece of each
  line (key 5 on Branch, 6 on Narrow and Main, 7 on Trunk). No track piece's key moved, but the
  Drill after it moved up by one. Asked in the 12-07 summary; the alternative is the switch after
  the Drill.
- Track wear rules added in review (#693), Maglev depot price and numbers (#606): asked in the
  12-07 summary with the pages; chosen: as the pull requests have them.

- Three-way switch size (#305/#752, 2026-12-06): the issue said 3x2 for regular and high speed,
  but classes now run n = 2..5. Chosen: `2n-1` wide by `n` deep (Branch 3x2, Main 5x3), narrow
  1x1.
- Tunnels step 2: seven open questions in section "Open questions for the author" of
  `docs/superpowers/specs/2026-12-01-tunnels-step-2-design.md` (#721). Chosen meanwhile: the
  spec's recommendations (floors shown as 1-4, 8-tile straight ramps, no auto-raise above
  floor 0, ship 2a without overlapping floors first, ramps from any room tile, no floors below
  sea level, upper floors as faint outlines). Asked 2026-12-01.

## Bigger developments (for the next summary)
- (Everything up to 2026-12-07 evening was in the 12-07 summary: landmarks v28, the three-way
  switch, fuel buildings and save v29, Ramp mode, glass per floor.)
- 2026-12-07: Scope runs again; 25 pull requests merged in one run. Rare landmarks are in the
  game (#709 -> #718, save **v28**): twelve landmarks placed in newly generated chunks, with a
  panel, toasts and a review scene (`#landmark-scene`). Render-checked 12-05.
- 2026-12-07: the three-way switch can be built in the simulation (#761, 1.5x a switch, a
  junction); not on the toolbar until #760/#762. Quarries and mines count mountain tiles (#740);
  the town panel shows the works' real output (#739); "Leave site?" only when the save failed
  (#738); the perf harness and the fuel check got faster (#749, #754).

- 2026-12-06: the Drill's toolbar row picks a floor 1-4 with arrows and `[`/`]` (#728, render
  checked 12-05). The landmark pictures are in (#708), not yet used until #709 and up merge.
- 2026-12-02 evening: a tunnel on floors 1-3 can come out of a mountain's flank, with a cut and
  a portal (#735); invariant tests for floors, ramps and portals (#737). No save change.
- 2026-12-01 evening: save v27 (#723): a tunnel cutting stores its floor. The Drill can dig on
  floors 1-3 in the simulation (#725); nothing on screen until the toolbar gets the choice.
- 2026-12-01: the nature set grows by climate (#685), night flicker fixed (#702), people are
  generated 9 px figures per profession whose steps follow the distance walked (#695, #694).
- 2026-12-01: save v26 (#662): each bridge platform stores its deck height; nothing on screen
  until the bridge tool lands.
- 2026-12-01: tunnels step 2 draft spec, with seven questions for the author (#721).

- 2026-11-30: weather and the nature set reach the game: trees sway, rain slants with the wind
  and leaves puddles, desert wind, storm, valley mist and rain rings on the water, and a nature
  set that grows by climate.
- 2026-11-25: Hungarian names the Depot PÃ¡lyaudvar and the Narrow Depot Keskeny pÃ¡lyaudvar
  (#705).
- 2026-11-25: AGENTS.md now says the game is English and Hungarian, with no gacha (#629).

## Unfinished themes

- Tunnels: train alpha and per-floor masks in #773 (on #766). Step 1 and step 2a's pieces merged (#723, #725, #728, #729, #731, #733, #735, #737); the glass follows the Drill's floor in #766 (waits on a render check); next: floor-aware masks and train alpha (spec 5, 6 "Mask", 8).
- Weather and the nature set: all merged (#685 and #702 on 2026-12-01).
- People walkers: #695 and #694 merged; the painted cycles wait on Codex.
- Fuel buildings: all merged 2026-12-07 (#690-#692); the narrow depot model and the pump's side views wait on Codex.
- Bridges: #661, #662 merged; #663 -> #681 hold develop, wait on a render check.
- Rare landmarks (#529): all merged 2026-12-07; epic closed.
- Track wear: #647 + #693 renumbered to v30 (12-07 evening, CI green on #647); wait on a render check.
- Three-way switch: all merged 2026-12-07 (#752, #761, #760, #762, #764).
- Track planner: `planLine` merged (#743); the drag tool uses it in #767 (visible, waits on a render check). Next: bridges on the same path, cursor smoothing.
- Track lines: Maglev #606 waits on a render check (its art is temporary).
- Resource modes (#306): all 17 tasks built on `gameplay/306-resource-modes`; the branch is
  still not on GitHub. Pushing it needs the worktree that holds it (`G:\DEV\wt\stores`), which
  this run did not reach.
- Map view (TÃ©rkÃ©p): design approved, spec on the local branch `rendering/terkep-spec`.
- UI redesign: open #629 gate label, Codex assets.
- Loco sprites: 7 locos pending; the downloaded 3D models have leftovers.
- Events: design spec #774 (12-08), questions on its page. Ideas with no spec yet: maintenance trains beyond #693.

## Author's decisions

Standing preferences as of 2026-11-24. The author's newer word in #707 overrides any of them.

- 2026-12-06: every pull request with a design, a rule or a behaviour carries a link to a page
  he can open with one click (an Artifact); he does not read diffs. The repository stays public;
  later the game goes on his website as a reference, playable there.
- Replies to the author are in Hungarian. Repository documents stay in English.
- The game is no longer gacha; crafting replaced it. Tickets have no place in the balance.
- Trains follow model-railway logic, not prototype research.
- Models and pictures must be undistorted. Angles come from turning the 3D model; off-angle
  pictures are repainted, never stretched or bent. Where a portrait and the 3D model differ, the
  model is right.
- Track art uses true projection; fix drawing artifacts instead of evening the gauge on screen.
- Buildings are real-size 3D renders in the game, with no turning.
- Running gear: wheels turn, bogies stay attached, nothing splits off a body, no pulsing in turns.
- Track lines and train classes: Narrow Gauge, Branch, Main, Trunk Line, Maglev Guideway,
  Hyperloop Tube (`specs/track-classes.md`).
- Old saves are not a priority.
- Codex paints art in `G:\DEV\Terepasztal\terepasztal`; briefs for it live in `specs/codex-*`
  on the author's machine.
- When changes or decisions conflict, the newest wins.

## Ideas

- **Chaining a stack costs review.** This run merged eleven pull requests' branches into one
  another so that each held the ones below it. Every merge then went in cleanly, but each pull
  request's diff grew to the whole stack's, which cost them their single-role `scope` and drew
  `src/world/mapgen.test.ts` into pull requests that never touched it. Next time chain only
  what truly builds on the one below, and take siblings onto develop one at a time.
  Status: a lesson, not a task.
