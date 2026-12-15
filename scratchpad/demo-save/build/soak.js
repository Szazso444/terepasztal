// Soak: run the clock and watch that every train keeps getting somewhere.
const out = {};
const seen = new Map();
const mark = () => { for (const t of g.fleet.trains) { const k = t.headTile ? t.headTile.x + ',' + t.headTile.y : '-'; (seen.get(t.id) ?? seen.set(t.id, new Set()).get(t.id)).add(k); } };
const N = window.__soak ?? 30;
for (let i = 0; i < N; i++) { ff(50); mark(); }
out.trains = g.fleet.trains.map((t) => `${t.id} ${t.name} | ${t.state} @${t.headTile?.x},${t.headTile?.y} → ${B.stationById(t.schedule[t.routeIndex]?.stationId)?.name} | ${t.lastMessage ?? ''} | by ${t.blockedBy ?? t.claimBlocker ?? '-'} | places ${seen.get(t.id).size}/${N}`);
out.traffic = g.traffic.report(g.fleet.trains).counters;
out.groups = g.traffic.report(g.fleet.trains).blockingGroups.map((b) => b.trains.join('>'));
out.day = g.clock.day; out.money = Math.round(g.economy.money); out.earned = Math.round(g.economy.earned); out.tier = g.economy.tier;
out.live = g.catenary.substations.filter((s0) => s0.powered).length;
return out;
