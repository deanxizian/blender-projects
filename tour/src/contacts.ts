import * as THREE from 'three';

// A short-radius, depth-aware contact pass for parts finer than a baked texel.
// Render the contact kernel and resolve in the same physical pixel grid.
export class ContactPass {
 private scene=new THREE.Scene();
 private shadowPass=new THREE.Scene();
 private contactField=new THREE.WebGLRenderTarget(1,1,{
   depthBuffer:false,minFilter:THREE.NearestFilter,magFilter:THREE.NearestFilter
 });
 private camera=new THREE.OrthographicCamera(-1,1,1,-1,0,1);
 private target:THREE.WebGLRenderTarget;
 // Reuse one of the two motion buffers for a four-sample still. Neither
 // stationary refinement nor teleports may read the motion history.
 private average=new THREE.WebGLRenderTarget(1,1,{depthBuffer:false,colorSpace:THREE.SRGBColorSpace});
 private history=this.average.clone();
 private previous=new THREE.Matrix4();
 private oldPosition=new THREE.Vector3();
 private oldOrientation=new THREE.Quaternion();
 private oldFov=0;
 private oldNear=0;
 private ready=false;
 private present=new THREE.Scene();
 private resolve:THREE.ShaderMaterial;
 private output:THREE.MeshBasicMaterial;
 reset(){this.ready=false}
 canBlend(cam:THREE.PerspectiveCamera){
   const d=this.oldPosition.distanceToSquared(cam.position);
   const a=Math.abs(this.oldOrientation.dot(cam.quaternion));
   return this.ready&&cam.fov===this.oldFov&&cam.near===this.oldNear&&d<.035&&a>.995&&(d>1e-10||a<.999999999);
 }
 private uniforms;
 private mobile:boolean;
 constructor(touch:boolean){
   this.mobile=touch;
   const depth=new THREE.DepthTexture(1,1,THREE.FloatType);
   depth.minFilter=depth.magFilter=THREE.NearestFilter;
   this.target=new THREE.WebGLRenderTarget(1,1,{
     depthTexture:depth,depthBuffer:true,stencilBuffer:false,
     colorSpace:THREE.SRGBColorSpace,samples:touch&&devicePixelRatio>=1.75?0:4,
     minFilter:THREE.LinearFilter,magFilter:THREE.LinearFilter
   });
   this.uniforms={
     previousFrame:{value:this.history.texture},previousClip:{value:new THREE.Matrix4()},
     translation:{value:0},useHistory:{value:0},motion:{value:0},offset:{value:new THREE.Vector2()},
     contact:{value:this.contactField.texture},frame:{value:this.target.texture},depth:{value:depth},
     lens:{value:new THREE.Vector2()},pixel:{value:new THREE.Vector2()},
     contactSize:{value:new THREE.Vector2()},nearFar:{value:new THREE.Vector2()},start:{value:new THREE.Vector2()},weight:{value:1}
   };
   const vertexShader=`
     varying vec2 coord;
     void main(){coord=uv;gl_Position=vec4(position.xy,0.,1.);}
   `;
   const reconstruct=`
       varying vec2 coord;
       uniform highp sampler2D depth;
       uniform vec2 lens,pixel,nearFar,offset;
       // Use the same texel for the camera ray and the depth sample.
       vec3 pointAt(ivec2 cell){
         cell=clamp(cell,ivec2(0),textureSize(depth,0)-1);
         vec2 p=(vec2(cell)+.5)*pixel;
         float d=texelFetch(depth,cell,0).r;
         #ifdef USE_REVERSED_DEPTH_BUFFER
         float z=nearFar.x*nearFar.y/(nearFar.x+d*(nearFar.y-nearFar.x));
         #else
         float z=nearFar.x*nearFar.y/(nearFar.y-d*(nearFar.y-nearFar.x));
         #endif
         return vec3((2.*p-1.+offset)*lens,-1.)*z;
       }
   `;
   const shadows=new THREE.ShaderMaterial({
     uniforms:this.uniforms,depthTest:false,depthWrite:false,vertexShader,
     defines:{TAPS:touch?14:24},
     fragmentShader:reconstruct+`
       uniform vec2 start,contactSize;
       vec3 surfaceNormal(ivec2 cell,vec3 p){
         vec3 l=p-pointAt(cell-ivec2(1,0));
         vec3 r=pointAt(cell+ivec2(1,0))-p;
         vec3 d=p-pointAt(cell-ivec2(0,1));
         vec3 u=pointAt(cell+ivec2(0,1))-p;
         // On a flat plane use both sides. At a depth step, prefer
         // the neighbour on the same surface without a hard switch.
         float dx=max(.0002,-p.z*pixel.x*lens.x);
         float dy=max(.0002,-p.z*pixel.y*lens.y);
         vec3 normal=cross(mix(l,r,smoothstep(-dx,dx,abs(l.z)-abs(r.z))),
                           mix(d,u,smoothstep(-dy,dy,abs(d.z)-abs(u.z))));
         return normal*inversesqrt(max(dot(normal,normal),1e-24));
       }
       float occlusion(ivec2 cell,vec3 center){
         vec3 n=surfaceNormal(cell,center);
         float reach=.158;
         float radius=clamp(reach/(-2.*center.z*lens.y*pixel.y),5.,65.);
         float amount=0.;
         vec2 spiral=start;
         for(int i=0;i<TAPS;i++){
           float part=(float(i)+.5)/float(TAPS);
           ivec2 stepPx=ivec2(round(spiral*(1.8+part*part*radius)));
           vec3 v=pointAt(cell+stepPx)-center;
           float d=length(v);
           float angle=max(.0,dot(n,v)/max(d,.0001)-.086);
           amount+=angle*(1.-smoothstep(.014,reach,d))*smoothstep(.001,.006,d);
           spiral=mat2(-.73737,.67549,-.67549,-.73737)*spiral;
         }
         return clamp(amount*(1.8/float(TAPS)),0.,.53);
       }
       void main(){
         // Anchor the whole kernel once. At e.g. 1896 depth rows for
         // 1038 contact rows, a centre can be exactly on a texel boundary.
         // Rounding each tap separately used to skip or duplicate a row.
         ivec2 cell=((2*ivec2(gl_FragCoord.xy)+1)*textureSize(depth,0))/(2*ivec2(contactSize));
         vec3 p=pointAt(cell);
         float shade=p.z> -18.?occlusion(cell,p):0.;
         // Store linear eye depth to within half a millimetre. RGBA8
         // works even where float textures cannot be render targets.
         float units=min(65535.,floor(-p.z*2048.+.5));
         gl_FragColor=vec4(shade,floor(units/256.)/255.,mod(units,256.)/255.,1.);
       }
     `
   });
   const shader=this.resolve=new THREE.ShaderMaterial({
     uniforms:this.uniforms,depthTest:false,depthWrite:false,transparent:true,vertexShader,
     fragmentShader:reconstruct+`
       uniform sampler2D frame,contact;
       uniform float weight,motion,useHistory,translation;
       uniform mat4 previousClip;
       uniform sampler2D previousFrame;
       vec3 span;
       float logDepth(float z){return log2(1.+z)/7.;}
       vec3 temporal(vec3 current,vec3 p){
         if(useHistory<.5||(translation>.0&&p.z< -22.))return current;
         // A rotation about the eye is a homography. Use the exact display
         // ray, even at a depth step, rather than the closest MSAA sample.
         vec3 ray=vec3((2.*coord-1.)*lens,-1.)*(-p.z);
         vec4 old=previousClip*vec4(ray,1.);
         if(old.w<=0.)return current;
         vec2 q=.5+.5*old.xy/old.w;
         if(any(lessThan(q,pixel))||any(greaterThan(q,1.-pixel)))return current;
         vec4 history=texture2D(previousFrame,q);
         // Alpha is log eye depth. Reject newly visible regions and samples
         // which straddle a foreground silhouette in the previous frame.
         float mismatch=abs(history.a-logDepth(old.w));
         float valid=1.-translation*smoothstep(.0023,.0062,mismatch);
         vec3 now=sqrt(max(vec3(0.),current));
         vec3 past=sqrt(max(vec3(0.),history.rgb));
         vec3 bound=min(vec3(.125),.012+span*.46);
         vec3 delta=past-now;
         float error=length(delta);
         vec3 safe=now+clamp(delta,-bound,bound);
         float confidence=valid*(1.-smoothstep(.12,.41,error)*mix(.37,1.,translation));
         vec3 result=mix(now,safe,.66*confidence);
         return result*result;
       }
       // Reconstruct only the contact shadow, never the colour or material.
       // A thin silhouette must not borrow the wall's occlusion behind it.
       float filteredContact(float z){
         vec2 size=vec2(textureSize(contact,0));
         vec2 xy=coord*size;
         vec2 center=floor(xy)+.5;
         vec2 sum=vec2(0.);
         float radius=.013+.006*z;
         for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){
           vec2 q=center+vec2(i,j),delta=q-xy;
           vec3 tap=texture2D(contact,q/size).rgb;
           float dz=dot(tap.gb,vec2(256.,1.))*(255./2048.)-z;
           float distance2=dot(delta,delta);
           float k=max(0.,1.-distance2*.41);
           float w=k*k*(1.-smoothstep(radius*.4,radius,abs(dz)));
           sum+=vec2(tap.r,1.)*w;
         }
         return sum.x/max(.24,sum.y);
       }
       // A symmetric resolve in a nearly perceptual space limits specular
       // pinpoints without dragging colour along a moving silhouette.
       vec3 resolveSurface(){
         vec2 xy=coord-.5*offset*motion;
         vec3 c=sqrt(texture2D(frame,xy).rgb);
         vec3 l=sqrt(texture2D(frame,xy-vec2(pixel.x,0.)).rgb);
         vec3 r=sqrt(texture2D(frame,xy+vec2(pixel.x,0.)).rgb);
         vec3 u=sqrt(texture2D(frame,xy+vec2(0.,pixel.y)).rgb);
         vec3 d=sqrt(texture2D(frame,xy-vec2(0.,pixel.y)).rgb);
         span=max(c,max(max(l,r),max(u,d)))-min(c,min(min(l,r),min(u,d)));
         vec3 row=.5*(l+r),col=.5*(u+d);
         vec3 lum=vec3(.25,.63,.12);
         vec2 grad=abs(vec2(dot(l-r,lum),dot(d-u,lum)));
         vec2 hf=abs(vec2(dot(c-row,lum),dot(c-col,lum)));
         // Avoid blurring a resolved contour. Suppress isolated impulses
         // and unresolved alternating bands more strongly than straight edges.
         vec2 sub=smoothstep(vec2(.015),vec2(.115),hf-.49*grad);
         vec2 a=mix(vec2(.16),vec2(.41),sub);
         vec3 mean=c+(row-c)*a.x+(col-c)*a.y;
         return mean*mean;
       }
       void main(){
         vec3 p=pointAt(ivec2((coord-.5*offset*motion)*vec2(textureSize(depth,0))));
         vec3 color=resolveSurface();
         if(p.z> -18.) color*=1.-filteredContact(-p.z);
         vec2 center=coord-.5;
         color*=1.038-.234*dot(center,center);
         // A small, fixed contrast curve and spatial dither keep dark
         // surfaces legible. No frame noise or auto-exposure.
         color*=.93+.101*smoothstep(.0,.46,color);
         float dither=fract(52.982 * fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))-.5;
         color+=sqrt(max(color,vec3(.0)))*dither*.008;
         if(motion>.5)gl_FragColor=vec4(temporal(color,p),logDepth(-p.z));
         else gl_FragColor=vec4(color,weight);
         #include <colorspace_fragment>
       }
     `
   });
   // One oversized triangle covers the viewport without an internal seam.
   const full=new THREE.BufferGeometry();
   full.setAttribute('position',new THREE.Float32BufferAttribute([-1,-1,0,3,-1,0,-1,3,0],3));
   full.setAttribute('uv',new THREE.Float32BufferAttribute([0,0,2,0,0,2],2));
   const quad=new THREE.Mesh(full,shader);
   quad.frustumCulled=false;
   this.scene.add(quad);
   const pre=new THREE.Mesh(quad.geometry,shadows);
   pre.frustumCulled=false;this.shadowPass.add(pre);
   const output=new THREE.Mesh(quad.geometry,this.output=new THREE.MeshBasicMaterial({
     map:this.average.texture,depthTest:false,depthWrite:false,toneMapped:false
   }));
   output.frustumCulled=false;this.present.add(output);
 }
 render(renderer:THREE.WebGLRenderer,scene:THREE.Scene,camera:THREE.PerspectiveCamera,sample:number){
   const w=renderer.domElement.width,h=renderer.domElement.height;
   // Rasterize subpixel triangles above output resolution while there is
   // headroom. Resolve to the same screen grid during and after motion.
   const ratio=Math.min(this.mobile?1.14:1.52,Math.sqrt((this.mobile?3100000:5900000)/(w*h)));
   const tw=Math.max(w,Math.round(w*ratio)),th=Math.max(h,Math.round(h*ratio));
   this.target.setSize(tw,th);
   const u=this.uniforms;
   const moving=sample===0;
   const blend=moving&&this.canBlend(camera)&&this.history.width===w&&this.history.height===h;
   u.motion.value=moving?1:0;
   u.useHistory.value=blend?1:0;
   u.translation.value=this.oldPosition.distanceToSquared(camera.position)>1e-11?1:0;
   u.previousClip.value.multiplyMatrices(this.previous,camera.matrixWorld);
   u.previousFrame.value=this.history.texture;
   u.offset.value.set(camera.projectionMatrix.elements[8],camera.projectionMatrix.elements[9]);
   const phase=.913+sample*1.882;
   u.start.value.set(Math.cos(phase),Math.sin(phase));
   u.weight.value=1/Math.max(1,sample);
   u.pixel.value.set(1/tw,1/th);
   const scale=Math.tan(camera.fov*Math.PI/360);
   u.lens.value.set(scale*camera.aspect,scale);
   u.nearFar.value.set(camera.near,camera.far);
   renderer.setRenderTarget(this.target);renderer.render(scene,camera);
   const scaleAO=this.mobile?.56:.72;
   this.contactField.setSize(Math.max(1,Math.round(w*scaleAO)),Math.max(1,Math.round(h*scaleAO)));
   u.contactSize.value.set(this.contactField.width,this.contactField.height);
   renderer.setRenderTarget(this.contactField);renderer.render(this.shadowPass,this.camera);
   this.average.setSize(w,h);
   this.resolve.blending=moving?THREE.NoBlending:THREE.NormalBlending;
   renderer.setRenderTarget(this.average);
   renderer.autoClear=sample<=1;
   renderer.render(this.scene,this.camera);
   renderer.autoClear=true;renderer.setRenderTarget(null);
   this.ready=moving;
   if(moving||sample===4){
     this.output.map=this.average.texture;
     renderer.render(this.present,this.camera);
   }
   if(moving){
     this.previous.copy(camera.projectionMatrix);
     this.previous.elements[8]=this.previous.elements[9]=0;
     this.previous.multiply(camera.matrixWorldInverse);
     this.oldPosition.copy(camera.position);
     this.oldOrientation.copy(camera.quaternion);
     this.oldFov=camera.fov;
     this.oldNear=camera.near;
     const old=this.history;this.history=this.average;this.average=old;
   }
 }
}
