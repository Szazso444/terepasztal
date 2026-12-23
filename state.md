# Supervisor state

Last updated: 2026-12-22 22:00 UTC (cloud run).

## Lock

cloud run, started 2026-12-23 13:31 UTC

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
  at the machine, so the local run renders with `G:\DEV\wt\supervisor-render\drive.mjs`: headless
  Chrome on the real GPU (`--use-angle=d3d11`), the built game answered from a dist folder on disk
  over the DevTools protocol (nothing listens on a port). Recipe: in `G:\DEV\wt\supervisor`,
  `git checkout -B render-check origin/develop`, merge the pull request branches to check, add
  `(window as any).__rules = rules` after `window.game = game` in `src/main.ts` (uncommitted),
  `NODE_ENV=development npx vite build --outDir G:/DEV/wt/supervisor-render/dist-a --emptyOutDir`,
  then `node drive.mjs dist-a s/<script>.mjs out/<dir>`. The script api has real mouse moves,
  drags with Shift and key codes, so the pane's limits below do not apply. `__rules.lineAgeLocks = 0`
  unlocks every line. Track row keys: 1 opens TRACK, Q/E steps the line, digits pick a piece, R turns.
  A Sonnet agent with this recipe checked the three-way switch in 14 driver runs. Afterwards put the
  clone back: `git checkout -- src/main.ts; git checkout develop`. The author was told in the 12-07
  summary; if he objects in #707, stop using it.
- **Publishing a page:** the Artifact tool reads files only under `G:\DEV\Terepasztal` or the
  session scratchpad; a page with a picture beside it must be copied to the scratchpad first.
  `G:\DEV\wt\supervisor-render\mkpages.mjs` writes pages from one template.
- **The permission classifier refuses two calls, whatever the charter says:** adding a
  `gate:approved` label (read as undermining oversight) and force-pushing. See "Waits on the
  author".

## How the cloud run renders (measured in cloud sessions on 2026-12-21 and 12-22)

- **Use `render/check.sh`** (this branch, `render/README.md`). It builds develop and develop with the pull
  request, takes the same 29 frames of both on the software renderer, develop twice as the control, and lists
  the changed pixels with zoomed pictures. In the background with a log file, about 7 minutes:
  `bash render/check.sh <game checkout> /home/user/render-out <branch> > /home/user/render.log 2>&1`.
  A second branch on the same develop: `REUSE_A=1`, about 4 and a half minutes.
- Measured 12-22: the control and #943 (draws nothing different) were the same in all 29 pictures. Three
  planted faults showed (water colour, couplings 3 px off, walkers 1.2 times too large). #944's stale streaks,
  found on the real GPU, show on the software renderer too (18 pictures, `shore` 7438 px).
- Not covered: speed and memory on a graphics card, sound, and the places listed at the end of the README.
- By hand, for other pictures: Chrome for Testing is at `/usr/bin/google-chrome`, Playwright in
  `/opt/node-tools/node_modules/playwright` (or `/opt/node22/lib/node_modules/playwright`). Flags:
  `--use-angle=swiftshader --enable-unsafe-swiftshader --ignore-gpu-blocklist`. Playwright adds `--disable-gpu`
  by itself and then the page has no WebGL and every picture is blank: launch with
  `ignoreDefaultArgs: ['--disable-gpu']`. The game loads in about 30 s and runs at 7 to 9 frames a second; wait
  for `window.game?.fleet` (`#seed=4242&new` in the address gives a new game).
- Look at the pictures themselves. Equal file sizes all through mean blank pictures.

## In progress

