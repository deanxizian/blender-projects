import fs from 'node:fs';
import assert from 'node:assert/strict';
import path from 'node:path';
import {gunzipSync} from 'node:zlib';
const files=fs.readdirSync('site',{recursive:true}).filter(p=>fs.statSync(path.join('site',p)).isFile());
const allow=['index.html','credits.txt','style.css','tour.js','scene/map.gz','scene/illumination.gz','scene/bounce.webp','scene/panels.webp','scene/mineral.webp','scene/timber.webp','scene/canopy.webp','scene/control.webp','scene/draco/draco_decoder.wasm','scene/draco/draco_wasm_wrapper.js',...Array.from({length:11},(_,i)=>'scene/'+i+'.glb')];
allow.push('scene/hide.webp','scene/weave.webp');
const reduced=['weave','hide','bounce','panels','mineral','timber','canopy'].map(name=>'scene/'+name+'-small.webp');
reduced.push('scene/illumination-small.gz');
allow.push(...reduced);
const full=reduced.map(f=>f.replace('-small.','.'));
assert.deepEqual(files.toSorted(),allow.toSorted());
let size=0,triangles=0,desktop=0,mobile=0,largest=0,largestFile='';
for(const f of files){
  const data=fs.readFileSync(path.join('site',f));
  size+=data.length;
  assert(data.length<100*1024*1024,'GitHub size limit '+f);
  if(data.length>largest){largest=data.length;largestFile=f}
  if(!reduced.includes(f))desktop+=data.length;
  if(!full.includes(f))mobile+=data.length;
  if(f.endsWith('.webp')){
    assert.equal(data.toString('ascii',8,12),'WEBP');
    assert.equal(data.toString('ascii',0,4),'RIFF');
    assert.equal(data.readUInt32LE(4)+8,data.length);
    for(let pos=12;pos<data.length;){
      const tag=data.toString('ascii',pos,pos+4);
      assert(['VP8X','ALPH','VP8 ','VP8L'].includes(tag),f+' '+tag);
      const length=data.readUInt32LE(pos+4);
      pos+=8+length+(length&1);
      assert(pos<=data.length);
    }
  }
  if(f.endsWith('.glb')){
    const doc=JSON.parse(data.toString('utf8',20,20+data.readUInt32LE(12)));
    assert(!doc.images&&!doc.textures&&!doc.cameras&&!doc.extras);
    assert(doc.buffers.length===1&&!doc.buffers[0].uri);
    for(const o of doc.nodes)assert(['solid','glazing'].includes(o.name));
    for(const mesh of doc.meshes)for(const primitive of mesh.primitives){
      const uv=doc.accessors[primitive.attributes.TEXCOORD_1];
      assert(uv.type==='VEC2' && uv.count===doc.accessors[primitive.attributes.POSITION].count);
      triangles+=doc.accessors[primitive.indices].count/3;
    }
  }
  assert(!/(\/Users\/|\/Volumes\/|photoslibrary|\bIMG_\d{3,}|\.heic\b|\.blend(?=["'`#\s]|\?[a-z0-9]|$)|\.mp4\b)/i.test(data.toString('latin1')),f);
}
assert.equal(gunzipSync(fs.readFileSync('site/scene/illumination.gz')).length,420*510*90*3);
assert.equal(gunzipSync(fs.readFileSync('site/scene/illumination-small.gz')).length,210*255*45*3);

// Account for both resolutions, even though the browser requests only one.
assert(size<=98000000,'Static site exceeds the 98 MB release budget');
console.log({webBytes:size,desktop,mobile,largest,largestFile,files:files.length,triangles});
