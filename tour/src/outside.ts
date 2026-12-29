import * as THREE from 'three';

// A fictional residential courtyard. The camera moves within the courtyard,
// so the nearby canopies, apartment facades and skyline all have distinct parallax.
export function sky(grainMap:THREE.Texture,canopy:THREE.Texture){
 const material=new THREE.ShaderMaterial({
   uniforms:{grainMap:{value:grainMap},canopy:{value:canopy}},side:THREE.BackSide,depthWrite:false,
   vertexShader:`varying vec3 dir; void main(){dir=position-cameraPosition;gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);}`,
   fragmentShader:`
   varying vec3 dir;
   uniform sampler2D grainMap,canopy;
   float hash(vec2 p){
     vec3 q=fract(p.xyx*vec3(.1031,.103,.0973));
     q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);
   }
   float edge(float d,float r,float aa){return 1.-smoothstep(r-aa,r+aa,abs(d));}
   // Floor and bay widths are in metres. Retain the alignment of vertical piers
   // but vary the panes, curtains, AC screens and reflected sky independently.
   vec3 facade(vec3 p,vec2 span,float id,bool side,float dist,vec3 ray){
     float u=side?p.x:p.y, w=side?span.x:span.y;
     float bays=max(2.,floor(w*2./3.47+.5));
     float width=2.*w/bays;
     float x=(u+w)/width,y=(p.z-.56)/3.07;
     vec2 cell=floor(vec2(x,y)),f=fract(vec2(x,y));
     float aa=clamp(dist*.00032,.004,.052);
     float col=hash(vec2(cell.x+1.47,id));
     float rnd=hash(cell+id*3.79);
     float unit=hash(vec2(cell.x*19.+1.,cell.y+id));
     float panel=hash(vec2(id,32.65));
     float v=f.y;
     float balcony=step(.54,col);
     float service=1.-step(.18,col);
     float opening=mix(.25,.39,balcony)-.104*service;
     float inset=abs(f.x-.5);
     float bay=(f.x-.5)/opening*.5+.5;
     float ax=side?ray.x:ray.y;
     float slope=clamp(ax/max(.06,abs(side?ray.y:ray.x)),-1.,1.);
     float reveal=.04+.112*balcony;
     float a=bay+slope*reveal;
     float sill=.73+.15*balcony-.155*service;
     float recess=edge(inset,opening,aa)*edge(v-.5*(sill+.079),.5*(sill-.079),aa);
     vec3 stone=mix(vec3(.638,.57,.471),vec3(.81,.784,.747),panel);
     float warm=hash(vec2(id,1.01));
     float noise=texture2D(grainMap,vec2(u*.07,p.z*.037)).r;
     stone*=.932+.081*col+.036*unit+.094*(noise-.43);
     stone*=1.-.303*edge(v-.014,.019,aa)-.17*edge(inset,.475,aa);
     stone*=1.-.21*edge(inset,opening+.024,aa)*edge(v-.45,.394,aa);
     stone*=1.-.093*edge(v-.85,.055,aa);
     float paneCount=mix(3.,4.,balcony)-service;
     float lobe=fract(a*paneCount);
     float sub=floor(a*paneCount);
     float blind=hash(vec2(id+sub+cell.x*8.,cell.y+1.67));
     float light=hash(vec2(sub+1.87,cell.x+14.*id));
     float bar=edge(fract(a*paneCount+.5)-.5,.031,aa*3.);
     float skyline=smoothstep(.26,.315,ray.z+.17+noise*.064+light*.035);
     vec3 pane=mix(vec3(.038,.066,.087),vec3(.216,.294,.346),.39*rnd+.21*blind+.4*skyline);
     pane*=.71+.29*smoothstep(.18,.43,lobe);
     float draw=step(.63,blind)*edge(lobe-.5,.432,aa*2.);
     float lift=mix(.13,sill-.02,smoothstep(.515,.94,unit));
     vec3 fabric=mix(vec3(.198,.22,.216),vec3(.52,.497,.438),unit);
     pane=mix(pane,fabric,draw*(1.-smoothstep(lift-.011,lift+.011,v))*.87);
     pane=mix(pane,vec3(.024,.036,.044),max(bar,edge(v-.582,.014,aa))*.92);
     pane*=.49+.51*smoothstep(.088,.216+reveal,v);
     pane*=.58+.42*smoothstep(.03,.232,bay);
     pane=mix(pane,stone*.46,1.-edge(a-.5,.50,aa));
     float rail=balcony*max(edge(v-.594,.016,aa),step(.58,v)*edge(fract(bay*12.)-.5,.065,aa*6.)*.85);
     pane=mix(pane,vec3(.07,.082,.079),rail);
     pane+=vec3(.197,.189,.174)*edge(v-.576,.007,aa)*balcony;
     if(service>.5){
       float louver=.5+.5*cos(v*119.);
       pane=mix(pane,vec3(.232,.257,.256)*(.54+.41*louver),step(.29,v));
     }
     // Alternate recessed balcony stacks and stone piers.
     vec3 result=mix(stone,pane,recess);
     result*=1.-(.31+.33*step(.57,warm))*balcony*edge(inset,.41,aa)*edge(v-.922,.073,aa);
     result*=1.-.18*edge(v-sill-.028,.017,aa)*edge(inset,opening+.029,aa);
     result+=vec3(.17,.165,.158)*edge(v-sill-.019,.012,aa)*edge(inset,opening+.053,aa);
     result*=1.-.23*edge(inset,.403,.028)*balcony;
     if(p.z<.567){
       result=stone*(.60+.41*edge(p.z-.123,.09,.016));
       if(p.z<.078)result=vec3(.089,.103,.124);
     }
     result*=side?vec3(.767,.814,.883):ray.x<0.?vec3(.71,.756,.836):vec3(1.16,1.078,.948);
     return result;
   }
   void tower(inout vec3 col,inout float nearest,vec3 rd,vec3 center,vec2 size,float id){
     vec3 delta=cameraPosition-center;
     vec3 low=(vec3(-size,-130.)-delta)/rd, high=(vec3(size,.0)-delta)/rd;
     vec3 enter=min(low,high),leave=max(low,high);
     float t=max(max(enter.x,enter.y),enter.z);
     if(t<0.||t>=nearest||t>min(min(leave.x,leave.y),leave.z))return;
     nearest=t;
     vec3 p=delta+t*rd;
     vec3 wall=facade(vec3(p.xy,-p.z),size,id,enter.y>enter.x,t,rd);
     if(t==enter.z)wall=vec3(.52,.527,.497);
     float fog=.09+.68*smoothstep(17.,145.,t);
     col=mix(wall*1.24,vec3(.815,.881,.941),fog);
   }
   // Sample crowns in successive rows with explicit mip levels. A stable
   // world-space azimuth prevents them sliding along with the viewer.
   void trees(inout vec3 color,vec3 rd,float depth,float spread){
     vec2 start=cameraPosition.xy-vec2(7.,8.);
     float qa=dot(rd.xy,rd.xy)+.00001,qb=dot(start,rd.xy);
     for(int i=0;i<4;i++){
       float k=float(i),radius=30.8-k*5.76;
       float t=(sqrt(max(.0,qb*qb+qa*(radius*radius-dot(start,start))))-qb)/qa;
       if(t<=0.||t>=depth)continue;
       vec3 p=cameraPosition+t*rd;
       if(p.z>2.2)continue;
       float slots=floor(radius*.73);
       vec2 offset=p.xy-vec2(7.,8.);
       float theta=atan(offset.y,offset.x)*.159154943+.5;
       float cell=theta*slots+.391*k;
       vec2 key=vec2(mod(floor(cell),slots),k);
       float r=hash(key+vec2(8.,.47));
       float turn=hash(key+vec2(2.1,6.1));
       float type=min(2.,floor(hash(key+1.62)*3.));
       float h=8.2+3.64*r-1.2*k*.34;
       float local=fract(cell);
       float height=1.-(p.z+9.98)/h;
       if(height<=.0||height>=1.)continue;
       vec2 tile=vec2((type+(turn>.5?local:1.-local))/3.,height);
       vec2 size=vec2(textureSize(canopy,0));
       float footprint=t*spread*max(size.y/h,size.x*slots/(18.849556*radius));
       vec4 leaf=textureLod(canopy,tile,clamp(log2(max(1.,footprint))+.28,0.,5.8));
       vec3 green=leaf.rgb*(1.27+.59*turn);
       green*=mix(vec3(.924,1.,1.05),vec3(1.14,1.,.784),r);
       // Sky bounce and haze separate overlapping rows. Bright tips on the
       // sunny side show through the gaps without washing out shaded leaves.
       green+=vec3(.098,.114,.13)*(1.-k*.275)+vec3(.014,.023,.038);
       green+=vec3(.121,.109,.042)*max(0.,.59-height);
       color=mix(color,green,leaf.a);
     }
   }
   void main(){
     vec3 rd=normalize(dir)+vec3(.000001);
     float spread=max(length(dFdx(rd)),length(dFdy(rd)));
     float west=1.-step(0.,rd.x);
     float up=smoothstep(.0,.64,rd.z);
     vec3 color=mix(vec3(.977,.982,.99),vec3(.344,.61,.89),up);
     vec2 vapour=rd.xy/(.37+max(.02,rd.z))*.48;
     float cloud=texture2D(grainMap,vapour).r+.23*texture2D(grainMap,vapour*2.25).g;
     color=mix(color,vec3(1.,.97,.936),.58*smoothstep(.58,.96,cloud));
     color+=vec3(.5,.375,.19)*pow(max(.0,dot(rd,normalize(vec3(-1.,-.43,.32)))),26.);
     float depth=195.;
     float side=sign(rd.x);
     // Staggered blocks, roof penthouses, gaps and a much more distant skyline.
     for(int i=0;i<6;i++){
       float k=float(i)-2.5;
       float id=float(i)+8.*west;
       tower(color,depth,rd,vec3(7.+side*(91.+hash(vec2(id,2.))*31.),k*37.+6.,1.+10.*hash(vec2(id,9.))),vec2(8.,13.+hash(vec2(14.,id))*4.),id);
     }
     tower(color,depth,rd,vec3(7.+side*64.,35.-west*10.,12.+4.2*west),vec2(8.6,13.6),19.+west);
     tower(color,depth,rd,vec3(7.+side*64.,36.-west*10.,14.4+4.2*west),vec2(4.7,6.1),7.);
     tower(color,depth,rd,vec3(7.+side*42.,-12.-west*5.,16.4-4.*west),vec2(6.,10.7),16.+west);
     tower(color,depth,rd,vec3(7.+side*42.,-13.-west*5.,19.7-4.*west),vec2(4.,4.7),12.);
     tower(color,depth,rd,vec3(7.+side*39.,47.,5.-3.*west),vec2(5.3,15.1),42.);
     tower(color,depth,rd,vec3(7.+side*77.,6.-west*11.,3.12),vec2(8.1,10.8),29.);
     tower(color,depth,rd,vec3(1.,69.,12.27),vec2(17.,7.),31.);
     tower(color,depth,rd,vec3(1.,-57.,9.17),vec2(16.,8.),32.);
     tower(color,depth,rd,vec3(28.,56.,3.9),vec2(12.,6.),33.);
     tower(color,depth,rd,vec3(-37.,83.,15.),vec2(23.,8.),34.);
     tower(color,depth,rd,vec3(-32.,-85.,6.9),vec2(23.,8.),35.);
     tower(color,depth,rd,vec3(43.,-72.,12.),vec2(28.,7.),36.);
     tower(color,depth,rd,vec3(41.,80.,10.),vec2(25.,7.),37.);
     if(rd.z<-.0001){
       float ground=(-9.8-cameraPosition.z)/rd.z;
       if(ground<depth){
         vec2 q=(cameraPosition+rd*ground).xy;
         vec3 g=texture2D(grainMap,q*.23).rgb;
         float radius=length(q-vec2(7.,8.));
         float lawn=smoothstep(.4,1.,radius-11.);
         float path=1.-smoothstep(.81,.92,abs(radius-18.5));
         float shade=.58+.39*g.g+.117*g.r;
         color=mix(vec3(.62,.56,.49),vec3(.176,.239,.092),lawn*(1.-path))*shade;
         color=mix(color,vec3(.82,.87,.92),smoothstep(20.,105.,ground));
         depth=ground;
       }
     }
     trees(color,rd,depth,spread);
     gl_FragColor=vec4(color*1.065,1.);
     #include <colorspace_fragment>
   }`
 });
 const mesh=new THREE.Mesh(new THREE.SphereGeometry(82,40,20),material);
 mesh.renderOrder=100;return mesh;
}
