// Stage 0: a late game's standing. Day 148, Electric Age, a purse and a stock worth of a long diesel era.
const out = {};
g.settings.autosave = false;
g.clock.time = daySeconds() * 147.35;
// straight to the Electric Age: the ages before it are long past, and their fanfares with them
g.economy.tier = 2;
g.toolbar.refresh();
g.economy.earned = 121400;
g.economy.money = 68250;
return { day: g.clock.day, tier: g.economy.tier };
