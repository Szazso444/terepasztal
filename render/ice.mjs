// Frame-exact pictures of the same places, for two builds: the loop never runs by itself, Math.random is seeded, every
// frame is ticked by hand. Trains, shore, rain, fog, walkers, grassland, the overview map. SHORE='[x,y]' picks the shore.
// Add the places a pull request touches at the end, with go(name, x, y, zoomIndex, ticks). Run by check.sh.
const tag='x';
export default async (a)=>{
  // no sound: the synth draws from Math.random at moments set by the wall clock (effect throttling, the music timer),
  // which would shift the seeded stream
  await a.send('Page.addScriptToEvaluateOnNewDocument',{source:`
    window.AudioContext=undefined;window.webkitAudioContext=undefined;
    window.__seed=(s)=>{let t=s>>>0;Math.random=()=>{t=(t+0x6D2B79F5)|0;let r=Math.imul(t^(t>>>15),1|t);r=(r+Math.imul(r^(r>>>7),61|r))^r;return((r^(r>>>14))>>>0)/4294967296}};
    let g;Object.defineProperty(window,'game',{configurable:true,get:()=>g,set(v){g=v;let lp;Object.defineProperty(v,'loop',{configurable:true,get:()=>lp,set(l){lp=l;l.start=()=>{}}});window.__T=1e6;
      window.__tick=(n)=>{for(let i=0;i<n;i++){v.loop.last=window.__T;window.__T+=1000/60;v.loop.tick(window.__T)}return v.clock.time}}});`});
  await a.nav('#seed=4242&new');await a.ev('__seed(1);1');
  // the music title and CSS transitions run on wall time: they differ between two runs of the same build
  await a.ev(`(()=>{const s=document.createElement('style');s.textContent='*,*::before,*::after{animation:none!important;transition:none!important}.now-playing,.toast,[stroke-dashoffset]{visibility:hidden!important}.sit-ring{--done:0%!important}';document.head.append(s);
    // draws a frame without advancing anything (the same time stamp, so dt is 0). The swaying things and the smoke step
    // once per call whatever dt is, and how many of these draws a wait takes differs from run to run: held for them
    // (the rain is held with them; a draw has no time to move it anyway)
    // the birds and the ambient figures step by the wall clock (performance.now) on their own: they read the hand-ticked
    // clock instead (12-24: the control differed in most pictures by the birds and their ground shadows)
    for(const o of [window.game.world.wildlife,window.game.world.ambient].filter(Boolean)){const u=o.update.bind(o);o.update=(...r)=>{const pn=performance.now;performance.now=()=>window.__T;try{return u(...r)}finally{performance.now=pn}}}
    window.__draw=()=>{const v=window.game,held=[v.world.treeSway,v.world.desertWind,v.world.buildingLife,v.world.wildlife,v.world.ambient,v.smoke,v.rain].filter(Boolean);
      const own=held.map(h=>Object.hasOwn(h,'update')?h.update:null);for(const h of held)h.update=()=>{};v.loop.last=window.__T;v.loop.tick(window.__T);held.forEach((h,i)=>{if(own[i])h.update=own[i];else delete h.update})};return 1})()`);
  a.log('webgl2',await a.ev(`(()=>{const g=document.createElement('canvas').getContext('webgl2');if(!g)return 'MISSING';const e=g.getExtension('WEBGL_debug_renderer_info');return e?g.getParameter(e.UNMASKED_RENDERER_WEBGL):'yes'})()`));
  // until the landscape workers have painted every chunk of the view
  const settle=async(n)=>{for(let i=0;i<1500;i++){if(await a.ev('__draw();(()=>{const L=game.world.landscape;return !L.active||L.sharpReady})()'))return;await a.sleep(200)}a.log('NOT PAINTED after 5 min: '+n)};
  // late morning to early afternoon: the clock only ever jumps forward
  const day=()=>a.ev(`(()=>{const c=game.clock,f=c.dayFraction;if(f<0.4||f>0.6)c.time=(Math.floor(c.days)+(f>0.45?1:0)+0.45)*(c.time/c.days);return 1})()`);
  await a.ev(`__rules.lineAgeLocks=0;__rules.eventsOn=0;game.economy.money=1e7;game.clock.setSpeed(0);game.clock.time=240*8.45;1`);
  const cam=(x,y,z)=>a.ev(`(()=>{const c=game.camera;const p=game.world.surfacePoint(${x},${y});c.zoomIndex=${z};c.zoom=c.targetZoom;c.centerOn(p.x,p.y);return 1})()`);
  const go=async(n,x,y,z,ticks,night=false)=>{const t0=Date.now();
    if(night)await a.ev(`(()=>{const c=game.clock;c.time=(Math.floor(c.days)+1.93)*(c.time/c.days);return 1})()`);else await day();
    await cam(x,y,z);await a.ev('__seed(7);__tick(2)');await settle(n);
    // a wheel's place in its turn depends on when the vehicle's sprite pages came in, which is wall-clock time: set to
    // zero before the ticks that lead to the picture
    await a.ev(`game.trainRenderer.spin.clear();__seed(${n.length*97+11});__tick(${ticks})`);await settle(n);await a.ev('__seed(13);__draw();1');await a.sleep(200);
    await a.shot(n+'-'+tag);a.log('shot',n,((Date.now()-t0)/1000).toFixed(1)+' s')};
  // #977: a frozen pond with skaters, then a road laid across their rink (the town's street, which asks nothing of the
  // ground): on develop they skate on through it; with #977 they re-place within about a second.
  // winter: the weather setting on, the clock moved on a season at a time (the clock only goes forward)
  a.log('winter',await a.ev(`(()=>{game.settings.weather=true;const c=game.clock;for(let k=0;k<4&&(game.applySeason(true),game.season!=='winter');k++)c.time+=__rules.seasonDays*(c.time/c.days);
    const w=game.weather;w.kind='clear';w.intensity=0;w.visible=0;w.frost=1;return JSON.stringify({season:game.season,day:c.day,homes:[...game.houses.houses.values()].length})})()`));
  await a.ev('__tick(60)');
  // a new game has no houses: put a few by the biggest still water on owned land (the town council's own call)
  a.log('pond',await a.ev(`(()=>{const W=game.world,m=game.map,b=game.builder;let best=null;
    for(let y=2;y<m.h-2;y++)for(let x=2;x<m.w-2;x++){if(!W.bears(x,y))continue;let n=0;for(let v=-3;v<=3;v++)for(let u=-3;u<=3;u++)if(W.bears(x+u,y+v))n++;if(!best||n>best.n)best={x,y,n}}
    if(!best)return 'none';b.free=true;let put=0;
    for(let d=3;d<=8&&put<6;d++)for(let v=-d;v<=d&&put<6;v++)for(let u=-d;u<=d&&put<6;u++){if(Math.max(Math.abs(u),Math.abs(v))!==d||(u+v)%3)continue;if(b.townHouse(best.x+u,best.y+v,0))put++}
    b.free=false;return JSON.stringify({...best,put,homes:game.houses.houses.size})})()`));
  // the ice's people step only while the clock runs (game.ts hands them dt 0 when paused)
  await a.ev('game.clock.setSpeed(1);__tick(240)');
  const rinks=()=>a.ev(`JSON.stringify({season:game.season,frost:game.world.forWater?.ice?.frost,people:game.world.iceLife.count,places:game.world.iceLife.places})`);
  a.log('ice',await rinks());
  const P=JSON.parse(await rinks()).places.filter(p=>p.people>1);
  if(!P.length){a.log('NO RINK');return}
  const r=P[0],x0=Math.round(r.x),y0=Math.round(r.y);
  await go('rink',x0,y0,5,90);
  // a street across the middle of the rink, 9 tiles along x
  a.log('road',await a.ev(`(()=>{const t=[];for(let x=${x0}-4;x<=${x0}+4;x++)t.push({x,y:${y0}});game.builder.townStreet(t);return t.length})()`));
  await a.ev('__tick(120)');
  a.log('after road',await rinks());
  await go('rink-road',x0,y0,5,90);
  await a.ev('__tick(300)');
  a.log('later',await rinks());
  await go('rink-road-later',x0,y0,5,90);
};
