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
  // #971: farms past the animal cap (40), then one full farm demolished: its room should go to the short farm.
  // farms need track beside them and owned land: own every chunk, lay straight runs on several rows, then farms on both
  // sides of each run (12-24: with no track, checkStation refused every spot)
  const info=JSON.parse(await a.ev(`(()=>{const b=game.builder,m=game.map,A=game.world.ambient;b.free=true;game.regions.unlocked.fill(true);
    const item={kind:'straight',cls:'branch',cls2:'branch'},placed=[],why={};let rows=0;
    for(let y=Math.floor(m.h/2)-60;y<m.h-30&&placed.length<14;y+=9){let run=0;
      for(let x=Math.floor(m.w/2)-60;x<Math.floor(m.w/2)+60;x++){if(b.placeTrack(x,y,item,1))run++;}
      if(run<20)continue;rows++;
      for(let x=Math.floor(m.w/2)-60;x<Math.floor(m.w/2)+60&&placed.length<14;x+=2)for(const dy of [-3,-2,1]){
        const c=b.checkStation(x,y+dy,'farm');if(!c.ok){why[c.reason]=(why[c.reason]||0)+1;continue}
        const s=b.placeStation(x,y+dy,'farm');if(s){placed.push({id:s.id,x:s.x,y:s.y});break}}}
    b.free=false;window.__farms=placed;return JSON.stringify({rows,placed,animals:A.animals,why})})()`));
  a.log('farms',JSON.stringify(info));
  await a.ev('__tick(5)');
  const st=()=>a.ev(`(()=>{const A=game.world.ambient;const out=[];for(const [id,s] of A.sites)out.push([id,s.grazers.length,!!s.short]);return JSON.stringify({animals:A.animals,sites:out})})()`);
  a.log('before',await st());
  const f=info.placed, last=f[f.length-1], first=f[0];
  const r=f[Math.min(9,f.length-1)];await go('farm-short',r.x,r.y,5,30);await go('farms',f[Math.floor(f.length/2)].x,f[Math.floor(f.length/2)].y,2,10);
  a.log('removed',await a.ev(`(()=>{const S=game.builder.stations.find(s=>s.id===${JSON.stringify(first.id)});return S?game.builder.removeStation(S):'nostation'})()`));
  await a.ev('__tick(5)');
  a.log('after',await st());
  await go('farm-refilled',r.x,r.y,5,30);await go('farms-after',f[Math.floor(f.length/2)].x,f[Math.floor(f.length/2)].y,2,10);
};
