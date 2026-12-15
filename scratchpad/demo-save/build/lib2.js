// ---------------------------------------------------------------- builders for the demo world
const LOG = [];
const say = (...a) => LOG.push(a.map((v) => (typeof v === 'string' ? v : JSON.stringify(v))).join(' '));
const LINESD = (window.__demoLines ??= {});
const NAMED = (window.__demoNamed ??= {});
/** One routed leg; returns its path tiles or null. */
const seg = (a, b, cls) => free(() => {
  const r = planRoute(B, { x: a[0], y: a[1] }, { x: b[0], y: b[1] }, cls, 0);
  if (!r) { say('ROUTE none', a, b); return null; }
  if (!r.check.ok) { say('ROUTE refused', a, b, r.check.reason, r.check.at !== undefined ? r.pieces[r.check.at] : ''); return null; }
  const res = layRoute(B, r);
  if (res !== 'laid') { say('ROUTE', res, a, b); if (res === 'none') return null; }
  return r.path;
});
/** A line through waypoints. */
const way = (name, cls, pts) => {
  const path = (LINESD[name] ??= { cls, path: [] }).path;
  for (let i = 0; i + 1 < pts.length; i++) {
    const p = seg(pts[i], pts[i + 1], cls);
    if (!p) { say('WAY', name, 'stopped at leg', i); return false; }
    for (const t of p) if (!path.length || path[path.length - 1].x !== t.x || path[path.length - 1].y !== t.y) path.push(t);
  }
  return true;
};
const plain = (x, y) => { const p = T(x, y); return !!p && p.kind === 'straight' && !p.unit && p.links.length === 1 && !B.stationForTrackTile?.(x, y) && !B.bridgeAt(x, y); };
const axisOf = (x, y) => { const p = T(x, y); return p ? (p.links[0].includes(Dir.E) || p.links[0].includes(Dir.W) ? 'h' : 'v') : null; };
const SW = { h: { W: { S: 7, N: 3 }, E: { S: 1, N: 5 } }, v: { N: { E: 0, W: 4 }, S: { E: 6, W: 2 } } };
/**
 * A switch laid into a plain straight run. `at` is the first (least x or y) of the n tiles it replaces,
 * `stem` the side trains come from to diverge, `div` the side the diverging lane leaves to.
 * Returns the member tile of the turn exit (a route can set off from it), or null.
 */
const sw = (at, stem, div, cls = 'branch') => free(() => {
  const [x, y] = at, n = cls === 'branch' ? 2 : cls === 'main' ? 3 : cls === 'trunk' ? 4 : 1;
  const ax = axisOf(x, y);
  if (!ax) { say('SW no track', at); return null; }
  const rot = SW[ax][stem]?.[div];
  if (rot === undefined) { say('SW bad sides', at, ax, stem, div); return null; }
  const tiles = [...Array(n)].map((_, i) => (ax === 'h' ? [x + i, y] : [x, y + i]));
  if (!tiles.every(([tx, ty]) => plain(tx, ty) && axisOf(tx, ty) === ax)) { say('SW not plain', at); return null; }
  const anchor = ax === 'h' ? [x, div === 'N' ? y - (n - 1) : y] : [div === 'W' ? x - (n - 1) : x, y];
  const was = tiles.map(([tx, ty]) => { const p = T(tx, ty); return [tx, ty, p.kind, p.rot, p.cls]; });
  for (const [tx, ty] of tiles) B.removeTrack(tx, ty);
  const c = B.checkTrack(anchor[0], anchor[1], item('switch', cls), rot);
  if (!c.ok || !B.placeTrack(anchor[0], anchor[1], item('switch', cls), rot)) {
    for (const [tx, ty, k, r, cl] of was) B.placeTrack(tx, ty, item(k, cl), r);
    say('SW refused', at, c.reason); return null;
  }
  const e = g.track.switchExit(anchor[0], anchor[1], rot, cls, 'turn');
  return { exit: [e.x - DIR_DX[e.out], e.y - DIR_DY[e.out]], beyond: [e.x, e.y], anchor, rot };
});
const straightAt = (x, y) => { const p = T(x, y); return !!p && p.kind === 'straight' && !p.unit && p.links.length === 1 && !B.stationForTrackTile(x, y); };
/**
 * A passing loop beside a straight run of a branch line: `from`..`to` are the run's end tiles (inclusive), `side` N/S or E/W.
 * The run between the two switches may cross water on platforms; the lane beside it then gets platforms of its own.
 */
