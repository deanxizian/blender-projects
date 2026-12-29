import {Visibility} from './visibility';
import {WallReflection} from './reflection';
import {ContactPass} from './contacts';
import {sky} from './outside';
import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {DRACOLoader} from 'three/addons/loaders/DRACOLoader.js';
import {lightField,grain,vertexShader,fragmentShader} from './surface';
import {Walk} from './walk';

declare global {
 interface Window { __FILES__?: Record<string,string> }
}
function embedded(name:string){
 const s=window.__FILES__?.['scene/'+name];
 if(!s)throw Error('Missing asset '+name);
 const v=atob(s),bytes=new Uint8Array(v.length);
 for(let i=0;i<v.length;i++)bytes[i]=v.charCodeAt(i);
 return bytes;
}
async function bytes(name:string){
 if(window.__FILES__)return embedded(name);
 const res=await fetch('./scene/'+name);
 if(!res.ok)throw Error('File '+name+' '+res.status);
 return new Uint8Array(await res.arrayBuffer());
}
export async function unpack(name:string){
 const source=await bytes(name+'.gz');
 if(source[0]!==31||source[1]!==139)return source;
 const plain=new Blob([source]).stream().pipeThrough(new DecompressionStream('gzip'));
 return new Uint8Array(await new Response(plain).arrayBuffer());
}
// Lighting and surface maps contain numeric fields. In particular, don't pass the
// light atlas through sRGB decoding or let filtering bleed into a nearby chart.
const fieldSizes={hide:[2048,2048],weave:[2048,2048],bounce:[8192,8192],panels:[8192,3072],mineral:[4096,4096],timber:[3072,3072],canopy:[4608,1536],control:[3840,768]};
// Pick a single asset tier before downloading. Low memory and data saver
// apply to laptops too. Do not transfer a second copy after startup.
const hardware=navigator as Navigator & {deviceMemory?:number,connection?:{saveData?:boolean}};
export const compact=matchMedia('(pointer:coarse)').matches||
  (hardware.deviceMemory??8)<4||!!hardware.connection?.saveData;
