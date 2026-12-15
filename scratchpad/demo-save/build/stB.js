// Variant B: the closing pole is placed, the wires go live, and the electrics take over the express track.
const out = {};
const [px, py] = NAMED.missingPole;
out.pole = free(() => !!B.placeDecor(px, py, 'power_line', 0));
out.live = g.catenary.substations.filter((s0) => s0.powered).length + '/' + g.catenary.substations.length;
// the plain wire now reaches the far end of the west line, with a battery of its own, so an electric that pulls aside there keeps its power
free(() => {
  for (const x of span(46, 53, (v) => v)) if (T(x, 103) && B.checkSupply(x, 103, 'catenary').ok) B.placeSupply(x, 103, 'catenary');
  for (const x of span(78, 91, (v) => v)) if (T(x, 102) && B.checkSupply(x, 102, 'catenary').ok) B.placeSupply(x, 102, 'catenary');
  const b = works('battery48', 'substation', 48, 105, 1);
  for (const x of [50, 52, 54]) for (const [px, py] of [[x, 105], [x, 104], [x, 106]]) if (B.checkDecor(px, py, 'power_line', 0).ok && B.placeDecor(px, py, 'power_line', 0)) break;
  out.extra = !!b;
});
// more generation for the electrics: hydro plants where the river meets the pole line, a second power plant beside the first, all upgraded
works('hydro2', 'hydro_plant', 87, 104, 2);
works('hydro3', 'hydro_plant', 95, 105, 2);
works('hydro4', 'hydro_plant', 90, 105, 2);
works('powerPlant2', 'power_plant', 115, 109, 2);
free(() => { for (const b of B.buildings.values()) { if (b.id === 'power_plant') { B.upgradeBuilding(b); B.upgradeBuilding(b); } if (b.id === 'hydro_plant') B.upgradeBuilding(b); } });
out.plants = [...B.buildings.values()].filter((b) => /plant/.test(b.id)).map((b) => `${b.id}@${b.x},${b.y} L${b.level ?? 1}`);
out.live = g.catenary.substations.filter((s0) => s0.powered).length + '/' + g.catenary.substations.length;
g.stores.grid.add('power', 1e6);
// the diesel express goes back to the roster; the TGV takes its track under the high-voltage wire
const old = g.fleet.trains.find((t) => t.name === 'Homokvári expressz');
if (old) g.fleet.recall(old);
const X = NAMED.xdepot, D = NAMED.depot;
const stop = (id, o = {}) => ({ id, waitFull: false, minDwell: 8, maxDwell: 40, ...o });
const r1 = train('TGV Homokvár', ['tgv'], ['pullman', 'pullman', 'steel_coach'], [stop(NAMED.hubExpress, { minDwell: 30, maxDwell: 45 }), stop(NAMED.westExpress, { minDwell: 30, maxDwell: 45 })], 'schedule', X);
// an electric goods train under the plain wire, hub to the west town and back
const r2 = train('V63 Gigant tehervonat', ['v63'], ['battery_cart', 'boxcar', 'steel_hopper'], [stop(NAMED.hubWarehouse, { depart: 'reverse' }), stop(NAMED.west.wh, { depart: 'reverse' })], 'schedule', D);
out.made = [r1, r2];
const pw = [];
for (let i = 0; i < 9; i++) { ff(100); pw.push(Math.round(g.stores.grid.get('power'))); }
out.powerOverTime = pw;
out.tier = g.economy.tier;
out.trains = g.fleet.trains.filter((t) => /TGV|V63/.test(t.name)).map((t) => `${t.name} | ${t.state} @${t.headTile?.x},${t.headTile?.y} | ${t.lastMessage ?? ''}`);
out.traffic = g.traffic.report(g.fleet.trains).counters;
out.wiresLive = [...g.catenary.entries()].filter((e) => g.catenary.isLive(e.x, e.y)).length + '/' + [...g.catenary.entries()].length;
return { out, LOG };
