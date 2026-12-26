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
  // #979: a harbour frozen in. Level 2 keeps its boats sailing through a lane the tug breaks; level 1 stays moored.
  // a harbour wants open water behind and rails before it: find a shore spot whose only refusal is the missing track, lay
  // short straights round it until it may stand, then place it
  const h=JSON.parse(await a.ev(`(()=>{const b=game.builder,m=game.map,need=b.checkStation.length&&null;b.free=true;let s=null,tries=0;const why={};
    const cx=53,cy=11;
    const items=[{kind:'straight',cls:'branch',cls2:'branch'}];
    for(let d=0;d<Math.max(m.w,m.h)&&!s&&tries<4000;d++)for(let y=cy-d;y<=cy+d&&!s;y++)for(let x=cx-d;x<=cx+d&&!s;x++){
      if(Math.max(Math.abs(x-cx),Math.abs(y-cy))!==d||!game.world.isBuilt(x,y))continue;
      for(let r=0;r<4&&!s;r++){const c=b.checkStation(x,y,'harbour',r);if(c.ok){s=b.placeStation(x,y,'harbour',r);break}
        why[c.reason]=(why[c.reason]||0)+1;if(!/track/i.test(c.reason||''))continue;tries++;
        // straights on the ring round the 2x2 box, both ways, kept only if they make the harbour possible
        for(let v=y-2;v<=y+3&&!s;v++)for(let u=x-2;u<=x+3&&!s;u++)for(const rot of [0,1]){
          if(!b.placeTrack(u,v,items[0],rot))continue;if(b.checkStation(x,y,'harbour',r).ok){s=b.placeStation(x,y,'harbour',r);break}
          b.removeTrack?.(u,v)}}}
    b.free=false;window.__h=s;return JSON.stringify(s?{x:s.x,y:s.y,w:s.w,h:s.h,rot:s.rot,tries}:{tries,why})})()`));
  a.log('harbour',JSON.stringify(h));
  if(h.x===undefined){a.log('NO HARBOUR');return}
  a.log('winter',await a.ev(`(()=>{game.settings.weather=true;const c=game.clock;for(let k=0;k<4&&(game.applySeason(true),game.season!=='winter');k++)c.time+=__rules.seasonDays*(c.time/c.days);
    const w=game.weather;w.kind='clear';w.intensity=0;w.visible=0;w.frost=1;__h.level=2;return game.season})()`));
  await a.ev('game.clock.setSpeed(1);__tick(600)');
  const st=()=>a.ev(`(()=>{const F=game.world.banks?.floaters;return JSON.stringify({frost:game.weather.frost,iced:__h.iced,level:__h.level,lane:F?.lane?[...F.lane].filter(v=>v>0).length:null,boats:F?[...F.ports.values()].flatMap(p=>p.boats).map(f=>(f.voyage?'v':'-')+(f.shut?'s':'')+(f.tug?'t':'')).join(''):null})})()`);
  a.log('level 2',await st());
  const cx=h.x+h.w/2,cy=h.y+h.h/2;
  // 12-26: a boat out of view keeps its sprite where it was last drawn (boatView.ts returns before placing it), so look
  // at the harbour while measuring
  await day();await cam(cx,cy,3);
  const pos=()=>a.ev(`(()=>{const F=game.world.banks.floaters;let sp=0;for(let k=0;k<F.afloatCount;k++)if(F.afloat[k].speed!==0)sp++;return JSON.stringify({sailed:+F.sailed.toFixed(1),under:sp,at:[...F.ports.values()].flatMap(p=>p.boats).map(f=>[+f.body.x.toFixed(0),+f.body.y.toFixed(0),f.body.visible?1:0])})})()`);
  a.log('boats at',await pos());
  for(let k=1;k<=6;k++){await a.ev('__tick(900)');a.log('boats '+(15*k)+' s later',await pos())}
  await go('tug2',cx,cy,3,120);await go('tug2-near',cx,cy,5,60);await go('tug2-night',cx,cy,3,60,true);
  await a.ev('__h.level=1;game.weather.frost=1;__tick(900)');
  a.log('level 1',await st());
  await go('tug1',cx,cy,3,120);
};