export async function loadField(name:keyof typeof fieldSizes){
 const small=compact&&name!=='control';
 // One copy per map in the standalone file. On the web the small assets
 // can be fetched directly without decoding the desktop tier on a phone.
 const [w,h]=fieldSizes[name].map(x=>small?x/2:x);
 const data=await bytes(name+(small&&!window.__FILES__?'-small':'')+'.webp');
 const options:ImageBitmapOptions={imageOrientation:'none',colorSpaceConversion:'none',premultiplyAlpha:'none'};
 if(small&&window.__FILES__){
   options.resizeWidth=w;options.resizeHeight=h;options.resizeQuality='medium';
 }
 const bitmap=await createImageBitmap(new Blob([data],{type:'image/webp'}),options);
 if(bitmap.width!==w||bitmap.height!==h)throw Error('Invalid field '+name);
 const map=new THREE.Texture(bitmap);
 map.colorSpace=name==='canopy'?THREE.SRGBColorSpace:THREE.NoColorSpace;map.flipY=false;map.generateMipmaps=name!=='bounce';
 if(name==='control')map.anisotropy=4;
 if(name==='mineral'||name==='timber'||name==='hide'||name==='weave'){
   map.wrapS=map.wrapT=THREE.RepeatWrapping;
   map.anisotropy=4;
 }
 map.minFilter=map.generateMipmaps?THREE.LinearMipmapLinearFilter:THREE.LinearFilter;
 map.magFilter=THREE.LinearFilter;map.needsUpdate=true;
 return map;
}
// Rotated-grid offsets are in physical pixels. Their centroid is exactly zero.
const subpixel=[[0,0],[-.375,-.125],[.125,-.375],[.375,.125],[-.125,.375]];
export class Apartment {
 scene=new THREE.Scene();
 cam=new THREE.PerspectiveCamera(66,1,.055,120);
 reverse=new THREE.PerspectiveCamera();
 reflection=new THREE.WebGLRenderTarget(512,300,{minFilter:THREE.LinearMipmapLinearFilter,generateMipmaps:true});
 private wall=new WallReflection();
 private visibility=new Visibility();
 loader:GLTFLoader;
 decoder:DRACOLoader;
 renderer:THREE.WebGLRenderer;
 groups=new Map<number,THREE.Group>();
 pending=new Map<number,Promise<void>>();
 mat:THREE.ShaderMaterial;
 glass:THREE.ShaderMaterial;
 urls:string[]=[];
 dirty=true; lost=false;
 level=1; dpr=1; slow=0; fast=0;
 private moving=false;
 private stillSample=0;
 private motionPhase=0;
 private movedAt=0;
 private touch=matchMedia('(pointer:coarse)').matches;
 private contacts=new ContactPass(this.touch);
 constructor(canvas:HTMLCanvasElement,field:Uint8Array,bounce:THREE.Texture,panels:THREE.Texture,mineral:THREE.Texture,timber:THREE.Texture,canopy:THREE.Texture,control:THREE.Texture,leather:THREE.Texture,weave:THREE.Texture){
  this.renderer=new THREE.WebGLRenderer({canvas,antialias:false,reversedDepthBuffer:true,powerPreference:'high-performance',alpha:false});
  // Keep the main, floor and off-axis projection conventions in sync
  // before culling. Three normally switches only on the first draw, which
  // would overwrite a hand-built mirror projection in that frame.
  const reversed=this.renderer.capabilities.reversedDepthBuffer;
  if(reversed){
    for(const camera of [this.cam,this.reverse,this.wall.camera]){
      camera._reversedDepth=true;camera.updateProjectionMatrix();
    }
  }
  const manager=new THREE.LoadingManager();
  if(window.__FILES__){
   manager.setURLModifier(url=>{
    const name=url.split('/').pop()!;
    if(!name.startsWith('draco_'))return url;
    const src=URL.createObjectURL(new Blob([embedded('draco/'+name)],{type:name.endsWith('.wasm')?'application/wasm':'text/javascript'}));
    this.urls.push(src);return src;
   });
  }
  this.decoder=new DRACOLoader(manager).setDecoderPath('./scene/draco/').setDecoderConfig({type:'wasm'}).setWorkerLimit(2);
  this.loader=new GLTFLoader(manager).setDRACOLoader(this.decoder);
  this.cam.up.set(0,0,1);this.reverse.up.set(0,0,-1);
  this.scene.background=new THREE.Color(0xdce2df);
  const detail=grain();this.scene.add(sky(detail,canopy));
  const gl=this.renderer.getContext() as WebGL2RenderingContext;
  const limit=gl.getParameter(gl.MAX_3D_TEXTURE_SIZE);
  const uniforms={field:{value:lightField(field,compact||limit<510)},grainMap:{value:detail},bounce:{value:bounce},panels:{value:panels},
   mineral:{value:mineral},timber:{value:timber},leather:{value:leather},weaveMap:{value:weave},controlArt:{value:control},
   focalPixels:{value:1},...this.wall.uniforms,
   reflectionMap:{value:null},mirrorPass:{value:0},panelPlane:{value:new THREE.Vector4()},reflectEnabled:{value:1},mirrorProj:{value:new THREE.Matrix4()}};
  const opts={vertexShader,fragmentShader,uniforms,side:THREE.DoubleSide};
  this.mat=new THREE.ShaderMaterial(opts);
  this.glass=new THREE.ShaderMaterial({...opts,transparent:true,depthWrite:false,defines:{GLAZING:1}});
  this.glass.forceSinglePass=true;
  this.resize();
  canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();this.lost=true});
  canvas.addEventListener('webglcontextrestored',()=>{this.wall.invalidate();this.dirty=true;this.lost=false;this.resize()});
 }
 resize(){
  const w=window.innerWidth,h=window.innerHeight;
  this.cam.aspect=w/h;
  this.cam.fov=THREE.MathUtils.clamp(2*Math.atan(Math.tan(90*Math.PI/360)/this.cam.aspect)*180/Math.PI,60,84);
  this.cam.updateProjectionMatrix();
  // Return to full resolution after motion even on an overloaded GPU.
  const budget=this.touch?3100000:5700000;
  const ratio=Math.min(this.touch?2.5:2.25,Math.max(devicePixelRatio,this.touch?1.4:1.35),Math.sqrt(budget/(w*h)));
  this.dpr=ratio*(this.moving?this.level:1);
  // Use the same integer physical dimensions in the viewport, resolve
  // pass and default framebuffer, including at fractional browser zoom.
  this.renderer.setDrawingBufferSize(Math.floor(w*this.dpr),Math.floor(h*this.dpr),1);
  this.contacts.reset();
  const scale=Math.min(this.touch?.62:.84,Math.sqrt(2700000/(w*h*this.dpr*this.dpr)));
  this.reflection.setSize(Math.max(96,Math.round(w*this.dpr*scale)),Math.max(96,Math.round(h*this.dpr*scale)));
  this.dirty=true;
 }
 tune(dt:number){
   if(dt<.009||dt>.16)return;
   if(dt>.038){this.slow++;this.fast=0}
   else if(dt<.023){this.fast++;this.slow=Math.max(0,this.slow-1)}
   if(this.slow>=14&&this.level>.64){this.level=Math.max(.64,this.level-.12);this.resize();this.slow=0}
   if(this.fast>150&&this.level<1){this.level=Math.min(1,this.level+.08);this.resize();this.fast=0}
 }
 request(id:number):Promise<void>{
  const hit=this.pending.get(id);if(hit)return hit;
  const p=bytes(id+'.glb').then(data=>this.loader.parseAsync(data.buffer,'')).then(res=>{
   const group=res.scene;
   const opaque:THREE.Mesh[]=[];
   group.traverse(o=>{
     if(!(o instanceof THREE.Mesh))return;
     const g=o.geometry;
     if(!g.getAttribute('color')||!g.getAttribute('uv')||!g.getAttribute('uv1'))throw Error('Geometry channels missing');
     g.setAttribute('bakeUV',g.getAttribute('uv1'));g.deleteAttribute('uv1');
     g.setAttribute('finish',g.getAttribute('color'));g.deleteAttribute('color');
     o.material.dispose();o.material=o.name.startsWith('glazing')?this.glass:this.mat;
     g.computeBoundingSphere();
     if(o.material===this.mat)opaque.push(o);
   });
   opaque.forEach(mesh=>this.visibility.add(mesh));
   this.wall.invalidate();this.groups.set(id,group);this.scene.add(group);this.dirty=true;
  }).catch(e=>{this.pending.delete(id);throw e});
  this.pending.set(id,p);
  return p;
 }
 async loadAll(progress:(n:number)=>void,first=0){
   let done=0;
   // Prioritise the doorway and the selected room. Bound transient GLB
   // decode memory while the texture upload finishes on smaller devices.
   const queue=Array.from(new Set([first,0,...Array.from({length:11},(_,i)=>i)]));
   const load=async()=>{
     while(queue.length){
       await this.request(queue.shift()!);
       progress(++done/11);
     }
   };
   await Promise.all(Array.from({length:compact?2:5},load));
   this.decoder.dispose();
   this.urls.forEach(url=>URL.revokeObjectURL(url));
   this.urls.length=0;
 }
 draw(w:Walk,moved:boolean){
   if(this.lost)return;
   const now=performance.now();
   if(moved)this.movedAt=now;
   const inMotion=(now-this.movedAt)<220;
   if(this.moving!==inMotion){
     this.moving=inMotion;
     if(this.level<1)this.resize();
   }
   // Reset as soon as the viewpoint, viewport or loaded geometry changes.
   if(this.dirty)this.contacts.reset();
   if(moved||this.dirty)this.stillSample=0;
   else if(inMotion||this.touch||this.stillSample>=4||this.level<.76)return;
   else this.stillSample++;
   this.dirty=false;
   const {cam,renderer,scene,reverse,reflection}=this;
   const {x,y,yaw,pitch}=w;
   const z=1.57;
   const dx=Math.cos(yaw)*Math.cos(pitch),dy=Math.sin(yaw)*Math.cos(pitch);
   cam.position.set(x,y,z);cam.lookAt(x+dx,y+dy,z+Math.sin(pitch));
   const temporal=moved&&this.contacts.canBlend(cam);
   const phase=temporal?1+this.motionPhase++%4:this.stillSample;
   const [jx,jy]=subpixel[phase];
   const amplitude=temporal?.28:1;
   cam.projectionMatrix.elements[8]=2*amplitude*jx/renderer.domElement.width;
   cam.projectionMatrix.elements[9]=2*amplitude*jy/renderer.domElement.height;
   cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
   const u=this.mat.uniforms;
   // Reflect the floor and each visible pane independently. No part of
   // the geometry is hidden by the room label, including in reflections.
   cam.updateMatrixWorld();
   this.wall.begin();
   u.mirrorPass.value=1;u.reflectionMap.value=null;
   u.panelPlane.value.set(0,0,1,-.021);
   const lowerRay=pitch-THREE.MathUtils.degToRad(cam.fov)*.5;
   u.reflectEnabled.value=lowerRay<0?1:0;
   if(u.reflectEnabled.value){
     reverse.projectionMatrix.copy(cam.projectionMatrix);
     // Give the floor reflection a guard band. The edge fade and
     // roughness samples must lie outside the visible rectangle.
     reverse.projectionMatrix.elements[0]/=1.13;
     reverse.projectionMatrix.elements[5]/=1.13;
     reverse.projectionMatrixInverse.copy(reverse.projectionMatrix).invert();
     reverse.up.set(0,0,-1);reverse.position.set(x,y,-z);reverse.lookAt(x+dx,y+dy,-z-Math.sin(pitch));
     this.visibility.select(reverse,reflection.height);
     u.mirrorProj.value.multiplyMatrices(reverse.projectionMatrix,reverse.matrixWorldInverse);
     u.focalPixels.value=.5*reflection.height*reverse.projectionMatrix.elements[5];
     renderer.setRenderTarget(reflection);renderer.render(scene,reverse);
   }
   this.wall.prepare(cam,this.touch,(target,plane)=>{
     u.panelPlane.value.copy(plane);
     const other=this.wall.camera;
     this.visibility.select(other,target.height);
     u.focalPixels.value=.5*target.height*other.projectionMatrix.elements[5];
     renderer.setRenderTarget(target);renderer.render(scene,other);
   });
   renderer.setRenderTarget(null);
   u.mirrorPass.value=0;u.reflectionMap.value=reflection.texture;
   this.visibility.select(cam,renderer.domElement.height);
   u.focalPixels.value=.5*renderer.domElement.height*cam.projectionMatrix.elements[5];
   this.contacts.render(renderer,scene,cam,this.stillSample);
 }
}
