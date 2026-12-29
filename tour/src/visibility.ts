import * as THREE from 'three';

// Spatial batches share the vertex data and the index buffer. A large face
// that crosses cells is included in full in the bounds of its owner's batch.
export class Visibility {
 private parts:{box:THREE.Box3,mesh:THREE.Mesh,tier:number}[]=[];
 private frustum=new THREE.Frustum();
 private matrix=new THREE.Matrix4();

 add(mesh:THREE.Mesh){
   const g=mesh.geometry,index=g.getIndex();
   if(!index)return;
   const uv=g.getAttribute('uv'),tier=new Uint8Array(uv.count);
   for(let i=0;i<uv.count;i++){
     const u=uv.getX(i);
     if(u> -1.5)continue;
     tier[i]=u< -3.5?2:1;
     uv.setX(i,Math.min(1,Math.max(0,-u-tier[i]*2)));
   }
   if(index.count<42000)return;
   const v=g.getAttribute('position');
   const ids=index.array;
   const cells=new Map<number,{count:number,offset:number,box:THREE.Box3,tier:number}>();
   const keys=new Int32Array(ids.length/3);
   const a=new THREE.Vector3(),b=new THREE.Vector3(),c=new THREE.Vector3();
   const lo=new THREE.Vector3(),hi=new THREE.Vector3();
   for(let i=0;i<ids.length;i+=3){
     a.fromBufferAttribute(v,ids[i]);b.fromBufferAttribute(v,ids[i+1]);c.fromBufferAttribute(v,ids[i+2]);
     lo.copy(a).min(b).min(c);hi.copy(a).max(b).max(c);
     const level=Math.min(tier[ids[i]],tier[ids[i+1]],tier[ids[i+2]]);
     const grid=(hi.x-lo.x>1.9||hi.y-lo.y>1.9)?-1:Math.floor((lo.x+hi.x)/3.2)+32*Math.floor((lo.y+hi.y)/3.2);
     const key=grid+4096*level;
     keys[i/3]=key;
     let cell=cells.get(key);
     if(!cell)cells.set(key,cell={count:0,offset:0,box:new THREE.Box3(),tier:level});
     cell.count+=3;cell.box.expandByPoint(lo);cell.box.expandByPoint(hi);
   }
   if(cells.size<2)return;
   let pos=0;
   for(const cell of cells.values()){cell.offset=pos;pos+=cell.count}
   const sorted=ids.slice();
   for(let i=0;i<ids.length;i+=3){
     const cell=cells.get(keys[i/3])!;
     sorted[cell.offset++]=ids[i];sorted[cell.offset++]=ids[i+1];sorted[cell.offset++]=ids[i+2];
   }
   ids.set(sorted);
   for(const {count,offset,box,tier} of cells.values()){
     const part=new THREE.BufferGeometry();
     for(const name of Object.keys(g.attributes))part.setAttribute(name,g.getAttribute(name));
     part.setIndex(index);
     part.setDrawRange(offset-count,count);
     part.boundingBox=box;
     part.boundingSphere=box.getBoundingSphere(new THREE.Sphere());
     const piece=new THREE.Mesh(part,mesh.material);
     piece.frustumCulled=false;
     mesh.parent!.add(piece);
     this.parts.push({box,mesh:piece,tier});
   }
   mesh.removeFromParent();
 }

 // The tiers are add-on relief only. Estimate the largest detail stroke
 // at the nearest point in the cell, separately for each reflection.
 select(camera:THREE.PerspectiveCamera,height:number){
   this.update(camera);
   const focal=.5*height*camera.projectionMatrix.elements[5];
   for(const {box,mesh,tier} of this.parts){
     if(!tier||!mesh.visible)continue;
     const limit=tier===2?Math.max(1.45,focal*.0026):Math.max(2.9,focal*.005);
     if(box.distanceToPoint(camera.position)>limit)mesh.visible=false;
   }
 }
 // Re-test for the reflected camera too. Restoring the real camera's
 // visibility before the main pass is essential near doorways.
 update(camera:THREE.Camera){
   camera.updateMatrixWorld();
   this.frustum.setFromProjectionMatrix(this.matrix.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse),THREE.WebGLCoordinateSystem,camera.reversedDepth);
   for(const {mesh,box} of this.parts)mesh.visible=this.frustum.intersectsBox(box);
 }
}
