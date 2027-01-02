// Main-thread cost of a frame over the hours of the day, standing still and moving the camera, on a
// built late game (`late.mjs`). Plain script, no imports; tools/perf/cdp.mjs runs it after a `rec`
// has loaded the harness:
//
//   __phases(4000)   a line per phase: ms a frame of the simulation, drawFrame and Pixi, ms a
//                    simulation tick, the worst frame, and the heap's churn
//
// Compare two builds only by runs of the same script on the same, otherwise idle machine.

/* global window, requestAnimationFrame */

window.__phases = async (ms = 4000, views = ['trains', 'town', 'wide'], onRow) => {
  const g = window.game,
    P = window.__perf,
    clock = g.clock,
    day = clock.time / clock.days,
    // noon, the middle of dusk, midnight: the clock is only moved forward, within a day
    hours = { noon: 12, dusk: 19.5, night: 23 },
    sleep = (t) => new Promise((r) => setTimeout(r, t)),
    rows = [];
  P.instrument();
  clock.setSpeed(1);
  // an event of the new day asks its question and stops the clock: it waits until the end
  const setSpeed = clock.setSpeed;
  clock.setSpeed = (i) => {
    if (i) setSpeed.call(clock, i);
  };
  const measure = async (name) => {
    window.__late.keep();
    await sleep(700);
    const r = await P.record(ms),
      sec = (k) => r.timers[k]?.msPerSec ?? 0,
      a = (k) => +(sec(k) / r.fps).toFixed(1),
      sim = a('A update (all sim steps of one frame)'),
      draw = a('B drawFrame (all)'),
      pixi = a('C pixi renderer.render');
    rows.push({
      name,
      total: +(sim + draw + pixi).toFixed(1),
      sim,
      draw,
      pixi,
      tick: r.timers['A.1 SimStep.run']?.msPerCall,
      ticks: Math.round((r.timers['A.1 SimStep.run']?.callsPerSec ?? 0) * (r.wallMs / 1000)),
      p50: r.frameMs.p50,
      p95: r.frameMs.p95,
      worst: r.frameMs.max,
      frames: r.frames,
      allocMBs: r.heap.allocMBperSec,
    });
    onRow?.(rows.at(-1));
  };
  const start = Math.floor(clock.days);
  let at = 0;
  for (const [hour, h] of Object.entries(hours)) {
    clock.time = (start + 1 + h / 24) * day;
    for (const view of hour === 'noon' ? views : views.slice(0, 1)) {
      window.__late.view(view);
      await measure(`${hour} ${view} still`);
    }
    window.__late.view(views[0]);
    let on = true;
    const move = () => {
      if (!on) return;
      // back and forth over about a screen, 15 px a frame
      g.camera.pan(at++ % 120 < 60 ? 15 : -15, 0);
      requestAnimationFrame(move);
    };
    move();
    await measure(`${hour} ${views[0]} pan`);
    on = false;
  }
  delete clock.setSpeed;
  return rows;
};