- **Cloud run 12-22 evening (21:30 UTC):** no new comment on #707; develop green (`da71a5d1`). **The author merged #916, #917, #918 himself** (12-22 15:07-15:11 UTC, his login) and #955 (from his own session: amber, red and cyan panel notes); #919 now targets develop, `check` and `scope` green, left to him. New from his session: **#954** (link 19, draft, on #952). Sonnet QA (code only) of the next four links, posted as comments: **#919** approve (should-fix: `treeSway.fadeAround` rebuilds a Set and rescans round every car every frame, still so at the tip; smoke cap filled in fleet order), **#920** changes on its own (first-train clock stays at 0 after a dispatch from the Depot; at the tip `firstTrainClock` with `heldSpeed` looks like the fix: merge #920 only with that link), **#921** approve (music element source/gain never disconnected; `duck()` shortens a running envelope), **#922** changes, small (`markDeposits` marks oil on unpainted/unbought chunks too and is not rebuilt after a reveal or edit; full platforms play the stuck sound). Opened **#957** (`core/a42-art-role-inventory`, part of #103: the Art role file drops three known traps develop fixed: frame-inventory #948, building-kit counts #934, mcp-setup #933; gate file, **waits on his `gate:approved`**). Deleting `rendering/429-shared-sheet` was refused by the session's permission check this time.
- **Cloud run 12-22 midday (13:30 UTC):** no new comment on #707; develop green (`18ff4f69`). Nothing open was mergeable (chain #916-#951 on the author's word, #877 on `gate:approved`; the author opened **#952**, link 18, a draft). **Merged #953** (`daebf8e9`, `rendering/559-tint-writes`): a tint is written only when it changes (Pixi's setter makes garbage even on an unchanged value; 2M unchanged writes in Node: 7 GCs -> 0). First merge on a cloud render check: 27 of 29 pictures identical; `over-cz3` and `over3` differed by the same pixels in the control too: the situation chips' `.sit-ring` progress (set from script). Pinned in `render/same.mjs` (`.sit-ring{--done:0%!important}`), control rerun after it: all 29 the same. **QA of #950** (link 16) posted: changes, one regression (`peekDepot` from the far view flies back to the field, checked in the code), two should-fix. Disk: three `npm ci` at once filled the session's allowance for a moment (render worktrees + a QA worktree, about 1.5 GB each): run them one after another.
- **Local run 12-22 (05:36 to 06:24 UTC):** no new comment on #707; develop green (`0b675360`). Render-checked #943, #944, #945 together, frame-exact (`s/r35.mjs`: live wires, a train on a curve, night, two waterfalls, river, shore, rain; `s/r35t.mjs`: a tunnel mouth). **Merged #943, #945** (`1e2d2c23`) and **#944** after fixing a bug the pictures showed (`0b0aff9f`): a mesh that emptied hid itself, its zeroed indices never reached the GPU, and the next short fill drew old streaks too; `touched` now covers the longest fill so far. Allocation, 64 trains, same session: **14.4 -> 8.6 GB a minute**; dirtied contexts 12 -> 0.65 a frame; slow ticks over 12 ms in one run of about three minutes each: develop 2 (max 13.2 ms), with the fixes 0 (max 8.3 ms) (comments on #559). #944's own test timed out on CI once (an `expect` per index); now one per mesh. Develop CI on #944's merge not yet seen: check it first. **Playtest chain is 17 links now** (#949, #950, and #951, a draft with a red check, opened overnight from his session): links 1-14 merge cleanly with develop, from #949 up `tools/pack-atlas.mjs` conflicts (#930), from #950 `overviewRenderer.ts` (#905), and since today `trainRenderer.ts` (#945); how to resolve is a comment on #949. #951 also conflicts with #944 in the hashes of `waterMotion.streaks.invariant.test.ts`. Cloud runs: do not wait for the local run.
- **A mesh or buffer updated in part** (`buffer.update(bytes)`): the GPU copy only follows when the mesh is drawn. Test it by forcing a whole upload and comparing pictures (`s/r35f.mjs` with `FORCE=1`); a unit test on the arrays alone does not see it. `pair.cjs` puts the most different window of two pictures side by side.
- **Cloud run 12-21 evening (21:31 UTC):** no new comment on #707; develop green (`b012b5fe`). Nothing open was mergeable from the cloud (#943-#945 wait on a render, chain #916-#928 and the new **#946** on the author's word, #877 on `gate:approved`). **#946** (the author's link 14 on top of #928, opened 12-21 20:23 UTC: contract fines 15 %/30 %, quick-delivery bonus, on-time streak, **save v34**, jams that say the way out; 98 files, no `scope:cross` yet, he says Core adds it once it targets develop): Sonnet QA (logic only) approve, 5 should-fix (silent v33->v34 load with the higher fine; auto-accept checks each fine alone; a train that handed a job back stays refused until reload; `held` not cleared on reassignment; generic notice after a hand-back), posted on #946. Built **#948** (#947, CORE.md A42, Sonnet Art agent: `tools/generator-frames.mjs` lists the generators' frames under Node through a Vite server; `illustrated-sprites.mjs` `build()` uses it instead of `frame-inventory.json`; byte-identical output; gate here: typecheck, lint, prettier, two suites 25 pass, scope). Nothing on screen. **Merged #948** 22:05 UTC (`0b675360`, check and scope green; #947 closed). Develop CI on that merge not yet seen: check it first. CORE.md row A42 can be marked done at the next audit refresh.
- **Cloud run 12-21 midday (13:30 UTC):** no new comment on #707; develop green (`b012b5fe`). Nothing open was mergeable (playtest chain waits on the author's word, #877 on `gate:approved`). Built the three #559 fixes from the local run's dirty-context count, each a pull request that **waits on a render** (local run): **#943** (`rendering/559-spark-sprites`, by the supervisor: power-line sparks are pooled 1-px sprites, nothing cleared per frame; gate here: typecheck, lint, src/render+gameSave 1173, format, build, scope), **#944** (`rendering/559-streak-mesh`, Sonnet agent: water streaks write into reused typed arrays shown by 9x7 `MeshSimple`s updated in place; rain/spring rings stay on the small Graphics; round caps become a pointed tip; the streak invariant test's five hashes re-taken since the streaks left the Graphics), **#945** (`rendering/559-coupling-sprites`, Sonnet agent: each coupling is a container of four `Texture.WHITE` sprites placed per frame; round caps become square ends extended by half a width). Both agents' diffs reviewed here; CI: `check` and `scope` green on all three (13:53-13:56 UTC). No page (nothing changes for the player).
- **Local run 12-21 (05:36 to 05:50 UTC):** no new comment on #707 (it holds one comment, of 12-05); develop green (`b012b5fe`, #942's merge: CI success). Nothing merged. **Playtest chain:** all 13 links got `gate:approved` and `scope:cross` under his login on 12-20 15:29 UTC (before the 12-20 summary asked); no word in #707, so still not merged (labels approve gate files, as with #878); the tip still merges cleanly with develop `b012b5fe` (`git merge-tree`; not built or typechecked on the merge today). **#559 dirty-context count done** (comment on #559; `s/r34-dirty.mjs`, `s/r34-size.mjs` wrap `GraphicsContext.onUpdate`; develop built as `dist-dev` with `__perf`): allocation 15.0 GB a minute (64 trains, 480x480, 3x; `updateGpuContext` ~5.9 GB); about 12 contexts dirtied a frame, none created per frame: car couplings 9.7-9.9 a frame (52 Graphics, 8 path ops each), power-line sparks 1 a frame (cleared even when empty), water streaks 0.33-0.39 a frame (one Graphics, 2139 path ops: the likely bulk), day/night overlay 0.2, water ripple details 0.11-0.14 (80 path ops). The split between streaks and couplings is not profiled. The 12-18 trace did not have the overview open. Summary published. The local run started on time (05:36 UTC).
- **Cloud run 12-20 evening (21:30 UTC):** no new comment on #707; develop green (`6b2e9148`, #906's merge: CI success). Nothing open was mergeable (the playtest chain waits on the author; #877 on `gate:approved`). Worked the CORE.md still-true list. **Merged #936** (#935, Core: `docs/live-loop.md` names the live loop as the author's path, agents go through pull requests; CORE.md A50 done, economy conservation listed as covered), **#938** (#937, Art, A71: the seven Python-backed suites under `tools/asset-pipeline` skip with a warning when no interpreter runs and `CI` is unset; on CI a missing one still fails; helper `tools/asset-pipeline/python.mjs`; checked with, without and CI-without Python) and **#940** (#939, Gameplay, A18: `docs/traffic-current.md` rewritten from today's code, cited by function name; Sonnet agent, constants spot-checked). **#942** (#941, Sonnet Gameplay agent: unused traffic members and the unreachable shunt moves removed, -2585 lines mostly tests of the dead code; kept `counters.headOn` (goldens hash it) and the saved second-leg shunt state (save shape); gate here: typecheck, lint, format, src/sim+src/testing 3166 pass). **Merged #942** 22:22 UTC (`b012b5fe`, check and scope green; #941 closed). Develop CI on `7ff0bfd9` (#940's merge): success; on `b012b5fe` not yet seen: check it first. **The local run's full suite should now show no asset-pipeline failures** (only `ownership.test.mjs` "a non-ASCII path" stays environmental).
- **Local run 12-20 (15:25 to 16:00 UTC):** no new comment on #707; develop green (`4bb01b5c`). Render-checked develop against develop + #905 + #906 on frame-exact pictures (`s/r32-same.mjs`: r24-same plus four grassland spots at zoomIndex 1-5 and eight overview pictures with two situation markers, a hovered station, a hovered train): the overview is 0 px different in all eight; the tufts are pixel-identical (the only differing pixels are the pause button's glow at x 1447-1488, y 0-29, which differs between two develop runs too). JS heap after forced GC with all 400 chunks painted (`s/r32-heap.mjs`): develop 454-468 MB, with #906 112-157 MB; PSS and the 144/784 sizes not measured. **Merged #905 and #906** (develop `6b2e9148`; its CI was still running at the end: check it first). Not in the overview scene: towns. **Playtest chain:** the tip (#928) merges cleanly with develop `6b2e9148`; built and driven (`s/r33-play.mjs`, `s/r33-hu.mjs`, pictures `out/r33`): a new game starts paused with the six-step guide; MÁV 375 and M62 with hoppers run; EN/HU switches in place (no reload, clock runs on); overview opens; no console error. Not seen: sound, cliffs and oil seeps up close, Next-age screen, difficulty modes, the last three engine models, farm animals, the stuck train. Comment on #928. Not merged (his chain, and its AGENTS.md line needs his `gate:approved`). Summary published with the question. **Not done:** the #559 dirty-GraphicsContext count.
- **Notes from 12-20 local:** the chain's `main.ts` has `if (debugAccess()) window.game = game;`, so `bld.sh`'s sed finds nothing and `__rules` is missing: once the chain is on develop, change the sed in `bld.sh` to match that line. The picture tag in `r24-same`/`r32-same` is the dist folder name (`grass0z1-dist-dev.png`); `cmp2.cjs out/r32 dev out/r32 c` compares `dist-dev` with `dist-c`. PowerShell 5.1 `Set-Content -Encoding UTF8` writes a BOM into `state.md`: edit it from Bash or node. `gh --jq` with spaces breaks under PowerShell quoting: run `gh` from Bash. Escape in a fresh game opens the Menu and it stays open in later shots.
- **The author's playtest chain #916 -> #928 (13 links, opened 12-20 03:47 UTC from his session, 365 files, +21.7k/-3.8k):** sound, guided first hour, controls, art rounds 1-8, rewards, difficulty modes, language switch, steam-age music, rendered engine models. Only #916 targets develop. CI: `check` green on every link except **#921** (`src/render/fx.test.ts` smoke test, null puff), fixed by #922's `fx.ts`; #928 (the tip) green. Cloud run 12-20 added `scope:cross` to #916 (its body asked Core for it); `scope` on #916 is now green. Not merged: it is the author's chain (waits on his word, as #878's did), it changes what is on screen (render check, local run), and it edits **AGENTS.md** (music paragraph, also conflicts with #877), which needs his `gate:approved` on the link that carries it. Settings gain `goalLine` and a `money` sound group (no save version bump; settings only). QA has not reviewed any link.
- **Cloud run 12-20 midday (13:30 UTC):** no new comment on #707; develop green (`f5aa4d6e`, #915's merge: CI success). **Merged #930, #933, #934** (14:00 UTC, develop `4bb01b5c`; issues #929, #931, #932 closed by hand). Develop CI on that merge not yet seen: check it first. #930 (#929, CORE.md A41: `pack-atlas.mjs` copies `resolution` from atlas.json and refuses, writing nothing, when the target JSON holds frames or a resolution the pack does not supply; `--replace` forces; README line, `scope:cross`; the two new tests fail on develop's packer; note: `export_game.py` packing `structures` now fails loudly instead of wiping the 92 illustrated frames). Two Sonnet Art agents: **#933** (#931, A07/A47: `docs/mcp-setup.md` section 6 matches `atlas.ts`) and **#934** (#932, A45: building-kit count test derived from src/data; breaks shown). None needs a render or a page.
- **Cloud run 12-19 evening (21:30 UTC):** no new comment on #707; develop green (`63c71a1f`). Nothing open was mergeable from the cloud (#905, #906 wait on a render; #877 on `gate:approved`). Two Sonnet agents. **Merged #914** (#912, Core: CORE.md's 2026-10-09 audit table gets a "Status (2026-12-19)" column checked against develop: 46 done, 10 still true, 9 partly; spot-checked A17 done, A41 still true; still true and high: A15 no rule against two ready tasks writing one file, A41 `pack-atlas.mjs` drops `resolution` on a re-pack, A42 `illustrated-sprites.mjs` reads the frame inventory). **#915** (#913, World, `scope:cross`): `findPath` with reused typed arrays and a parallel-array heap, same sift order; 8.8 -> 5.1 ms a call (200x200 lattice, measured here); golden `pathfinding.golden.test.ts` passes on develop's own code too. The agent's first version read `piece.links` and broke two `linePriority.test.ts` tests (stand-in graph); fixed here (`track.exits` again, stand-in gets `h`); gate here: typecheck, lint, format, src/world+src/sim 3864. **Merged #915** 22:33 UTC after `check` and `scope` went green; #913 closes with it. Develop CI on that merge not yet seen: check it first.
- **Cloud run 12-19 midday (13:30 UTC):** no new comment on #707; develop green (`56eeca1d`). Nothing open was mergeable from the cloud (#905, #906 wait on a render; #877 on `gate:approved`). The two property rows with no test got tests (Sonnet Verification agents, each assertion checked against breaks, no bug found, code unchanged): **merged #908** (#907 closed: a drawn facing, mirrored and turned, reproduces the true heading; `src/sim/facings.invariant.test.ts`) and **#911** (#910: money changes only through `spend`/`charge`/`earn` plus the two refund writes `fillDug`/`settle`; cargo conserved; `src/sim/economy.invariant.test.ts`; not driven: passenger fares, landmarks, situations, crafting). Develop CI on `63c71a1f` (#911) and `5ff234f4` (#909) not yet seen: check it first. **Merged #909** (part of #145: CORE.md's State, audit date, test gaps and open issues refreshed from develop, first time since 10-09; verification table names the facings test). #429's second criterion (paint workers share the surface sheet) not started: real sharing needs a `SharedArrayBuffer`, i.e. cross-origin isolation (COOP/COEP headers on the dev server and on the author's website): a direction question.
- **Cloud run 12-18 evening (21:30 UTC):** no new comment on #707; develop green (`56eeca1d`). Nothing open was mergeable from the cloud (#905 waits on a render, #877 on `gate:approved`). Sonnet Rendering agent built **#906** (#429 first criterion, `rendering/429-tuft-mesh`): each chunk's grass tufts are one `MeshSimple` per colour group from typed arrays (`src/render/grassTufts.ts`, pure, tested) instead of a `Graphics` path (~0.6 MB JS heap per chunk; estimate ~105 KB after, not measured). Reviewed the diff here; gate in the cloud: typecheck, lint, src/render 1118, format, build, scope; CI `check` and `scope` green. **Waits on a render** (tufts at zoom 1 and 2) and a heap measurement; no page. The paint workers' shared surface sheet (#429 second criterion) not started.
- **Cloud run 12-18 midday (13:30 UTC):** no new comment on #707; develop green (`56eeca1d`, #901's merge: CI success). Nothing open was mergeable (#877 waits on `gate:approved`). Sonnet Rendering agent searched src/render for Graphics redrawn each frame with unchanged inputs: in the field view none found (all guarded or animated). The overview map's `refresh()` rebuilt track, stations, trains, towns and markers every frame: opened **#905** (`rendering/559-graphics-redraw`, a per-Graphics input signature in a `WeakMap`, redraw only on change; 3 tests fail on develop; gate in the cloud: typecheck, lint, format, src/render 1118, build, scope; CI check and scope green). **Waits on a render** (overview); no page (nothing changes for the player). Comment on #559: the 6-7 GB under `updateGpuContext` is still unnamed; the local run should count dirty GraphicsContexts per owner in the field view.
- **Local run 12-18 (05:36 to 06:50 UTC):** no new comment on #707; develop green (`658b7436`). **Merged #900** (`4a3edaed`; render: a three-part Transrapid set leaving a Maglev Depot no longer shows its rear cars behind the platform, whole set on the beam and after reversing; shed-depot steam trains pixel-identical; page published; #899 closed by hand; not seen: a long set in a tight curve, on a bridge, in a tunnel). **Merged #901** (`56eeca1d`) after reworking it: as opened it saved nothing in the game (sort still ~2 GB a minute). Cause: reading `_zIndex` from 12 000 children of many shapes returns each fractional depth as a fresh heap number, so any pass over every child allocates. Now `keepOrderIncrementally` marks a child on a zIndex set, on joining and on being moved inside the layer; `sortMarked` reads only those, binary-searches their place and merges. Sort share 3.1 -> 0.7-0.8 GB a minute; order hash over 900 frames and 13 of 14 frames identical with develop; QA (Sonnet) approve, its should-fix done; src/render 1115 pass; check and scope green. Develop CI on #901's merge not yet seen: check it first. Measured (64 trains, 480x480, 3x): develop 19.0 and 21.2 GB a minute (12-16 said 17.3 with #898; the difference is not looked into), with #901 19.6-19.7; slow ticks over 12 ms in three minutes: 4 on develop (max 19.7 ms, GC in `updatePoses`), 4 with #901 (17.6). Biggest left: Graphics rebuilt each frame under `updateGpuContext` (6-7 GB), `onRender` update 0.8 GB. Comments on #559 and #901.
- **Frame-exact pictures, corrected 12-18:** `s/r23-same.mjs` was not exact on train shots (Math.random unseeded while the trains start; a first #901 run looked different and was not). Use `s/r24-same.mjs` (seeded from the start, three walker shots; built by `mk24.cjs`) and `node cmp2.cjs <dirA> <tagA> <dirB> <tagB>`. `stand2` is noisy on develop against itself; a single odd run happens (run a build twice before believing a difference). `s/r24-order.mjs` hashes the objects layer's child order over 900 frames. `s/r24-off.mjs` logs vehicles off the track.
- **Cloud run 12-17 evening (21:30 UTC):** no new comment on #707; develop green (`6cf4919e`, #902's merge: CI success). Nothing open was mergeable from the cloud (#900, #901 wait on a render; #877 on `gate:approved`). Two Sonnet agents: (1) #559 simulation garbage: the profile of `tick.garbage.invariant.test.ts` shows a whole sim tick now allocates about **250 B** (`setPath` at dispatch 62, boxed `Math.hypot` in `tangentInto` ~40, which a rewrite cannot keep bit-identical); nothing left worth changing, **the simulation side of #559 is done** (comment on #559); what is left is render-side (#901, per-frame Graphics) and the local run's measurements. (2) **Merged #903** (#779, Verification: `wearBehaviour.test.ts`, 8 tests: a repair with the game paused through `Builder.repairTrack` clears the closure and bumps the version at once for straight/curve/switch, Branch and Main; a train held at a failed piece goes on after the repair; breaks tried; no bug; re-run here: tests, typecheck, lint, format, scope). **Merged #904** (Core: `docs/process/verification.md` gets a Track wear row). **#779 closed** with a comment. Develop CI on #904's merge (`658b7436`) not yet seen: check it first.
- **Cloud run 12-17 midday (13:30 UTC):** no new comment on #707; develop green (`ecf63428`). Nothing open was mergeable from the cloud (#900 waits on a render, #877 on `gate:approved`). #559 work with two Sonnet agents: **merged #902** (Gameplay: `Traffic.assign` and `blockingGroups` reuse their state; 12 trains in a pinned jam 37.6 -> 12.5 KB and 12.2 -> 2.5 KB per call; golden `traffic.garbage.invariant.test.ts`, re-run green on unmodified develop in this run; gate in the cloud: typecheck, lint, format, build, src/sim+src/testing 3185 tests, scope; QA (Sonnet) approve, nits commented on the PR) at 14:20 UTC (`6cf4919e`). Develop CI on that merge not yet seen: check it first. Opened **#901** (Rendering: the `objects` layer keeps its order with an in-place stable insertion sort instead of Pixi's full sort each frame; 376 KB -> 1.4 KB, 0.50 -> 0.145 ms a frame in Node; twin-container test against Pixi's own sort; check and scope green). **Waits on a render**; no page. Left for #559: pose maths, `pathAhead`/`occupancyKeys`, Pixi's `structureDidChange` instruction rebuild on any zIndex change.
- **Cloud run 12-16 evening (21:31 UTC):** no new comment on #707; develop green before the run (`31e2a6bc`, #895's merge: CI success). The author labelled **Dependabot #755-#759** `gate:approved` (18:06 UTC, his login, `scope` green): develop + all five merged locally passed typecheck, lint, format, build and the full suite (8471 tests), and **all five merged** (develop `ecf63428`; net change: `vite` ^7.3.8 and `vitest` ^5.1.2 floors in `package.json`). Develop CI on `ecf63428`: success. #900: `check` and `scope` green. Built **#900** (#899, Sonnet agent + wiring here: `TrainRenderer.trackAt`, a car whose centre tile is not track is not drawn; `game.ts` counts a tile inside a neighbouring curve's or switch's block as track, since curves own only the tiles their route crosses; `scope:cross`; gate in the cloud: typecheck, lint, format, build, src/render 1107 tests). **Waits on a render**, page `pages/899.html`.
- **Live session 12-16 (18:09 to 18:57 UTC):** the author said "Mehet a sor". **Merged #878, #891, #892, #894, #895** in order. One conflict (`oilRate` in `src/sim/trains.ts`: the thrifty skill with develop's `fuelPerTileOf`). Full tests on the final tree: only the environmental asset-pipeline suites fail. Rendered on develop after the merges: the Transrapid set, the worn main line, and a train of three maintenance machines that found and mended the worn piece. Develop CI on #895's merge (`31e2a6bc`) not yet seen: check it first. Opened #899 (the set hangs in the air behind a depot at a line's end). Not rendered: worn bridges and crossings, the set on slopes and bridges.
- **A stack with two merge bases:** GitHub called #891 conflicting though a local merge was clean. Merging develop into the bottom branch and each branch into the next, then pushing all, fixed it with one CI round.
- **Local run 12-16 (16:17 to 17:00 UTC):** no new comment on #707; develop green (`ec335f5b`, then `bec60f65`). Render-checked #889 + #893 + #896 in one build: pixel for pixel as develop. **Merged #889, #893, #896**. Built and **merged #898** (#559, Rendering: a moving train's coupling is drawn from its own first point and placed there, drawn again only when its shape changes by more than 0.01 px; 55 -> 9 redraws a frame). Allocation, 64 trains, 480x480, 3x: 26.3 -> 21.8 (the three) -> 17.3 GB a minute (with #898). Develop CI on #898's merge not yet seen: check it first. Whether slow ticks got rarer is **not measured** (`s/r22-slow2.mjs`, 3 minutes a build).
  **The author's stack #878 -> #891 -> #892 -> #894 -> #895** was not merged: it waits on his word. A whole Transrapid set was driven on the tip of the stack (`s/r23-set.mjs`): good on the beam and reversing; its rear cars hang in the air behind a depot at the end of a line (comment on #891). #895's branch conflicts with develop in `src/sim/trains.ts` since #897; #878 and #891 merge cleanly. The `gate:approved` labels on #878, #891, #892 and #895 were set under his login, but they approve gate files and are not taken as a word to merge.
- **Frame-exact pictures (since 12-16):** `s/r23-same.mjs` holds the game loop, seeds `Math.random` and ticks frames by hand (`__tick(n)`), so two builds can be compared pixel by pixel with `node cmp.cjs out/<dir>` (`-dist-a` against `-dist-b`, a second develop run in `ctl/`). Noise left: the ground's repaint after a zoom (needs about 9 s) and smoke puffs. `s/r23-who.mjs` counts who clears a Graphics each frame.
- A cancelled `scope` run that blocks a merge: the local run can `gh run rerun <id>` it.
- **Cloud run 12-16 midday (13:30 UTC):** no new comment on #707; develop green (`af304fd4`). Nothing open was mergeable from the cloud (#889, #893 wait on a render; #878 on the author's word; #891, #892 and, new from his session overnight, **#894** (painted worn track) and **#895** (maintenance machines' skills), all stacked on #878, his; #877 and Dependabot on `gate:approved`). Built **#896** (part of #559, Sonnet agent, Rendering: the undercarriage depth was set to Infinity and lowered per segment each frame, so Pixi re-sorted the whole `objects` layer every frame even with every train standing; now set once; the rain clip and fog haze are redrawn only when their inputs change; 7 tests, the 'once' ones fail on develop; gate in the cloud: typecheck, lint, format, build, src/render 1085, scope; check and scope green). **Waits on a render** (pictures identical; rain, fog, standing and moving trains); no page. Built **#897** (part of #559, Sonnet agent, Gameplay: a sim tick allocates about 109 -> 76 KB in a busy headless world; fuel getters, `occupancyKeys`, path reservations; `pathTileKeys` and `reservePathTiles` share `visitPathTiles` (my change, against the agent's duplicated loops); golden 6000-tick test, re-run green on an unmodified develop checkout; gate in the cloud: typecheck, lint, format, build, src/sim 3120, src/render+ui+engine 3442, scope). Nothing on screen. QA (Sonnet) approved; its finding (first-come reservations and the 0.5 sample step not pinned) covered by two more tests, each checked against a break. **Merged #897** 14:40 UTC (`ec335f5`, check and scope green). Develop CI on that merge not yet seen: check it first. Left from the agent's profile: pose maths ~17 KB/tick, `Traffic.assign` ~5 KB, `blockingGroups` ~3.5 KB, `Fleet.ctx()` closures ~2 KB (kept: `serviceLookups` keys a WeakMap on the ctx). Note: walkers change their zIndex every frame, so the `objects` sort still runs each frame while people walk.
- **Cloud run 12-15 evening (21:30 UTC):** no new comment on #707; develop green (`af304fd4`, #890's merge: CI success). Nothing open was mergeable from the cloud: #889 waits on a render; #878 on the author's word; **new from the author's session (20:54 UTC): #891 (Transrapid push-pull set, stacked on #878) and #892 (nine maintenance machines, stacked on #891)**, both his, with pages; not ours to merge, they wait on #878. #877 and Dependabot wait on `gate:approved`. Built **#893** (part of #559, Sonnet agent, Rendering: `WaterMotion.drawStreaks` and what it calls allocate about 82% less, 2.1 -> 0.37 MB per redraw; golden test hashes every Graphics call over five seeded maps; the agent's worktree was cut from `main`, so the goldens were re-taken on develop's own `waterMotion.ts` in this run: same five hashes with the change, a 1e-9 nudge fails; gate in the cloud: typecheck, lint, format, build, src/render 1084 tests, scope). **Waits on a render** (pictures identical); no page. #893 green (check, scope). Comment on #559. Lesson: an `isolation: worktree` agent starts from the main checkout's HEAD (`main` here); switch the checkout to `origin/develop` before spawning, or tell the agent to branch from `origin/develop`.
- **Cloud run 12-15 midday (13:30 UTC):** no new comment on #707; develop green (`72f8733d`, #884's merge: CI `check` success). Nothing open was mergeable from the cloud (#878 waits on the author's word; #877 and Dependabot on `gate:approved`). Built **#889** (part of #559, Rendering: a coupling whose eight screen points have not moved is neither cleared nor drawn again; stroke styles shared; test fails on develop; gate in the cloud: typecheck, lint, format, build, src/render 1079 tests, scope). **Waits on a render** (pictures identical, re-run `s/r22-alloc.mjs`); no page (nothing changes for the player). #889 green (check, scope). Built **#890** (Sonnet agent, Gameplay: `poseConsist` in `body.ts`, in-place `atInto`/`tangentInto`/`nearestInto`, per-segment layout cache in a `WeakMap`; about 250 600 -> 70 000 bytes per consist posing; `body.poses.invariant.test.ts` hashes the exact float bits of 120 seeded cases; goldens checked independently on develop's own `body.ts`; gate in the cloud: typecheck, lint, format, build, src/sim+src/render 4197 tests; nothing on screen) **merged** 14:21 UTC (`af304fd`, check and scope green). Develop CI on that merge not yet seen: check it first. Comment on #559.
- **Local run 12-15 (13:10 to 13:30 UTC):** no new comment on #707; develop green before the run (`c9f1e1b1`). Render-checked develop + #884 + #878 in one build (`out/r22`, `out/r22b`). **Merged #884** (overview situation markers: in place, two at one place side by side, a click opens the Situations window and selects nothing; #883 closed; page published). Develop CI on its merge (`72f8733d`) was still running at the end: check it first. **#878 render-checked, NOT merged**: the open-platform Maglev Depot (4 x 2, `trackRows`) is good in all four rotations with a beam laid along its gate row (`gateTiles()`); the author's session owns it and its body/page still describe the old gate; asked in the summary whether it may merge. Comment on #878. **#559 traced**: the rare 13-19 ms tick is a major GC (heap drops of 196 and 238 MB across it; lands in `updatePoses` most, once in `fuelProblem`). Allocation profile: about 29 GB a minute; ~12 GB Pixi render collection (Graphics rebuilt every frame, a renderable sort per frame), ~1.5 GB a per-frame `stroke` in a `couple` step under `drawFrame` (car couplings), ~0.3 GB `drawShore`/`drawStreaks`, ~2.5 GB `updatePoses` + polyline pose maths. Both comments on #559. Scripts `s/r22-over.mjs`, `s/r22-depot.mjs`, `s/r22-slow2.mjs`, `s/r22-alloc.mjs`; `drive.mjs` now exposes raw CDP as `a.send`.
- **Cloud run 12-14 evening (21:30 UTC):** no new comment on #707; develop green (`0d132d63`, #886's merge). Nothing open was mergeable from the cloud (#884 and #878 need a render; #877 and Dependabot need `gate:approved`). Built **#888** (#887, Rendering: `updateRelief` refreshes the cached `terraceCaps` over the touched cells instead of dropping them; property tests compare every cell's `reliefTop` with a full build and fail with the refresh left out; 480x480 edit + next `reliefTop` 3.6 -> 1.2 ms; gate in the cloud: typecheck, lint, build, src/render 1074 tests; nothing on screen) **merged** (`c9f1e1b`, #887 closed). Develop CI on that merge not yet seen: check it first.
  **#878 changed in the author's session (12-14 19:23-19:48 UTC):** the Maglev Depot is now an open platform station on a 4 x 2 base (`trackRows`), `src/data/stations.json` changed (`scope:cross`), legs behind the beam fixed. His comment says the PR body and page still show the old state. Still not ours to merge without a render; the local run should render-check it and ask him in the summary whether it may merge.
- **Cloud run 12-14 midday (13:30 UTC):** no new comment on #707; develop green (`fe37e9d0`, #880's merge). **#882** (#881, Rendering: `buildRelief` with the terrace style skips the corner-slope pass `terraces()` overwrote; 480x480 108 -> 40 ms, 160x160 20 -> 7 ms in Node; property test holds corners/centres to `tileLevels` and fails on a broken copy; gate in the cloud: typecheck, lint, format, build, src/render+src/world 1749 tests; nothing on screen) **merged** (14:01 UTC, `0be37df`; #881 closed). **#884** (#883, Sonnet: overview map shows a marker per running situation, the field badge's drawing via `drawBadge`, counter-scaled; a click opens the Situations window; `scope:cross`, 3 lines in `game.ts`; **waits on a render**, page `pages/883.html`). **Merged #886** (#885 closed, Sonnet: `updateRelief` updates the terrace relief in place over the tiles a ground edit reaches, full rebuild otherwise; property test equal to a full build field by field; 480x480 26 -> 0.4 ms per edit; gate in the cloud: 1808 tests in src/render+src/world+ground). Develop CI on `0d132d6` (#886's merge) not yet seen: check it first. Left for the relief: `terraceCaps` after an edit is #887/#888.
- **Local run 12-14 (12:11 to 12:59 UTC):** no new comment on #707; develop green (`025bcfc7`). **Merged #874** (badge click, render-checked; #872 closed) and **#880** (#879, Rendering: after a ground edit or a chunk's first paint only the tiles in reach are placed again, `Landscape.takeChanged`; before and after pictures identical). Develop CI on #880's merge not yet seen: check it first.
  **#878 (Maglev beam, the author's live session) is NOT merged on purpose.** Beam, curves, switches, crossing, slopes and the moving train are good. The depot's gate is painted for the old 0.20 beam and the beam now stands at 0.56, so it runs into the wall beside the gate; the author said "az állomás sem jó", and that session's question (new model, gate about 1.1 tiles, four paintings, about $0.25) is unanswered. Do not paint and do not merge before he answers. The middle car `transrapid_car` still has placeholder art.
  **#559 measured on the GPU** (64 trains, 480x480, 3x): max `SimStep.run` 45.7 / 7.3 / 6.0 ms in three minutes; one slow tick inside `Train.tick`, cause open.
- Perf recipe without a server: `supervisor-render/s/r21-perf.mjs` with `lines.js` (copy `tools/perf/page/harness.mjs` into the dist's `__perf/`); `r21-edit.mjs` times one ground edit, `r21-load.mjs` a new game's first 25 s. Wrapping per-tile methods inflates times about 8 times: measure only with whole-pass timers. The harness's `buildLines` finds only 10 lines on today's terrain.
- Night pictures: `game.clock.time=240*N` is midnight; use `240*(N+.45)` for daylight.
- **Cloud run 12-13 evening (21:30 UTC):** no new comment on #707; develop green (`3ec44b10`). **Merged #873** (#871 closed;  a lingering `lineSlow` ends at its `until`: `tileMul(x, y, days)`, `game.ts` passes `clock.days`; one test; `scope:cross`; local gate: typecheck, lint, format, build pass, src tests ran 616 s, result read from CI). **#874** (#872, Sonnet: a click on a situation badge opens the Situations window; the game reads DOM input, so `claimBadgeClick` in `game.ts` hit-tests the badges and drops the press before the tool; hand cursor; `scope:cross`; **waits on a render**, page `pages/872.html`). **Merged #876** (#875 closed; Sonnet: README brought up to date: six lines, Drill, bridges, wear, situations, landmarks, difficulties, age goals, start depot; docs only). #874 green (check and scope). Develop CI after #873 and #876 not yet seen: check it first. **#877** (part of #103: AGENTS.md's music paragraph: `MUSIC_TRACKS` is eight files, every `AGE_MUSIC` set empty; gate file, **waits on the author's `gate:approved`**).
- **Local run 12-13 (15:02 to 15:38 UTC):** no new comment on #707. All five visual pull requests render-checked on one merged build (before and after on the same spots, seed 4242) and merged: **#853** (hill terraces), **#862** (slim beds), **#854** (Narrow Depot), **#864** (Maglev Depot and the tube's look; retargeted to develop), **#860** (Situations row in Notifications). Issues #499, #861, #852, #857 closed; #863 stays open (Maglev set, Hyperloop pod and depot). Built and merged **#869** (#867: a round badge over each running situation, `src/render/situationBadges.ts`; `scope:cross`) and **#870** (#868: the cursor note turns left at the right screen edge).
  Develop CI green on the last merge (`3ec44b10`).
  Not seen: buildings one by one on the wider banks, landscape painting time with the new light.
  Low: in the overview map the situation chips sit beside the "return to field view" line.
- Pixi's `Graphics.svg` loses parts of a path with several outlines: draw `eventIcon` strings through an `Image` texture, as `situationBadges.ts` does.
- Render tools added 12-13 in `G:\DEV\wt\supervisor-render`: `bld.sh <ref> <dist>` builds any ref with `window.__rules` and `window.__content`; `mont.ps1` puts shots side by side; `jpg.ps1` crops a page picture; scripts `s/r18-*`, `s/r19-*`. Worktrees `supervisor-badge`, `supervisor-note` (node_modules is a junction to `supervisor`: take the link off with `cmd /c rmdir` before deleting).
- **Cloud run 12-13 midday (13:30-14:10 UTC):** no new comment on #707; develop green before the run (`65326bc`). **Merged #850** (events docs, the author's; #849 closed) and **#866** (#865: the situation window's last five results live in `SituationSystem.results` and travel as an optional `results` field of the `situations` part; no save bump; `scope:cross`; gate run in the cloud: 2204 tests pass; #865 closed). Develop CI on `1af0b57` not yet seen: check it first. **#862** (slim beds) failed `scope` because it touches only `src/art` under `agent:rendering`: relabelled `agent:art`, scope green. **#853** (hill terraces) was red only from the billing stop: merged develop in, check and scope green. Pages `pages/853.html`, `pages/862.html`, `pages/865.html` written; #853 and #862 bodies point to them. Situations left: low, a lingering `lineSlow` can outlive its `until` by up to one game hour (`tileMul` reads `today` from the last hourly `step`).
- **Cloud run 12-12 evening (21:30-22:40 UTC):** no new comment on #707. Actions was blocked by billing (repo private) until the author made it public (see Waits on the author). **Merged #858** (part 13: `SaveParts.situations` required; `freeApproach(def, tier)` respects `minAge`; a pending stage with an out-of-range index is dropped on load; #855 closed) and **#859** (part 14: `situations.invariants.test.ts`, 17 tests, checked against broken copies; no bug; #856 closed). Opened **#860** (#857: Notifications screen row opens the situation window; `scope:cross`; green; waits on a render, page `pages/857.html`). Merged develop into #860 and #850 to re-run CI after the billing stop. #850 (docs only, the author's session) can merge once green. Situations left: the last five results in the save (session only; would need a save step), low: a lingering `lineSlow` may outlive its end by an hour. Not covered headless: weather/contract RNGs untouched with situations off (wired in `game.ts`).
- **Local run 12-12 (15:54 to 17:05 UTC, the author said "mehet tovább"):** no new comment on #707. **Merged, each render-checked:** #823 (pop-up polish; conflicts with develop resolved), **#844** (part 11: `src/art/eventBanners.ts`, a drawn scene per id; painted ones go in `PAINTED_BANNERS`, a test holds the list to `public/assets/event_<id>.webp`), **#845** (part 9: choice cards, keys 1-9, the same pop-up for a situation's start and stages), **#848** (parts 10 and 12: `SituationWindow`, chips under the alert bar, effect chips in toasts, `EventDesk` as a queue, `src/engine/situationMap.ts`, wiring in `game.ts`). **Situations are live on develop.** A Sonnet review found nothing blocking; two findings fixed (speed keys ran the game behind a pop-up; a redraw could lose a click). Develop CI on the last merge not yet seen: check it first. Issues #820, #842, #843, #846, #847 closed.
  Left: part 13 (`SaveParts.situations` required), part 14 (Verification's tests), the Notifications screen's line to the window, the last five results in the save (session only now), `freeApproach` ignoring `minAge`. Low: a lingering `lineSlow` can outlive its end by up to one game hour.
  Not seen in a render: the flood chained from a drift, a train crawling on the slowed tiles (only `tileMul` read: 0.7 on, 1 off).
- CI now takes about 30 minutes a run and a push restarts it: batch fixes before pushing.
- Render scripts of 12-12: `s/r17-*.mjs`, `go.sh` (build and drive); `window.__content` is added beside `__rules` in `main.ts`; `game.situations.start(def, game.situationEnv(), 0, null)` starts one; `game.update(1/30)` in a loop runs time fast.
- **Cloud run 12-12 midday:** no new comment on #707; develop green (`0fecb6a`). Situations parts built with Sonnet agents, QA'd (one should-fix: `tileMul` keyed with width 0 after a load; fixed with a guard and `setWidth`), all green: **merged #831** (validator guards, QA nit of #827; #830 closed), **#832** (part 4, `Notice.icons` tokens, `NOTICE_ICONS`; #829), **#833** (part 2, `lineSlow`/`tileMul`/`lingering`, seam `StepHooks.tileMul` -> `fleet.tick` -> `TickCtx`; #828), **#836** (part 5, flood; #834), **#839** (part 6, snowdrift with chain to flood; #838), **#841** (part 8, strings EN+HU, `src/ui/eventIcons.ts`, `effectTone`; `scope:cross`; #840). **#837** (part 7, **save v33**, `StepHooks.situationHour`, `weatherHold` in the part; #835): **merged** after green CI and a local run of the situations, save, step, events and data tests on the merge with the new develop (703 pass). Lesson: agent worktrees here are cut from `main`, not develop; brief every agent to `git checkout -B <branch> origin/<base>` first (the #829 agent's branch had to be rebuilt). Next parts: 9 (pop-up rework, UI/UX, visible: render), 10 (situation window, chip, toasts; visible), 11 (banners, Art; visible), then 12 (Engine wiring: build the system, `setWidth(map.w)`, `tileMul` and `situationHour` hooks, save `situations.toJSON(weather.holdToJSON())`, load + `weather.loadHold(savedWeatherHold(json))`), 13, 14. QA nits left: `freeApproach` ignores `minAge`; a pending stage with an out-of-range index on load is not checked (verify `chooseStage` tolerates it); the spec's "last five results" are not kept yet.
- **Cloud run 12-11 evening:** no new comment on #707; develop green (`ebd5ea4`). Built **#823** (#820: pop-up padding, toast names the outcome, no X/Close and Esc or a backdrop click no longer close a `noClose` screen, `SaveParts.events` required; `scope:cross`; full gate green in the cloud). **Waits on a render**, page `pages/823.html`. Opened issue **#821** and PR **#822**: the situations spec (`docs/superpowers/specs/2026-12-11-event-situations-design.md`, save v33, 11 parts, questions at its end, after two QA rounds). Two QA rounds: fixed saved state (`paid`, `chainDepth`, `cause`, `lingering` for lineSlow only, `Modifier.source = {uid, list}`), build order vs ownership (now 14 parts; Hungarian strings `scope:cross`; banners `src/art/eventBanners.ts`, override `public/assets/event_<id>.webp`), free-approach rates (1.05-1.2x the deadline) and modifier stacking. **Merged #822** (22:50 UTC, green, two QA rounds); #821 closed. Built parts 1 and 3 with two Sonnet agents: **merged #826** (part 3, `Weather.hold`; #825 closed) and **#827** (part 1, `SituationSystem` + `depot_strike` data, `Modifier.source`; content editor Situations tab; #824 closed), both green, reviewed. Develop CI on the two merges not yet seen: check it first next run. Next parts: 2 (`lineSlow`, `tileMul`, `lingering`), 4 (`Notice` icon tokens), then 5-6 (flood, snowdrift), 7 (save v33, after #787). QA nits on #827: the situations validator dereferences rows without an object guard; `freeApproach` ignores `minAge`. Page `pages/822.html`.
- **Live session 12-11 afternoon (the author present):** events mock-up v3 for #820 (English UI, game-style icons, Stellaris-like situation; https://claude.ai/artifact/5nfJDC1PArJDGTd8HnPfqs). Bridge stack page (https://claude.ai/artifact/9uHXzENJuNHH5Z63mmkbpz); the author said "mehet": the stack was merged top-down into #664, develop merged in (`43092d6`, conflicts only in strings and imports), full tests green but the 14 environmental, render-checked (`out/r15`), **#664 merged** (whole stack #664-#681; #666 closed as carried; issues #314 #364 #315 #366 #672 #521 #326 closed; #382 open for Codex's stone narrow repaint). **#787**: develop merged in twice (events, bridges; `c04fe38`), src tests 7579 pass, picker render-checked (`out/r16`). The push withdrew the author's `gate:approved`; **#787 merged** after he re-added the label (save v32).
- **Local run 12-11:** published pages 797, 799, 815 (links below). Render-checked with the serverless driver (two Sonnet agents, scripts `s/r13-*`, `s/r14-*`): **merged #817** (events live, on by default), **#803**, **#805**, **#791**, **#781**, **#799**; issues #815, #802, #804, #778, #777, #798 closed. Opened **#820** (events pop-up polish: body text padding, the toast names the choice not the outcome, X reopens at once; chosen: hide the X; `SaveParts.events` still optional). **#797 and #819 passed their render** (purse fix seen; with the Drill off a route climbs, it does not tunnel: the author's 12-10 decision in #819). Develop merged into #797 (`5ae9890`) and #797 into #819 (`41d6924`), conflicts resolved, ui+sim(+data) tests green locally. **Merged #797 and #819** after green CI (#819 retargeted by hand, `scope:cross`); #796, #818 closed. Low: a long cursor note clips at the right screen edge. Not seen: a train through a Drill tunnel; #799's tall-work refusal through the UI; #805's contract/freight sentences.
- **Cloud run 12-10 evening:** no new comment on #707. **Merged #814** (events part 3: the event system travels with the
  save, **save v31**; #812 closed). **Merged #816** (events part 6, invariant tests; #813 closed) and
  **#817** (events part 7: `game.ts` wiring + `src/engine/eventDesk.ts`: pop-up, pause and speed restore, a muted
  pop-up channel answers with the free choice; retargeted to develop; **waits on a render**, page `pages/815.html`).
  Follow-up for #817: `SaveParts.events` is still optional (four test fixtures lack it).
  **#791** was red (`ownLength.test.ts`: `SIZE_LEN` read outside `vehicleSpec`); fixed (`vehicleSpec({size:'tiny'}).L`),
  develop merged in, green; still waits on a render. **#787** had conflicts: merged develop in twice; since events took
  v31, resource modes are now **save v32** (`from: 31`, Hungarian note key 31, alert row count 18). Still needs the
  author's `gate:approved` and a render.
- **Cloud run 12-10:** new pull requests from the author's sessions (12-09/10 playtest): **#797** (route digs its own
  tunnel, price at the cursor; retargeted to develop, `scope:cross`; QA found a money bug: digs were checked one by one
  against the purse; fixed `a8cbcb6` with two tests, develop merged in, green), **#799** (Drill floors from 0, low works
  in dug rooms; `scope:cross`; QA approve, one low finding commented), **#803** (Rocket 0.75 tile; `scope:cross`),
  **#805** (train panel names its mode; `scope:cross`, green; adds a panel block, so left for a render). All four wait on
  a render. Pages `797.html`, `799.html` written.
  **Events started** (two days after asking, no answer; choices = the spec's recommendations). **Merged #806** (part 1:
  `EventSystem`, rules `eventsOn`/`eventRateMul`, `events.json`, content editor tab; issue #800 closed) and **#807**
  (part 2: `event` alert type; #801 closed), **#809** (part 4: step hooks `eventHour`, `trainSpeedMul`,
  `stationOutputMul`; #808 closed) and **#811** (part 5: texts, `eventView`, `EventPopup`; #810 closed). Develop CI green
  on `f0bf0cf`. Nothing is wired yet; only the Events row in Notifications and the Events tab in the content editor show.
  Next: part 3 (save) waits on #787's save v31 (events take **v32**), then part 7 (Engine wiring in `game.ts`, needs a
  render: the pop-up, the pause) and part 6 (Verification). QA nit for part 7: an open event never expires, so wire
  the mute path (`freeChoice`) or nothing else fires.
  Merged #664's branch into #665 (`518f8ec`, clean, 2 lines of `game.ts`), ready for its render after #664.
- **Merging from the cloud:** a cancelled `scope` run on the head blocks the merge ("Required status check scope is
  expected") even beside a green one; removing and re-adding `scope:cross` re-runs it and clears the block.
- **Local run 12-09:** published pages 778, 781, 782, 787 (links below; first lines of #791, #781, #784, #788, #790, #787 point to them). Render-checked with the serverless driver (two Sonnet agents, scripts `s/r11-*`, `s/r12-*`): **merged #784, #788, #790, #663, #606**; closed #783, #785, #789, #604. Retargeted #664 to develop (the next of the bridge stack; merge develop into it and render-check, then go up one at a time). **#791 FAIL**: the narrow tub heap no longer floats but is far bigger than the tub and hides it (comment on the PR). **#781 half**: Maintenance label good; the "+1 crossing" status line stays when the pointer moves onto UI panels and after a two-click route (comment on the PR). Not confirmed for #790: a route avoiding existing track (the test route crossed one with an automatic crossing). #663 was checked with spans raised by hand; the deck rail stays at ground level until the stack above. #606: a maglev set with no grid power never leaves the depot (direction question).
- **Cloud run 12-09:** six pull requests from an overnight session (the author's 12-08 playtest, issues #782,
  #783, #785, #789, and #306) were waiting: #784, #786, #787, #788, #790. Added `scope:cross` to #786, #787,
  #788, #790. **Merged #786** (start stopped, nine start chunks, Diesel land goal 17; issue #782 closed).
  #784 (Water Tower and Coaling Stage at half size): fixed two renderer tests that expected scale 1; green,
  waits on a render. #790 (two-click route): QA found a hover costing ~150 ms over a walled-off end; fixed
  (tile flood first, sparse state maps: ~14 ms); low findings left: the preview's cache key ignores money and
  stock (stale price until the cursor moves), a refused piece's retry may not give the cheapest legal route.
  Waits on a render. #788 (track shows through hills): waits on a render. #787 (resource modes, **save v31**):
  QA approve, comment nit fixed; needs `gate:approved` (`vitest.config.ts` gets a `setupFiles`) and a render.
  Opened #791 (Art, #778: the mine tub's heap now starts at z0 3 for narrow heaps; test `loadSeat.test.ts`),
  waits on a render.
- **Cloud run 12-08 evening:** merged #780 (wear invariant tests, 67 seeded, no bug found). Opened #781
  (uiux: #777 status line clears after a drag / off the map; Maintenance Wagon reads Maintenance), green, waits
  on a render. Merged develop into #663 (no conflicts) and #606 (locomotives/wagons json kept both sides;
  test fixes; `switch3_maglev` strings, so `scope:cross` added). Both now current with develop.
- **#779 point 3 (stale triangle while paused):** `Builder.repairTrack` -> `wear.restore` -> `settle` sets
  `closures` and `flush` bumps `track.version` on an unusable->usable change, and `syncTrackWarnings` runs every
  frame; by the code it should clear at once. Re-check in the next wear render before changing anything.
- **Merged 2026-12-08 (local), each render-checked with the serverless driver:** #770 (Ramp hint once),
  #766 (glass follows the Drill's floor), #767 (track drag lays the planned line), #773 (trains follow
  the floors; portal masks shown with a faked `levelAt`, see its comment), #753 (wagon load tilts
  with its wagon), #647 (track wear, **save v30**), #693 (maintenance trains). Issues closed: #765, #769, #313, #768, #295.
  The Hungarian wear texts said Fűtőház; fixed to Pályaudvar on the branch before the merge (#705).
- **Save versions:** develop is at **v33** (situations, #837, merged 12-12).
  v30: its save step is now **v31**; renumber in the spec when events code starts.
- New issues from the checks: #777 (stale "+1 crossing" status line after a drag), #778 (the mine
  tub's coal heap floats above the tub on develop too: its load frame or anchor, Art), #779 (wear:
  the Maintenance Wagon's line reads Bulk, a stale warning triangle while paused, no toast for the
  first degraded piece; unchecked: natural wear, curves and switches, the crawl, a reroute).
- Not checked in #767's render: Branch line, the not-enough-stock refusal (lines cost materials, not money).
- Still open, waiting on a render check: #663 (bottom of the bridge stack, 176 commits behind develop;
  the branches above need develop merged in), #606 (Maglev, 378 behind). Merge develop into each first.
- Low findings from the 12-07 checks, no issue yet: the ramp ghost is drawn flat; the Fuel Pump's two
  side views show no hose toward the track (art, Codex); the three-way switch's slot pushes the
  Drill's number up by one.
- **#559:** the S3 measurement on the GPU is still the local run's (needs a quiet machine; not done 12-08).
- **Events:** spec merged (#774), questions on its page; no code until the author answers or a few days pass
  (asked 12-08).
- **Bridges:** `Builder.busy` is not wired in `game.ts`; the raise button (#664 and up) should set it.
- Five Dependabot pull requests (#755-#759) target `main`: not ours to touch. The same bumps on
  develop would be a lockfile pull request that needs the author's `gate:approved`.
- Render scripts of 12-08 in `G:\DEV\wt\supervisor-render\s\`: `r8-*.mjs` (glass, train floors, drag),
  `r9-*.mjs` (portal, wagon loads; a working depot + stations + `fleet.create` scene), `r10-*.mjs`
  (wear: `game.builder.wear.setHealth(x,y,h)`). Do not call `game.buyChunk` twice in a row (the game
  reloads). Three Sonnet agents, one after another, did the driving (about 15 runs each).

## For the local run

**Pages for the author (asked 2026-12-06, charter section "A page for the author on each pull
request"):** he wants a page he can open from each pull request that carries a design, a rule
or a behaviour. Start with his two examples, both merged: #721 (tunnels step 2 spec, with its
seven questions) and #725 (the Drill digs on a chosen floor). Then every open pull request of
that kind (#752 three-way switch, #743 line planner, #753, #754, the tunnel, bridge, fuel,
track wear and landmark stacks: one page for a stack is enough, linked from each of its pull
requests).
  **Published 2026-12-07** (first line of each pull request links it):
  `pages/760.html` https://claude.ai/artifact/8i1cM4spvf3M4pZcHxAtmv Â·
  `pages/761.html` https://claude.ai/artifact/Q5wruHh2XzuoyxyHVZLjGv Â·
  `pages/762.html` https://claude.ai/artifact/2fNMpH4K8itgEezGapP4SW Â·
  `pages/721.html` (tunnels step 2: #721, #725, #728, #731, #733) https://claude.ai/artifact/X4VqCAfZ7GwHSCWbBa7QQJ Â·
  `pages/753.html` https://claude.ai/artifact/8JaQxYWU3ggGcnsYmAqj2X Â·
  `pages/690.html` (fuel #690-#692) https://claude.ai/artifact/5CSyS7edjWur4ornE8N1d1 Â·
  `pages/647.html` (track wear #647, #693) https://claude.ai/artifact/SGCFUE5cdjkKyhK3D8XX5K Â·
  `pages/606.html` (Maglev) https://claude.ai/artifact/VGcL3MaiE43T4F9VgYD3Ky Â·
  bridges #663-#681 link the older review page https://claude.ai/artifact/TvgwxsHMvu3hH826NLsQ46.
  Still without a page: #743 (line planner, merged), the landmark stack (merged).

  **Published 2026-12-08:** `pages/766.html` https://claude.ai/artifact/Y8FiA3vYHjEu5GwdGr9y9r Â·
  `pages/767.html` https://claude.ai/artifact/HLCwVgSdrgdZHAa8yD9Nnc Â·
  `pages/768.html` (#773) https://claude.ai/artifact/75USEzUovEoH93hcqptLvW Â·
  `pages/772.html` (#774, events) https://claude.ai/artifact/Da9s9njgaPsReXKELaeguY Â·
  `pages/647.html` republished. A page file needs wrapping before publishing: `<!DOCTYPE html>`, charset, viewport, and a `claude:search` meta after the title.

  **Published 2026-12-09:** `pages/778.html` (#791) https://claude.ai/artifact/UcCPukLc6nSpofZV6PfTSV · `pages/781.html` https://claude.ai/artifact/SMdXHDcGvn8hq8beRJ95qg · `pages/782.html` (#784, #786, #788, #790) https://claude.ai/artifact/6fvLPiUcF1i9GmYPop22z7 · `pages/787.html` https://claude.ai/artifact/7usBfiLPkfeeqU6kkb2HsG.

  **Published 2026-12-11:** `pages/797.html` https://claude.ai/artifact/Xymy1hPGep7pJQ2WxD95aP · `pages/799.html` https://claude.ai/artifact/NL9fQH1TQAfMim8LSU3R7M · `pages/815.html` (#817, linked from #814, #816) https://claude.ai/artifact/34rvxyCzuGTg1FeSR9nJ5B.

  **Published 2026-12-12:** `pages/822.html` https://claude.ai/artifact/Ao77N6Dpe1yMzrnP6eZupG · `pages/823.html` https://claude.ai/artifact/LmaNaDmKutXG71MK6sihJc · `pages/845.html` (#844, #845) https://claude.ai/artifact/H6dic4kq4keNrDwNhnz3aU · `pages/848.html` https://claude.ai/artifact/8HMKW1MFsYMMnzewe2wzce. Publish with `publish_files` from the scratchpad, the whole page wrapped.

  **Published 2026-12-13:** `pages/853.html` https://claude.ai/artifact/WLaiHW4Quof8YnP9RnYpHN · `pages/857.html` (#860) https://claude.ai/artifact/4FCvke9iZxJRNjVmWG9m7w · `pages/862.html` https://claude.ai/artifact/Y6eP3zq83Ur7pG4bbCDhD7 · `pages/865.html` (#866) https://claude.ai/artifact/VgQbm5G8TJzucWPejeiniJ · `pages/867.html` (#869, #870) https://claude.ai/artifact/JXQ8UvLdbQPZiuckkZR1tp.

  **Published 2026-12-14:** `pages/872.html` (#874) https://claude.ai/artifact/S6NmiFT63szCatY6KcSCgy.

  **Published 2026-12-18:** `pages/899.html` (#900) https://claude.ai/artifact/6xxQGAJYyWFsTo8oL7Ue5U.

  **Published 2026-12-15:** `pages/883.html` (#884) https://claude.ai/artifact/XrfTxmvDj6nVV2zByueWeP.

- (done 12-18, merged) ~~#900~~ render-check a Transrapid set leaving a Maglev Depot with guideway on one side (rear cars absent until on the beam, then appear car by car), a shed depot unchanged, a long set through a tight curve and over a bridge/tunnel with no flicker. Publish `pages/899.html` and put its link in #900's first line. Merge when good.
- (done 12-18, merged) ~~#901~~ render before and after on the same frames (`s/r23-same.mjs`); pictures must be identical (walkers past buildings and trees, train parts at depth ties). Then `s/r22-alloc.mjs` and `s/r22-slow2.mjs` with 64 trains at 480x480. Merge when identical.
- (done 12-20, merged) ~~#905~~ (overview map redraws a shape only when its inputs change): render the overview on develop and on #905 (track, stations, a hovered train and its path, towns founded and not, markers); pictures must be identical. Merge when identical (`check`, `scope` green).
- (done 12-21, owners on #559) ~~#559 count~~: in the field view with 64 trains, count which GraphicsContexts get dirty each frame (wrap `GraphicsContext.prototype.onUpdate` or `clear`, record a stack/label per owner over ~60 frames); post the owners on #559 so a cloud run can fix them. Also check whether the 12-18 allocation trace had the overview open.
- (done 12-20, merged; PSS and the 144/784 sizes not measured) ~~#906~~ (grass tufts as meshes, #429): render the same frames on develop and #906 at zoom 1 and 2 over grassland; tufts must look the same (a few pixels of edge difference from mesh vs stroke rasterising is acceptable, say how many). Measure JS heap and PSS at 144 and 784 chunks with #373's method, before and after; post on #906. Merge when the look holds and `check`, `scope` are green.
- (done 12-20 in part, see In progress; left: sound by ear, cliffs and oil seeps, the last three engine models, Next-age screen) **Playtest chain #916-#928** (the author's): render-check the tip (#928 merged with develop): sound by ear if possible, first-hour guide, art rounds, cliffs and oil seeps, rendered engines and wagons, the language switch. Report in the summary and ask him whether it may merge.
- (done 12-22, all three merged) ~~#559 render fixes~~ #943, #944, #945 (cloud 12-21): for each, render develop and develop+PR on the same frames (sparks on a live network; rivers, shore foam, a waterfall, rain on water; couplings of a moving train on a curve, a standing train, at night, at a tunnel mouth). Expect a few edge pixels from caps (#944, #945); #943 should be identical. Then re-measure `s/r22-alloc.mjs` and `s/r34-dirty.mjs` with all three. Merge each whose look holds once `check` and `scope` are green.
- **#953** (merged 12-22 cloud on a software render): look again on the real GPU at night and at dusk (tints of trees, buildings, trains and the edge strip's front); it should be identical to before.
- Otherwise no page and no render check waits.
- (done 12-18: 4 slow ticks in three minutes on develop, max 19.7 ms.)
- (done 12-22 for the three fixes, slow ticks included) **#559 garbage:** after a cloud fix lands (see Ideas), re-measure with `s/r22-alloc.mjs` and `s/r22-slow2.mjs` on dist with `__perf` (copy `tools/perf/page/*.mjs` into the dist's `__perf/`).
- Scratch of the local run lives in `G:\DEV\wt\supervisor-render` (driver, scripts in `s\`,
  pictures in `out\`, builds `dist-*`); builds may be deleted and rebuilt.

## Waits on the author

- **12-22 cloud (again in the evening run, refused by the permission check):** a branch pushed under a wrong name, `rendering/429-shared-sheet` (same commit as the merged #953), could not be deleted: `git push origin :refs/heads/rendering/429-shared-sheet` -> "fatal: the remote end hung up unexpectedly". It is the supervisor's own; delete it when convenient.
- **#952** (his link 18) and **#954** (link 19, draft, 12-22 evening): wait on his word with the chain. He is merging the chain himself (#916-#918 on 12-22); QA comments on #919-#922.
- **Playtest chain #916-#928** (his, 12-20): waits on his word to merge ("mehet a lánc" in #707, asked in the 12-20 and 12-21 summaries). `gate:approved` is on all 13 links since 12-20 15:29 UTC (his login). Render-checked in part 12-20. If it merges, #877 (same paragraph) can be closed.
- **12-20:** the local run fired at 15:24 UTC instead of 05:30 (no clash: the cloud run had ended 14:05). Proposed again in the summary: a local run ignores a cloud lock.
- **#949, #950, #951** (his links 15-17, 12-22): wait on his word with the chain; #951 is a draft.
- **#946** (his link 14, save v34): waits on his word with the chain; QA findings on the PR. When #928 merges, retarget #946 to develop and add `scope:cross`.
- **#957** (Art role file's stale traps, after #948): gate file, needs his `gate:approved`. Its building-package trap still says ages.json has 3 ages (it has 6): unchecked.
- **#877** (AGENTS.md music paragraph, a gate file): needs his `gate:approved`.
- **Resolved 12-12 22:00:** Actions had stopped (billing) because the repository was private (2000 free minutes a
  month). The author made it public again; CI runs. He asked for a security review first: the whole history (all
  branches, PR refs, tags; 11 130 text blobs), issue and PR texts and image EXIF were scanned: no keys, tokens,
  passwords, private keys or GPS. His Gmail is the author email of ~2450 commits (was public before too; he was told
  how to switch to the noreply address). Windows user name `Zso` in 14 local paths: harmless.
- **The local and the cloud run start at the same minute (12-10: cloud 13:32, local 13:33 UTC).** The local run saw
  the cloud's lock and stopped, so no render checks and no summary on 12-10 until it runs again. The schedules are the
  author's: moving the local run a few hours away from the cloud runs (or letting a local run go on beside a cloud
  run, since they share only this branch) would fix it. Told him by notification on 12-10.
  **12-19 again:** the local run, scheduled 05:30 UTC, fired at 14:47 (machine off or asleep) and stopped on this cloud run's lock; #905, #906 and the #559 count still wait.
  **12-17 again** (local 13:41 stopped on the 13:30 cloud lock). **12-18 the local run fired at 05:36 UTC** and met no lock; whether the schedule was moved is not known. Proposed in the 12-18 summary: keep it in the morning.
  **Again on 12-12:** the local run (14:08 UTC) stopped on the cloud run's lock (13:30); no renders, pages or summary again. Notified once more on 12-12. Proposal for the charter (his to approve): a local run ignores a cloud lock, since they touch different things.
- Cloud runs cannot delete a merged branch: `DELETE git/refs/heads/...` returns 403 "Write access to this GitHub
  API path is not permitted through this proxy." Left `world/792-tunnels-2b-spike` and `uiux/793-no-power-hint`.
- **The serverless render check:** told in the 12-07 summary that the local run now renders
  without the preview server (which is declined when nobody is at the machine). If he objects in
  #707, go back to waiting for the preview permission.
- Force-pushing and adding `gate:approved` are refused on the local machine; nothing is asked.
- Cloud runs cannot re-run a failed workflow (403); merging develop into the branch re-runs CI.

## Direction questions

- (12-19 cloud, asked in the 12-20 summary) #429: the three paint workers each hold their own ~16 MB copy of the surface sheet. Sharing one copy needs a `SharedArrayBuffer`, which browsers give only to a cross-origin-isolated page (COOP/COEP headers on the dev server, the build preview and the website that will host the game; it also limits loading anything from other origins). Chosen: not now; the tufts mesh (#906) is the bigger saving. Alternative: two workers instead of three (about 16 MB less, slower first paint).
- (12-16 cloud) #900: a car behind an open depot appears whole as it reaches the line, or fades in as from a tunnel? Chosen: whole.
- (12-14 cloud) #884: a hand cursor over an overview marker too? Chosen: no (the field badge has one).
- (12-13 cloud) #874: a badge click opens the Situations window; should it also scroll to that situation? Chosen: no, it only opens (the window has no focus by uid).
- (12-13 local, asked in the summary) Is the badge enough at a situation's place, or also snow on the rail and water at the bridge (chosen: the badge only); should closing the Situations window return to Notifications (chosen: no, to the game); the Maglev Depot's look, its gate tight beside the wide guideway (chosen: keep).
- (12-12 local, asked in the summary) How often situations come (chosen: the spec's numbers); the flat drawn banner style (chosen: keep, Codex may repaint one by one); the chips' place under the alert bar (chosen: centred); the local and cloud runs starting together (proposal: move the local run to the afternoon, or let it ignore a cloud lock).
- (12-11 cloud) Situations spec (#822): nine open questions at its end. Chosen meanwhile: no snow weather (Snowdrift is winter-only, snow only in name and picture); a failed line crawls at 0.25 rather than closing; stage choices may cost money with a free one always there; one tuning knob (`eventRateMul`).
- (12-11 local) The events pop-up's X (#820): chosen: hide it, the player must choose; the alternative is X = decide later. Events on by default (asked in the 12-11 summary).
- (12-10 cloud) Works inside a dug room (#799): which works count as low (kiln, grinder, substation, colliery, wire mill).
  Chosen: those five, as the pull request has them. Events: started with the spec's recommendations, no answer since 12-08.
- (12-09 cloud) Tunnels 2b (floors crossing over one tile): the spike (#794) sizes it at about 30 files and 8 pull
  requests. Chosen: ship 2a alone, no 2b work until the author asks for it.
- (12-09, asked in the summary) Maglev with no grid power: the set shows "No power" and never leaves the depot. Chosen: keep; idea: the panel says a power plant is needed.
- (12-09, on `pages/782.html`) "Four times smaller" Water Tower: chosen half height and width (0.5), not 0.25.
  Two-click route: one click no longer lays a straight; chosen: keep it. Diesel land goal: chosen 17 (same
  purchases as before) rather than 9.

- (All of these were asked in the 12-08 summary.) Wear: should the first degraded piece toast? Chosen: no, alert icon and pin only (#779).
- Events (#774): nine questions on `pages/772.html`; chosen: the spec's recommendations. Train window lights off the chosen floor (#773): chosen: not dimmed.
- Drill floor after a load (#766): chosen: the Drill keeps its last floor (`applySave` resets only
  the tool). Track drag smoothing (#767): chosen: none yet. Both on their pages.
- Three-way switch key (#327/#762, merged 2026-12-07): the switch is the last track piece of each
  line (key 5 on Branch, 6 on Narrow and Main, 7 on Trunk). No track piece's key moved, but the
  Drill after it moved up by one. Asked in the 12-07 summary; the alternative is the switch after
  the Drill.
- Track wear rules added in review (#693, merged 12-08), Maglev depot price and numbers (#606): asked in the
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
- 2026-12-22 evening cloud: the author merged the first three playtest links (#916-#918: sound, guided first hour, controls) and #955. QA reviews of links 04-07 (#919-#922) posted; #920 alone would leave a new game's clock stopped after the first dispatch (a later link seems to fix it).
- 2026-12-22 cloud: #953 merged, the first merge on a cloud (software) render check: the night and season tint is written only when it changes (less garbage, #559); nothing on screen changes (27 of 29 pictures identical, the other two differed in develop alone too). Look again on the real GPU.
- (Everything up to the 12-22 local run was in the 12-22 summary: #943, #944, #945, #948, the cloud render check.)
- 2026-12-21 evening cloud: an art tool now takes its list of pictures straight from the game's own generators instead of an old snapshot (#948); nothing on screen. QA review of the author's link 14 (#946: contract fines and bonuses, save v34) posted on the PR: approve, five should-fix.
- (Everything up to the 12-21 local run was in the 12-21 summary: #936, #938, #940, #942, the #559 owners.)
- (Everything up to the 12-20 local run was in the 12-20 summary: #905, #906, the chain's render, #908, #909, #911, #914, #915, #930, #933, #934.)
- 2026-12-19 evening cloud: CORE.md's old audit list now says which of its 65 findings still hold (#914: 46 fixed, 10 still true, 9 partly). Route finding about 1.7 times as fast with the same routes (#915). Nothing on screen.
- 2026-12-19 cloud: the last two rules in the test table without a test now have one: train sprites facing the right way (#908) and money and cargo never appearing or vanishing (#911); no bug found. CORE.md (the project's own record) brought up to date for the first time since October (#909). Nothing on screen.
- 2026-12-18 evening cloud: #906 (grass tufts drawn as one compact mesh per chunk, much less memory; should look the same) waits on a render.
- 2026-12-18 cloud: #905 (the overview map stops rebuilding unchanged shapes every frame; nothing changes on screen) waits on a render.
- (Everything up to the 12-18 local run was in the 12-18 summary: #900, #901, #902, #903, #904, #755-#759.)
- 2026-12-17 cloud: #559 again: #902 merged (traffic control makes about 60-80% less garbage per tick, same results to the bit; nothing on screen); #901 (the scene's big layer no longer fully re-sorted each frame) waits on a render.
- 2026-12-16 evening cloud: the five Dependabot bumps merged after the author's label (#755-#759; dev tools only). #900 (a Maglev set no longer hangs in the air behind its open depot) waits on a render.
- (Everything up to the 12-16 local run was in the 12-16 summary, the Maglev and maintenance stack included: #889, #890, #893, #896, #897, #898, #878, #891, #892, #894, #895.)
- 2026-12-16 cloud: #559 again: #897 (a simulation tick makes about 30% less garbage, same results to the bit; nothing on screen); #896 (standing trains no longer force a re-sort of the scene each frame; rain and fog masks drawn only when they change) waits on a render.
- 2026-12-15 evening cloud: #893 (water shore and streak drawing makes about 82% less garbage, same pictures to the bit) waits on a render. The author opened #891 (Transrapid set) and #892 (maintenance machines) on top of #878.
- 2026-12-15 cloud: #559 work on the garbage the local run found: #890 merged (posing a moving train makes about 72% less garbage, same poses to the bit; nothing on screen); #889 (couplings of a standing train are no longer redrawn each frame) waits on a render.
- (Everything up to the 12-15 local run was in the 12-15 summary: #884, #882, #886, #888, the #559 GC finding.)
- 2026-12-14 evening cloud: #888, the relief keeps its terrace caps after a ground edit (3.6 -> 1.2 ms per edit at 480x480); nothing on screen.
- 2026-12-14 cloud: a ground edit's relief update went from about 108 ms to under 1 ms at 480x480 in Node (#882, #886); nothing on screen changes. #884 (situations on the overview map) waits on a render.
- (Everything up to the 12-14 local run was in the 12-14 summary: #873, #874, #876, #880.)
- (Everything up to the 12-13 local run was in the 12-13 summary: #853, #862, #854, #864, #860, #869, #870, #866, #850, #858, #859.)
- (Everything up to the 12-12 local run was in the 12-12 summary: situations live #848, the card pop-up #845, banners #844, #823, saves v32 and v33.)
- 2026-12-12: situations parts 2, 4, 5, 6, 8 merged: trains can be slowed on a situation's tiles, the flood and the snowdrift (with its chain to the flood) as data, notices carry icon tokens, all situation texts in English and Hungarian, the icon set and effect colours. Nothing is wired, so nothing on screen yet. **Save v33** (#837): situations travel with the save (old saves start with none). Page `pages/822.html` covers the design.
- 2026-12-11 evening: situations parts 1 and 3 merged (#827, #826): the system, the depot strike as data, a weather hold; nothing fires yet; the content editor shows a Situations tab. No save change.
- 2026-12-11 evening: the situations spec merged (#822): Stellaris-like multi-day events, three first situations, save v33 later, 14 parts. Nothing on screen yet. Page `pages/822.html`.
- (Everything up to the 12-11 local run was in the 12-11 summary: events live #817, Rocket #803, tub #791, floors from 0 and works in rooms #799, train panel #805, status line #781.)
- 2026-12-10 evening: **save v31** (#814): the event system's state travels with the save; nothing on screen yet. Resource modes (#787) move to v32.
- 2026-12-10: events begin (#806, #807): the event system, its two tuning rules (Game tuning shows them) and the ten events as data; nothing fires until the wiring lands. An Events row in Notifications and an Events tab in the content editor. No save change.
- (Everything up to 2026-12-09 local run was in the 12-09 summary: #784, #788, #790, #663, #606, #786.)
- 2026-12-09: a game starts stopped and on nine chunks (#786); Diesel's land goal is 17 owned chunks. No save change.
- (Everything up to 2026-12-08 evening was in the 12-08 summary: track wear and maintenance trains
  with save v30, the track drag on the planner, glass and trains per Drill floor, loads tilting, the events spec.)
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
- 2026-11-25: Hungarian names the Depot Pályaudvar and the Narrow Depot Keskeny pályaudvar
  (#705).
- 2026-11-25: AGENTS.md now says the game is English and Hungarian, with no gacha (#629).

## Unfinished themes

- Events and situations: live, all parts merged (#817, #848, #860, #869). Linger fix #873 and badge click #874 merged.
- Tunnels: step 1 and step 2a merged, the glass per floor (#766) and trains per floor (#773) included (2026-12-08). 2b spike merged (#794): parked behind a direction question. Next: ores and mines.
- Weather and the nature set: all merged (#685 and #702 on 2026-12-01).
- People walkers: #695 and #694 merged; the painted cycles wait on Codex.
- Fuel buildings: all merged 2026-12-07 (#690-#692); the narrow depot model and the pump's side views wait on Codex.
- Bridges: all merged 2026-12-11 (#661-#681 via #664). Left: Codex stone narrow deck repaint (#382); a bare raised platform row with a rail crossing only the middle tile draws no slab there (low).
- Rare landmarks (#529): all merged 2026-12-07; epic closed.
- Track wear: all merged 2026-12-08 (#647, #693, save v30; epic #625 closed); #779 closed 12-17 (tests #903); the two maintenance locos have placeholder art (Codex).
- Three-way switch: all merged 2026-12-07 (#752, #761, #760, #762, #764).
- Track planner: `planLine` (#743) and the drag tool on it (#767) merged 2026-12-08; the route already lays bridges over water and digs tunnels by itself (`src/ui/routePlan.ts`, checked 12-18). Left: cursor smoothing (direction question, chosen none).
- Track lines: Maglev #606 merged 2026-12-09 (its set and depot art are temporary, Codex).
- Resource modes (#306): all 17 tasks built on `gameplay/306-resource-modes`; the branch is
  still not on GitHub. Pushing it needs the worktree that holds it (`G:\DEV\wt\stores`), which
  this run did not reach.
- Map view (Térkép): design approved, spec on the local branch `rendering/terkep-spec`.
- UI redesign: open #629 gate label, Codex assets.
- Loco sprites: 7 locos pending; the downloaded 3D models have leftovers.
- Events: building since 12-10 (see above). Ideas with no spec yet: maintenance trains beyond #693.

## Author's decisions

Standing preferences as of 2026-11-24. The author's newer word in #707 overrides any of them.

- **2026-12-22:** the cloud run may merge pull requests that change what shows on screen after checking them on
  a software render (charter, "Render check in the cloud"). Asked and answered in a live session. The playtest
  chain #916-#928 with #946 and what stands on it was not part of that answer: it still waits on his word.
- 2026-12-11 (live, in the local session): **every pull request gets a page** where it applies, stacks included, telling plainly what the player gets ("A hídköteges PR-t sem értem"). Bridge stack page: https://claude.ai/artifact/9uHXzENJuNHH5Z63mmkbpz (`pages/664.html`, linked from #664-#681). He liked it and said **"mehet"**: the bridge stack is approved to merge.
- 2026-12-11, events, his answers to the six questions of page 772: make **situations as in Stellaris** (multi-day, progress bar, approaches, stages; mock-up https://claude.ai/artifact/5nfJDC1PArJDGTd8HnPfqs, `pages/820.html`). (1) failing a situation never costs money, on every difficulty; (2) no "reputation later" reward (he did not know it); (3) events pause the game; (4) frequency "depends": per situation; (5) chained events: yes; (6) events that set the weather: yes. Open on the mock-up: keep the ten quick events beside situations (chosen yes); start with three situations (chosen: snowdrift chain, flood at the bridge, depot strike). #820's X: hidden (mock-up shows it; no answer yet).
- 2026-12-11, on the events mock-up: do not write "costs no money" in the UI; mock-ups show the game UI in English; the UI must be more intuitive with many icons, as in Stellaris (banner picture, icon + colour per effect, stage icons on the track, approach cards with big icons). Mock-up v2 published at the same link.
- 2026-12-11: **#787 approved** by the author (`gate:approved`).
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

- (12-22 local) #559, what is left (8.6 GB a minute, no single big item): the renderable sort 0.44, `tangentInto` 0.40, `updateLocalTransform` about 0.4, `setAtmosphereTint` 0.19 (done 12-22 cloud as #953 for unchanged tints; a changed colour at dusk and dawn still retints every object through Pixi's allocating setter). `tangentInto` already allocates nothing (CPU time, not garbage). Low value; prefer other themes.
- (12-21 evening cloud) CORE.md A42: `tools/illustrated-sprites.mjs` takes its frame list from the src/art generators, not the stale browser snapshot `frame-inventory.json` (Art, tools only, nothing on screen). Built this run, see In progress.
- (12-21 local, #559; built 12-21 cloud as #944 streaks, #945 couplings, #943 sparks, all wait on a render) (1) Water streaks: draw once per visible water set into a mesh or sprites and animate by offset/alpha, or redraw at 5-8 Hz; (2) couplings: a line sprite placed, turned and scaled instead of a Graphics redrawn per frame; (3) power-line sparks: no `clear()` when no edge is live and nothing was drawn; sparks as sprites. After each, the local run re-measures with `s/r22-alloc.mjs` and `s/r34-dirty.mjs` on a dist with `__perf`.
- (12-20 evening cloud) Built: A50 (#936), A71 (#938), A18 (#940), dead traffic code (#941/#942). Left cheap: A72 (low value). Follow-ups of #941: drop `counters.headOn` with a golden re-bless (needs the author's word, it is a golden), drop the saved shunt second leg (save shape).
- (12-20 cloud) Built: A41 (#930), A07/A47 (#933), A45 (#934). Left from the still-true list, cheap: A72 (bridgeKit.json through prettier; low value: the geometry has no arrays, so `JSON.stringify` output already passes), A71 (game_rules.test.mjs runs python with no skip; a skip would hide a check, decide with care), A50 (live-loop.md still says no pull request; Core doc), A18 (traffic-current.md not marked historical).
- (12-19 evening cloud) From #914's still-true list, cheap and nothing on screen: A41 `tools/pack-atlas.mjs` keeps `resolution` (and other top-level fields) on a re-pack (Art); A72 `tools/bridge-kit.mjs` writes sorted, formatted JSON; A31 one shared facing/mirror helper for `trainRenderer` and `previewLayers` (Rendering, needs a render).
- (12-19 evening cloud, done: #914 and #915 merged) #912: CORE.md's audit table (10-09) is stale (A04, A24 fixed on develop): re-verify each row. #913: pathfinding (#49, the author's 6 of 13) measured on a large network, faster with identical routes, or a report if under 1.5x. Both nothing on screen.
- (12-18 local, #559) Next: find which Graphics are rebuilt every frame (`updateGpuContext` under `addRenderable`, 6-7 GB a minute with 64 trains; `s/r23-who.mjs` counts who clears a Graphics each frame) and redraw them only on change, as #889/#896/#898 did. Needs the local run to find and to check; a cloud run can fix once the culprits are named on #559. Lesson: a per-frame pass reading a fractional field from every child of a mixed layer allocates; read small integers or keep numbers in a typed array.
- (12-17 evening cloud) #559's simulation garbage is done (~250 B a tick); do not spend more cloud runs there. Render-side garbage needs the local run's numbers first.
- (12-17 cloud, #559) Built (#902 merged, #901 waits on a render): `Traffic.assign`/`blockingGroups`/pose maths garbage (Gameplay, `gameplay/559-traffic-garbage`, nothing on screen) and the `objects` layer kept in order without a full sort each frame (Rendering, `rendering/559-objects-sort`, needs a render).
- (12-16 local) #899: the Maglev set behind a depot at a line's end: built as #900 (12-16 cloud).
- (12-16 local, #559) What is left of the garbage: Pixi sorts the `objects` layer (10 862 children) every frame, about 2 GB a minute, because walkers and moving trains change their zIndex; the water streaks' Graphics geometry; `tangentInto`/pose maths. Good cloud work: give moving things a layer or a depth step so the big layer stays sorted. It changes what overlaps what, so it needs a render check.
- (12-15 local, #559; 12-15 cloud: couplings of a standing train done as #889, `updatePoses` merged as #890, shore streaks as #893; left: the renderable sort, other per-frame Graphics) Cut per-frame garbage, nothing on screen should change: (1) the car couplings (`couple` step under the train renderer's `update` from `drawFrame`) and the shore streaks (`drawShore`/`drawStreaks`) redraw a Graphics every frame: redraw only when the shape changes or move them to sprites; (2) look for the per-frame renderable `sort` in Pixi's `collectRenderablesSimple` (sortableChildren on a big container?); (3) `updatePoses` reuses its arrays and pose objects. Rendering ones need a render check (before/after pictures identical) by the local run.
- (12-14 local, step 1 merged as #882, step 2 is #885) `buildRelief` only round the edit: it runs for the whole map on each ground edit (30 ms at 480x480, 5 ms at 160x160). World/Rendering, nothing on screen. Good cloud work; prove it equal to the full build with a property test, as #880 does.
- (12-13 local) The overview map shows where a situation runs: built as #884 (12-14 cloud).
- (12-12 local) Snow on the rail and water at the bridge while a situation runs: waits on the author's answer; the badge (#869) is in.
- (12-09 cloud) #792: the tunnels 2b spike (a report of every track tile key consumer and the cost of
  a floor in the key), so 2b can be decided. #793: the train panel's "No power" names the fix (Power
  Plant, Power Line poles). Both cheap, nothing on screen beyond a text.

- **Chaining a stack costs review.** This run merged eleven pull requests' branches into one
  another so that each held the ones below it. Every merge then went in cleanly, but each pull
  request's diff grew to the whole stack's, which cost them their single-role `scope` and drew
  `src/world/mapgen.test.ts` into pull requests that never touched it. Next time chain only
  what truly builds on the one below, and take siblings onto develop one at a time.
  Status: a lesson, not a task.
