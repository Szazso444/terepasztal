// 12-30: a plant's gantry on the edge of tiles (#1008). A Power Plant, a pylon to its west-north-west (the layout
// of powerLines.test's 'on the edge of tiles' case), then a road on the tile only the branch counts as under the gantry.
// Develop: the gantry stays over the road. Branch: it moves off. Run: SCRIPT=render/gantry.mjs bash render/check.sh ...
// Run: SCRIPT=render/panto.mjs bash render/check.sh <game> <out> <branch>
const tag='x';
const NARROW=false;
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
  await a.ev(`(()=>{const s=document.createElement('style');s.textContent='*,*::before,*::after{animation:none!important;transition:none!important}.now-playing,.toast,[stroke-dashoffset],#reward-card{visibility:hidden!important}.sit-ring{--done:0%!important}';document.head.append(s);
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
  a.log('scene',await a.ev(`(()=>{const b=game.builder;b.free=true;game.regions.unlocked.fill(true);
    const free=(x,y)=>!b.track.has(x,y)&&!b.buildingAt(x,y)&&!b.decorAt(x,y)&&!b.roads.has(x,y)&&b.checkLine([{kind:'track',x,y,item:{kind:'straight',cls:'branch',cls2:'branch'},rot:1}]).ok;
    let f=null;for(let d=0;d<60&&!f;d++)for(const y of d?[61-d,61+d]:[61]){for(let x=30;x<b.track.w-20&&!f;x++){let all=true;for(let dy=-6;dy<=6&&all;dy++)for(let dx=-12;dx<=6;dx++)if(!free(x+dx,y+dy)){all=false;break}if(all)f={x,y}}if(f)break}
    if(!f)return 'NO GROUND';
    const p=b.placeBuilding(f.x,f.y,'power_plant',0);if(!p)return 'NO PLANT';
    const L=game.powerLines,c=[];for(let dx=-9;dx<=-2;dx++)for(let dy=-6;dy<=6;dy++)c.push([dx,dy]);for(let dy=-6;dy<=-2;dy++)for(let dx=-1;dx<=6;dx++)c.push([dx,dy]);
    let hit=null,tried=0;
    for(const [dx,dy] of c){if(!b.placeDecor(f.x+dx,f.y+dy,'pylon',0))continue;tried++;game.stringPower();
      const half=[...L.takeoffs].map(k=>k.split(',').slice(0,2).map(Number)).find(k=>Math.abs(Math.abs(k[0]%1)-0.5)<1e-6||Math.abs(Math.abs(k[1]%1)-0.5)<1e-6);
      if(L.offWall.size&&half){hit={dx,dy,at:half};break}
      b.removeDecor(f.x+dx,f.y+dy)}
    if(!hit)return 'NO HALF GANTRY after '+tried;
    // the tile rounding never picks: the lower of the two along each half coordinate
    const t=hit.at.map(v=>Math.abs(Math.abs(v%1)-0.5)<1e-6?Math.floor(v):Math.round(v));
    window.__S={x:f.x,y:f.y,ax:hit.at[0],ay:hit.at[1],rx:t[0],ry:t[1]};
    return JSON.stringify({f,w:p.w,h:p.h,tried,hit,road:t})})()`));
  const S=await a.ev('window.__S');
  const wall=async(n)=>a.log(n,await a.ev(`JSON.stringify([[...game.powerLines.offWall],[...game.powerLines.takeoffs]])`));
  await a.ev('__tick(30)');await wall('gantry before');
  await go('gantry-before',S.ax,S.ay,5,2);
  await go('gantry-before-z4',S.ax,S.ay,4,2);
  a.log('road',await a.ev(`game.builder.placeRoad(${S.rx},${S.ry})`));
  await a.ev('__tick(30)');await wall('gantry after road');
  await go('gantry-road',S.ax,S.ay,5,2);
  await go('gantry-road-z4',S.ax,S.ay,4,2);
};
