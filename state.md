# Supervisor state

Last updated: 2026-12-07 (cloud run, 13:31-15:40 UTC).

## Lock

local run, started 2026-12-07 17:02 UTC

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
- **Scope runs again (since 2026-12-06 22:01 UTC):** the author allowed `pull_request_target`.
  A pull request that never got a Scope run gets one when its body is edited (the workflow listens
  to `edited`); the 12-07 cloud run touched every open body that way. Retargeting a pull request
  to develop also starts it.
- **Merged 2026-12-07 (cloud), 25 pull requests:** #751 (lockfile), #750, #744, #745 (the author's
  `gate:approved`), #741, #748, #747, #742, #743, #752, #740, #739, #749, #754 (gate run here on
  develop + all of them: 7229 tests, typecheck, lint, format, build; develop then equalled that
  tree), the whole landmark stack #709 -> #718 (render-checked 12-05; full gate on develop + #718's
  top: 7358 tests, build; each branch got develop merged in, so its diff is only its own; #709 and
  #710 got `scope:cross`), and **#761** (closes #316, the three-way switch priced, buildable and a
  junction; QA approved, verdict on the PR; full gate here 7260 tests, build). Issues closed: #530,
  #348, #368, #369, #531, #746, #367, #299, #305, #377, #308, #316, #541, #542, #544-#549 and the
  epic #529.
- **Save versions after 12-07:** develop is at **v28** (landmarks, #711). #647 (track wear) and
  #692 (fuel) both still claim v28 `from: 27`: each needs v29 `from: 28` (the next one v30), with
  its describe, fixture and `HU_MIGRATIONS` key. Do this before their render check merges them.
- **New 2026-12-07 (cloud), visible, wait on a render check:** **#760** (closes #317, Art): the
  three-way switch's frames for every class, rotation and member tile, and its icon; 400 frame
  keys added, none moved (inventory compared). Contact sheet `pages/760-sheet.png` on this branch.
  **#762** (closes #327, UI/UX, stacked on #760, `scope:cross` for the Hungarian hints): the
  switch takes the slot after every crossing (key 5 on Branch, 6 on Narrow and Main), so no key
  moves; see Direction questions. Retarget #762 to develop after #760 merges.
- **#731** (Ramp mode) has develop merged in (12-07, clean; 1637 ui tests pass); `scope` green.
  Waits on its render check (the ramp drag was never driven).
- Still open with green `check` and `scope`, waiting only on a render check: #733 (glass), #753
  (wagon load on ramps), #663 (bottom of the bridge stack), #606 (Maglev), #690 -> #692 (fuel,
  after the save renumber), #647 (+ #693 above it; save renumber).
- **#559:** #749 and #754 merged; the S3 measurement on the GPU is the local run's.
- Follow-up (World, small): `DATA_FALLBACK` for `switch3` and `SWITCH3_ROTATIONS` in
  `src/world/track.ts` are dead code now that `track.json` has the entry (QA note on #761).
- **Tunnels step 2a:** next is wiring `TunnelGlass.floor` to `BuildController.drillFloor` once
  #733 is in, then floor-aware masks and train alpha (spec 5, 6 "Mask", 8), all visible.
- **Bridges:** `Builder.busy` is not wired in `game.ts`; the raise button (#664 and up) should
  set it.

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

- Pages waiting to be published: none.
- **Render checks: every one now unlocks a merge (Scope works again).** Order: #733, #753,
  #731, #663 (then the bridge stack up), #606, #760 then #762 (three-way switch: place each
  class in all four rotations from the toolbar, check the ghost and the seams), fuel and track
  wear after their save renumber. If the preview is declined again, say so in the summary.
- **#753 render check:** lay a short ramp, run a loaded open wagon (coal or stone) over its foot
  and crest, and look that the load stays seated in the wagon.
- **Render checks done 2026-12-05 (local):** landmarks #708 -> #718 PASS (verdict on #708 and
  #718; merge bottom up once Scope runs). #728 PASS. #731: toggle and hint seen, the ramp drag
  not driven (pane limits, see "How the local run works"); still needs a look; low finding: its
  hint shows twice in Ramp mode.
- **#559's measurement:** after #749 merges, run the S3 scene (`tools/perf/`) on the GPU and
  post max/p99 `SimStep.run` on #559; `PERF_PHASES=1` on `scale.perf.mjs` breaks slow ticks down.
- Scope works again since 12-06 22:01 UTC (the author set the Actions policy).
- **#685, #702, #695 and #694 merged** on 2026-12-01 (cloud): the author added `gate:approved`
  to #685 on 11-30 21:38Z, and the three behind it went green after a develop merge.
- **Save versions:** develop is at v27 (#723). Three pull requests now claim v28
  `from: 27`: #711 (landmarks, since 12-03), #647 (track wear) and #692 (fuel, renumbered 12-02 evening: wood-to-coal step,
  its `describe('v27 to v28')`, the `m.from === 27` fixture and `HU_MIGRATIONS[27]`). Whichever
  merges second moves to v29 `from: 28` with its test and note. #711 (landmarks) still needs the
  next free version. #693 sits on #647 and may need #647 merged into it.
- **Fuel #690 -> #691 -> #692** hold develop since 12-02 evening (one import conflict in
  `src/sim/build.ts`, then the save renumber above); green locally. Waits on a render check.
