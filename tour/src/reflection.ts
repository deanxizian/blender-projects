import * as THREE from 'three';

const V=THREE.Vector3;
const up=new V(0,0,1);

// The camera in the glass looks through the edges of the actual panel.
// It does not inherit the main camera's yaw, FOV, or the room selector.
function panel(center:THREE.Vector3,normal:THREE.Vector3,w:number,h:number,quality:number) {
 normal.normalize();
 const across=new V().crossVectors(normal,up).normalize();
 const vertical=new V().crossVectors(across,normal);
 const plane=new THREE.Vector4(normal.x,normal.y,normal.z,-normal.dot(center));
 const bounds=new THREE.Box3();
 for(const a of [-.5,.5])for(const b of [-.5,.5])
   bounds.expandByPoint(center.clone().addScaledVector(across,w*a).addScaledVector(vertical,h*b));
 bounds.expandByScalar(.012);
 return {center,normal,across,vertical,plane,bounds,w,h,quality};
}

const guest=panel(new V(5.9685,.4055,1.526),new V(0,1,0),1.09,.805,1);
const master=panel(new V(9.915,15.790,1.5425),new V(0,-1,0),1.41,1.075,1);
const tv=panel(new V(3.964,4.06758,.789),new V(0,1,0),1.78,1.02,.84);
const cabinet=panel(new V(12.7535,4.3475,1.793),new V(0,1,0),1.80,.41,.72);
const oven=panel(new V(10.086,8.992,1.22),new V(1,0,0),1.83,2.39,.67);
const washer=panel(new V(12.3975,8.92,1.20),new V(-1,0,0),2.23,2.42,.67);
const hood=panel(new V(10.981,9.91,(9.32978-.86026*9.91)/.50986),new V(0,-.86026,-.50986),.99,.65,.73);

// Six fixed slots. The two bathroom mirrors are in disjoint parts of the
// apartment. Never let a TV or appliance evict a still-visible reflection
// just because the viewer rotated. A panel's image is independent of yaw.
const panes=[guest,tv,cabinet,oven,washer,hood];
const range=[5.5,8.8,7.8,6.3,6.3,5.6];
export class WallReflection {
 readonly camera=new THREE.PerspectiveCamera();
 readonly slots=panes.map(()=>({
   previous:new V(NaN,NaN,NaN),
   plane:new THREE.Vector4(),matrix:new THREE.Matrix4(),
   view:new THREE.WebGLRenderTarget(8,8,{minFilter:THREE.LinearMipmapLinearFilter,generateMipmaps:true})
 }));
 readonly uniforms={
   wallMap:{value:panes.map(()=>null as THREE.Texture|null)},
   wallMatrix:{value:this.slots.map(s=>s.matrix)},
   wallPlane:{value:this.slots.map(s=>s.plane)},
   wallWeight:{value:new Float32Array(panes.length)}
 };
 private clip=new THREE.Frustum();
 private vp=new THREE.Matrix4();
 private offset=new V();
 invalidate(){
   for(const s of this.slots)s.previous.x=NaN;
 }
 begin(){
   // No render target can simultaneously be sampled from and written to.
   this.uniforms.wallMap.value.fill(null);
   this.uniforms.wallWeight.value.fill(0);
 }
 prepare(main:THREE.PerspectiveCamera,mobile:boolean,render:(target:THREE.WebGLRenderTarget,plane:THREE.Vector4)=>void){
   const eye=main.position;
   this.clip.setFromProjectionMatrix(this.vp.multiplyMatrices(main.projectionMatrix,main.matrixWorldInverse),THREE.WebGLCoordinateSystem,main.reversedDepth);
   const {wallWeight,wallMap}=this.uniforms;
   for(let i=0;i<panes.length;i++){
     const pane=i===0&&eye.y>9?master:panes[i];
     if(!this.clip.intersectsBox(pane.bounds))continue;
     const {across,vertical,center,normal,w,h,quality,plane}=pane;
     const slot=this.slots[i];
     const delta=this.offset.subVectors(eye,center);
     const d=delta.dot(normal);
     if(d<.025)continue;
     const weight=THREE.MathUtils.smoothstep(d,.025,.11)*(1-THREE.MathUtils.smoothstep(delta.length(),range[i]-1.65,range[i]));
     if(weight<=0)continue;
     wallWeight.value[i]=weight;
     if(slot.previous.equals(eye))continue;
     const cam=this.camera;
     cam.position.copy(eye).addScaledVector(normal,-2*d);
     cam.up.copy(vertical);
     cam.lookAt(this.offset.copy(cam.position).add(normal));
     cam.updateMatrixWorld();
     const near=d+.002;
     const rel=this.offset.subVectors(center,cam.position);
     const u=rel.dot(across),v=rel.dot(vertical),s=near/d;
     cam.projectionMatrix.makePerspective((u-w/2)*s,(u+w/2)*s,(v+h/2)*s,(v-h/2)*s,near,120,THREE.WebGLCoordinateSystem,main.reversedDepth);
     cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
     const width=quality*(mobile?(i===0?832:680):(i===0?1600:1160));
     slot.view.setSize(Math.round(width),Math.round(width*h/w));
     slot.matrix.multiplyMatrices(cam.projectionMatrix,cam.matrixWorldInverse);
     slot.plane.copy(plane);
     render(slot.view,plane);
     slot.previous.copy(eye);
   }
   for(let i=0;i<panes.length;i++)if(wallWeight.value[i]>0)wallMap.value[i]=this.slots[i].view.texture;
 }
}