const loop = (from, to, side) => free(() => {
  const ax = axisOf(from[0], from[1]);
  const h = ax === 'h';
  const a = h ? Math.min(from[0], to[0]) : Math.min(from[1], to[1]), b = h ? Math.max(from[0], to[0]) : Math.max(from[1], to[1]);
  const fix = h ? from[1] : from[0], off = side === 'S' || side === 'E' ? 1 : -1;
  const at = (k, o = 0) => (h ? [k, fix + o] : [fix + o, k]);
  for (let k = a; k <= b; k++) {
    const ends = k <= a + 1 || k >= b - 1;
    if (!(ends ? plain(...at(k)) : straightAt(...at(k))) || axisOf(...at(k)) !== ax) { say('LOOP run not plain', at(k)); return null; }
  }
  for (let k = a; k <= b; k++) if (T(...at(k, off)) || B.stationAt(...at(k, off)) || B.decorAt(...at(k, off))) { say('LOOP side taken', at(k, off)); return null; }
  const wet = [];
  for (let k = a + 2; k <= b - 2; k++) {
    const t = at(k, off);
    if (ter(...t) === 3 && !B.bridgeAt(...t)) { if (!B.checkBuilding(...t, 'bridge_stone', 0).ok) { say('LOOP no platform', t); return null; } wet.push(t); continue; }
    const c = B.checkTrack(...t, item('straight'), h ? 1 : 0);
    if (!c.ok) { say('LOOP side refused', t, c.reason); return null; }
  }
  const s1 = sw(at(a), h ? 'W' : 'N', side), s2 = s1 && sw(at(b - 1), h ? 'E' : 'S', side);
  if (!s1 || !s2) {
    // nothing half-built is left behind: the first switch comes out and its straights go back
    if (s1) { B.removeTrack(...s1.anchor); for (const k of [a, a + 1]) B.placeTrack(...at(k), item('straight'), h ? 1 : 0); }
    say('LOOP switch failed', from, to); return null;
  }
  for (const t of wet) B.placeBuilding(...t, 'bridge_stone', 0);
  const loopTiles = [];
  for (let k = a + 2; k <= b - 2; k++) { if (B.placeTrack(...at(k, off), item('straight'), h ? 1 : 0)) loopTiles.push(at(k, off)); else say('LOOP gap', at(k, off)); }
  const forms = [T(...at(a))?.form, T(...at(b))?.form];
  if (forms.some((f) => f !== 'parallel')) say('LOOP forms', forms, from, to);
  return { main: [...Array(b - a - 3)].map((_, i) => at(a + 2 + i)), loop: loopTiles };
});
/** A dead-end siding beside a straight run: switch at `at` (first of its two tiles), lane of `len` tiles. */
const siding = (at, stem, side, len) => free(() => {
  const ax = axisOf(at[0], at[1]), h = ax === 'h';
  const off = side === 'S' || side === 'E' ? 1 : -1, dirn = stem === 'W' || stem === 'N' ? 1 : -1;
  const first = dirn > 0 ? 2 : -1;
  const lane = [...Array(len)].map((_, i) => (h ? [at[0] + first + dirn * i, at[1] + off] : [at[0] + off, at[1] + first + dirn * i]));
  for (const t of lane) { const c = B.checkTrack(...t, item('straight'), h ? 1 : 0); if (!c.ok || T(...t)) { say('SIDING refused', t, c.reason); return null; } }
  const s = sw(at, stem, side);
  if (!s) return null;
  for (const t of lane) B.placeTrack(...t, item('straight'), h ? 1 : 0);
  if (T(...at)?.form !== 'parallel' && T(at[0] + (h ? 1 : 0), at[1] + (h ? 0 : 1))?.form !== 'parallel') say('SIDING form not parallel', at);
  return lane;
});
const near = (cx, cy, r) => { const out = []; for (let y = cy - r; y <= cy + r; y++) for (let x = cx - r; x <= cx + r; x++) if (x > 0 && y > 0 && x < M.w - 1 && y < M.h - 1) out.push([x, y]); return out.sort((p, q) => Math.hypot(p[0] - cx, p[1] - cy) - Math.hypot(q[0] - cx, q[1] - cy)); };
/** A station beside standing track, nearest to (cx, cy) first; it must have a platform. */
const stn = (key, defId, cx, cy, r = 5, name) => free(() => {
  for (const [x, y] of near(cx, cy, r)) {
    if (T(x, y) || !g.regions.isTileUnlocked(x, y)) continue;
    for (let rot = 0; rot < 4; rot++) {
      if (!B.checkStation(x, y, defId, rot).ok) continue;
      const s = B.placeStation(x, y, defId, rot);
      if (!s) continue;
      const plat = B.platformTiles(s);
      if (plat.length && plat.every((p) => plain(p.x, p.y) || B.stationForTrackTile(p.x, p.y) === s)) { if (name) s.name = name; NAMED[key] = s.id; return s; }
      B.removeStation(s);
    }
  }
  say('STN none', key, defId, cx, cy); return null;
});
const works = (key, defId, cx, cy, r = 6) => free(() => {
  for (const [x, y] of near(cx, cy, r)) {
    if (!g.regions.isTileUnlocked(x, y)) continue;
    for (let rot = 0; rot < 2; rot++) if (B.checkBuilding(x, y, defId, rot).ok) { const b = B.placeBuilding(x, y, defId, rot); if (b) { NAMED[key] = [b.x, b.y]; return b; } }
  }
  say('WORKS none', key, defId, cx, cy); return null;
});
const decor = (defId, cx, cy, r = 3, count = 1) => free(() => {
  const out = [];
  for (const [x, y] of near(cx, cy, r)) {
    if (out.length >= count) break;
    if (!g.regions.isTileUnlocked(x, y)) continue;
    for (let rot = 0; rot < 4; rot++) if (B.checkDecor(x, y, defId, rot).ok) { const d = B.placeDecor(x, y, defId, rot); if (d) { out.push(d); break; } }
  }
  if (out.length < count) say('DECOR short', defId, cx, cy, out.length + '/' + count);
  return out;
});
const S = (key) => B.stationById(NAMED[key]);
/** The nearest tile to (x, y) that is open flat land with nothing on it. */
const snap = (x, y, r = 4) => { for (const [tx, ty] of near(x, y, r)) if ([0, 1, 5].includes(ter(tx, ty)) && !T(tx, ty) && !B.stationAt(tx, ty) && !B.buildingAt(tx, ty) && !B.decorAt(tx, ty) && g.regions.isTileUnlocked(tx, ty)) return [tx, ty]; say('SNAP none', x, y); return [x, y]; };
/** The free end of a line laid so far. */
const tip = (name) => { const p = LINESD[name].path; const t = p[p.length - 1]; return [t.x, t.y]; };
const ext = (name, pts) => way(name, LINESD[name].cls, [tip(name), ...pts.map(([x, y]) => snap(x, y))]);
/** The first switch that fits among the candidate tiles of a run (see `sw`). */
const swAny = (cands, stem, div, cls = 'branch') => { const keep = LOG.length; for (const at of cands) { const s = sw(at, stem, div, cls); if (s) { LOG.length = keep; return s; } } say('SWANY none', cands[0], cands[cands.length - 1]); return null; };
const span = (a, b, fn) => { const out = []; for (let k = a; a <= b ? k <= b : k >= b; k += a <= b ? 1 : -1) out.push(fn(k)); return out; };
/** A passing loop on a line near a point: the straight window of `len` tiles nearest to it that takes one. */
const loopNear = (name, at, len = 12, sides) => { for (const l of [len, len - 2, len - 4, len - 6].filter((v) => v >= 12)) { const r = loopNearLen(name, at, l, sides); if (r) return r; } say('LOOPNEAR none', name, at); return null; };
const loopNearLen = (name, at, len, sides) => {
  if (!LINESD[name]) return null;
  const path = LINESD[name].path, cands = [];
  for (let i = 0; i + len <= path.length; i++) {
    const a = path[i], b = path[i + len - 1];
    if (a.x !== b.x && a.y !== b.y) continue;
    if (Math.abs(a.x - b.x) + Math.abs(a.y - b.y) !== len - 1) continue;
    cands.push({ a, b, d: Math.hypot((a.x + b.x) / 2 - at[0], (a.y + b.y) / 2 - at[1]) });
  }
  cands.sort((p, q) => p.d - q.d);
  const keep = LOG.length;
  for (const c of cands.slice(0, 40)) {
    const h = c.a.y === c.b.y;
    for (const side of sides ?? (h ? ['N', 'S'] : ['E', 'W'])) {
      const made = loop([c.a.x, c.a.y], [c.b.x, c.b.y], side);
      if (made) { LOG.length = keep; return { ...made, side, from: [c.a.x, c.a.y], to: [c.b.x, c.b.y] }; }
    }
  }
  LOG.length = keep; return null;
};
const up = (s, level) => free(() => { while (s && s.level < level && B.upgradeStation(s)); return s?.level; });
/** A town: Townhouse, passenger Station and Warehouse beside the track near (cx, cy), then its houses by level. */
const town = (key, name, cx, cy, houseLevels, spread = [-4, 0, 4]) => {
  const horiz = axisOf(...(near(cx, cy, 3).find(([x, y]) => T(x, y)) ?? [cx, cy])) !== 'v';
  const at = (k) => (horiz ? [cx + k, cy] : [cx, cy + k]);
  const hall = stn(key + 'Hall', 'town', ...at(spread[1]), 3), st = stn(key + 'Station', 'station', ...at(spread[0]), 3), wh = stn(key + 'Wh', 'warehouse', ...at(spread[2]), 3);
  if (!hall) return null;
  g.towns.refresh();
  const t = g.towns.byStation(hall.id) ?? g.towns.found(hall);
  g.towns.rename(t, name);
  NAMED[key] = { hall: hall.id, station: st?.id, wh: wh?.id, houses: houseLevels };
  return { hall, st, wh, t };
};
/** The houses of a town, after everything that needs the trackside is placed. */
const housing = (key, dx = 0, dy = 0) => {
  const rec = NAMED[key], hall = B.stationById(rec.hall);
  const ds = decor('townhouse', hall.x + dx, hall.y + dy, 6, rec.houses.length);
  ds.forEach((d, i) => {
    const h = g.houses.at(d.x, d.y);
    if (!h) return;
    h.progress = 1;
    free(() => { while (h.level < rec.houses[i] && g.houses.upgrade(h)); });
    h.residents = Math.round(g.houses.capacity(h) * (0.72 + 0.25 * ((i * 37) % 10) / 10));
    g.houses.onChanged?.(h);
  });
  return ds.length;
};
/**
 * A straight line between two tiles of one row or column, laid tile by tile: platforms over water, a level
 * crossing where it meets a line running across. With `name` its tiles join that line's path.
 */
