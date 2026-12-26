// The interface at several window sizes: main menu, play screen, build bar open, game menu open.
const SIZES=[[1280,720],[1366,768],[1920,1080],[2560,1440]];
export default async (a)=>{
  await a.send('Page.addScriptToEvaluateOnNewDocument',{source:`window.AudioContext=undefined;window.webkitAudioContext=undefined;`});
  const size=async(w,h)=>{await a.send('Emulation.setDeviceMetricsOverride',{width:w,height:h,deviceScaleFactor:1,mobile:false});await a.ev('dispatchEvent(new Event("resize"));1');await a.sleep(1500)};
  await a.nav('');await a.sleep(8000);
  for(const [w,h] of SIZES){await size(w,h);await a.shot(`menu-${w}`)}
  await a.nav('#seed=4242&new');
  for(let i=0;i<120;i++){if(await a.ev('!!window.game'))break;await a.sleep(1000)}
  await a.sleep(20000);
  for(const [w,h] of SIZES){
    await size(w,h);await a.sleep(3000);await a.shot(`play-${w}`);
    await a.key('Digit2',{key:'2'});await a.sleep(1500);await a.shot(`build-${w}`);
    await a.key('Escape',{key:'Escape'});await a.sleep(800);await a.key('Escape',{key:'Escape'});await a.sleep(1500);await a.shot(`esc-${w}`);
    await a.key('Escape',{key:'Escape'});await a.sleep(800);
  }
  a.log('errors?',await a.ev('document.querySelectorAll("*").length'));
};
