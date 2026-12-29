import {rooms,Walk,roomAt,SCALE,WIDTH,HEIGHT} from '../src/walk.ts';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {gunzipSync} from 'node:zlib';
const w=new Walk(gunzipSync(fs.readFileSync('site/scene/map.gz')));
const index=(x,y)=>Math.round(y*SCALE)*WIDTH+Math.round(x*SCALE);
const source=index(w.x,w.y);
const prev=new Int32Array(WIDTH*HEIGHT).fill(-1);prev[source]=source;
const queue=[source];
for(let j=0;j<queue.length;j++){
 const i=queue[j];
 for(const h of [i-1,i+1,i-WIDTH,i+WIDTH]){
  if(prev[h]!==-1||!w.clear(h%WIDTH/SCALE,Math.floor(h/WIDTH)/SCALE))continue;
  prev[h]=i;queue.push(h);
 }
}
assert(queue.length>100000);
assert(!w.clear(0,0)&&!w.clear(8.9,2.0-1.95));
let total=0;
for(const [i,r] of rooms.entries()){
 const t=index(r.x,r.y);
 console.log(r.name,roomAt(r.x,r.y),prev[t]>=0);
 assert.equal(roomAt(r.x,r.y),i);
 assert(prev[t]>=0);
 let path=[];for(let v=t;v!==source;v=prev[v])path.push(v);
 w.go(0);w.x=source%WIDTH/SCALE;w.y=Math.floor(source/WIDTH)/SCALE;
 for(const v of path.reverse()){
  let x=v%WIDTH/SCALE,y=Math.floor(v/WIDTH)/SCALE;
  w.yaw=Math.atan2(y-w.y,x-w.x);w.advance(1/SCALE,0);
  assert.equal(index(w.x,w.y),v);
 }
 total+=path.length;
 w.go(i);
 for(let angle=0;angle<360;angle+=30){
  w.go(i); w.yaw=angle*Math.PI/180; w.advance(20,0);assert(w.clear(w.x,w.y));
 }
}
console.log('Connected grid cells',queue.length,'verified steps',total);
// The right opening is traversable both ways, the left stack is solid.
for (const [name,open,shut] of [['客厅',6.65,5.1],['老人房',2.28,1.2],['主卧',14.42,13.2]]) {
  assert.equal(w.clear(1.95,shut),false,name+' glass');
  w.x=2.35;w.y=open;w.yaw=Math.PI;
  assert(w.clear(w.x,w.y));
  w.advance(.79,0);
  assert(Math.abs(w.x-1.56)<.001,name+' outward');
  w.advance(-.79,0);
  assert(Math.abs(w.x-2.35)<.001,name+' inward');
}


// Walk centre, off-centre and angled approaches in both directions at
// 15, 30, 60 and 120 updates per second. Include two real snag locations.
const paths=[
 ['客卫',5.66,2.77,6.1,1.665],
 ['客卫门框',5.648,2.8,5.943,1.71],
 ['公卫',7.44,9.681,8.33,9.67],
 ['公卫门槛',7.46,9.58,8.4,9.58],
 ['主卫',8.78,14.8,9.58,14.9],
 ['主卫靠门框',8.64,14.99,9.64,14.99],
 ['过道',6.75,7.28,6.75,10.78],
 ['儿童房',7.02,11.29,5.67,11.315],
 ['书房',7.071,12.7,8.77,12.47],
 ['主卧',7.21,12.57,5.87,12.77],
 ['桌角',2.83,13.63,3.91,13.496],
 ['餐桌',10.011,7.04,12.625,7.057],
 ['厨房',10.72,7.176,10.45,8.684],
 ['玄关',9.276,3.46,9.135,4.585],
 ['老人房',6.872,4.385,7.022,3.077],
 ['洗烘机前',1.1,3.11,1.1,7.359],
 ['小阳台',.93,12.474,.974,15.36],
 ['长阳台',.92,.704,.976,7.509],
];
let traversals=0,maxOffset=0;
for(const [name,x,y,u,v] of paths)for(const hz of [15,30,60,120])for(const reverse of [false,true]){
  const [sx,sy,ex,ey]=reverse?[u,v,x,y]:[x,y,u,v];
  w.x=sx;w.y=sy;w.yaw=Math.atan2(ey-sy,ex-sx);
  assert(w.clear(sx,sy)&&w.clear(ex,ey),name+' endpoints');
  const length=Math.hypot(ex-sx,ey-sy),steps=Math.ceil(length*hz/1.47);
  for(let j=0;j<steps;j++){
    const a=w.x,b=w.y;
    w.advance(length/steps,0);
    assert(w.clear(w.x,w.y)&&Math.hypot(w.x-a,w.y-b)<=length/steps+1e-6,name+' step '+[hz,reverse,a,b,w.x,w.y,w.clear(w.x,w.y),Math.hypot(w.x-a,w.y-b),length/steps]);
  }
  const offset=Math.hypot(w.x-ex,w.y-ey);
  maxOffset=Math.max(maxOffset,offset);
  assert(offset<.105,name+' '+hz+' Hz, reverse='+reverse+', offset='+offset);
  traversals++;
}
console.log('Walk-throughs',traversals,'max endpoint deviation (m)',maxOffset.toFixed(3));
