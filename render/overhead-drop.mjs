// #993: masts re-planned when a house's drop wire is strung again. A straight catenary line, a live pole line one tile in
// front of it, then a house whose drop crosses where a mast stands (place found by search on seed 4242): on develop the
// mast stays under the drop, and after the house is pulled down it moves for the wire that is gone. Frame-exact setup
// as in ice.mjs. Run: SCRIPT=render/overhead-drop.mjs bash render/check.sh <game> <out> <branch>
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

  // the masts of the last plan shown
  await a.ev(`(()=>{const o=game.overhead,set=o.set.bind(o);o.set=(p)=>{window.__M=p.masts.map(m=>m.foot.x.toFixed(2)+','+m.foot.y.toFixed(2));return set(p)};return 1})()`);
  // flat, free, owned ground at x 86..101, y 58..66: track along y=61, poles along y=62, the Power Plant at the west end
  a.log('scene',await a.ev(`(()=>{const b=game.builder;b.free=true;let track=0,wire=0,poles=0;const it={kind:'straight',cls:'branch',cls2:'branch'};
    for(let x=86;x<=101;x++){if(b.placeTrack(x,61,it,1))track++;if(b.placeSupply(x,61,'catenary'))wire++}
    const plant=!!b.placeBuilding(86,64,'power_plant',0);
    for(let x=88;x<=100;x+=2)if(b.placeDecor(x,62,'power_line',0))poles++;
    return JSON.stringify({track,wire,plant,poles,powered:game.power.isPowered(94,62)})})()`));
  await a.ev('__tick(60)');
  const facts=async(n)=>a.log(n,await a.ev(`JSON.stringify({homes:game.houses.houses.size,wireLines:game.powerLines.wireLines().length,masts:window.__M.join(' ')})`));
  await go('drop-before',95,62,5,30);
  await facts('before');
  a.log('add house',await a.ev('game.builder.townHouse(95,63,0)'));
  await a.ev('__tick(30)');
  await go('drop-after',95,62,5,30);
  await facts('after');
  a.log('remove house',await a.ev('game.builder.removeDecor(95,63)'));
  await a.ev('__tick(30)');
  await go('drop-removed',95,62,5,30);
  await facts('removed');
};
