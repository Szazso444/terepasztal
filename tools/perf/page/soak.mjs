// A sped-up run of the game as it stands: `__soak(ms, sliceSeconds)` runs the simulation as fast as
// it goes for `ms` of real time, drawing a frame after every slice of game time, and returns a row
// for each game day: heap, save size, texture memory, scene objects, the worst simulation step.
// With Chrome's --js-flags=--expose-gc the heap is read after a collection. Plain script, no imports.

/* global window, requestAnimationFrame */

window.__soak = async (ms = 45000, slice = 4) => {
  const g = window.game;
  g.clock.setSpeed(0);
  const step = 1 / 20;
  const env = { mode: g.mode, weather: g.settings.weather };
  const rows = [];
  const count = (o) => (o.children ?? []).reduce((n, c) => n + count(c), 1);
  let day = g.clock.day;
  let worst = 0;
  let steps = 0;
  let simMs = 0;
  const row = () => {
    window.gc?.();
    rows.push({
      day,
      heapMB: Math.round(window.performance.memory.usedJSHeapSize / 1048576),
      saveKB: Math.round(JSON.stringify(g.snapshot()).length / 1000),
      textureMB: window.__gpu?.totals().textureMB,
      objects: count(g.app.stage),
      trains: g.fleet.trains.length,
      stepMs: +(simMs / Math.max(1, steps)).toFixed(2),
      worstStepMs: Math.round(worst),
    });
    worst = steps = simMs = 0;
  };
  row();
  const t0 = performance.now();
  while (performance.now() - t0 < ms) {
    window.__late?.keep();
    for (let t = 0; t < slice; t += step) {
      const a = performance.now();
      g.clock.time += step;
      g.sim.run(step, env);
      const took = performance.now() - a;
      worst = Math.max(worst, took);
      simMs += took;
      steps++;
    }
    await new Promise((r) => requestAnimationFrame(r));
    if (g.clock.day !== day) {
      day = g.clock.day;
      row();
    }
  }
  row();
  return rows;
};