const straight = (cls, a, b, name) => free(() => {
  let ok = true;
  const h = a[1] === b[1], tiles = h ? span(a[0], b[0], (x) => [x, a[1]]) : span(a[1], b[1], (y) => [a[0], y]);
  const rank = ['narrow', 'branch', 'main', 'trunk'];
  for (const [x, y] of tiles) {
    const p = T(x, y);
    if (p) {
      if (p.kind === 'straight' && !p.unit && axisOf(x, y) === (h ? 'v' : 'h') && !B.stationForTrackTile(x, y)) {
        const was = [p.kind, p.rot, p.cls], low = rank.indexOf(cls) < rank.indexOf(was[2]);
        B.removeTrack(x, y);
        // a crossing names its lesser line first; turn 0 runs that one north to south
        const it = low ? { kind: 'crossing', cls, cls2: was[2] } : { kind: 'crossing', cls: was[2], cls2: cls };
        if (!B.placeTrack(x, y, it, (low ? !h : h) ? 0 : 1)) { B.placeTrack(x, y, item(was[0], was[2]), was[1]); say('LINE crossing refused', x, y); ok = false; }
        continue;
      }
      say('LINE blocked', x, y); ok = false; continue;
    }
    if (ter(x, y) === 3 && !B.bridgeAt(x, y) && !B.placeBuilding(x, y, 'bridge_stone', 0)) { say('LINE no platform', x, y); ok = false; continue; }
    const c = B.checkTrack(x, y, item('straight', cls), h ? 1 : 0);
    if (!c.ok || !B.placeTrack(x, y, item('straight', cls), h ? 1 : 0)) { say('LINE refused', x, y, c.reason); ok = false; }
  }
  if (name) { const path = (LINESD[name] ??= { cls, path: [] }).path; for (const [x, y] of tiles) path.push({ x, y }); }
  return ok;
});
/** Join two standing rail ends with the planner; with `name` the tiles join that line's path. */
const join = (a, b, cls, name) => { const p = seg(a, b, cls); if (p && name) { const path = (LINESD[name] ??= { cls, path: [] }).path; for (const t of p) path.push(t); } return !!p; };
/** Lower every raised tile of a box to the plain, a level at a time, as the Lower tool does; returns the steps made. */
const flatten = (x0, y0, x1, y1) => free(() => {
  let steps = 0;
  for (let pass = 0; pass < 8; pass++) {
    let any = false;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (lvl(x, y) > 0 && ter(x, y) !== 3 && B.reshapeGround([{ x, y }], -1)) { steps++; any = true; }
    if (!any) break;
  }
  return steps;
});
/** A straight line through a hill: the Drill digs what its tiles need (cover dug, the foot cut), then the rail goes in, under cover as the Drill's and in the cutting as open-air rail (as `layRoute` lays a tunnel's). */
const drillLine = (cls, a, b, name) => free(() => {
  const h = a[1] === b[1], tiles = h ? span(a[0], b[0], (x) => [x, a[1]]) : span(a[1], b[1], (y) => [a[0], y]);
  const pieces = tiles.map(([x, y]) => ({ kind: 'track', x, y, item: item('straight', cls), rot: h ? 1 : 0 }));
  const c = B.checkDrillLine(pieces, 0);
  if (!c.ok) { say('DRILL refused', a, b, c.reason, c.at !== undefined ? pieces[c.at] : ''); return false; }
  if (c.dig && !B.dig(tiles.map(([x, y]) => ({ x, y })), 0)) { say('DRILL no dig', a, b); return false; }
  const was = B.insideMode;
  let ok = true;
  try {
    for (const p of pieces) { B.insideMode = B.underground.isDug(p.x, p.y); if (!B.placeLine([p])) { say('DRILL rail refused', p.x, p.y, B.checkTrack(p.x, p.y, p.item, p.rot).reason); ok = false; break; } }
  } finally { B.insideMode = was; }
  if (name) { const path = (LINESD[name] ??= { cls, path: [] }).path; for (const [x, y] of tiles) path.push({ x, y }); }
  return ok;
});
const LOOPS = (NAMED.loops ??= {});
/** A loop laid on an exact run and remembered under `key`. */
const loopAt = (key, from, to, side) => { const l = loop(from, to, side); if (!l) { say('LOOPAT failed', key, from, to, side); return null; } LOOPS[key] = { from, to, side }; return l; };
/** A loop near a point (see `loopNear`), remembered under `key`. */
const loopBy = (key, name, at, len, sides) => { const l = loopNear(name, at, len, sides); if (l) LOOPS[key] = { from: l.from, to: l.to, side: l.side }; return l; };
/** A building beside the through track of a loop, `k` tiles along from its middle, on the side away from the lane. */
const beside = (key, defId, loopKey, k = 0, name) => {
  const lp = LOOPS[loopKey];
  if (!lp) { say('BESIDE no loop', loopKey); return null; }
  const h = lp.from[1] === lp.to[1];
  const c = Math.round((h ? lp.from[0] + lp.to[0] : lp.from[1] + lp.to[1]) / 2) + k;
  const off = lp.side === 'S' || lp.side === 'E' ? -1 : 1;
  const pos = h ? [c, lp.from[1] + off] : [lp.from[0] + off, c];
  const keep = LOG.length;
  const s = stn(key, defId, pos[0], pos[1], 0, name);
  if (s) return s;
  LOG.length = keep;
  return stn(key, defId, pos[0], pos[1], 1, name);
};
/** A station at an exact tile (any turn that gives it a platform). */
const stnAt = (key, defId, x, y, name) => stn(key, defId, x, y, 0, name);
/** The named buildings of a town standing already: register it and give it its name. */
const townOf = (key, name, hallKey, stationKey, whKey, houseLevels) => {
  g.towns.refresh();
  const hall = S(hallKey);
  if (!hall) { say('TOWN no hall', key); return false; }
  g.towns.rename(g.towns.byStation(hall.id) ?? g.towns.found(hall), name);
  NAMED[key] = { hall: hall.id, station: NAMED[stationKey], wh: NAMED[whKey], houses: houseLevels };
  return true;
};
