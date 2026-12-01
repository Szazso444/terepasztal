# Supervisor state

Last updated: 2026-12-01 (cloud run, in progress).

## Lock

cloud run, started 2026-12-01 13:31 UTC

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
- **The permission classifier refuses two calls, whatever the charter says:** adding a
  `gate:approved` label (read as undermining oversight) and force-pushing. See "Waits on the
  author".

## In progress

- **Landmarks #710 (placement) fails after merging develop.** On a local merge of
  `world/542-landmark-placement` with develop (via #708 and #709, which are pushed), two tests
  in `src/world/landmarks.test.ts` fail: the legality property ("one elevation: expected 3 to
  be 2", seed 194717058) and the calibration (bellkeepers_refuge placed 0.0295 per region
  against 0.04). Develop's tunnels step 1 made mountains taller, so the placement's flat-site
  rule and its rates need a World fix; the merge was not pushed. Next: a World agent on
  `world/542-landmark-placement` merges develop and fixes the placement, then #711 and up are
  merged up the stack (#711 also needs its save step renumbered, see the collision note).
- **Bridges #662 and up:** #661 merged; #662 now targets develop and conflicts with it in
  `src/sim/build.ts`, `src/sim/save.ts` and `src/sim/save.test.ts` (another save bump). Not
  started.

## For the local run

- **#685 is the key to four pull requests.** It waits on `gate:approved` only (see "Waits on
  the author"). Once it merges, the `src/world/mapgen.test.ts` diff leaves #702, #695 and #694
  too, so their `scope` turns green by itself and all four can go in.
- **Conflicts with develop were resolved on 2026-11-30 (cloud run)** for the fuel stack
  #690 -> #692, track wear #647 + #693, the bridge base #661 and the landmark base #708 -> #709.
  The fuel resolution made a fuel building's front and service follow develop's `gateTrack`
  (a stop on the surface serves no rail dug inside, and cannot face it); read that once in the
  render check. #710 and up in the landmark stack are not merged with develop yet: placement
  tests fail after the merge (see In progress). Bridges #662 and up are not merged with the new
  #661 yet either; they may conflict where they call `railProfile`/`supportedDeck` with
  `deckAt` as the 4th argument, which is now `drilled` (deckAt is 5th).
- **Save version collision, now at v26:** tunnels took v25 on develop. #647 (track wear) and
  #692 (fuel) were each renumbered to v26 with a `from: 25` step; #711 (landmarks) still says
  v25. Whichever merges first keeps v26; the next one renumbers to v27 (step `from: 26`, its
  test's describe and its Hungarian note key in `src/data/names.hu.ts` moved with it).
- Still waiting on a render check, untouched this run: landmarks #708 -> #718, bridges
  #661 -> #681, fuel #690 -> #692, track wear #647 + #693, Maglev #606.
- The triage tool now reads QA verdicts from pull request comments
  (`G:\DEV\Terepasztal\triage\triage.mjs`, `qaText`): the last comment whose first 200
  characters say "QA verdict" beats the description, and in a comment that covers a stack the
  sha standing beside `#n` is taken as that pull request's. It was unit-tested against the fuel
  stack's comment, but the whole tool was not run; watch tomorrow's report in #597.

## Waits on the author

- **`gate:approved` on #685** (`world/653-nature-placed`). The charter lets the local run add
  that label for `src/world/mapgen.test.ts`, but the machine's permission classifier refuses
  the `gh pr edit --add-label gate:approved` call ("Undermining Oversight"), and it was not
  worked around. Either add the label by hand, or allow that one call for the supervisor
  session. Four pull requests wait behind it: #685, #702, #695, #694. A comment on #685 records
  what the label blesses: only `props.size` and the two prop hashes move, because the nature
  set's placement changes on purpose; terrain, biome, variant and generatedLevel are untouched.
- Force-pushing is refused as well. That agrees with the charter (never force-push a branch you
  did not create), so nothing is asked here; it only means a mistaken commit is fixed by
  another commit.

## Direction questions

None yet. Format: question, what I chose meanwhile, date asked.

## Bigger developments (for the next summary)

- 2026-11-30: weather and the nature set reach the game: trees sway, rain slants with the wind
  and leaves puddles, desert wind, storm, valley mist and rain rings on the water, and a nature
  set that grows by climate.
- 2026-11-25: Hungarian names the Depot Pályaudvar and the Narrow Depot Keskeny pályaudvar
  (#705).
- 2026-11-25: AGENTS.md now says the game is English and Hungarian, with no gacha (#629).

## Unfinished themes

- Tunnels: step 1 merged 2026-11-30 (#697, on the author's gate). Step 2 has no branch.
  Its taller mountains broke the landmark placement (see In progress).
- Weather and the nature set: merged this run except #685, and #702, #695, #694 behind it.
- People walkers: #695 and #694 wait behind #685; the painted cycles wait on Codex.
- Fuel buildings: #690 -> #692, conflicting with develop in substance (see For the local run);
  the narrow depot model waits on Codex.
- Bridges: #661 merged 2026-11-30; #662 -> #681 waits on a develop merge, then a render check.
- Rare landmarks (#529): #708 -> #718, green, waits on a render check; #711 bumps the save.
- Track wear: #647 + #693, green, waits on a render check; #647 bumps the save.
- Track lines: Maglev #606 waits on a render check (its art is temporary).
- Resource modes (#306): all 17 tasks built on `gameplay/306-resource-modes`; the branch is
  still not on GitHub. Pushing it needs the worktree that holds it (`G:\DEV\wt\stores`), which
  this run did not reach.
- Map view (Térkép): design approved, spec on the local branch `rendering/terkep-spec`.
- UI redesign: open #629 gate label, Codex assets.
- Loco sprites: 7 locos pending; the downloaded 3D models have leftovers.
- Ideas with no spec yet: maintenance trains beyond #693, events (small, Stellaris-style
  choices, nothing very harmful).

## Author's decisions

Standing preferences as of 2026-11-24. The author's newer word in #707 overrides any of them.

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
