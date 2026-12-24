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
    for(let y=44;y<m.h-6&&rows.length<3;y+=3){let s=-1,best=[0,0];for(let x=40;x<110;x++){if(b.checkTrack(x,y,S,1).ok){if(s<0)s=x;if(x-s+1>best[1])best=[s,x-s+1]}else s=-1}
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
  const rows=JSON.parse(await a.ev('JSON.stringify(__rows)'));
  await a.ev('__seed(3);game.clock.setSpeed(3);1');
  for(let i=0;i<30;i++){await a.ev('__tick(60)');}
  a.log(await a.ev(`JSON.stringify(game.fleet.trains.map(t=>[t.state,t.headPos]))`));
  const head=JSON.parse(await a.ev(`JSON.stringify(game.fleet.trains.map(t=>t.headPos??{x:60,y:50}))`));
  await go('move',head[0].x,head[0].y,4,40);
  await go('move2',head[0].x,head[0].y,5,95);
  await a.ev('game.clock.setSpeed(0);1'); await go('stand',head[0].x,head[0].y,5,30);
  await go('stand2',head[0].x,head[0].y,5,90);
  // the shore: unlocked ground with the longest waterline around it and water on about half of it (terrain 3 = water)
  const shore=process.env.SHORE?JSON.parse(process.env.SHORE):JSON.parse(await a.ev(`(()=>{const m=game.map,R=7;let best=[70,70],bv=0;
    const wet=(x,y)=>m.terrain[y*m.w+x]===3;
    for(let y=R+8;y<m.h-R-8;y+=2)for(let x=R+8;x<m.w-R-8;x+=2){if(!game.regions.isTileUnlocked(x,y))continue;let n=0,w=0,edge=0,open=0;
      for(let j=y-R;j<=y+R;j++)for(let i=x-R;i<=x+R;i++){n++;if(game.regions.isTileUnlocked(i,j))open++;const q=wet(i,j);if(q)w++;if(q!==wet(i+1,j))edge++;if(q!==wet(i,j+1))edge++}
      const f=w/n;if(f<0.3||f>0.7||open<n)continue;const v=edge*(wet(x,y)?1.1:1);if(v>bv){bv=v;best=[x,y]}}
    return JSON.stringify(best)})()`));
  a.log('shore tile',JSON.stringify(shore));
  // the order keeps the camera in one place as long as it can: coming back to a place repaints its close-up ground
  await a.ev('game.clock.setSpeed(1);1');
  await go('water',shore[0],shore[1],3,120);await go('shore',shore[0],shore[1],5,60);await go('night',shore[0],shore[1],4,60,true);
  await a.ev(`game.weather.hold('rain',1,1e9);1`);
  await go('rain',shore[0],shore[1],3,600);await go('rain-close',shore[0],shore[1],5,60);await go('rain-train',head[0].x,head[0].y,4,130);await go('rain-wide',shore[0],shore[1],1,90);
  await a.ev(`game.weather.hold('fog',1,1e9);1`);
  await go('fog-train',head[0].x,head[0].y,4,130);await go('fog',shore[0],shore[1],3,900);
  await a.ev(`game.weather.held=null;game.weather.ownKind='clear';game.weather.ownIntensity=0;1`);
  await go('after',shore[0],shore[1],3,1500);
  await a.ev('game.clock.setSpeed(1);1');
  const ppl=JSON.parse(await a.ev(`(()=>{const P=game.people;const w=P.persons||[];const arr=Array.isArray(w)?w:[...w.values?.()??[]];if(!arr.length)return JSON.stringify({n:0,keys:Object.keys(P)});const cell={};for(const p of arr){const k=(p.x>>3)+","+(p.y>>3);cell[k]=(cell[k]||0)+1}const b=Object.entries(cell).sort((x,y)=>y[1]-x[1])[0];const [cx,cy]=b[0].split(",").map(Number);return JSON.stringify({n:arr.length,x:cx*8+4,y:cy*8+4,c:b[1]})})()`));
  a.log('people',JSON.stringify(ppl));
  if(ppl.n){await go('walk',ppl.x,ppl.y,5,60);await go('walk2',ppl.x,ppl.y,5,240);await go('walk3',ppl.x,ppl.y,4,400);}
  await a.ev("game.clock.setSpeed(0);1");
  for(const [i,[x,y]] of [[60,50],[90,80]].entries())for(const z of [1,5])await go("grass"+i+"z"+z,x,y,z,10);
  await a.ev("game.clock.setSpeed(1);1");
  for(const id of ["snowdrift","depot_strike"]) a.log(id, await a.ev(`(()=>{const s=game.situations.start(__content.situations.situations.find(s=>s.id==="${id}"),game.situationEnv(),0,null);return s?JSON.stringify(s.place.focus):"no"})()`));
  await a.ev("game.situations.pending=[];1");
  await a.key("KeyM",{key:"m",vk:77});await a.ev("__seed(5);__tick(30)");await settle("over");await a.sleep(1000);await a.ev("__tick(5)");await a.sleep(500);await a.shot("over-"+tag);
  await a.ev("__tick(120)");await a.sleep(500);await a.shot("over2-"+tag);
  let found={};
  for(let y=80;y<960&&!(found.train&&found.station);y+=24)for(let x=60;x<1560&&!(found.train&&found.station);x+=24){await a.move(x,y);const h=await a.ev("__tick(1);JSON.stringify(game.overview.hover)");if(h&&h!=="null"){const k=JSON.parse(h).kind;if(!found[k]){found[k]=[x,y];await a.sleep(300);await a.ev("__tick(2)");await a.sleep(300);await a.shot("over-h"+k+"-"+tag)}}}
  a.log("hover",JSON.stringify(found));
  await a.move(5,5);await a.ev("__tick(200)");await a.sleep(500);await a.shot("over3-"+tag);
  for(const z of [0,1,3]){await a.ev(`(()=>{const c=game.camera;c.zoomIndex=${z};c.zoom=c.targetZoom;return 1})()`);await a.ev("__tick(20)");await a.sleep(1500);await a.ev("__tick(2)");await a.sleep(300);await a.shot("over-cz"+z+"-"+tag);}
  await a.key("KeyM",{key:"m",vk:77});await a.ev("__tick(10)");
  a.log(await a.ev(`JSON.stringify([game.weather.kind,game.weather.visible,game.clock.time,game.weather.wind])`));
};
