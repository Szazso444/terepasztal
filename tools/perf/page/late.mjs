// The scripted late game: every shown age, a served town, a harbour and up to 60 trains of as many
// models as the content has, on a grown map, on a winter night. It is built through the game's own
// builder and fleet, so its save is a save the game writes. Plain script, no imports;
// tools/perf/cdp.mjs runs it with `eval "@tools/perf/page/late.mjs"`, and then:
//
//   __late.build()              builds it and returns what stands and what failed
//   __late.keep()                     fills every tank and battery, so the trains keep running
//   __late.view(name)                 'trains' | 'town' | 'wide' | 'near' | 'harbour'
//   __late.states()                   how many trains are in which state

/* global window */

(() => {
  const L = (window.__late = {});
  // the line each train class runs on (src/sim/compat.ts)
  const LINE = {
    corvette: 'narrow',
    frigate: 'branch',
    destroyer: 'main',
    cruiser: 'trunk',
    hydrofoil: 'maglev',
    carrier: 'trunk',
    submarine: 'hyperloop',
  };
  const DEPOT = { narrow: 'narrow_depot', maglev: 'maglev_depot', hyperloop: 'tube_terminal' };
  const WAGONS = {
    narrow: ['mine_tub', 'narrow_hopper', 'mine_tub', 'narrow_hopper'],
    branch: ['wood_hopper', 'steel_hopper', 'bathtub', 'dump_hopper', 'cement_silo', 'coil_wagon'],
    main: ['steel_hopper', 'dump_hopper', 'cement_silo', 'coil_wagon', 'bathtub'],
    trunk: ['steel_hopper', 'dump_hopper', 'cement_silo', 'coil_wagon', 'bathtub'],
    maglev: ['transrapid_car', 'transrapid_car'],
    hyperloop: [],
  };
  const COACHES = {
    branch: ['wooden_coach', 'wooden_coach'],
    main: ['steel_coach', 'pullman', 'modern_coach', 'sleeping_car', 'mail_van'],
    trunk: ['double_deck_coach', 'sleeping_car', 'modern_coach'],
  };
  // every engine but the maintenance ones, in the order of src/data/locomotives.json: id, class, type
  const LOCOS = [
    ['rocket', 'corvette', 'steam'],
    ['mav490', 'corvette', 'steam'],
    ['orenstein_koppel', 'corvette', 'steam'],
    ['bm50', 'corvette', 'diesel'],
    ['muki', 'corvette', 'diesel'],
    ['c50', 'corvette', 'diesel'],
    ['adler', 'frigate', 'steam'],
    ['john_bull', 'frigate', 'steam'],
    ['mav375', 'frigate', 'steam'],
    ['general', 'frigate', 'steam'],
    ['jupiter', 'frigate', 'steam'],
    ['mav424', 'destroyer', 'steam'],
    ['k4s', 'destroyer', 'steam'],
    ['drg01', 'destroyer', 'steam'],
    ['flying_scotsman', 'destroyer', 'steam'],
    ['daylight', 'destroyer', 'steam'],
    ['mallard', 'destroyer', 'steam'],
    ['big_boy', 'cruiser', 'steam'],
    ['br45', 'cruiser', 'steam'],
    ['dmir_yellowstone', 'cruiser', 'steam'],
    ['sw1', 'frigate', 'diesel'],
    ['class08', 'frigate', 'diesel'],
    ['m62', 'frigate', 'diesel'],
    ['f7', 'frigate', 'diesel'],
    ['sd40', 'destroyer', 'diesel'],
    ['sd70ace', 'destroyer', 'diesel'],
    ['deltic', 'destroyer', 'diesel'],
    ['dda40x', 'cruiser', 'diesel'],
    ['2te10v', 'cruiser', 'diesel'],
    ['kando_v40', 'frigate', 'electric'],
    ['v63', 'frigate', 'electric'],
    ['crocodile', 'destroyer', 'electric'],
    ['e94', 'destroyer', 'electric'],
    ['taurus', 'destroyer', 'electric'],
    ['aem7', 'destroyer', 'electric'],
    ['re460', 'frigate', 'electric'],
    ['e499', 'frigate', 'electric'],
    ['gg1', 'destroyer', 'electric'],
    ['j94', 'frigate', 'steam'],
    ['black_five', 'destroyer', 'steam'],
    ['nine_f', 'destroyer', 'steam'],
    ['gmam', 'frigate', 'steam'],
    ['tgv', 'destroyer', 'electric'],
    ['ice1', 'destroyer', 'electric'],
    ['mk48', 'corvette', 'diesel'],
    ['mk45', 'corvette', 'diesel'],
    ['nklj_aeg', 'corvette', 'electric'],
    ['transrapid', 'hydrofoil', 'electric'],
    ['little_joe', 'cruiser', 'electric'],
    ['atomic_loco', 'carrier', 'nuclear'],
    ['scmaglev', 'hydrofoil', 'electric'],
    ['hyperloop_pod', 'submarine', 'electric'],
  ];
  const made = {
    lines: 0,
    trains: 0,
    models: [],
    houses: 0,
    roads: 0,
    works: 0,
    harbour: null,
    fails: [],
  };
  const spots = {};
  L.made = made;
  L.spots = spots;

  L.build = (opts = {}) => {
    const o = { minLen: 26, maxLen: 70, maxTrains: 60, locos: LOCOS, ...opts };
    const g = window.game;
    const b = g.builder;
    g.settings.autosave = false;
    g.economy.money = 1e7;
    g.economy.tier = 5;
    for (let i = 0; i < g.regions.unlocked.length; i++) g.regions.own(i);
    g.world.rebuildFog();
    const was = b.free;
    b.free = true;
    const locos = o.locos;
    const fail = (t) => made.fails.length < 40 && made.fails.push(t);
    try {
      // the longest runs of ground that take a straight line, no two within 9 rows of each other
      const probe = { kind: 'straight', cls: 'trunk', cls2: 'trunk' };
      const runs = [];
      for (let y = 8; y < g.map.h - 10; y += 2) {
        let a = -1;
        for (let x = 4; x <= g.map.w - 4; x++) {
          const ok = x < g.map.w - 4 && b.checkTrack(x, y, probe, 1).ok;
          if (ok && a < 0) a = x;
          if (ok || a < 0) continue;
          if (x - a >= o.minLen) runs.push({ x: a, y, len: Math.min(x - a, o.maxLen) });
          a = -1;
        }
      }
      runs.sort((p, q) => q.len - p.len || p.y - q.y || p.x - q.x);
      const taken = [];
      for (const r of runs)
        if (
          !taken.some(
            (q) => Math.abs(q.y - r.y) < 9 && q.x < r.x + r.len + 3 && r.x < q.x + q.len + 3,
          )
        )
          taken.push(r);
      // a line of each model in turn, then round again
      for (const [i, r] of taken.entries()) {
        if (made.trains >= o.maxTrains) break;
        const [id, cls, type] = locos[made.trains % locos.length];
        layLine(g, b, { ...r, id, line: LINE[cls], electric: type === 'electric', row: i });
      }
    } finally {
      b.free = was;
    }
    g.houses.finishAll();
    for (const h of g.houses.houses.values()) {
      h.level = 1 + ((h.x * 7 + h.y * 3) % 5);
      h.residents = g.houses.capacity(h);
      g.houses.onChanged?.(h);
    }
    g.fleet.signals.rebuild(b.decor.values());
    for (const s of b.stations) for (const c of ['stone', 'food', 'wood']) s.store?.(c, 300);
    harbour(g, b);
    // ten in the evening of the second day of winter
    const { seasonOffset, rules } = g.snapshot();
    const wait = (3 - seasonOffset + 4) % 4;
    g.clock.time = 1;
    const daySeconds = 1 / g.clock.days;
    g.clock.time = daySeconds * (wait * rules.seasonDays + 1 + 22 / 24);
    L.keep();
    made.models = [...new Set(made.models)];
    return { ...made, houses: g.houses.houses.size, total: g.fleet.trains.length };

    function layLine(g, b, p) {
      const { y, line } = p;
      const item = { kind: 'straight', cls: line, cls2: line };
      // the first level site at the start of the run
      let depot = null;
      for (let dx = 0; dx < 12 && !depot; dx++)
        depot = b.placeStation(p.x + dx, y, DEPOT[line] ?? 'depot', 0);
      if (!depot) {
        fail(`${p.x},${y}: no depot`);
        return;
      }
      const limit = p.x + p.len;
      const x0 = depot.x;
      let x = x0 + 2;
      while (x < limit && b.placeTrack(x, y, item, 1)) x++;
      const x1 = x - 1;
      if (x1 - x0 < 20) {
        fail(`${p.x},${y}: a line of ${x1 - x0}`);
        return;
      }
      made.lines++;
      const people = line === 'maglev' || (made.lines % 3 === 0 && !!COACHES[line]);
      const stop = (a, z, id) => {
        for (let sx = a; sx !== z; sx += Math.sign(z - a)) {
          const s = b.placeStation(sx, y - 1, id, 0) ?? b.placeStation(sx, y + 1, id, 0);
          if (s) return s;
        }
        return null;
      };
      // a pod runs from terminal to terminal, each standing on the line's end
      const tube = line === 'hyperloop';
      const s1 = tube ? depot : stop(x0 + 7, x0 + 12, people ? 'station' : 'quarry');
      const town = made.lines % 3 === 1 ? stop((x0 + x1) >> 1, x1 - 6, 'town') : null;
      let s2 = tube ? null : stop(x1 - 3, x1 - 9, people ? 'station' : 'warehouse');
      if (tube) {
        // the far terminal stands on the line's own last tiles, which give way to it
        for (let sx = x1; sx > x1 - 14 && !s2; sx--) {
          b.removeTrack(sx, y);
          s2 = b.placeStation(sx, y, 'tube_terminal', 0);
        }
      }
      if (!s1 || !s2) {
        fail(`${p.x},${y}: stops ${!!s1} ${!!s2}`);
        return;
      }
      if (!tube) for (let sx = x0 + 6; sx < x1 - 2; sx += 10) b.placeDecor(sx, y, 'signal', 1);
      if (p.electric) {
        for (let tx = x0 + 2; tx <= x1; tx++) b.placeSupply(tx, y, 'catenary');
        for (let tx = x0 + 3; tx < x1; tx += 3) b.placeDecor(tx, y + 1, 'power_line', 0);
      }
      if (town) buildTown(b, town);
      works(b, x0 + 24, y + 3, p.row);
      const wagons =
        p.id === 'scmaglev'
          ? ['scmaglev_car']
          : people && COACHES[line]
            ? COACHES[line]
            : WAGONS[line];
      const uid = (def) => g.inventory.add(def, 0).uid;
      const n = tube ? 0 : Math.min(5, Math.floor(p.len / 9) + 1);
      const cars = Array.from({ length: n }, (_, i) => wagons[(i + made.trains) % wagons.length]);
      const tr = g.fleet.create(
        [uid(p.id)],
        cars.map(uid),
        [s1.id, s2.id],
        undefined,
        'schedule',
        depot.id,
      );
      if (typeof tr === 'string') return fail(`${p.x},${y}: ${p.id}: ${tr}`);
      made.trains++;
      made.models.push(p.id, ...cars);
    }
    /** The first shore a harbour stands on, with a stretch of track before it. */
    function harbour(g, b) {
      const item = { kind: 'straight', cls: 'branch', cls2: 'branch' };
      for (let y = 6; y < g.map.h - 6 && !made.harbour; y++)
        for (let x = 6; x < g.map.w - 6; x++) {
          if (
            !g.map.terrain ||
            g.map.terrain[(y - 1) * g.map.w + x] === g.map.terrain[y * g.map.w + x]
          )
            continue;
          for (const [rot, dy] of [
            [0, 1],
            [2, -1],
          ]) {
            if (!b.checkTrack(x, y + dy, item, 1).ok || !b.checkTrack(x + 1, y + dy, item, 1).ok)
              continue;
            b.placeTrack(x, y + dy, item, 1);
            b.placeTrack(x + 1, y + dy, item, 1);
            if (b.placeStation(x, y, 'harbour', rot)) {
              made.harbour = spots.harbour = { x, y };
              return;
            }
          }
        }
    }
    function buildTown(b, s) {
      spots.town ??= { x: s.x, y: s.y };
      const roads = [];
      for (let dx = -9; dx <= 9; dx++) roads.push({ x: s.x + dx, y: s.y + 5 });
      made.roads += b.placeRoads(roads, roads[0]).length;
      for (const dy of [3, 4, 6, 7])
        for (let dx = -9; dx <= 9; dx++)
          if (b.placeDecor(s.x + dx, s.y + dy, 'townhouse', 0)) made.houses++;
    }
    function works(b, x, y, i) {
      const ids = [
        'windmill',
        'kiln',
        'grinder',
        'refinery',
        'power_plant',
        'laboratory',
        'workshop',
      ];
      ids.push('electronics_works', 'plastics_works', 'luxury_works');
      for (let k = 0; k < 4; k++)
        if (b.placeBuilding(x + k * 4, y, ids[(i * 4 + k) % ids.length], 0)) made.works++;
    }
  };

  /** Fill every tank and battery, and the depots' stores with fuel rods. */
  L.keep = () => {
    for (const s of window.game.builder.stations) if (s.def.depot) s.store?.('fuel_rod', 50);
    for (const t of window.game.fleet.trains) t.coal = t.water = t.oil = t.battery = 1e6;
  };
  L.states = () => {
    const out = {};
    for (const t of window.game.fleet.trains) out[t.state] = (out[t.state] ?? 0) + 1;
    return out;
  };
  /** Look at a fixed place at a fixed zoom. */
  L.view = (name) => {
    const g = window.game;
    const at = (x, y, z) => {
      g.camera.zoomIndex = z;
      g.camera.centerOn((x - y) * 32, (x + y) * 16);
      return { x, y, z };
    };
    const mid = { x: g.map.w >> 1, y: g.map.h >> 1 };
    const town = spots.town ?? mid;
    if (name === 'town') return at(town.x, town.y + 4, 3);
    if (name === 'harbour') return at((spots.harbour ?? mid).x, (spots.harbour ?? mid).y, 3);
    if (name === 'near') return at(town.x, town.y, 5);
    if (name === 'wide') return at(mid.x, mid.y, 0);
    return at(town.x, town.y, 2);
  };
  return Object.keys(L);
})();
