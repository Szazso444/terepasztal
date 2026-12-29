// 12-29 evening: pantographs and headlights on a wired line (pantograph.ts shadow/glint, fx.ts lamp matrices).
// Setup as loop-wire.mjs: a depot, a straight catenary line out of its gate, poles and a Power Plant; two stations
// on it and an ICE 1 (bare roof: its pantograph's shadow is drawn) and a V63 running between them; day and night.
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
    const it={kind:'straight',cls:'branch',cls2:'branch'};
    const free=(x,y)=>!b.track.has(x,y)&&!b.buildingAt(x,y)&&!b.decorAt(x,y)&&b.checkLine([{kind:'track',x,y,item:it,rot:1}]).ok;
    const map=b.track;const LEN=38;let found=null;
    for(let d=0;d<60&&!found;d++)for(const y of d?[61-d,61+d]:[61]){let run=0;for(let x=20;x<map.w-10;x++){let all=true;for(let r=-3;r<=5;r++)if(!free(x,y+r)){all=false;break}run=all?run+1:0;if(run>=LEN){found={x:x-LEN+1,y};break}}if(found)break}
    if(!found)return 'NO GROUND';
    let dep=b.placeStation(found.x,found.y,'depot',0);if(!dep)return 'NO DEPOT '+JSON.stringify(found);
    let gate=dep.gateTiles().slice().sort((p,q)=>q.x-p.x)[0];
    if(gate.y!==found.y){const dy=gate.y-found.y;b.removeStation(dep);dep=b.placeStation(found.x,found.y-dy,'depot',0);gate=dep.gateTiles().slice().sort((p,q)=>q.x-p.x)[0]}
    const y=gate.y,x0=gate.x,x1=found.x+LEN-1;let track=0,wire=0,poles=0;
    for(let x=x0;x<=x1;x++){if(b.track.has(x,y)||b.placeTrack(x,y,it,1))track++;if(b.placeSupply(x,y,'catenary'))wire++}
    const plant=!!b.placeBuilding(found.x+2,y+3,'power_plant',0);
    for(let x=found.x+2;x<=x1;x+=2)if(b.placeDecor(x,y+1,'power_line',0))poles++;
    let q=null,w=null;for(let i=x0+4;i<x1&&!q;i++)q=b.placeStation(i,y-1,'station',0);for(let i=x1-3;i>x0+10&&!w;i--)w=b.placeStation(i,y-1,'station',0);
    const made=[];
    window.__mk=(id)=>{const l=game.inventory.add(id,0),k=[0,1].map(()=>game.inventory.add('wood_hopper',0));
      const t=game.fleet.create([l.uid],k.map(v=>v.uid),[q.id,w.id],undefined,'schedule',dep.id);return id+':'+(t?'ok':'no')};
    if(q&&w)made.push(window.__mk('v63'));
    window.__S={x0,x1,y,depot:dep.id};
    return JSON.stringify({ground:found,x0,x1,y,track,wire,plant,poles,q:!!q,w:!!w,made,powered:game.power.isPowered(x1-4,y),trains:game.fleet.trains.length})})()`));
  const S=await a.ev('window.__S');
  const where=async(n)=>a.log(n,await a.ev(`JSON.stringify(game.fleet.trains.map(t=>[t.state,t.headPos&&[+t.headPos.x.toFixed(1),+t.headPos.y.toFixed(1)]]))`));
  await a.ev('__tick(60)');a.log('powered',await a.ev(`game.power.isPowered(${S.x1-4},${S.y})`));await where('after 60');
  // the plant has no fuel in a fresh game: the grid's store is filled by hand, now and before each run of ticks
  const fill=`(()=>{game.stores.grid.add('power',1e7);return game.stores.grid.get('power')})()`;
  a.log('grid',await a.ev(fill));
  await a.ev('__tick(600)');await a.ev(fill);a.log('second',await a.ev(`window.__mk('ice1')`));await a.ev(fill);await a.ev('__tick(600)');await a.ev(fill);await where('after 1260');
  // the camera on the moving engine's head (a little ahead of it, the way it runs), a few ticks before the picture
  const head=async()=>JSON.parse(await a.ev(`JSON.stringify((()=>{const t=game.fleet.trains.find(t=>t.state==='moving')??game.fleet.trains[0];const h=t.headPos;return [h.x,h.y]})())`));
  const at=async(n,z,night,dx=1)=>{const [x,y]=await head();await go(n,x+dx,y,z,4,night);await where(n)};
  await at('panto-day',5,false);
  await at('panto-day-z3',3,false,3);
  await at('panto-night',5,true);
  await at('panto-night-z4',4,true,2);
  await a.ev(fill);await a.ev('__tick(120)');
  await at('panto-night-z6',6,true,0.5);
};
