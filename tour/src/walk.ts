// Home coordinates, in metres. XY is the original Blender floor plane.
export const WIDTH=896, HEIGHT=1088, SCALE=64;
export const rooms=[
  ['电梯间',9.82,1.99,9.09,3.80,1],
  ['入户玄关',9.10,4.23,7.44,6.09,0],
  ['餐厅',8.73,5.47,11.60,6.06,2],
  ['厨房',10.71,8.06,11.53,9.81,4],
  ['餐边水吧',13.30,5.12,12.63,4.08,2],
  ['客厅',7.18,5.01,3.91,6.41,3],
  ['生活阳台',1.08,4.37,.90,7.62,5],
  ['老人房',4.90,2.71,3.38,1.51,6],
  ['客卫',5.99,2.01,6.55,.70,6],
  ['过道',7.16,7.73,7.03,12.20,0],
  ['公卫',8.12,9.55,8.86,8.80,10],
  ['儿童房',5.85,11.14,4.07,9.82,10],
  ['书房',8.41,11.44,11.82,11.80,7],
  ['主卧',5.74,12.86,4.08,14.47,8],
  ['衣帽间',6.93,14.77,8.93,14.75,9],
  ['主卫',9.46,14.92,10.67,15.04,9],
  ['主卧阳台',1.05,13.14,1.05,15.46,8],
].map(([name,x,y,tx,ty,sector])=>({name:String(name),x:+x,y:+y,angle:Math.atan2(+ty- +y,+tx- +x),sector:+sector}));
export function roomAt(x:number,y:number){
 if(x<1.95)return y>11.9?16:6;
 if(y>13.56&&x>6.48)return x>9.08?15:14;
 if(y>12.05&&x<6.48)return 13;
 if(y>10.36&&x>7.76)return 12;
 if(y>8.52&&x<6.49)return 11;
 if(y<3.82)return x>7.76?0:x>5.31&&y<2.42?8:7;
 if(y<7.58&&x>=8.12){
  if(x>10.35&&y<5.29)return 4;
  return x<9.96&&y<5.27?1:2;
 }
 if(x>9.48&&y>=7.58)return 3;
 if(x>7.73&&y>=7.58)return 10;
 if(y>=7.58&&x>6.49)return 9;
 return 5;
}
export class Walk {
 bits:Uint8Array;
 x=0; y=0; yaw=0; pitch=-.105; room=0;
 constructor(bits:Uint8Array){
  if(bits.length!==WIDTH*HEIGHT*5/32) throw Error('Map length');
  this.bits=bits;
  this.go(0);
 }
 clear(x:number,y:number){
  const u=Math.round(x*SCALE),v=Math.round(y*SCALE);
  const i=v*WIDTH+u;
  return u>=0&&u<WIDTH&&v>=0&&v<HEIGHT&&!!(this.bits[i>>3]&(1<<(i&7)));
 }
 go(id:number){
  const r=rooms[id];
  if(!r||!this.clear(r.x,r.y))throw Error('Invalid destination '+id);
  this.room=id;this.x=r.x;this.y=r.y;this.yaw=r.angle;this.pitch=id===4?-.44:[8,10,15].includes(id)?-.235:id===3?-.205:-.105;
 }
 look(dx:number,dy:number){
  this.yaw-=dx;
  this.pitch=Math.max(-1.39,Math.min(1.39,this.pitch-dy));
 }
 // Sweep the camera centre over the already expanded obstacle map.
 // Do not pass diagonally between two occupied cells, even on a slow frame.
 private canStep(x:number,y:number,dx:number,dy:number){
   return this.clear(x+dx,y+dy)&&(this.clear(x+dx,y)&&this.clear(x,y+dy));
 }
 private along(dx:number,dy:number,sx=this.x,sy=this.y){
   const n=Math.max(1,Math.ceil(Math.hypot(dx,dy)*SCALE*2));
   for(let j=0;j<n;j++){
     if(!this.canStep(sx+j*dx/n,sy+j*dy/n,dx/n,dy/n))return false;
   }
   return true;
 }
 advance(forward:number,strafe:number){
  const distance=Math.hypot(forward,strafe);
  if(!distance||!Number.isFinite(distance))return;
  const ux=(Math.cos(this.yaw)*forward+Math.sin(this.yaw)*strafe)/distance;
  const uy=(Math.sin(this.yaw)*forward-Math.cos(this.yaw)*strafe)/distance;
  const n=Math.ceil(distance*SCALE*2),step=distance/n;
  for(let i=0;i<n;i++){
    const dx=step*ux,dy=step*uy;
    if(this.canStep(this.x,this.y,dx,dy)){this.x+=dx;this.y+=dy;continue}
    // Prefer a tangent that continues for at least two cells. This gets
    // past the little stair-steps around angled doors and chair legs.
    let best=0,bx=0,by=0;
    for(const [c,s] of directions){
      const x=c*ux-s*uy,y=c*uy+s*ux;
      if(!this.along(x*.036,y*.036))continue;
      const gain=c*(this.along(x*.086,y*.086)?1:.81);
      if(gain>best){best=gain;bx=x;by=y}
    }
    if(best<.45){
      // At a grid corner even a very shallow diagonal can hit the next
      // cell. Only give a lateral nudge if the forward path actually opens
      // within a hand width. Never warp to the other side of an obstacle.
      const sx=Math.abs(ux)>Math.abs(uy)?0:Math.sign(ux)||1;
      const sy=sx===0?Math.sign(uy)||1:0;
      search:for(let i=1;i<=6;i++)for(const side of [1,-1]){
        const a=sx*side*i/SCALE,b=sy*side*i/SCALE;
        if(!this.along(a,b)||!this.along(.078*ux,.078*uy,this.x+a,this.y+b))continue;
        best=.74;bx=sx*side;by=sy*side;break search;
      }
    }
    const slide=step*Math.sqrt(best);
    if(best>0&&this.canStep(this.x,this.y,slide*bx,slide*by)){
      this.x+=slide*bx;this.y+=slide*by;
    }else{
      // A flat wall should never pull a stationary visitor sideways.
      if(this.clear(this.x+dx,this.y))this.x+=dx;
      else if(this.clear(this.x,this.y+dy))this.y+=dy;
      else break;
    }
  }
  this.room=roomAt(this.x,this.y);
 }
}
const directions=[15,30,45,60,72,80].flatMap(deg=>{
 const angle=Math.PI*deg/180,c=Math.cos(angle),s=Math.sin(angle);
 return [[c,s],[c,-s]];
});
