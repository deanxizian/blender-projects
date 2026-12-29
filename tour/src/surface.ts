import {ribsGLSL} from './ribs';
import * as THREE from 'three';

// Seamless multiscale grain, kept in a small, mipmapped data texture.
export function grain() {
 const size=512, bytes=new Uint8Array(size*size*4);
 let seed=1451967;
 function rand(){seed=(Math.imul(1664525,seed)+1013904223)>>>0;return seed/4294967296}
 const data=new Float32Array(size*size);
 for(let f=4;f<=size;f*=2){
   const grid=Float32Array.from({length:f*f},()=>rand()-.5);
   const factor=size/f,weight=.51*Math.pow(f/4,-.51);
   for(let y=0;y<size;y++){
    const y0=Math.floor(y/factor),y1=(y0+1)%f,v=y/factor-y0,s=v*v*(3-2*v);
    for(let x=0;x<size;x++){
     const x0=Math.floor(x/factor),x1=(x0+1)%f,u=x/factor-x0,t=u*u*(3-2*u);
     const a=grid[y0*f+x0]*(1-t)+grid[y0*f+x1]*t,b=grid[y1*f+x0]*(1-t)+grid[y1*f+x1]*t;
     data[y*size+x]+=(a*(1-s)+b*s)*weight;
    }
   }
 }
 for(let i=0;i<size*size;i++){
  bytes[4*i]=Math.max(0,Math.min(255,128+data[i]*255));
  bytes[4*i+1]=Math.max(0,Math.min(255,128+data[(i+97749)%(size*size)]*255));
  bytes[4*i+2]=rand()*255;
  bytes[4*i+3]=255;
 }
 const t=new THREE.DataTexture(bytes,size,size);
 t.generateMipmaps=true;t.wrapS=t.wrapT=THREE.RepeatWrapping;t.minFilter=THREE.LinearMipmapLinearFilter;t.magFilter=THREE.LinearFilter;t.needsUpdate=true;
 return t;
}
export function lightField(bytes:Uint8Array,compact:boolean){
 const width=420,height=510,depth=90,plane=width*height,total=plane*depth;
 if(bytes.length!==total*3&&bytes.length!==total*3/8)throw Error('Invalid light grid');
 // Reconstruct successive height slices, modulo 256, without mixing
 // channel planes. Each colour starts with an absolute slice.
 const step=bytes.length===total*3?plane:plane/4;
 const channel=bytes.length/3;
 for(let offset=0;offset<bytes.length;offset+=channel){
   const end=offset+channel;
   for(let i=offset+step;i<end;i++)bytes[i]+=bytes[i-step];
 }
 // A single-file tour only stores the fine grid. Downsample on devices
 // that need the smaller one, using the same box as the bake.
 if(compact&&bytes.length===total*3){
   const out=new Uint8Array(total*3/8);
   let i=0;
   for(let z=0;z<depth*3;z+=2)for(let y=0;y<height;y+=2)for(let x=0;x<width;x+=2){
     const a=z*plane+y*width+x,b=a+plane;
     out[i++]=(bytes[a]+bytes[a+1]+bytes[a+width]+bytes[a+width+1]+bytes[b]+bytes[b+1]+bytes[b+width]+bytes[b+width+1]+4)>>3;
   }
   bytes=out;
 }
 const count=bytes.length/3,density=count===total?30:15;
 const rgba=new Uint8Array(count*4);
 for(let i=0;i<count;i++){rgba[i*4]=bytes[i];rgba[i*4+1]=bytes[i+count];rgba[i*4+2]=bytes[i+count*2];rgba[i*4+3]=255}
 const t=new THREE.Data3DTexture(rgba,14*density,17*density,3*density);
 t.format=THREE.RGBAFormat;t.type=THREE.UnsignedByteType;t.minFilter=t.magFilter=THREE.LinearFilter;t.unpackAlignment=1;t.needsUpdate=true;
 return t;
}
export const vertexShader=`
attribute vec4 finish;
attribute vec2 bakeUV;
centroid varying vec4 surf;
centroid varying vec2 param;
centroid varying vec2 lightUV;
centroid varying vec3 pos;
centroid varying vec3 norm;
void main(){
 pos=position; norm=normal;
 surf=finish;param=uv;lightUV=bakeUV;
 gl_Position=projectionMatrix*(viewMatrix*vec4(pos,1.));
}
`;
export const fragmentShader=`
precision highp sampler3D;
uniform sampler3D field;
uniform sampler2D grainMap;
uniform sampler2D mineral;
uniform sampler2D controlArt;
uniform sampler2D timber;
uniform sampler2D leather;
uniform sampler2D weaveMap;
uniform sampler2D bounce;
uniform sampler2D panels;
uniform sampler2D wallMap[6];
uniform mat4 wallMatrix[6];
uniform vec4 wallPlane[6];
uniform float wallWeight[6];
uniform sampler2D reflectionMap;
uniform mat4 mirrorProj;
uniform float mirrorPass;
uniform vec4 panelPlane;
uniform float reflectEnabled;
centroid varying vec4 surf;
centroid varying vec2 param;
centroid varying vec2 lightUV;
centroid varying vec3 pos;
centroid varying vec3 norm;
${ribsGLSL}
float sat(float x){return clamp(x,0.,1.);}
float hash(float x){return fract(sin(x*127.13)*484.876);}
float luminousPanel(vec3 r,vec3 center,vec2 width,float softness){
 vec3 delta=center-pos;
 float dist=delta.x/(sign(r.x)*max(.001,abs(r.x))+.00001);
 vec2 outside=abs((r*dist-delta).yz)-width;
 return step(.001,dist)*(1.-smoothstep(-softness,softness,max(outside.x,outside.y)));
}
float strip(vec3 r,float roughness){
 vec3 delta=vec3(4.42,6.12,2.65)-pos;
 float h=dot(normalize(delta),r);
 return smoothstep(.953-.34*roughness,.998,h);
}
// Room-local glossy reflection, with parallax correction on the room shell.
vec3 radiance(vec3 r,float roughness){
 vec3 center=vec3(4.48,6.02,1.36),radius=vec3(2.65,2.13,1.35);
 float index=0.;
 if(pos.y<3.86){
   if(pos.x>7.73){index=3.;center=vec3(9.82,2.43,1.53);radius=vec3(1.5,1.35,1.29);}
   else if(pos.x>5.31&&pos.y<2.42){index=4.;center=vec3(6.25,1.32,1.45);radius=vec3(1.12,1.01,1.36);}
   else{index=8.;center=vec3(3.95,2.06,1.35);radius=vec3(1.9,1.77,1.35);}
 }else if(pos.y<7.61){
   if(pos.x>8.12){index=1.;center=vec3(11.3,6.15,1.19);radius=vec3(2.64,1.83,1.31);}
 }else if(pos.y>13.55&&pos.x>9.05){
   index=5.;center=vec3(10.37,14.69,1.42);radius=vec3(1.19,1.1,1.35);
 }else if(pos.y>12.04&&pos.x<6.54){
   index=7.;center=vec3(4.64,13.43,1.28);radius=vec3(2.53,2.09,1.33);
 }else if(pos.y>8.52&&pos.x<6.54){
   index=9.;center=vec3(4.41,10.45,1.32);radius=vec3(2.24,1.84,1.34);
 }else if(pos.y>10.38&&pos.x>7.75){
   index=10.;center=vec3(9.85,11.87,1.39);radius=vec3(2.4,1.52,1.38);
 }else if(pos.x>9.5){
   index=2.;center=vec3(11.16,8.92,1.43);radius=vec3(1.8,1.32,1.28);
 }else if(pos.x>7.7){
   index=6.;center=vec3(8.54,8.83,1.42);radius=vec3(.84,1.19,1.37);
 }else if(pos.x>6.47){
   index=11.;center=vec3(7.16,8.86,1.46);radius=vec3(.65,4.59,1.34);
 }
 vec3 p=clamp(pos-center,-radius*.94,radius*.94);
 vec3 side=step(vec3(0.),r)*2.-1.;
 vec3 t=(radius-side*p)/max(abs(r),vec3(.000001));
 vec3 local=normalize(p+max(.0,min(min(t.x,t.y),t.z))*r);
 vec2 coords=vec2(atan(-local.y,local.x)*.15915494,asin(clamp(local.z,-1.,1.))*.31830989)+.5;
 float level=min(6.,.38+roughness*7.2+log2(float(textureSize(panels,0).x)/3072.));
 vec2 probeSize=vec2(textureSize(panels,0))/vec2(4.,3.);
 vec2 margin=1.12*exp2(level)/probeSize;
 // Longitude wraps inside a single room, not into the next atlas tile.
 // Blend matching samples across the meridian over the filter footprint.
 float edge=min(coords.x,1.-coords.x);
 coords=clamp(coords,margin,1.-margin);
 vec2 tile=vec2(mod(index,4.),floor(index/4.));
 vec3 energy=textureLod(panels,(tile+coords)/vec2(4.,3.),level).rgb;
 vec3 radianceRGB=4.*energy*energy;
 if(edge<2.*margin.x){
   vec2 across=vec2(1.-coords.x,coords.y);
   vec3 other=textureLod(panels,(tile+across)/vec2(4.,3.),level).rgb;
   float weight=.5*(1.-smoothstep(0.,2.*margin.x,edge));
   radianceRGB=mix(radianceRGB,4.*other*other,weight);
 }
 return radianceRGB;
}
// A cross-bilateral reconstruction for light only. Keep the four-texel
// dilation around each chart intact. Material detail is sampled separately.
vec3 bounceAt(vec2 center){
  vec3 mid=texture2D(bounce,center).rgb;
  vec3 sum=mid*2.;
  float total=2.;
  for(int i=0;i<8;i++){
    float a=.392699+.785398*float(i);
    float radius=(i%2==0?.97:1.83)/float(textureSize(bounce,0).x);
    vec3 rgb=texture2D(bounce,center+vec2(cos(a),sin(a))*radius).rgb;
    vec3 diff=rgb-mid;
    float weight=1.-smoothstep(.00034,.006,dot(diff,diff));
    sum+=rgb*weight;total+=weight;
  }
  return sum/total;
}
// Blend the three projections on a curve. The first two components are
// gradients in the projection plane, the last channel is local fibre relief.
vec4 relief(sampler2D fieldMap,vec3 p,vec3 n){
 vec3 w=n*n;w*=w;w/=max(.0001,dot(w,vec3(1.)));
 vec3 a=texture2D(fieldMap,p.yz).rgb-.5;
 vec3 b=texture2D(fieldMap,p.xz).rgb-.5;
 vec3 c=texture2D(fieldMap,p.xy).rgb-.5;
 vec3 d=vec3(0.,a.xy)*w.x+vec3(b.x,0.,b.y)*w.y+vec3(c.xy,0.)*w.z;
 return vec4(d-n*dot(d,n),dot(w,vec3(a.b,b.b,c.b)));
}
vec3 finishColor(vec3 c){
 c=max(vec3(0.),c);
 // Mild highlight rolloff for sunlit porcelain and lustrous metal.
 return mix(c, .57+.43*(1.-exp(-max(c-.57,0.)/.43)),step(.57,c));
}
void main(){
 if(mirrorPass>.5&&dot(panelPlane,vec4(pos,1.))<.004)discard;
 vec3 n=normalize(norm);
 vec3 eye=normalize(cameraPosition-pos);
 if(dot(n,eye)<0.)n=-n;
 vec3 refl=reflect(-eye,n);
 float ndv=sat(dot(n,eye));
 float fres=pow(1.-ndv,4.);
 // Two otherwise unused UV bands hold the front-face coordinates of
 // flat touch controls and the switched-off desktop display.
 bool panelArt=param.y>1.75&&param.y<3.25;
 bool monitor=param.y>3.75;
 float metal=panelArt||monitor?0.:param.x;
 float rough=surf.a;
 int tag=int(param.y*16.+.5);
 vec3 base=pow(surf.rgb,vec3(2.2));
 if(panelArt){
   float ink=texture2D(controlArt,vec2(param.x,param.y-2.)).r;
   vec3 lcd=mix(vec3(.012,.015,.014),vec3(.138,.153,.128),clamp(ink*2.198,0.,1.));
   base=mix(lcd,base,clamp((ink-.455)*1.835,0.,1.));
   rough=.36;
 }
 bool horizontal=abs(n.z)>.73;
 vec2 st=horizontal?pos.xy:vec2(dot(pos.xy,vec2(1.,1.)),pos.z);
 vec3 noise=texture2D(grainMap,st*.42).rgb;
 float fine=texture2D(grainMap,st*2.).b-.5;
 float grain=noise.x-.5;
 float polish=0.;
 vec2 slope=vec2(0.);
 vec3 fibres=vec3(0.);
 if(tag==1||tag==5){
   bool upright=tag==5&&abs(n.z)<.7;
   vec2 t=(tag==1||upright?st.yx:st);
   vec2 tx=dFdx(t),ty=dFdy(t);
   float board=.5;
   if(tag==1){
     float row=floor(t.y/.15);
     vec2 uv=vec2((t.x+hash(row)*1.85)/1.14,t.y/.15);
     board=hash(row+floor(uv.x)*10.);
     vec2 p=abs(fract(uv+.5)-.5);
     vec2 aa=max((abs(tx)+abs(ty))/vec2(1.14,.15),vec2(.00001));
     vec2 seam=1.-smoothstep(vec2(0.),vec2(.0008,.005)+aa,p);
     seam*=min(vec2(1.),vec2(.00135,.009)/aa);
     base*=.88+board*.234; base*=1.-.44*max(seam.x,seam.y);
     // Include a little sapwood. Flip the cut from board to board.
     t+=vec2(board*3.05,hash(row+board)*2.03);
     if(board>.54)t.y=-t.y;
   }
   vec2 scale=tag==1?vec2(.63,1.95):vec2(.49,1.68);
   vec3 cut=textureGrad(timber,t*scale,tx*scale,ty*scale).rgb-.5;
   float fibre=texture2D(grainMap,st*vec2(.93,2.1)).r-.5;
   base*=1.+(cut.r*(upright?.86:1.19)+cut.g*.32+grain*.135+fibre*.11+cut.b*.1);
   base*=vec3(1.02,1.+.12*cut.g,.986+.164*cut.g);
   polish=clamp((.5-board)*.38-cut.r*1.31+cut.b*.47,-.48,.48);
   rough=clamp(rough+polish*.26,.21,.84);
   slope=vec2(cut.r*.036,cut.b*.048);
 }else if((tag>=2&&tag<=4)||tag==17||(tag>=23&&tag<=25)){
   // Use the actual 800 mm grid including the 1.5 mm grout joints.
   // Derivatives belong to the slab, not to the random offsets at tile edges.
   bool tile=(tag==3||tag==23)&&horizontal&&abs(pos.z)<.025;
   vec2 coord=st;
   vec2 edgeDx=dFdx(st), edgeDy=dFdy(st);
   float variation=0.;
   if(tile){
     vec2 cell=floor((st-vec2(.48915,.67305))*1.25);
     float id=dot(cell,vec2(37.,179.));
     coord+=vec2(hash(id+14.1),hash(id+7.35))*4.48;
     variation=hash(id*2.+11.)-.5;
   }
   float k=tag==17?.56:tile?.356:.286;
   vec3 rock=textureGrad(mineral,coord*k,edgeDx*k,edgeDy*k).rgb;
   vec3 sediment=textureGrad(mineral,coord.yx*vec2(.39,-.64)+.263,edgeDx.yx*vec2(.39,-.64),edgeDy.yx*vec2(.39,-.64)).rgb;
   float mist=.88*(rock.g-.49)+.31*(rock.b-.5)+.38*(sediment.g-.49);
   float grainVeins=rock.r+.31*sediment.r;
   float vein=grainVeins-.065;
   bool pale=base.r>.384;
   float scale=tag==17?.143:tag==2?.20:tag==3?1.:(pale?.71:1.18);
   if(tag==4&&pos.y<3.8&&pos.x>7.7)scale=.27;
   if(tag==3&&base.r<.18)scale=.47;
   if(tag==23){
     // Both balconies use the same cool, low contrast stone batch.
     scale=.39; variation=0.;
   }
   if(tag>=24&&tag<=25){
     // A continuous slab, with fine calcite in the shower and step.
     scale=tag==24?.71:.59;
     vein=.68*vein+.19*sediment.r-.01;
   }
   base*=1.+scale*(.076*variation+.69*mist+.117*grain+.072*fine);
   if(pale){
     base*=1.-vec3(.75,.709,.64)*(vein*scale);
   }else{
     base+=sqrt(base)*vec3(.3,.302,.314)*(vein*scale);
   }
   base*=1.+scale*vec3(-.086,.006,.105)*(sediment.g-.5);
   polish=clamp(1.19*mist-.28*vein+variation*.25+grain*.36,-.5,.5);
   slope=vec2(mist,sediment.g-.5)*.010+(noise.rg-.5)*.014;
   if(tag==23)polish*=.35;
   rough=clamp(rough+.17*polish,.145,.81);
   if(tag==2){
     vec2 a=(st*mat2(.707,.707,-.707,.707))/.8;
     vec2 line=abs(fract(a+.5)-.5);
     base*=.85+.15*smoothstep(0.,.002+fwidth(a.x),min(line.x,line.y));
   }
 }else if(tag==11){
    bool left=pos.x<4.25;
    float x=pos.x-(left?3.825:4.742)+(pos.y-15.44)*(left?.065:-.108)+.06*(pos.z-.705);
    float distanceFromMid=abs(x);
    float broadStripe=1.-smoothstep(.141,.145,distanceFromMid);
    float narrowStripe=1.-smoothstep(.006,.011,abs(distanceFromMid-.18));
    float pin=1.-smoothstep(.001,.003+fwidth(x),abs(fract((x+.017)/.036)*.036-.018));
    base*=mix(1.,.26,broadStripe)*mix(1.,.41,narrowStripe)*mix(1.,.65,pin);
    base*=1.+fine*.12;
 }else if(tag==19){
   // A tensioned knit with filtered threads across both the seat and the back.
   // Average the pattern at a distance so that it cannot shimmer in motion.
   vec2 weave=vec2(pos.x,pos.z>.51?pos.z:pos.y)*vec2(530.,395.);
   vec2 strength=1.-smoothstep(vec2(.16),vec2(.57),fwidth(weave));
   vec2 thread=cos(6.2831853*weave)*strength;
   base*=1.06+.21*thread.x+.16*thread.y+.065*fine;
   slope=.026*thread;
   rough=.77;
 }else if(tag==6||tag==14||tag==15){
   vec2 warp=texture2D(grainMap,st*vec2(.57,12.)).rg-.5;
   vec2 weft=texture2D(grainMap,st.yx*vec2(1.4,15.)).rg-.5;
   base*=1.+.224*fine+.124*grain+.154*warp.x+.089*weft.x;
   slope=(warp+weft.yx)*.085;
   rough=max(.69,rough);
 }else if(tag==13){
   // Two grain sizes on dyed, tumbled leather. Sample continuously across the
   // seat/back junction and use the pores to break up glossy highlights.
   vec2 q=pos.xy+vec2(.61,.88)*pos.z;
   vec2 patina=texture2D(grainMap,q*2.73+grain*.094).rg-.5;
   vec3 pores=texture2D(grainMap,q*10.73+patina*.16).rgb-.5;
   vec2 micro=texture2D(grainMap,q*3.22+pores.rg*.08).bb-.5;
   base*=1.+.21*grain+.108*patina.r+.135*fine+.077*pores.r+.053*micro.x;
   rough=clamp(.178+.762*rough+.19*patina.g+.183*pores.g+.095*fine,.343,.74);
   slope=pores.rg*.182+vec2(fine,micro.y)*.113+patina*.048;
 }else if(tag==16){
   vec2 coat=texture2D(grainMap,st*1.56).rg-.5;
   slope=coat*.012+vec2(fine,grain)*.007;
   rough+=coat.r*.042;
 }else{
   base*=1.+(.03+.046*rough)*fine;
   slope=vec2(grain,fine)*(.001+rough*.018);
 }
 // Resolve the perforated intake in cylindrical coordinates. The fade
 // approaches mean coverage when individual holes are below one pixel.
 if(pos.z>1.3526&&pos.z<1.3861&&length(pos.xy-vec2(9.19472,15.531))<.01555){
   vec2 q=pos.xy-vec2(9.19472,15.531);
   float row=(pos.z-1.3526)/.00152;
   vec2 grid=vec2(atan(q.y,q.x)*8.9126768,row);
   float px=max(length(dFdx(grid)),length(dFdy(grid)));
   grid.x+=.5*mod(floor(row),2.);
   vec2 delta=fract(grid)-.5;
   float r=length(delta);
   float cover=1.-smoothstep(.32-.34*px,.32+.34*px+.001,r);
   float pit=mix(cover,.32,smoothstep(.38,.93,px));
   base=vec3(.059,.055,.052)*(1.-.91*pit);
   metal=.63*(1.-pit);rough=.39+.36*pit;
   slope=delta*.37*(1.-smoothstep(.23,.49,r))*(1.-smoothstep(.38,.93,px));
 }
 float footprint=length(cameraPosition-pos)/max(1.,focalPixels);
 float micro=1.-smoothstep(.0011,.0048,footprint);
 if(tag==13&&micro>0.){
   vec4 hide=relief(leather,pos*3.42,n);
   fibres=hide.xyz*(.152*micro);
   base*=1.+hide.w*.29*micro;
   rough=clamp(rough-hide.w*.18*micro,.32,.78);
 }else if(micro>0.&&(tag==6||tag==11||tag==14||tag==15)){
   vec4 yarn=relief(weaveMap,pos*(tag==15?2.21:3.17),n);
   fibres=yarn.xyz*(.237*micro);
   base*=1.+yarn.w*.49*micro;
   rough=clamp(rough-yarn.w*.23*micro,.55,.98);
 }
 vec3 tangent=normalize(horizontal?vec3(n.z,0.,-n.x):vec3(n.y,-n.x,0.));
 // Convert unresolved normal variance into a wider specular highlight.
 rough=min(1.,sqrt(rough*rough+min(.086,.11*(dot(dFdx(n),dFdx(n))+dot(dFdy(n),dFdy(n))))));
 slope*=.44+.56*micro;
 vec3 normalFine=normalize(n+fibres+slope.x*tangent+slope.y*cross(n,tangent));
 refl=reflect(-eye,normalFine);
 vec3 gridScale=vec3(14.,17.,3.);
 vec3 light=texture(field,(pos+n*.087)/gridScale).rgb;
 vec3 broad=texture(field,(pos+n*.175)/gridScale).rgb;
 float openness=mix(light.r,broad.r,.16);
 float ao=.205+.795*smoothstep(.28,.872,openness);
 vec3 fixture=vec3(1.,.855,.68);
 float daylight=light.g*.55+broad.g*.45;
 float warm=light.b*.57+broad.b*.43;
 float daylightSide=pos.x<7.?-1.:1.;
 vec3 sun=normalize(vec3(daylightSide,.34,.51));
 float windowFacing=max(0.,dot(n,sun));
 float hall=(1.-smoothstep(3.75,4.05,pos.y))*smoothstep(7.6,7.96,pos.x);
 vec3 ambient=mix(vec3(.636,.612,.563),vec3(.80,.654,.518),hall);
 ambient*=.98+.17*n.z+.085*n.y;
 vec3 lightCol=ambient + vec3(.80,.94,1.11)*sqrt(daylight)*(.51+1.08*windowFacing);
 lightCol+=fixture*(.88*warm+(.085+.30*hall)*max(0.,n.z));
 float sunDistance=min(abs(pos.x-1.2),abs(13.46-pos.x));
 float sunPool=.11+.25*exp(-sunDistance*.65);
 lightCol+=vec3(.88,.96,1.)*sunPool*(.25+windowFacing*.82)*(1.-hall);
 if(pos.y>8.3&&pos.y<8.52&&pos.x>2.1&&pos.x<6.3){
   float dx=pos.x-5.87,dy=abs(pos.z-1.8);
   lightCol+=vec3(1.,.66,.39)*1.32*exp(-abs(dx)*6.-dy*4.3);
 }
 if(abs(pos.y-2.56)<.095&&abs(pos.x-7.1135)<.57){
   vec2 d=abs(vec2(pos.x-7.1135,pos.z-1.79));
   lightCol+=vec3(1.,.73,.51)*1.24*exp(-d.x*6.-d.y*4.3);
 }
 if(pos.z>1.4&&pos.y>7.40&&pos.y<7.56&&pos.x>7.85&&pos.x<9.98){
    vec2 d=vec2(min(abs(pos.x-8.52),abs(pos.x-9.07)),pos.z-2.26);
    lightCol+=vec3(1.,.85,.62)*.51*exp(-dot(d,d*vec2(15.,6.)));
 }
 if(pos.y>7.75&&pos.y<8.5&&abs(pos.x-5.84)<.8)lightCol+=fixture*.46*exp(-length(pos-vec3(5.87,8.37,1.8))*4.);
 // Cycles transport. Curved surfaces use a signed UV marker with an
 // independent red-to-blue axis so that the warm key light wraps around them.
 bool mapped=lightUV.x>.00025;
 vec3 irradiance=mapped?bounceAt(lightUV):vec3(lightUV.y);
 irradiance=irradiance*irradiance*4.;
 float tintRB=clamp(-10.*lightUV.x-.74,-.74,.86);
 if(!mapped)irradiance*=vec3(1.)+vec3(.446,-.099,-.554)*tintRB;
 float floorPanel=step(.96,n.z)*(1.-smoothstep(.025,.049,abs(pos.z)));
 float western=(1.-smoothstep(6.75,8.7,pos.x));
 float exposurePower=.798+.062*western+.088*floorPanel;
 vec3 indirect=1.884*pow(irradiance,vec3(exposurePower));
 indirect*=1.-floorPanel*.255*(1.-smoothstep(.073,.29,irradiance.g));
 indirect*=1.-.145*hall;
 vec3 fill=lightCol*ao;
 float trust=mapped?mix(.829,.933,floorPanel):(tag==13?.818:tag==14?.724:tag==15?.40:.593);
 // Small parts spanning a single texel keep continuous irradiance from
 // the light volume; avoid facets where the vertex samples change abruptly.
 if(tag==18||tag==19)trust=.13;
 if(tag==20)trust=.22;
 if(tag==21||tag==22)trust=0.;
 vec3 diffuse=mix(fill,indirect,trust);
 float east=smoothstep(7.9,10.09,pos.x)*smoothstep(3.82,4.15,pos.y)*(1.-smoothstep(10.18,10.63,pos.y));
 float dining=east*(1.-smoothstep(7.54,7.86,pos.y));
 diffuse*=mix(vec3(1.),vec3(.637,.661,.673),east);
 diffuse*=mix(vec3(1.),vec3(.932,.975,1.),dining);
 // Keep the baked difference between shadow and direct sunlight on grey tile.
 // Only compress very bright illumination; roll off the final radiance later.
 diffuse/=1.+(.26-.153*western)*max(diffuse-.94,vec3(0.));
 vec3 color=base*diffuse;
 if(tag==0&&pos.x>9.9&&pos.y>7.765&&pos.y<10.21&&abs(pos.z-.84)<.0015&&n.z>.95&&base.r>.39){
   // Slight aggregate in the honed kitchen quartz.
   float flecks=texture2D(grainMap,st*1.26).b-.5;
   color*=vec3(1.018,.998,.991)*(1.+.095*flecks+.054*grain);
 }
 if(tag==5&&hall>.1)color*=vec3(.94,.91,.91);
 if(tag==17)color*=vec3(.159,.151,.142)/max(vec3(.04),pow(surf.rgb,vec3(2.2)));

 float lit=sat(dot(diffuse,vec3(.29,.575,.135)));
 if(tag==13||tag==14)color*=.94+.071*lit;
 if(tag==14||tag==6||tag==15||tag==11){
   float fuzz=pow(1.-ndv,2.55);
   color+=sqrt(base)*fuzz*(.155+.11*windowFacing)*lit;
 }
 // Brushed metal and polished paint catch the implied windows and ceiling.
 vec3 env=radiance(refl,tag==13?max(rough,.58):rough);
 if(tag==18)env=min(env,vec3(.42));
 float shine=pow(sat(dot(refl,sun)),mix(135.,7.,rough))*(.07+daylight*1.15);
 float wx=pos.x<7.?1.96:13.74;
 float wy=pos.y<3.85?1.98:pos.y<8.38?6.14:pos.y<10.35?8.89:pos.y<12.04?11.67:14.31;
 vec3 wc=vec3(wx,wy,1.56);
 float extent=rough*length(wc-pos)*.64;
 float windowSpec=luminousPanel(refl,wc,vec2(1.52,1.22),extent+.12)*(1.-hall);
 vec3 windowHue=vec3(.89,.949,1.);
 if(tag==13){
    vec3 key=normalize(wc-pos);
    vec3 h=normalize(eye+key);
    float NdotH=sat(dot(h,normalFine));
    float grazing=pow(1.-sat(dot(h,eye)),5.);
    // A rough dielectric with a small clear lobe. Wrinkle crests catch the
    // window and the sun at different angles, shadowed creases stay diffuse.
    float width=pow(rough,4.);
    float den=NdotH*NdotH*(width-1.)+1.;
    float peak=width/(den*den+.001);
    float sheen=peak*(.0033+.038*grazing)*sat(dot(n,key));
    float accent=pow(sat(dot(normalFine,normalize(eye+normalize(vec3(-1.,-.43,.32))))),41.);
    vec3 reflected=windowHue*(sheen+.009*windowSpec+.006*strip(refl,rough));
    reflected+=vec3(1.,.82,.61)*accent*(.026+.079*fres)*smoothstep(.68,1.4,diffuse.r)*western;
    color+=reflected*(.065+.935*lit);
    color+=env*(.023+.094*fres)*lit;
 }else{
    float reflective=1.-floorPanel*.85;
    color+=windowHue*(shine*.22+windowSpec*(.043+.193*fres))*(1.-rough)*lit*reflective;
    if(tag==16)color+=windowHue*windowSpec*(.03+fres*.09)*lit;
 }
 float glossy=1.-smoothstep(.15,.62,rough);
 color+=env*(.015+glossy*.057+fres*.148)*(1.-rough)*(.32+.68*lit)*(1.-floorPanel*.9);
 // Isotropic GGX with Smith visibility and Schlick Fresnel. Broaden
 // the source by the apparent window size to avoid point-like glints.
 if(tag==1||tag==3||tag==4||tag==5||tag==16||(tag>=23&&tag<=25)||metal>.5){
   vec3 L=normalize(wc-pos),H=normalize(eye+L);
   float nl=sat(dot(normalFine,L)),nv=max(.03,dot(normalFine,eye));
   float nh=sat(dot(normalFine,H)),vh=sat(dot(eye,H));
   float alpha=max(.21,rough*rough+.135);
   float a2=alpha*alpha,den=nh*nh*(a2-1.)+1.;
   float D=a2/(3.141593*den*den);
   float V=.5/max(.02,nl*sqrt(nv*nv*(1.-a2)+a2)+nv*sqrt(nl*nl*(1.-a2)+a2));
   vec3 f0=mix(vec3(tag==1||tag==5?.033:.043),base,metal);
   vec3 F=f0+(1.-f0)*pow(1.-vh,5.);
   float exposure=lit*(.14+.5*min(daylight,.86))*(1.-hall*.7);
   color*=1.-F*.28*(1.-metal);
   color+=windowHue*min(vec3(.34),D*V*F*nl)*exposure*(1.-metal);
 }
 if(tag==17)color+=windowHue*windowSpec*(.025+.099*pow(1.-ndv,2.))+.003*grain;
 vec3 brushed=(env*1.62+windowHue*windowSpec*.54)*base*(.32+.67*lit)+base*.049;
 brushed+=pow(abs(dot(refl,normalize(vec3(.2,-.3,1.)))),14.)*vec3(.39,.356,.305);
 if(tag==20){
    // Satin metal has a broad lobe; the diffuse component stays neutral.
    brushed=base*(.20+.18*lit+.42*min(env,vec3(1.15))+.24*windowHue*windowSpec);
    brushed+=.058*pow(abs(refl.z),8.)*windowHue;
 }
 color=mix(color,brushed,metal*(1.-.41*rough));
 if(pos.y<4.&&pos.x>7.7&&tag==5)color+=env*.018;
 if(monitor){
   vec2 d=abs(vec2(param.x,param.y-4.)-.5)*vec2(.62245,.36141);
   vec2 aa=max(fwidth(d),vec2(.00002));
   vec2 inside=1.-smoothstep(vec2(.29774,.16723)-aa,vec2(.29774,.16723)+aa,d);
   float screen=inside.x*inside.y;
   vec3 cover=radiance(reflect(-eye,n),.278);
   color=vec3(.0023,.0026,.0031)+min(cover,vec3(1.2))*(.058-.029*screen+.10*fres);
   color+=vec3(.0028,.0036,.0044)*screen;
 }
 if(tag==9)color=min(env,vec3(1.25))*.86;
 if(tag==12)color=vec3(.005,.006,.008)+min(vec3(1.),env)*(.068+.065*fres);
 if(tag==10)color=max(vec3(.95,.79,.55),base*2.1);
 // Smoke-tinted wall cabinet and appliance glass need a moving image,
 // unlike the broad highlights reflected by their adjacent painted panels.
 bool smoke=pos.y>4.34&&pos.y<4.352&&pos.x>11.87&&pos.z>1.61&&pos.z<1.98&&rough<.1;
 bool obsidian=pos.x>10.05&&pos.y>7.68&&pos.y<10.21&&surf.r<.22&&rough<.24&&metal<.52;
 if(smoke)color=base*.21+min(env,vec3(1.))*(.126+.15*fres);
 if(obsidian)color=base*.67+min(env,vec3(1.))*(.083+.123*fres);
 if(mirrorPass<.5&&(tag==9||tag==12||smoke||obsidian||tag==16)){
   int pane=tag==9?0:tag==12?1:smoke?2:pos.x<10.14?3:pos.x>12.36?4:5;
   float weight=wallWeight[pane];
   if(weight>0.&&abs(dot(wallPlane[pane],vec4(pos,1.)))<.021){
     vec4 c=wallMatrix[pane]*vec4(pos,1.);
     vec2 uv=c.xy/c.w*.5+.5;
     float inPane=smoothstep(0.,.003,min(min(uv.x,uv.y),min(1.-uv.x,1.-uv.y)));
     // WebGL 2 sampler arrays require constant indices.
     vec2 at=clamp(uv,0.,1.);
     float bias=tag==16?2.45:tag==9?-.25:smoke?.3:.64;
     vec3 other=pane==0?texture2D(wallMap[0],at,bias).rgb:
                pane==1?texture2D(wallMap[1],at,bias).rgb:
                pane==2?texture2D(wallMap[2],at,bias).rgb:
                pane==3?texture2D(wallMap[3],at,bias).rgb:
                pane==4?texture2D(wallMap[4],at,bias).rgb:texture2D(wallMap[5],at,bias).rgb;
     vec3 panel;
     if(tag==9)panel=other*vec3(.925,.95,.94)+.006;
     else if(tag==16)panel=mix(color,other,.059+.174*fres);
     else if(smoke)panel=vec3(.033,.037,.041)+other*(.269+.238*fres);
     else panel=vec3(.006,.008,.011)+other*((tag==12?.094:.139)+.15*fres);
     color=mix(color,panel,weight*inPane);
   }
 }
 if(mirrorPass<.5&&reflectEnabled>.5&&n.z>.95&&abs(pos.z)<.022){
    vec4 clip=mirrorProj*vec4(pos,1.);
    vec2 ruv=clip.xy/clip.w*.5+.5;
    float level=tag==1?3.97:tag==23?3.81:tag>=25?3.34:2.63;
    float m=smoothstep(.0,.045,min(min(ruv.x,ruv.y),min(1.-ruv.x,1.-ruv.y)));
    // Reflectance varies with angle and polish. Blur more for scuffed patches
    // and introduce a very small, stable warp in the reflected image only.
    vec2 ripple=slope*.46+(noise.rg-.5)*.0045;
    vec3 ref=textureLod(reflectionMap,clamp(ruv+ripple,0.,1.),level+polish*1.32).rgb;
    float gain=tag==1?.047:tag==2?.105:tag==23?.084:tag>=25?.099:.122;
    gain=(gain+fres*.38)*(1.-polish*.382);
    color=mix(color,ref,m*gain*(.42+.58*lit));
 }
 float alpha=1.;
 #ifndef GLAZING
 color=filterRibs(color,eye);
 #else
 if(tag==8){
    // The two corrugated faces on the door have a pitch of 10.6 mm.
    vec3 axis=vec3(.978148,.207912,0.);
    vec3 front=vec3(-axis.y,axis.x,0.);
    float span=projectedPeriod(vec2(dot(eye,axis),dot(eye,front)),.0106167);
    float weight=smoothstep(1.95,7.0,span);
    vec3 low=radiance(reflect(-eye,front),.56);
    env=mix(low,env,weight);
 }

 color=mix(vec3(.332,.48,.55),env,.54); alpha=tag==8?.54:.034+.19*fres;
 #endif
 gl_FragColor=vec4(mirrorPass>.5?clamp(color,vec3(0.),vec3(1.)):finishColor(color),alpha);
 #include <colorspace_fragment>
}`;
