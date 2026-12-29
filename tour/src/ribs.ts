// Finish the repeated, millimetre-scale details of this apartment at the
// *display* resolution, not at the rasterizer's temporary MSAA resolution.
// Project rays to the face of the assembly; front, side and back triangles
// then agree on both the phase and the footprint of the same detail.
export const ribsGLSL=`
uniform float focalPixels;
float projectedPeriod(vec2 ray,float pitch) {
 float facing=abs(ray.y)/max(.00001,length(ray));
 float depth=max(.01,-(viewMatrix*vec4(pos,1.)).z);
 return focalPixels*pitch*facing/depth;
}
vec3 finishRibs(vec3 full,vec2 point,vec2 ray,vec2 first,float pitch,vec3 mean,float contrast){
 float period=projectedPeriod(ray,pitch);
 if(period>=6.)return full;
 float x=point.x-first.x+(first.y-point.y)*ray.x/(abs(ray.y)>.0001?ray.y:.0001);
 // The first harmonic is sufficient when only a few pixels cover
 // one slat. Fade it before Nyquist and retain the 3D profile up close.
 float wave=cos(6.2831853*x/pitch)*smoothstep(1.96,4.6,period);
 return mix(mean*(1.+contrast*wave),full,smoothstep(2.65,6.,period));
}
bool bounded(vec3 lo,vec3 hi){
 return all(greaterThanEqual(pos,lo))&&all(lessThanEqual(pos,hi));
}
vec3 filterRibs(vec3 full,vec3 eye){
 if(pos.z>2.57){
   // Rear air outlets in the dining room and above the living room wall.
   if(bounded(vec3(7.979,4.482,2.678),vec3(12.323,4.510,2.790)))
     return finishRibs(full,pos.zy,eye.zy,vec2(2.6836,4.5096),.0112,vec3(.387,.366,.331),.54);
   if(bounded(vec3(6.278,4.184,2.642),vec3(6.331,8.25,2.772)))
     return finishRibs(full,pos.zx,eye.zx,vec2(2.647,6.290),.009231,vec3(.314,.302,.285),.58);
   // Five downward-facing returns.
   vec2 start=vec2(0.);
   float pitch=.02;
   if(bounded(vec3(6.946,4.688,2.584),vec3(7.174,6.362,2.595))){
     start=vec2(6.95665,2.5846);pitch=.0159;
   }else if(bounded(vec3(6.099,12.487,2.575),vec3(6.301,13.173,2.584)))
     start=vec2(6.11,2.5755);
   else if(bounded(vec3(6.112,10.891,2.594),vec3(6.317,11.589,2.661)))
     start=vec2(6.12431,2.5945);
   else if(bounded(vec3(5.012,2.591,2.594),vec3(5.218,3.289,2.661)))
     start=vec2(5.02492,2.5945);
   else if(bounded(vec3(7.931,12.311,2.576),vec3(8.135,13.009,2.585))){
     start=vec2(7.939,2.5765);pitch=.0157;
   }
   if(start.x>0.)return finishRibs(full,pos.xz,eye.xz,start,pitch,vec3(.323,.311,.290),.45);
 }
 // Two rows on the pendant. Leave its underside diffuser uncovered.
 if(bounded(vec3(10.713,5.9669,1.6999),vec3(12.167,6.0331,1.7881))&&abs(pos.y-6.)>.021){
   float face=pos.y<6.?5.967:6.033;
   // Before the individual profiles become visible, keep the rolled
   // edges, the small fasteners and the broad reflection of brushed metal.
   float h=clamp((pos.z-1.7)/.088,0.,1.);
   float edge=smoothstep(.88,.997,h)+.54*(1.-smoothstep(.01,.094,h));
   float facing=abs(eye.y);
   vec3 nickel=vec3(.102,.101,.098)*(.46+.67*facing+.35*h);
   nickel+=vec3(.048,.051,.054)*smoothstep(.18,.64,abs(eye.x));
   nickel+=vec3(.061,.060,.058)*edge;
   return finishRibs(full,pos.xy,eye.xy,vec2(10.714834,face),.00966888,nickel,.71);
 }
 // Charcoal wood cladding and its return around the corridor corner.
 if(bounded(vec3(5.7,3.898,.004),vec3(6.565,3.912,2.592)))
   return finishRibs(full,pos.xy,eye.xy,vec2(5.70635,3.91108),.0155,vec3(.0085,.008,.009),.36);
 if(bounded(vec3(7.536,7.484,.001),vec3(8.099,7.497,2.595)))
   return finishRibs(full,pos.xy,eye.xy,vec2(7.542263,7.485),.01617144,vec3(.019,.015,.014),.39);
 if(bounded(vec3(7.523,7.497,.001),vec3(7.536,8.249,2.595)))
   return finishRibs(full,pos.yx,eye.yx,vec2(7.503389,7.524),.01643476,vec3(.016,.013,.012),.39);
 return full;
}
`;
