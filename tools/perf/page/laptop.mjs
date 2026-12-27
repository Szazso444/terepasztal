// The measurement a person can run on their own machine, in any browser, with the real graphics
// card: `/__perf/laptop.html` on the perf preview (tools/perf/README.md, "On a real machine"). It
// plays the scripted late game (`late.mjs`) in a frame, runs the phases (`phases.mjs`) and shows a
// table and the whole result as text to copy. Nothing leaves the machine.
// `?size=160` measures the default map, the largest shown otherwise.

/* global document, location, navigator, sessionStorage, innerWidth, innerHeight, devicePixelRatio */

const $ = (id) => document.getElementById(id);
const say = (text) => ($('say').textContent = text);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const size = Number(new URLSearchParams(location.search).get('size')) || 352;

async function until(test, seconds, what) {
  for (const end = performance.now() + seconds * 1000; performance.now() < end; await sleep(100)) {
    const got = test();
    if (got) return got;
  }
  throw new Error(`Nem készült el ${seconds} mp alatt: ${what}`);
}

/** The scripts are plain ones: they run in the game's own window. */
const load = (win, name) =>
  new Promise((resolve, reject) => {
    const s = win.document.createElement('script');
    s.src = `/__perf/${name}.mjs`;
    s.onload = resolve;
    s.onerror = () => reject(new Error(`${name}.mjs nem töltődött be`));
    win.document.head.append(s);
  });

function table(rows) {
  const cell = (tag, text) => Object.assign(document.createElement(tag), { textContent: text });
  const t = document.createElement('table');
  const line = (tag, texts) => {
    const tr = document.createElement('tr');
    tr.append(...texts.map((x) => cell(tag, x)));
    t.append(tr);
  };
  line('th', [
    'szakasz',
    'kép/mp',
    'lassabb képkockák (kép/mp)',
    'leghosszabb képkocka',
    'processzor',
  ]);
  for (const r of rows)
    line('td', [
      r.name,
      String(Math.round(1000 / r.p50)),
      String(Math.round(1000 / r.p95)),
      `${Math.round(r.worst)} ms`,
      `${r.total} ms`,
    ]);
  $('table').replaceChildren(t);
}

async function run() {
  sessionStorage.setItem('terepasztal.newGameTuning', JSON.stringify({ mapSize: size }));
  const frame = Object.assign(document.createElement('iframe'), { id: 'game' });
  const t0 = performance.now();
  frame.src = '/#seed=4242&new&debug';
  document.body.prepend(frame);
  const win = frame.contentWindow;
  say('A játék betölt…');
  const screen = () => win.document.getElementById('loading-screen');
  await until(() => win.game && screen()?.classList.contains('ls-ready'), 180, 'betöltés');
  const loadMs = Math.round(performance.now() - t0);
  screen().click();
  await until(() => !screen(), 60, 'a töltőképernyő eltűnése');
  for (const name of ['harness', 'late', 'phases']) await load(win, name);
  say('A késői játék épül…');
  await sleep(200);
  const made = win.__late.build();
  win.game.clock.setSpeed(1);
  say('A vonatok képei töltődnek (40 mp)…');
  await sleep(40000);
  say('Mérés (kb. 1 perc). Ne válts másik ablakra.');
  const rows = [];
  await win.__phases(5000, undefined, (row) => {
    rows.push(row);
    table(rows);
  });
  const gl = document.createElement('canvas').getContext('webgl2');
  const info = gl?.getExtension('WEBGL_debug_renderer_info');
  const result = {
    size,
    loadMs,
    trains: made.trains,
    gpu: gl?.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER),
    cores: navigator.hardwareConcurrency,
    memoryGB: navigator.deviceMemory,
    browser: navigator.userAgent,
    screen: `${innerWidth}x${innerHeight}@${devicePixelRatio}`,
    heapMB: win.performance.memory && Math.round(win.performance.memory.usedJSHeapSize / 1048576),
    rows,
  };
  win.game.clock.setSpeed(0);
  document.body.classList.add('done');
  say(
    `Kész. Betöltés: ${(loadMs / 1000).toFixed(1)} mp. Az alábbi szöveget másold ki és küldd el:`,
  );
  $('table').append(
    Object.assign(document.createElement('textarea'), {
      readOnly: true,
      value: JSON.stringify(result),
    }),
  );
}

run().catch((e) => say(`Hiba: ${e.message}`));
