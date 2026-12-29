import {Walk,rooms,WIDTH,HEIGHT,SCALE} from './walk';
import {Apartment,unpack,loadField,compact} from './render';
const byId=<T extends HTMLElement=HTMLElement>(id:string)=>document.getElementById(id) as T;
const canvas=byId<HTMLCanvasElement>('view'),dlg=byId<HTMLDialogElement>('menu');
const locator=byId('locator'),status=byId('status'),hint=byId('hint');
const plan=byId<HTMLCanvasElement>('plan');
const menu=byId('rooms');
const fmt=(n:number)=>String(n+1).padStart(2,'0');
const delay=(n:number)=>new Promise<void>(resolve=>setTimeout(resolve,n));
function notice(message:string){
 status.textContent=message;status.hidden=!message;
}
function progress(value:number,message:string){
 byId('loadtext').textContent=message;byId('bar').style.width=value+'%';
}
function drawPlan(w:Walk){
 const ctx=plan.getContext('2d')!;
 ctx.clearRect(0,0,WIDTH,HEIGHT);
 const c=ctx.createImageData(WIDTH/2,HEIGHT/2);
 const bits=w.bits.subarray(WIDTH*HEIGHT/8);
 for(let i=0;i<WIDTH*HEIGHT/4;i++){
   if(!(bits[i>>3]&(1<<(i&7))))continue;
   const offset=((HEIGHT/2-1-Math.floor(i/(WIDTH/2)))*WIDTH/2+i%(WIDTH/2))*4;
   c.data.set([101,111,101,137],offset);
 }
 const mask=document.createElement('canvas');mask.width=c.width;mask.height=c.height;mask.getContext('2d')!.putImageData(c,0,0);
 ctx.drawImage(mask,0,0,WIDTH,HEIGHT);
 rooms.forEach(({x,y},i)=>{
   const u=x*SCALE,v=HEIGHT-y*SCALE;
   ctx.fillStyle=i===w.room?'#224e43':'#faf9f3';ctx.strokeStyle=i===w.room?'#fff':'#31493e73';
   ctx.beginPath();ctx.arc(u,v,i===w.room?32:25,0,Math.PI*2);ctx.fill();ctx.lineWidth=3;ctx.stroke();
   ctx.fillStyle=i===w.room?'#fff':'#263e35';ctx.textBaseline='middle';ctx.textAlign='center';
   ctx.font='600 26px system-ui';ctx.fillText(fmt(i),u,v);
 });
 const u=SCALE*w.x,v=HEIGHT-SCALE*w.y;
 ctx.save();ctx.translate(u,v);ctx.rotate(-w.yaw);
 ctx.fillStyle='#ba7035';ctx.strokeStyle='#fff';ctx.lineWidth=4;
 ctx.beginPath();ctx.moveTo(17,0);ctx.lineTo(-12,-11);ctx.lineTo(-6,0);ctx.lineTo(-12,11);ctx.closePath();ctx.stroke();ctx.fill();ctx.restore();
}
async function start(){
 progress(12,'正在读取住宅模型');
 const [field,map,bounce,panels,mineral,timber,canopy,control,leather,weave]=await Promise.all([unpack(compact&&!window.__FILES__?'illumination-small':'illumination'),unpack('map'),
   loadField('bounce'),loadField('panels'),loadField('mineral'),loadField('timber'),loadField('canopy'),loadField('control'),loadField('hide'),loadField('weave')]);
 const w=new Walk(map);
 const destination=new URLSearchParams(location.search).get('room');
 const startAt=rooms.findIndex(room=>room.name===destination);
 if(startAt>0)w.go(startAt);
 const apt=new Apartment(canvas,field,bounce,panels,mineral,timber,canopy,control,leather,weave);
 progress(47,'正在布置'+rooms[w.room].name);
 await apt.loadAll(n=>progress(Math.round(47+n*40),'正在载入全屋模型'),rooms[w.room].sector);
 progress(88,'正在调整光照');
 const keys=new Set<string>();
 let lookId=-1,stickId=-1,lastX=0,lastY=0,stickX=0,stickY=0;
 let captured=false,transition=false,visibleRoom=-1,moved=true,lastFrame=performance.now();
 function reset(){
   keys.clear();lookId=stickId=-1;stickX=stickY=0;
   byId('stick').querySelector('b')!.style.transform='';
 }
 function hud(){
   if(visibleRoom===w.room)return;
   visibleRoom=w.room;
   byId('current').textContent=rooms[w.room].name;
   byId('ordinal').textContent=fmt(w.room)+' / '+rooms.length;
   byId('nextName').textContent=rooms[(w.room+1)%rooms.length].name;
   Array.from(menu.children).forEach((e,i)=>{
     e.classList.toggle('current',i===w.room);e.setAttribute('aria-current',i===w.room?'location':'false');
   });
 }
 const fade=()=>hint.classList.add('fade');
 function showMenu(guide:boolean){
   if(transition)return;
   if(document.pointerLockElement)document.exitPointerLock();
   reset();fade();
   byId('guide').hidden=!guide;byId('how').hidden=guide;
   byId('heading').textContent=guide?'房间导览':'操作说明';
   if(guide)drawPlan(w);
   if(!dlg.open)dlg.showModal();
 }
 async function go(id:number){
   if(transition)return;
   if(dlg.open)dlg.close(); reset();fade();
   transition=true;byId('shade').classList.add('on');
   try{
     await Promise.all([apt.request(rooms[id].sector),delay(matchMedia('(prefers-reduced-motion:reduce)').matches?0:185)]);
     w.go(id);hud();apt.draw(w,true);notice('');
     await delay(32);
   }catch(err){console.error(err);notice('这个房间暂时无法载入，请再试一次。')}
   finally{byId('shade').classList.remove('on');transition=false;canvas.focus({preventScroll:true})}
 }
 rooms.forEach((r,i)=>{
   const b=document.createElement('button');
   const s=document.createElement('span');s.textContent=fmt(i);
   b.append(s,r.name);b.onclick=()=>go(i);menu.appendChild(b);
 });
 plan.onclick=e=>{
   const r=plan.getBoundingClientRect(),k=Math.min(r.width/WIDTH,r.height/HEIGHT);
   const x=((e.clientX-r.left-r.width/2)/k+WIDTH/2)/SCALE,y=((r.height/2-e.clientY+r.top)/k+HEIGHT/2)/SCALE;
   let nearest=-1,dist=.86;
   for(const [id,p] of rooms.entries()){
     const d=Math.hypot(x-p.x,y-p.y);
     if(d<dist){dist=d;nearest=id}
   }
   if(nearest!==-1)void go(nearest);
 };
 const step=(n:number)=>go((w.room+n+rooms.length)%rooms.length);
 locator.onclick=()=>showMenu(true);byId('help').onclick=()=>showMenu(false);
 byId('prev').onclick=()=>step(-1);byId('next').onclick=()=>step(1);
 byId('close').onclick=()=>dlg.close();byId('return').onclick=()=>go(0);
 dlg.addEventListener('click',e=>{if(e.target===dlg)dlg.close()});
 dlg.onclose=()=>{reset();canvas.focus({preventScroll:true})};
 const fs=byId('fullscreen');
 if(!document.fullscreenEnabled)fs.hidden=true;
 fs.onclick=async()=>{
   try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen()}
   catch {notice('浏览器未允许全屏');setTimeout(()=>notice(''),2600)}
 };
 document.addEventListener('fullscreenchange',()=>{
   fs.querySelector('use')!.setAttribute('href',document.fullscreenElement?'#i-small':'#i-full');
   fs.title=document.fullscreenElement?'退出全屏 (F)':'全屏 (F)';fs.setAttribute('aria-label',fs.title);
 });
 const dirs=['KeyW','KeyA','KeyS','KeyD','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'];
 window.addEventListener('keydown',e=>{
   if(e.metaKey||e.ctrlKey||e.altKey||e.isComposing||transition)return;
   if(dlg.open){if(e.code==='KeyM'&&!e.repeat)dlg.close();return}
   if(dirs.includes(e.code)){
     e.preventDefault();keys.add(e.code);fade();return;
   }
   if(e.repeat)return;
   if(e.code==='KeyM')showMenu(true);
   if(e.code==='KeyF'&&!fs.hidden)fs.click();
   if(e.code==='KeyQ')void step(-1);
   if(e.code==='KeyE')void step(1);
   if(e.code==='Slash')showMenu(false);
 });
 window.addEventListener('keyup',e=>keys.delete(e.code));
 window.addEventListener('blur',reset);window.addEventListener('resize',()=>apt.resize());
 document.addEventListener('visibilitychange',()=>{reset();lastFrame=performance.now()});
 const look=(x:number,y:number,sens:number)=>{w.look(x*sens,y*sens);moved=true;fade()};
 canvas.onpointerdown=e=>{
   if(transition||lookId!==-1||captured||e.button!==0)return;
   canvas.focus();lookId=e.pointerId;lastX=e.clientX;lastY=e.clientY;
   canvas.setPointerCapture(e.pointerId);
 };
 canvas.onpointermove=e=>{
   if(lookId!==e.pointerId||captured||transition||dlg.open)return;
   const speed=e.pointerType==='touch'?2.25/Math.max(390,Math.min(innerWidth,innerHeight)):.0036;
   look(e.clientX-lastX,e.clientY-lastY,speed);lastX=e.clientX;lastY=e.clientY;
 };
 canvas.onlostpointercapture=canvas.onpointerup=canvas.onpointercancel=e=>{if(lookId===e.pointerId)lookId=-1};
 canvas.ondblclick=async()=>{
   if(matchMedia('(pointer:coarse)').matches||!canvas.requestPointerLock)return;
   try{await canvas.requestPointerLock()}catch{notice('按住鼠标拖动即可环视');setTimeout(()=>notice(''),2400)}
 };
 document.addEventListener('pointerlockchange',()=>{captured=document.pointerLockElement===canvas;reset()});
 document.addEventListener('mousemove',e=>{if(captured&&!dlg.open&&!transition)look(e.movementX,e.movementY,.002)});
 const stick=byId('stick');
 function stickMove(e:PointerEvent){
   if(stickId!==e.pointerId)return;
   const r=stick.getBoundingClientRect(),x=e.clientX-r.left-r.width/2,y=e.clientY-r.top-r.height/2;
   const d=Math.max(36,Math.hypot(x,y));
   stickX=x/d;stickY=y/d;
   stick.querySelector('b')!.style.transform='translate('+stickX*32+'px,'+stickY*32+'px)';
 }
 stick.onpointerdown=e=>{
   if(stickId!==-1||transition)return;stickId=e.pointerId;stick.setPointerCapture(e.pointerId);
   stickMove(e);fade();
 };
 stick.onpointermove=stickMove;
 stick.onlostpointercapture=stick.onpointerup=stick.onpointercancel=e=>{
   if(e.pointerId!==stickId)return;
   stickId=-1;stickX=stickY=0;stick.querySelector('b')!.style.transform='';
 };
 canvas.addEventListener('webglcontextlost',()=>{reset();notice('正在恢复画面…')});
 canvas.addEventListener('webglcontextrestored',()=>notice(''));
 const held=(a:string,b:string)=>Number(keys.has(a)||keys.has(b));
 function tick(t:number){
    const dt=Math.max(0,Math.min(.08,(t-lastFrame)/1000));
    lastFrame=t;
    if(!dlg.open&&!transition&&!apt.lost){
      const f=held('KeyW','ArrowUp')-held('KeyS','ArrowDown')-stickY;
      const s=held('KeyD','ArrowRight')-held('KeyA','ArrowLeft')+stickX;
      const magnitude=Math.hypot(f,s);
      if(magnitude>.055){
       const speed=dt*1.47/Math.max(1,magnitude);
       w.advance(f*speed,s*speed);moved=true;hud();
      }
      if(moved)apt.tune(dt);
      apt.draw(w,moved);moved=false;
    }
    requestAnimationFrame(tick);
 }
 hud();apt.draw(w,true);
 progress(100,'准备就绪');byId('hud').hidden=false;
 await delay(130);byId('loader').classList.add('done');
 requestAnimationFrame(tick);
 setTimeout(fade,7900);

}
byId('retry').onclick=()=>location.reload();
start().catch(err=>{
 console.error(err);progress(0,'无法打开场景，请使用支持 WebGL 2 的新版 Safari 或 Chrome。');
 byId('retry').hidden=false;
});
