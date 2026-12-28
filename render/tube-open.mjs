// #1001 (#1000): a straight Hyperloop Tube on flat ground of seed 4242, and a selected train beside it: first a pod
// (the tube opens round it on both builds), then a train that is no pod (develop opens the tube round it too, the
// branch leaves it whole), then nothing selected. The selection is faked (`game.fieldSelected`), no train is built.
// Run: SCRIPT=render/tube-open.mjs bash render/check.sh <game> <out> rendering/1000-tube-open
const tag='x';
const NARROW=process.env.LOOP==='narrow';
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


  a.log('scene',await a.ev(`(()=>{const b=game.builder;b.free=true;game.regions.unlocked.fill(true);
    const it={kind:'straight',cls:'hyperloop',cls2:'hyperloop'};
    const free=(x,y)=>!b.track.has(x,y)&&!b.buildingAt(x,y)&&!b.decorAt(x,y)&&b.checkLine([{kind:'track',x,y,item:it,rot:1}]).ok;
    const LEN=16;let found=null;
    for(let d=0;d<60&&!found;d++)for(const y of d?[61-d,61+d]:[61]){let run=0;for(let x=20;x<b.track.w-10;x++){let all=true;for(let r=-2;r<=2;r++)if(!free(x,y+r)){all=false;break}run=all?run+1:0;if(run>=LEN){found={x:x-LEN+1,y};break}}if(found)break}
    if(!found)return 'NO GROUND';
    let laid=0;for(let x=found.x;x<found.x+LEN;x++)if(b.placeTrack(x,found.y,it,1))laid++;
    window.__S={x:found.x+LEN/2,y:found.y};return JSON.stringify({found,laid,tubes:game.world.tubes.pieces.size})})()`));
  await a.ev('__tick(30)');
  const S=await a.ev('window.__S');
  // the fake is kept selected: the game drops a selected train the fleet does not know
  await a.ev(`(()=>{const f=game.fleet,by=f.byId.bind(f);f.byId=(id)=>id===-1?game.fieldSelected:by(id);return 1})()`);
  const sel=(v)=>a.ev(`(()=>{game.fieldSelected=${v};return 1})()`);
  const alphas=async(n)=>a.log(n,await a.ev(`JSON.stringify([...game.world.tubes.pieces.values()].map(p=>+p.near.alpha.toFixed(2)))`));
  await sel(`{id:-1,pod:true,headPos:{x:${S.x},y:${S.y}}}`);await go('tube-pod',S.x,S.y,5,10);await alphas('near alpha, pod');
  await sel(`{id:-1,pod:false,headPos:{x:${S.x},y:${S.y}}}`);await go('tube-train',S.x,S.y,5,10);await alphas('near alpha, train');
  await sel('null');await go('tube-none',S.x,S.y,5,10);await alphas('near alpha, none');
};
