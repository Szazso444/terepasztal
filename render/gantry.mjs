// #1005 (#1004): a Power Plant with one pylon down and to the side on flat free ground of seed 4242, so its gantry stands
// off its wall; then a road laid on the gantry's tile. Develop leaves the gantry on the road; the branch restrings and
// moves it. The log lists the take-offs (gantry places) before and after.
// Run: SCRIPT=render/gantry.mjs bash render/check.sh <game> <out> rendering/gantry-restring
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


  // the plant on flat free ground, then a pylon tried round it (within the plant's reach) until its gantry stands two
  // or more tiles off the plant's footprint: off its wall, where only free ground will do
  a.log('scene',await a.ev(`(()=>{const b=game.builder;b.free=true;game.regions.unlocked.fill(true);
    const it={kind:'straight',cls:'branch',cls2:'branch'};
    const free=(x,y)=>!b.track.has(x,y)&&!b.buildingAt(x,y)&&!b.decorAt(x,y)&&b.checkLine([{kind:'track',x,y,item:it,rot:1}]).ok;
    let found=null;
    for(let d=0;d<60&&!found;d++)for(const y of d?[61-d,61+d]:[61]){for(let x=20;x<b.track.w-20&&!found;x++){let all=true;for(let dy=-2;dy<=8&&all;dy++)for(let dx=-3;dx<=10;dx++)if(!free(x+dx,y+dy)){all=false;break}if(all)found={x,y}}if(found)break}
    if(!found)return 'NO GROUND';
    const pl=b.placeBuilding(found.x,found.y,'power_plant',0);if(!pl)return 'NO PLANT';
    const foot=[];for(let dy=-2;dy<=8;dy++)for(let dx=-2;dx<=8;dx++)if(b.buildingAt(found.x+dx,found.y+dy)===b.buildingAt(found.x,found.y))foot.push([found.x+dx,found.y+dy]);
    const off=(gx,gy)=>Math.min(...foot.map(([x,y])=>Math.max(Math.abs(x-gx),Math.abs(y-gy))));
    const tried=[];window.__WANT=${process.env.WANT||'null'};
    for(let dy=-7;dy<=11;dy++)for(let dx=-7;dx<=11;dx++){const x=found.x+dx,y=found.y+dy;if(off(x,y)<2||!free(x,y))continue;
      if(!b.placeDecor(x,y,'pylon',0))continue;game.rebuildPower();
      const g=[...game.powerLines.takeoffs].map(k=>k.split(',')).find(p=>p.length===3);
      if(g){const gx=Math.round(+g[0]),gy=Math.round(+g[1]);tried.push([dx,dy,gx-found.x,gy-found.y,off(gx,gy)]);
        if(window.__WANT?(dx===window.__WANT[0]&&dy===window.__WANT[1]):(game.powerLines.gantryOn&&game.powerLines.gantryOn(gx,gy))){window.__S={x:found.x+2,y:found.y+2,gx,gy};return JSON.stringify({found,pylon:[x,y],gantry:[+g[0],+g[1]],off:off(gx,gy),foot:foot.length,tried:tried.length})}}
      b.removeDecor(x,y);game.rebuildPower()}
    return 'NONE OFF WALL '+JSON.stringify({found,foot:foot.length,tried:tried.slice(0,40)})})()`));
  await a.ev('__tick(30)');
  const S=await a.ev('window.__S');
  if(!S){a.log('NO GANTRY');return}
  const gant=()=>a.ev(`JSON.stringify([...game.powerLines.takeoffs])`);
  a.log('takeoffs before',await gant());
  await go('gantry-before',S.x,S.y,5,10);
  const gx=S.gx,gy=S.gy;
  a.log('road',gx,gy,await a.ev(`game.builder.placeRoad(${gx},${gy})`));
  await a.ev('__tick(30)');
  a.log('takeoffs after',await gant());
  await go('gantry-after',S.x,S.y,5,10);
};
