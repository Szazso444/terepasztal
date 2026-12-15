const g = window.game, B = g.builder, M = g.map;
const { levelAt } = await import('/src/world/elevation.ts');
const { layRoute } = await import('/src/ui/routePlan.ts');
const { findRoute } = await import('/src/world/routeFinder.ts');
const { planLine } = await import('/src/world/trackPlanner.ts');
const { CLASS_N, LINES: LINE_DEFS, footprintOf, isUnitKind } = await import('/src/world/track.ts');
// The game's two-click route (`planRoute`, src/ui/routePlan.ts) with more tries: the same search, pieces and
// checks, kept going past the six attempts the tool allows a click.
const planRoute = (builder, a, b, cls, rot, TRIES = 80) => {
  const { w, h } = builder.map;
  const at = (t, x, y) => t.x === x && t.y === y;
  const openSides = (t) => {
    const p = builder.track.get(t.x, t.y);
    if (!p) return null;
    const open = new Set();
    for (const link of p.links) for (const side of link) {
      const nx = t.x + DIR_DX[side], ny = t.y + DIR_DY[side];
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      if (!builder.track.get(nx, ny)) open.add(side);
    }
    return open;
  };
  const from = openSides(a), to = openSides(b);
  if (at(a, b.x, b.y) && from) return null;
  const blocked = new Set(), noTurn = new Set(), noTunnel = new Set();
  const groundOf = (x, y, axis) => { const gr = builder.routeGround(x, y, cls, axis); return gr === 'tunnel' && noTunnel.has(y * w + x) ? null : gr; };
  const waterBridge = (x, y) => (builder.bridgeAt(x, y) || builder.routeGround(x, y, 'branch', 0) !== 'water' ? null : ((window.__bridges ?? ['bridge_stone', 'bridge_wood']).find((id) => builder.checkBuilding(x, y, id, 0).ok) ?? builder.routeBridge(x, y)));
  let last = null;
  search: for (let attempt = 0; attempt < TRIES; attempt++) {
    const path = findRoute(a, b, { w, h, n: CLASS_N[cls], curves: LINE_DEFS[cls].curves,
      ground: (x, y, axis) => (blocked.has(y * w + x) ? null : (from && at(a, x, y)) || (to && at(b, x, y)) ? 'land' : groundOf(x, y, axis)),
      noTurn: (x, y) => noTurn.has(y * w + x),
      leave: from ? (d) => from.has(d) : undefined,
      arrive: to ? (d) => to.has((d + 2) % 4) : undefined });
    if (!path) return last;
    const plan = planLine(path, cls);
    if (!plan.ok) { const t = path[plan.at]; if (noTurn.has(t.y * w + t.x)) return last; noTurn.add(t.y * w + t.x); continue; }
    const tunnels = [], inTunnel = new Map();
    let run = [];
    const close = () => {
      if (!run.length) return true;
      const tiles = run; run = [];
      const t = builder.checkRouteTunnel(tiles, cls);
      if (!t.ok) { for (const q of tiles) noTunnel.add(q.y * w + q.x); return false; }
      const tunnel = { tiles, rail: [], dig: t };
      tunnels.push(tunnel);
      for (const q of tiles) inTunnel.set(q.y * w + q.x, tunnel);
      return true;
    };
    for (let i = 1; i + 1 < path.length; i++) {
      const t = path[i], axis = path[i - 1].x !== t.x ? 1 : 0;
      if (groundOf(t.x, t.y, axis) === 'tunnel') run.push(t); else if (!close()) continue search;
    }
    if (!close()) continue search;
    const pieces = [], owner = [];
    let bridges = 0;
    for (const p of plan.pieces) {
      const joins = (from && at(a, p.x, p.y)) || (to && at(b, p.x, p.y));
      if (joins && p.kind === 'straight') continue;
      const it = { kind: p.kind, cls: p.cls };
      const tunnel = p.kind === 'straight' ? inTunnel.get(p.y * w + p.x) : undefined;
      if (tunnel) { tunnel.rail.push({ kind: 'track', x: p.x, y: p.y, item: it, rot: p.rot }); continue; }
      const defId = p.kind === 'straight' ? waterBridge(p.x, p.y) : null;
      if (defId) { pieces.push({ kind: 'platform', x: p.x, y: p.y, defId }); owner.push(p); bridges++; }
      pieces.push({ kind: 'track', x: p.x, y: p.y, item: it, rot: path.length === 1 ? rot : p.rot });
      owner.push(p);
    }
    const check = builder.checkLine(pieces);
    last = { path, pieces, check, bridges, tunnels: tunnels.map(({ tiles, rail }) => ({ tiles, rail })) };
    if (check.ok || check.at === undefined) return last;
    const bad = pieces[check.at], tile = owner[check.at];
    if (bad.kind === 'track' && isUnitKind(bad.item.kind, bad.item.cls)) {
      const block = footprintOf(bad.x, bad.y, bad.item.kind, bad.rot, bad.item.cls);
      let any = false;
      for (const t of path) if (block.some((f) => f.x === t.x && f.y === t.y) && !noTurn.has(t.y * w + t.x)) { noTurn.add(t.y * w + t.x); any = true; }
      if (!any) return last;
    } else {
      if (at(a, tile.x, tile.y) || at(b, tile.x, tile.y) || blocked.has(tile.y * w + tile.x)) return last;
      blocked.add(tile.y * w + tile.x);
    }
  }
  return last;
};
const { Dir, DIR_DX, DIR_DY, tileToWorld } = await import('/src/engine/iso.ts');
const TN = ['grass', 'forest', 'hill', 'water', 'rock', 'sand', 'mountain', 'ice'];
const ter = (x, y) => M.terrain[y * M.w + x];
const lvl = (x, y) => levelAt(M, x, y);
const free = (fn) => { const was = B.free; B.free = true; try { return fn(); } finally { B.free = was; } };
// Lay a route between two tiles with the game's own planner; returns a short verdict.
const route = (a, b, cls = 'branch') => free(() => {
  const r = planRoute(B, { x: a[0], y: a[1] }, { x: b[0], y: b[1] }, cls, 0);
  if (!r) return { ok: false, why: 'no route' };
  if (!r.check.ok) return { ok: false, why: r.check.reason, at: r.check.at !== undefined ? r.pieces[r.check.at] : null, len: r.path.length };
  const res = layRoute(B, r);
  return { ok: res === 'laid', res, len: r.path.length, bridges: r.bridges, tunnels: r.tunnels.length };
});
const station = (x, y, id, rot = 0) => free(() => {
  const c = B.checkStation(x, y, id, rot);
  if (!c.ok) return { ok: false, why: c.reason };
  const s = B.placeStation(x, y, id, rot);
  return s ? { ok: true, id: s.id, plat: B.platformTiles(s) } : { ok: false, why: 'refused' };
});
const { grantDepot } = await import('/src/sim/startDepot.ts');
const { defaultStop } = await import('/src/sim/trains.ts');
const T = (x, y) => g.track.get(x, y);
const item = (kind, cls = 'branch', cls2) => (cls2 ? { kind, cls, cls2 } : { kind, cls });
const put = (x, y, kind, rot, cls = 'branch') => free(() => { const c = B.checkTrack(x, y, item(kind, cls), rot); return c.ok ? B.placeTrack(x, y, item(kind, cls), rot) : c.reason; });
const rm = (x, y) => free(() => B.removeTrack(x, y));
const { daySeconds } = await import('/src/sim/rules.ts');
// Run the simulation forward without drawing.
const ff = (seconds) => { const n = Math.round(seconds / 0.05); for (let i = 0; i < n; i++) { g.clock.time += 0.05; g.sim.run(0.05, { mode: 'play', weather: g.settings.weather }); g.landmarks.tick(0.05); } };
/** Vehicles into the roster (their recipes known), then a train of them out of a depot gate, waiting for a gate to come free. */
const train = (name, locos, wagons, stops, mode = 'schedule', depotId = null) => {
  const now = g.clock.time;
  const l = locos.map((id) => g.inventory.add(id, now)), w = wagons.map((id) => g.inventory.add(id, now));
  for (const id of [...locos, ...wagons]) g.crafting.recipes.add(id);
  const plan = stops.map((s) => (typeof s === 'number' ? defaultStop(s) : { ...defaultStop(s.id), ...s, stationId: s.id }));
  for (const p of plan) delete p.id;
  let why = '';
  for (let tries = 0; tries < 16; tries++) {
    const t = g.fleet.create(l.map((i) => i.uid), w.map((i) => i.uid), plan, name, mode, depotId);
    if (typeof t !== 'string') {
      // a new train leaves the shed with full tanks and bunkers
      t.coal = t.coalCap ?? t.coal; t.water = t.waterCap ?? t.water; t.oil = t.oilCap ?? t.oil;
      if (['noFuel', 'noPower'].includes(t.state) && t.dispatch(g.track, B, M)) t.onPathReady({ builder: B });
      ff(20); return { ok: true, id: t.id, state: t.state };
    }
    why = t;
    if (!/stands on it|tiles of run|track ends right after/.test(t)) break;
    ff(15);
  }
  return { ok: false, why };
};
const trains = () => g.fleet.trains.map((t) => ({ id: t.id, name: t.name, mode: t.mode, state: t.state, at: t.headTile && [t.headTile.x, t.headTile.y], stop: t.schedule[t.routeIndex]?.stationId, note: t.note ?? t.stuckReason ?? undefined, cargo: t.wagons.map((w) => (w.cargo ? w.cargo + ':' + Math.round(w.amount) : '-')).join(',') }));
