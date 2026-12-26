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
  a.log(await a.ev(`(()=>{const b=game.builder,m=game.map,out=[];b.free=true;const S={kind:'straight',cls:'branch',cls2:'branch'};
    const rows=[];
    for(let y=44;y<m.h-6&&rows.length<22;y+=3){let s=-1,best=[0,0];for(let x=40;x<110;x++){if(b.checkTrack(x,y,S,1).ok){if(s<0)s=x;if(x-s+1>best[1])best=[s,x-s+1]}else s=-1}
      if(best[1]<16)continue;let d=null,x0=best[0];for(;x0<best[0]+6&&!d;x0++)d=b.placeStation(x0,y,'depot',0);if(!d)continue;
      let x=d.x+2;while(x<best[0]+Math.min(best[1],30)&&b.placeTrack(x,y,S,1))x++;
      let q=null,w=null;for(let i=d.x+4;i<x&&!q;i++)q=b.placeStation(i,y-1,'station',0);for(let i=x-2;i>d.x+6&&!w;i--)w=b.placeStation(i,y-1,'station',0);
      if(!q||!w){out.push('no stations '+y);continue}
      const l=game.inventory.add('mav375',0),k=[0,1,2].map(()=>game.inventory.add('wood_hopper',0));
      const t=game.fleet.create([l.uid],k.map(v=>v.uid),[q.id,w.id],undefined,'schedule',d.id);
      if(typeof t==='string'){out.push(t);continue}t.coal=t.coalCap;t.water=t.waterCap;t.oil=t.oilCap;rows.push([d.x,y,x]);}
    b.free=false;window.__rows=rows;
    // shore tile with the most mixed surroundings
    let bs=null,bv=-1;const wet=(x,y)=>m.waterSurface[y*m.w+x]>-1&&m.waterSurface[y*m.w+x]<250?1:0;
    const terr={};for(const t of m.terrain)terr[t]=(terr[t]||0)+1;
    window.__terr=terr;return JSON.stringify({rows,out,terr,ws:[...m.waterSurface.slice(0,12)],trains:game.fleet.trains.length})})()`));
  const cam=(x,y,z)=>a.ev(`(()=>{const c=game.camera;const p=game.world.surfacePoint(${x},${y});c.zoomIndex=${z};c.zoom=c.targetZoom;c.centerOn(p.x,p.y);return 1})()`);
  const go=async(n,x,y,z,ticks,night=false)=>{const t0=Date.now();
    if(night)await a.ev(`(()=>{const c=game.clock;c.time=(Math.floor(c.days)+1.93)*(c.time/c.days);return 1})()`);else await day();
    await cam(x,y,z);await a.ev('__seed(7);__tick(2)');await settle(n);
    // a wheel's place in its turn depends on when the vehicle's sprite pages came in, which is wall-clock time: set to
    // zero before the ticks that lead to the picture
    await a.ev(`game.trainRenderer.spin.clear();__seed(${n.length*97+11});__tick(${ticks})`);await settle(n);await a.ev('__seed(13);__draw();1');await a.sleep(200);
    await a.shot(n+'-'+tag);a.log('shot',n,((Date.now()-t0)/1000).toFixed(1)+' s')};
  // #967: about twenty steam trains running, past the smoke cap (720 puffs): the late trains in the fleet should smoke
  const rows=JSON.parse(await a.ev('JSON.stringify(__rows)'));
  await a.ev('__seed(3);game.clock.setSpeed(3);1');
  for(let i=0;i<40;i++){await a.ev('__tick(60)');}
  a.log('trains',await a.ev(`JSON.stringify(game.fleet.trains.map(t=>[t.state,+t.speed.toFixed(2)]))`),'puffs',await a.ev('game.smoke.puffs.length'));
  // 12-26: 22 trains at their real speeds keep about 360 puffs, under the cap (720). With CAP=1 the smoke is told the
  // trains run at speed 3 (a proxy over each train; nothing else sees it), which fills the cap
  if(process.env.CAP)await a.ev(`(()=>{const s=game.smoke,u=s.update.bind(s);s.update=(tr,...r)=>u(tr.map(t=>t.state==='moving'?Object.create(t,{speed:{value:3}}):t),...r);return 1})()`);
  // 12-26: the puffs alive near each train (nearest head on screen), in fleet order: at the cap the late trains get few on develop
  for(let r=0;r<3;r++){await a.ev('__tick(120)');a.log('puffs by train',await a.ev(`(()=>{const T=game.fleet.trains.map(t=>{const h=t.headPos??t.poses?.[0];return h?game.world.surfacePoint(h.x,h.y):null});const c=T.map(()=>0);
    for(const p of game.smoke.puffs){let b=-1,bd=1e9;T.forEach((q,i)=>{if(!q)return;const d=Math.hypot(p.s.x-q.x,p.s.y-q.y);if(d<bd){bd=d;b=i}});if(b>=0&&bd<400)c[b]++}return JSON.stringify({n:game.smoke.puffs.length,c})})()`))}
  const head=JSON.parse(await a.ev(`JSON.stringify(game.fleet.trains.map(t=>t.headPos??{x:60,y:50}))`));
  const n=head.length;
  await go('smoke-first',head[0].x,head[0].y,4,60);
  await go('smoke-last',head[n-1].x,head[n-1].y,4,60);
  await go('smoke-mid',head[n>>1].x,head[n>>1].y,4,60);
  await go('smoke-wide',head[n>>1].x,head[n>>1].y,2,60);
  a.log('puffs end',await a.ev('game.smoke.puffs.length'));
};
