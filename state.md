# Supervisor state

Last updated: 2026-12-06 (cloud run, 21:31-21:45 UTC).

## Lock

cloud run, started 2026-12-07 13:31 UTC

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
- **The permission classifier refuses two calls, whatever the charter says:** adding a
  `gate:approved` label (read as undermining oversight) and force-pushing. See "Waits on the
  author".

## In progress

- **New 2026-12-06 evening (cloud): #754** (part of #559, Engine, `tools/perf` only, non-visible):
  the scale benchmark's identical lines kept every train departing and arriving on one tick; train
  k now joins at warm-up tick floor(k * TICKS / trains), `PERF_SYNC=1` keeps the old start. Here:
  r130-t64 max 16.6 -> 14.5 ms, r450-t100 p95 18.8 -> 12.7 ms. QA (Sonnet) found the last trains
  never joined when PERF_TICKS < trains; fixed on 3f4decf, QA approved it (verdict on the PR). `check` green on 3f4decf; waits on Scope only.
  Nothing else could merge this run: every other pull request lacks Scope or needs a render.

- **Local run 2026-12-06: no render check was possible.** Starting the `supervisor` preview came
  back "The user declined starting the server" (nobody at the machine to approve it; on 12-05 it
  worked). Not worked around. Three pull requests have a green `scope` on their heads and merge
  CLEAN, so each merges the moment its render check passes: **#733** (glass; develop + #733 here:
  typecheck and its 34 tests pass), **#663** (tall piers, bottom of the bridge stack), **#606**
  (Maglev; run the gate on develop + #606 first, the branch is old).
- **#647 (track wear) holds develop again (local, 12-06):** one conflict in `src/ui/toolbar.ts`
  (the repair toggle and develop's `laid` key with the Drill's floor; both kept). Its old green
  `scope` is gone with the new head, so it waits on Scope like the rest. #693 above it was not
  touched.
- **#750 on Windows (local, 12-06):** `npx vitest run tools/agents/ownership.test.mjs` on its head
  passes 23/23 on the author's machine. Still needs his `gate:approved`.
- **Triage tool (local, 12-06):** the verdict reader took the prose word "changes" as a verdict;
  it now takes "changes" only as a verdict ("changes requested", "**changes**", "verdict:
  changes", a table cell, a line of its own). Committed in `G:DEVTerepasztal	riage` (d77340c,
  with the earlier uncommitted QA-from-comments change; not pushed). A dry run shows #748 and
  #749 as "approve a fejen".
- **Merged 2026-12-06 (cloud): #708** (landmark pictures, bottom of the landmark stack) and **#728**
  (the Drill's floor choice). Both had green `check` and `scope` on their heads from before Scope
  broke, and passed the local render check on 12-05; QA approved #728 (verdict posted). Gate run
  here on develop + both: 6517 src tests, typecheck, lint, format, build. #709 and #731 retargeted
  to develop (Scope then fails to start on them, as everywhere). Issues #543, #727 closed.
  #733 (glass) also has green `scope` on its head: merge it as soon as its render check passes.
- **New 2026-12-06 (cloud): #752** (closes #305, World, non-visible): rectangular track blocks and
  the `switch3` kind with straight/east/west routes; a snapshot of every existing piece taken from
  develop's code stays identical. `switch3` lives in `SWITCH3_ITEMS`, not `TRACK_ITEMS`, until it
  has a name and frames (#317, #327); its cost borrows the switch's until #316. `scope:cross` for
  one line in Rendering's `worldRenderer.test.ts` (every track kind gets a mixed-prop case). QA
  approved; places in sim/ui that must learn `switch3` are listed on #316. `check` green. Waits on Scope.
- **New 2026-12-06 (cloud): #753** (closes #295, Rendering, visible): a wagon's load takes the
  body's `bodyGround`, so it tilts with its wagon at a ramp's foot and crest; test in
  `trainRenderer.test.ts`; `check` green. Waits on a render check (local run) and Scope.

- **New 2026-12-05 evening (cloud):** #750 (closes #530, Core, gate file `tools/agents/**`): the
  changedPaths property writes two non-ASCII names everywhere, checks git really quotes them, and
  adds `a "b".md` only off Windows. Needs the author's `gate:approved` (and Scope); worth a run of
  `npx vitest run tools/agents/ownership.test.mjs` on the local Windows machine. `check` green.
- **#559 headless (2026-12-05 evening, cloud, Sonnet agent):** on #749's head the max (65-90 ms)
  is one tick where every harness train departs at once (~1 ms per `Train.depart`, mostly
  `findPath` + `setPath`); the rest is container noise. No further deterministic spike in
  `src/sim`; findings on #559 (issuecomment-7445972913). Possible Engine follow-up: stagger the
  harness trains' dwell so the scene measures steady play.
- **New 2026-12-05 (cloud), non-visible, wait on Scope only:** #749 (part of #559, Gameplay,
  `scope:cross` for Engine's `tools/perf/scale.perf.mjs`): the 5 s fuel check of every train fell
  on one tick and each rebuilt `Builder.serviceTiles()` with a per-tile scan; now one pass and one
  list per `TickCtx`. Headless r130-t64: max 352 -> 32 ms, mean 6.0 -> 3.7 ms. #559 stays open
  for the 8 ms target on S3 (needs a GPU measurement: local run). #748 (closes #531, Art): a
  project path component may not end in a space or a dot (Windows strips them); recipe lock
  re-hashed. Gate run here on both (6503 src tests, typecheck, lint, build); QA approved both,
  verdicts posted. `check` green on both.
- **New 2026-12-04 evening (cloud), non-visible, waits on Scope only:** #747 (closes #746, Art):
  `railLines(path, scale)` exported from `src/art/trackIllustrated.ts`, used by the drawing
  code's rail loop with the same arithmetic; `src/art/trackRailLines.test.ts` checks every
  piece's rails at `RAIL_OFFSET[cls]`. Gate run here: typecheck, eslint, `vitest run src/art`
  (134), prettier, art scope check; `check` green on GitHub. This also covers #746's Verification follow-up.
- **QA verdicts posted 2026-12-04 evening** (Sonnet QA agent, approve): #738 on 7f3abaf, #739 on
  676be5a, #741 on 9bd035b. With #740, #742 and #743 already approved, these seven merge as soon
  as Scope runs green.
- **New 2026-12-04 (cloud), non-visible, wait on Scope only:** #742 (closes #367, Verification):
  `src/art/trackGauge.test.ts` pins rail offsets, switch footprints and the crossing deck per
  class; `check` green, QA approved. #743 (closes #299, World): pure `planLine(path, cls)` in
  `src/world/trackPlanner.ts` turns a drag's tiles into straights and the class's curves, with
  refusal codes; not wired to the drag tool yet (a UI/UX task once it merges); `check` green, QA
  approved. #746 filed for Art: export the per-class rail-offset function so a switch's drawn
  rail can be tested (QA's gap on #742).
- **New 2026-12-04, gate files, wait on the author's `gate:approved` (and Scope):** #744 (closes
  #348): the art-direction rule in AGENTS.md, `.claude/agents/art.md` and `core.md` names the
  frame table test; CORE.md A44 done. #745 (closes #368): AGENTS.md's mapgen rule says saved
  chunks never change and a new plane needs a `CHUNK_VERSION` bump. `check` green on both.
- **Landmark stack fixed and brought up (2026-12-04, cloud):** #711's branch had never taken
  #710's flatness fix, so `src/world/landmarks.test.ts` failed there and above; merged
  `world/542-landmark-placement` into it, then each of #712 -> #718 into the next (conflicts
  resolved by keeping both sides: `src/sim/build.ts` landmark and drill checks, `src/game.ts`
  save fields, `src/render/worldRenderer.ts` landmark helpers and edge strip). Top branch:
  typecheck, lint, format pass; all src tests pass but one: **#718's review scene test** (seed
  54 no longer has a site for `house_between_seasons`, whose `fourClimates` rule is rare on a
  160-tile world since the fix; no seed 1-299 works). Moved the scene to seed 1214 (5260c80),
  the first that sites all twelve; now the whole stack is green here. Waits on a render check,
  bottom first (#708, #709), and on Scope.
- **New 2026-12-03 evening (cloud), wait on Scope only:** #740 (closes #377, Gameplay,
  `scope:cross` for two UI/UX tooltip test files): quarries and mines count `Terrain.Mountain`;
  the rock phrase and the Mountain description say so in English and Hungarian, and a mountain's
  tooltip lists stone (and ores in Full). No save change; existing saves' rock stations near
  mountains produce more after load. #741 (closes #369, Core): README's biome line names the
  four landforms. #740 also makes the quarry/mine placing highlight light mountain tiles and
  the guide's goods hint name mountains; QA (Sonnet agent) approved, verdict on the PR. Full
  suite, typecheck, lint, format and build pass here (only the two asset-pipeline Python tests
  fail, as on develop in this container). No layout change, so no render check needed.
- **#738 merged 2026-12-06 22:06 UTC** (Scope ran green on it at 22:03; #386 closed). Was: #738 (closes #386, Engine): the
  browser asks "Leave site?" only when the save on close was refused (`src/engine/leaveGuard.ts`,
  one wiring line in `game.ts`); `check` green. #739 (closes #308, Gameplay, `scope:cross` for
  one `game.ts` line): the town panel's works output and inputs use the tick's own rate
  (`effectiveRate`/`effectiveInputs` in `src/sim/buildings.ts`, `Towns.worksStoreOf`). Gate run
  here: typecheck, lint, format, 2408 `src/sim` tests. Neither changes the screen's layout.
- **#711 holds develop** (f899806): the landmarks step is now `from: 27`, v28, its describe
  `v27 to v28`. #712 -> #718 now hold it too (2026-12-04, above); #708, #709, #710 merge develop
  cleanly.
- **Landmarks #710 fixed (2026-12-01, cloud).** `world/542-landmark-placement` now holds develop
  and passes: `groundOf` in `src/world/landmarks.ts` judged flatness on terrain alone, without
  `generatedLevel`/`groundLevel`, so the taller mountains slipped through. Rolls in
  `src/data/landmarks.json` retuned (`target / share`) and the house's siteChance 0.23 -> 0.37,
  with two pins in `src/data/content.test.ts`. Those two files are Gameplay's: when #710 comes to
  target develop it needs `scope:cross`. Next: merge develop into #711 and up (#711's save step
  must become v27, `from: 26`, since #662 took v26).
- **Bridges:** #662 merged (save v26); #663 retargeted to develop. #663 -> #681 still need a
  develop merge each and a render check. QA note: `Builder.busy` is not wired in `game.ts`;
  the raise button's integration (#664 and up) should set it.
- **Tunnels step 2a** (spec #721, built on the recommendations in "Direction questions"):
  part 1 merged 2026-12-01 evening (#723, closes #722): a cut stores its floor, save v27.
  Part 2's simulation half merged the same evening (#725, closes #724): `Underground.plan`,
  `Builder.checkDig`/`dig` take a floor 0-3; above 0 nothing is raised and low ground refuses,
  one floor per tile, drags join only their own level, and no portal is made above floor 0.
  2026-12-02: ramps in the simulation (#729, closes #726): `RAMP_LENGTH` 8, stored levels
  0,1,1,2,2,3,3,4 smoothed by `railProfile`, `Underground.planRamp`/`rampAt`,
  `Builder.checkRamp`/`ramp`, back-fill whole or refused, a tile in one ramp at most (QA caught
  crossing ramps sharing a tile; fixed). The floor choice in the toolbar with `[`/`]` is #728
  (closes #727, visible, waits on a render check); the Drill's Ramp mode is #731 (closes #730,
  stacked on #728: drag from a room, Shift for down); glass strengths per floor and open walls
  along ramps are #733 (closes #732, `TunnelGlass.floor`, not yet wired to the Drill's floor).
  2026-12-02 evening: portals and cuts on floors 1-3 (#735, closes #734): a drag on an upper
  floor comes out of a flank with cuts stored at that floor's level and a portal; a floor 0 drag
  refuses a tile cut for another floor; a room a ramp ends on is not back-filled while the ramp
  stands. Invariant tests for step 2a (#737, closes #736, stacked on #735): seeded sequences of
  Drill/Ramp/Raise/Lower/back-fill; they found the last two bugs. Next: wire `TunnelGlass.floor`
  to `BuildController.drillFloor` once #728 and #733 are in, then floor-aware masks and train
  alpha (spec 5, 6 "Mask", 8), all visible.

## For the local run

**Pages for the author (asked 2026-12-06, charter section "A page for the author on each pull
request"):** he wants a page he can open from each pull request that carries a design, a rule
or a behaviour. Start with his two examples, both merged: #721 (tunnels step 2 spec, with its
seven questions) and #725 (the Drill digs on a chosen floor). Then every open pull request of
that kind (#752 three-way switch, #743 line planner, #753, #754, the tunnel, bridge, fuel,
track wear and landmark stacks: one page for a stack is enough, linked from each of its pull
requests). Published pages: none yet.

- **Render checks that unlock a merge at once (green `scope` on the head): #733, #663, #606.**
  Then the rest of the queue. If the preview is declined again, say so in the summary and go on.
- **#753 render check:** lay a short ramp, run a loaded open wagon (coal or stone) over its foot
  and crest, and look that the load stays seated in the wagon.
- **Render checks done 2026-12-05 (local):** landmarks #708 -> #718 PASS (verdict on #708 and
  #718; merge bottom up once Scope runs). #728 PASS. #731: toggle and hint seen, the ramp drag
  not driven (pane limits, see "How the local run works"); still needs a look; low finding: its
  hint shows twice in Ramp mode.
- **#559's measurement:** after #749 merges, run the S3 scene (`tools/perf/`) on the GPU and
  post max/p99 `SimStep.run` on #559; `PERF_PHASES=1` on `scale.perf.mjs` breaks slow ticks down.
- **Scope's `startup_failure`: cause found 2026-12-05 (local).** The run page's annotation:
  "GitHub restricts `pull_request_target` on public repositories by default. To allow the event
  trigger, configure an Actions policy." GitHub enforced this default policy on 2026-12-02. The
  fix is a repository Actions policy (Settings -> Actions -> Policies) allowing
  `pull_request_target`: a security setting, the author's. Steps posted on #707
  (issuecomment-7440003965).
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

- **The preview server for the scheduled local run:** on 2026-12-06 `preview_start` of the
  `supervisor` configuration was declined with nobody at the machine, so no render check ran.
  The author can allow it for the scheduled task (or be at the machine when it runs).
- **Scope: the author must allow `pull_request_target` in Settings -> Actions -> Policies** (cause
  found by the local run 2026-12-05, see "For the local run"; steps on #707). Until then nothing
  merges. Do not change `scope.yml` to `pull_request` as a workaround: it would let a pull request
  change the check that judges it, and `.github/**` is the author's gate anyway.
- **Scope no longer starts (since 2026-12-02 22:48 UTC; still so at 2026-12-05 21:31 UTC, also on #742-#749; author notified again 12-05).** Every `Scope` run
  (`pull_request_target`, main's `.github/workflows/scope.yml`) ends in `startup_failure` with no
  jobs: #690, #691, #692 (re-labelled 12-03 13:33 to re-trigger: same), #738, #739, #740, #741. `main` has not
  changed; `CI`/`check` runs fine. The cause is only visible in the Actions tab or the repository's
  Actions settings, which the cloud cannot reach (`actions/permissions` answers 403 through the
  proxy). No merge into develop is possible until it runs. Author notified 12-03.
- Force-pushing is refused on the local machine. That agrees with the charter, so nothing is
  asked; a mistaken commit is fixed by another commit.
- Cloud runs cannot re-run a failed workflow (`POST .../actions/runs/{id}/rerun-failed-jobs`
  answers 403 "Resource not accessible by integration"). Worked within it by merging develop into
  the branch, which re-runs CI the normal way.

- The local run ran again on 2026-12-05 (render checks: landmarks, #728). The rest of the render
  queue (bridges, fuel, track wear, Maglev, #731, #733) waits on the next local runs.

- **Gate labels for the author:** #751 (lockfile past 13 npm advisories, opened 12-06 00:10 from
  the author's account), #750 (closes #530, a test in `tools/agents`), #744 (closes #348) and #745 (closes #368); the last two change only rule
  texts in AGENTS.md, `.claude/agents/*.md` and CORE.md; they need his `gate:approved`.

## Direction questions

- Three-way switch size (#305/#752, 2026-12-06): the issue said 3x2 for regular and high speed,
  but classes now run n = 2..5. Chosen: `2n-1` wide by `n` deep (Branch 3x2, Main 5x3), narrow
  1x1.
- Tunnels step 2: seven open questions in section "Open questions for the author" of
  `docs/superpowers/specs/2026-12-01-tunnels-step-2-design.md` (#721). Chosen meanwhile: the
  spec's recommendations (floors shown as 1-4, 8-tile straight ramps, no auto-raise above
  floor 0, ship 2a without overlapping floors first, ramps from any room tile, no floors below
  sea level, upper floors as faint outlines). Asked 2026-12-01.

## Bigger developments (for the next summary)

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
- Rare landmarks (#529): #708 merged 12-06; #709 -> #718 passed the render check, wait on Scope; #711 bumps the save.
- Track wear: #647 + #693, green, waits on a render check; #647 bumps the save.
- Three-way switch: geometry #752 (waits on Scope); then #316 (price, junctions), #317 (frames),
  #327 (toolbar).
- Track planner: `planLine` #743 (no wiring); next, once it merges: the drag tool uses it
  (UI/UX, visible), then the three-way switch (#305/#316).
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