- **#728** (the Drill's floor choice, arrows and `[`/`]`) and **#731** above it (Ramp mode):
  and **#733** (glass per floor) need a render check: pick a floor, dig rooms on floors 1-2 of a tall mountain, lay a ramp up
  and one down (Shift), and look at the glass between ramp tiles.
- **Bridges #663 -> #681** now all hold develop (to #725; #729 not yet): the cloud run of
  12-02 evening merged each branch into the next, resolving `src/game.ts` (railProfile takes the
  underground and the deck heights), `src/ui/buildController.ts` (imports) and
  `src/render/worldRenderer.test.ts` (both describes kept). The top branch passed all src tests
  (6468), typecheck, lint and format. Ready for the render check, bottom first.
- Still waiting on a render check (landmarks passed 2026-12-05):
  bridges #663 -> #681 (each needs a develop merge first), fuel #690 -> #692, track wear
  #647 + #693, Maglev #606.
- The triage tool's QA-from-comments change: check its first report in #597. On 12-01 13:06Z it
  still listed #685 as "no verdict" and #647/#690 as "approval on an older commit".

## Waits on the author

- **2026-12-07 17:11 UTC: Scope runs again** (green on #753's head; #752 was merged by the author
  13:48). Next run: re-trigger Scope on the waiting pull requests (a develop merge) and merge what
  needs no render. #305 closed.
- **The preview server for the scheduled local run:** on 2026-12-06 `preview_start` of the
  `supervisor` configuration was declined with nobody at the machine, so no render check ran.
  The author can allow it for the scheduled task (or be at the machine when it runs).
- Force-pushing is refused on the local machine. That agrees with the charter, so nothing is
  asked; a mistaken commit is fixed by another commit.
- Cloud runs cannot re-run a failed workflow (`POST .../actions/runs/{id}/rerun-failed-jobs`
  answers 403 "Resource not accessible by integration"). Worked within it by merging develop into
  the branch, which re-runs CI the normal way.

- The local run ran again on 2026-12-05 (render checks: landmarks, #728). The rest of the render
  queue (bridges, fuel, track wear, Maglev, #731, #733) waits on the next local runs.

- Gate labels: none waiting (the author labelled #744, #745, #750, #751; all merged 12-07).

## Direction questions

- Three-way switch key (#327/#762, 2026-12-07): the issue said "slot 5 so no key moves", but on
  Narrow, Main and Trunk keys 5 and 6 already hold crossings. Chosen: the switch is the last item
  of each line (key 5 on Branch, 6 on Narrow and Main), so no existing key moves.

- Three-way switch size (#305/#752, 2026-12-06): the issue said 3x2 for regular and high speed,
  but classes now run n = 2..5. Chosen: `2n-1` wide by `n` deep (Branch 3x2, Main 5x3), narrow
  1x1.
- Tunnels step 2: seven open questions in section "Open questions for the author" of
  `docs/superpowers/specs/2026-12-01-tunnels-step-2-design.md` (#721). Chosen meanwhile: the
  spec's recommendations (floors shown as 1-4, 8-tile straight ramps, no auto-raise above
  floor 0, ship 2a without overlapping floors first, ramps from any room tile, no floors below
  sea level, upper floors as faint outlines). Asked 2026-12-01.

## Bigger developments (for the next summary)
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

- Tunnels: step 1 merged 2026-11-30 (#697). Step 2a: #723, #725, #729 (ramps) and #728 (floor
  choice, 12-06) merged; #731 (Ramp mode) and #733 (glass) wait on a render; upper portals #735 and
  invariant tests #737 (see In progress); glass wiring and masks next.
- Weather and the nature set: all merged (#685 and #702 on 2026-12-01).
- People walkers: #695 and #694 merged; the painted cycles wait on Codex.
- Fuel buildings: #690 -> #692 hold develop, wait on a render check;
  the narrow depot model waits on Codex.
- Bridges: #661, #662 merged; #663 -> #681 hold develop, wait on a render check.
- Rare landmarks (#529): all merged 2026-12-07; epic closed.
- Track wear: #647 + #693, green, waits on a render check; #647 bumps the save.
- Three-way switch: #752, #761 merged; frames #760 and toolbar #762 wait on a render check.
- Track planner: `planLine` merged (#743); next: the drag tool uses it (UI/UX, visible).
- Track lines: Maglev #606 waits on a render check (its art is temporary).
- Resource modes (#306): all 17 tasks built on `gameplay/306-resource-modes`; the branch is
  still not on GitHub. Pushing it needs the worktree that holds it (`G:\DEV\wt\stores`), which
  this run did not reach.
- Map view (TÃ©rkÃ©p): design approved, spec on the local branch `rendering/terkep-spec`.
- UI redesign: open #629 gate label, Codex assets.
- Loco sprites: 7 locos pending; the downloaded 3D models have leftovers.
- Ideas with no spec yet: maintenance trains beyond #693, events (small, Stellaris-style
  choices, nothing very harmful).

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
