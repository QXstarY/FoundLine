// View-only reader for the untransformed GLTF 2 buffers exported by FoundLine.
// One set of world coordinates and one camera are shared across every stage.
const add = (a,b) => a.map((x,i) => x + b[i]);
const mul = (a,k) => a.map(x => x * k);
const dot = (a,b) => a[0]*b[0] + a[1]*b[1] + a[2]*b[2];
const cross = (a,b) => [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]];
const unit = a => mul(a,1/Math.hypot(...a));
const orient = (axis, origin) => [...axis, -dot(axis,origin)];
const rgb = x => x <= .0031308 ? 12.92*x : 1.055*Math.pow(x,1/2.4)-.055;
const radians = Math.PI/180;
const openings = {
  'hypersim-006': [10, 17, 0.001],
  'shop-facade': [-6, 13, 0.003],
  'caterpillar': [-19, 13, 0.001],
  'church': [45, 18, 0.0001],
  'aachen': [6, 10, 0],
  'aachen-full': [-27, 45, 0]
};

async function request(url) {
  const res = await fetch(url);
  if (!res.ok) throw Error('Unable to load '+url);
  return res;
}
const loaded = new Map();
export function getModel(name) {
  if (!loaded.has(name)) {
    const job = readModel(name).catch(error => { loaded.delete(name); throw error; });
    loaded.set(name,job);
  }
  return loaded.get(name);
}
async function readModel(name) {
  const root = 'assets/recon/'+name+'/';
  const [g,main] = await Promise.all([
    request(root+'scene.gltf').then(res=>res.json()),
    request(root+'map.bin').then(res=>res.arrayBuffer())
  ]);
  const buffers=[main];
  if (main.byteLength!==g.buffers[0].byteLength) throw Error('Incomplete scene');
  function read(index) {
    const a=g.accessors[index], v=g.bufferViews[a.bufferView];
    const Type={5126:Float32Array,5123:Uint16Array,5125:Uint32Array}[a.componentType];
    return new Type(buffers[v.buffer],(v.byteOffset||0)+(a.byteOffset||0),a.count*(a.type==='VEC3'?3:1));
  }
  const layers={};
  function unpack(mesh) {
    const p=mesh.primitives[0], pos=read(p.attributes.POSITION);
    const layer={pos, kind:p.mode, count:pos.length/(p.mode===1?6:3)};
    if (p.indices!=null) {
      layer.idx=read(p.indices);
      layer.count=mesh.extras?.planeCount;
    }
    if (p.attributes.COLOR_0!=null) {
      const c=read(p.attributes.COLOR_0);
      layer.colors=Uint8Array.from(c,v=>Math.round(255*rgb(v)));
    }
    layers[p.mode===0?'points':mesh.name]=layer;
  }
  for (const m of g.meshes) if (m.primitives[0].mode!==0 && !layers[m.name]) unpack(m);
  const points = g.meshes.find(m=>m.primitives[0].mode===0);
  let job;
  async function getPoints() {
    if (layers.points) return;
    if (!job) job=request(root+g.buffers[1].uri).then(res=>res.arrayBuffer()).then(bin=>{
      if (bin.byteLength!==g.buffers[1].byteLength) throw Error('Incomplete point cloud');
      buffers[1]=bin;
      unpack(points);
    }).catch(err=>{job=null; throw err;});
    return job;
  }
  const mat=g.nodes.find(n=>n.camera===0).matrix;
  const camera={right:mat.slice(0,3), up:mat.slice(4,7), forward:mul(mat.slice(8,11),-1),
    origin:mat.slice(12,15),...g.cameras[0].perspective};
  const meta=g.asset.extras;
  return {name,meta,layers,getPoints,camera,home:buildHome(name,camera,meta,layers)};
}

function axes(home, yaw, pitch) {
  const dir=add(mul(home.forward,Math.cos(yaw)),mul(home.right,Math.sin(yaw)));
  const forward=add(mul(dir,Math.cos(pitch)),mul(home.up,-Math.sin(pitch)));
  const right=unit(cross(dir,home.up));
  return {right,forward,up:cross(right,forward)};
}
// Fit the final line map only once. Trimming extremes affects only the home
// camera and never filters points or segments from the reconstruction.
function buildHome(name,camera,meta,layers) {
  const [angle,elevation,tail]=openings[name];
  const up=meta.worldUp, right=unit(cross(camera.forward,up));
  const h={up,right,forward:unit(cross(up,right)),yaw:angle*radians,pitch:elevation*radians};
  const a=axes(h,h.yaw,h.pitch), samples=[[],[],[]];
  const basis=[a.right,a.up,a.forward];
  for(const layer of [layers.final_base_lines, layers.recovered_lines]) {
    const stride=3*Math.max(1,Math.floor(layer.pos.length/36000));
    for(let i=0;i<layer.pos.length;i+=stride) {
      const v=layer.pos.subarray(i,i+3);
      for(let j=0;j<3;j++) samples[j].push(dot(v,basis[j]));
    }
  }
  const bounds=values=>{
    const sorted=values.slice().sort((a,b)=>a-b), n=Math.floor(tail*sorted.length);
    return [sorted[n],sorted[sorted.length-1-n]];
  };
  const extents=samples.map(bounds);
  const c=extents.map(b=>(b[0]+b[1])/2);
  h.center=basis.reduce((v,b,i)=>add(v,mul(b,c[i])),[0,0,0]);
  h.dist=1.275*Math.max(...extents.map(b=>b[1]-b[0]));
  const project = j => bounds(samples[j].map((x,i)=>(x-c[j])/(1+(samples[2][i]-c[2])/h.dist)));
  const [x0,x1]=project(0), [y0,y1]=project(1);
  h.footprint=[x1-x0, y1-y0];
  h.shift=[-(x0+x1)/2,-(y0+y1)/2];
  return h;
}
export function homePose(model) {
  return {yaw:model.home.yaw,pitch:model.home.pitch,zoom:1,x:0,y:0};
}
// Three homogeneous rows map a world vertex to (clip X, clip Y, clip W).
export function projection(model,pose,width,height,photo) {
  if(photo) {
    const c=model.camera, f=1/Math.tan(c.yfov/2);
    return {x:orient(mul(c.right,f/c.aspectRatio),c.origin),y:orient(mul(c.up,f),c.origin),
      w:orient(c.forward,c.origin),near:c.znear};
  }
  const h=model.home, a=axes(h,pose.yaw,pose.pitch);
  const w=orient(mul(a.forward,1/h.dist),h.center);
  w[3]+=1;
  const [fw,fh]=h.footprint;
  const sc=Math.min(width*(width<540 ? .9 : .85)/fw,height*.86/fh)*pose.zoom;
  function row(axis,size,index,pan) {
    const factor=2*sc/size;
    return add(orient(mul(axis,factor),h.center),mul(w,h.shift[index]*factor+pan));
  }
  return {x:row(a.right,width,0,pose.x),y:row(a.up,height,1,pose.y),w,near:.01};
}

const common = `
  uniform vec4 rowX, rowY, rowW;
  uniform float nearClip;
  vec3 clipPoint(vec3 p) {
    vec4 pt=vec4(p,1.);
    return vec3(dot(pt,rowX),dot(pt,rowY),dot(pt,rowW));
  }`;
// Screen-space capsules keep even subpixel segments visible on both
// high-DPI and ordinary screens. Clip in camera space before dividing by W.
const lineVertex=`#version 300 es
  precision highp float;
  layout(location=0) in vec3 start;
  layout(location=1) in vec3 end;
  uniform vec2 size;
  uniform float radius;
  out vec2 local;
  flat out float span;
  ${common}
  void main() {
    vec3 a=clipPoint(start), b=clipPoint(end);
    if (max(a.z,b.z)<nearClip) { gl_Position=vec4(2.,2.,0.,1.);return; }
    if(a.z<nearClip) a=mix(a,b,(nearClip-a.z)/(b.z-a.z));
    if(b.z<nearClip) b=mix(b,a,(nearClip-b.z)/(a.z-b.z));
    vec2 p=a.xy/a.z*size*.5, q=b.xy/b.z*size*.5;
    span=length(q-p);
    vec2 along=span>.0001 ? (q-p)/span : vec2(1.,0.);
    vec2 normal=vec2(-along.y,along.x);
    float edge=radius+1.;
    int corner=gl_VertexID%4;
    local=vec2(corner>1?span+edge:-edge,(corner%2==0)?-edge:edge);
    vec2 position=p+along*local.x+normal*local.y;
    gl_Position=vec4(position*2./size,0.,1.);
  }`;
const lineFragment=`#version 300 es
  precision highp float;
  uniform vec4 color;
  uniform float radius;
  in vec2 local;
  flat in float span;
  out vec4 outColor;
  void main() {
    float d=length(vec2(local.x-clamp(local.x,0.,span),local.y));
    outColor=vec4(color.rgb,color.a*clamp(radius+.5-d,0.,1.));
  }`;
const meshVertex=`#version 300 es
  precision highp float;
  layout(location=0) in vec3 position;
  layout(location=1) in vec3 rgb;
  uniform float pointSize;
  out vec3 tint;
  ${common}
  void main(){
    vec3 p=clipPoint(position);
    gl_Position=vec4(p.xy,p.z-2.*nearClip,p.z);
    gl_PointSize=pointSize;
    tint=rgb;
  }`;
const meshFragment=`#version 300 es
  precision highp float;
  in vec3 tint;
  uniform float opacity;
  out vec4 outColor;
  void main(){outColor=vec4(tint,opacity);}`;

function webGL(gl) {
  function program(vs,fs) {
    const prog=gl.createProgram();
    for (const [type,source] of [[gl.VERTEX_SHADER,vs],[gl.FRAGMENT_SHADER,fs]]) {
      const shader=gl.createShader(type);
      gl.shaderSource(shader,source);gl.compileShader(shader);
      if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
      gl.attachShader(prog,shader);gl.deleteShader(shader);
    }
    gl.linkProgram(prog);
    if(!gl.getProgramParameter(prog,gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(prog));
    const p={prog};
    for (let i=0;i<gl.getProgramParameter(prog,gl.ACTIVE_UNIFORMS);i++) {
      const u=gl.getActiveUniform(prog,i);
      p[u.name]=gl.getUniformLocation(prog,u.name);
    }
    return p;
  }
  const lines=program(lineVertex,lineFragment), mesh=program(meshVertex,meshFragment);
  const cache=new Map();
  function upload(layer) {
    const vao=gl.createVertexArray(), buffers=[];
    gl.bindVertexArray(vao);
    function buffer(data,type=gl.ARRAY_BUFFER) {
      const b=gl.createBuffer();buffers.push(b);
      gl.bindBuffer(type,b);
      gl.bufferData(type,data,gl.STATIC_DRAW);
    }
    gl.enableVertexAttribArray(0);gl.enableVertexAttribArray(1);
    if(layer.kind===1) {
      // Submit a whole layer in one indexed draw. Software WebGL drivers
      // can otherwise dispatch a separate draw for every single line.
      const attributes=new Float32Array(layer.count*24);
      const indices=new Uint32Array(layer.count*6);
      for(let i=0;i<layer.count;i++) {
        const a=24*i,b=6*i,v=4*i;
        for(let j=0;j<6;j++) {
          attributes[a+j]=attributes[a+6+j]=attributes[a+12+j]=attributes[a+18+j]=layer.pos[b+j];
        }
        indices[b]=v;indices[b+1]=v+1;indices[b+2]=v+2;
        indices[b+3]=v+2;indices[b+4]=v+1;indices[b+5]=v+3;
      }
      buffer(attributes);
      gl.vertexAttribPointer(0,3,gl.FLOAT,false,24,0);
      gl.vertexAttribPointer(1,3,gl.FLOAT,false,24,12);
      buffer(indices,gl.ELEMENT_ARRAY_BUFFER);
    } else {
      buffer(layer.pos);
      gl.vertexAttribPointer(0,3,gl.FLOAT,false,0,0);
      buffer(layer.colors);
      gl.vertexAttribPointer(1,3,gl.UNSIGNED_BYTE,true,0,0);
      if(layer.idx) buffer(layer.idx,gl.ELEMENT_ARRAY_BUFFER);
    }
    cache.set(layer,{vao,buffers});
  }
  gl.enable(gl.BLEND);
  gl.blendFuncSeparate(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA,gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
  gl.disable(gl.DEPTH_TEST);
  return function draw(matrix,items,dpr) {
    const {width,height}=gl.canvas;
    gl.viewport(0,0,width,height);
    gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT);
    for (const [key,value] of cache) if(!items.some(item=>item.layer===key)) {
      gl.deleteVertexArray(value.vao);
      value.buffers.forEach(b=>gl.deleteBuffer(b));
      cache.delete(key);
    }
    for(const {layer,color,alpha,weight} of items) {
      if(!cache.has(layer)) upload(layer);
      const prog=layer.kind===1?lines:mesh;
      gl.useProgram(prog.prog);gl.bindVertexArray(cache.get(layer).vao);
      gl.uniform4fv(prog.rowX,matrix.x);gl.uniform4fv(prog.rowY,matrix.y);
      gl.uniform4fv(prog.rowW,matrix.w);gl.uniform1f(prog.nearClip,matrix.near);
      if(layer.kind===1) {
        gl.uniform2f(prog.size,width,height);
        gl.uniform4f(prog.color,color[0]/255,color[1]/255,color[2]/255,alpha);
        gl.uniform1f(prog.radius,weight*dpr*.5);
        gl.drawElements(gl.TRIANGLES,layer.count*6,gl.UNSIGNED_INT,0);
      } else {
        gl.uniform1f(prog.opacity,alpha);
        gl.uniform1f(prog.pointSize,Math.max(1,weight*dpr));
        if(layer.idx) gl.drawElements(gl.TRIANGLES,layer.idx.length,layer.idx instanceof Uint16Array?gl.UNSIGNED_SHORT:gl.UNSIGNED_INT,0);
        else gl.drawArrays(gl.POINTS,0,layer.count);
      }
    }
    gl.bindVertexArray(null);
  };
}

// Use the same 3D data and pinhole projection without GPU acceleration.
// During a gesture only, draw a reduced set of points and lines for large maps.
function canvas2D(canvas) {
  const ctx=canvas.getContext('2d');
  const fillColors=new WeakMap();
  function paint(layer,i) {
    if(!fillColors.has(layer)) fillColors.set(layer,[]);
    const fills=fillColors.get(layer), c=layer.colors;
    return fills[i] ||= 'rgb('+c[i]+','+c[i+1]+','+c[i+2]+')';
  }
  return function draw(m,items,dpr,moving) {
    const {width,height}=canvas;
    const X=m.x,Y=m.y,W=m.w;
    ctx.clearRect(0,0,width,height);
    ctx.lineCap='round';
    for (const {layer,color,alpha,weight} of items) {
      const xy=layer.pos;
      const rx=i=>xy[i]*X[0]+xy[i+1]*X[1]+xy[i+2]*X[2]+X[3];
      const ry=i=>xy[i]*Y[0]+xy[i+1]*Y[1]+xy[i+2]*Y[2]+Y[3];
      const rw=i=>xy[i]*W[0]+xy[i+1]*W[1]+xy[i+2]*W[2]+W[3];
      ctx.globalAlpha=alpha;
      const size=weight*dpr;
      if(layer.kind===1) {
        const step=moving?Math.ceil(layer.count/12500):1;
        ctx.strokeStyle='rgb('+color.join(',')+')';ctx.lineWidth=size;
        ctx.beginPath();
        let batch=0;
        for(let i=0;i<xy.length;i+=6*step) {
          let z=rw(i),w=rw(i+3);
          if(Math.max(z,w)<m.near) continue;
          let x=rx(i),y=ry(i),u=rx(i+3),v=ry(i+3);
          if(z<m.near) {const k=(m.near-z)/(w-z);x+=(u-x)*k;y+=(v-y)*k;z=m.near;}
          if(w<m.near) {const k=(m.near-w)/(z-w);u+=(x-u)*k;v+=(y-v)*k;w=m.near;}
          if(Math.max(x+z,u+w)<0||Math.min(x-z,u-w)>0||Math.max(y+z,v+w)<0||Math.min(y-z,v-w)>0) continue;
          ctx.moveTo((1+x/z)*width*.5,(1-y/z)*height*.5);
          ctx.lineTo((1+u/w)*width*.5,(1-v/w)*height*.5);
          if(++batch%256===0) {ctx.stroke();ctx.beginPath();}
        }
        ctx.stroke();
      } else if (layer.kind===0) {
        const step=moving?Math.ceil(layer.count/16000):1;
        for(let i=0;i<xy.length;i+=3*step) {
          const w=rw(i);
          if(w<m.near) continue;
          const x=rx(i)/w,y=ry(i)/w;
          if(Math.abs(x)>1||Math.abs(y)>1) continue;
          ctx.fillStyle=paint(layer,i);
          ctx.fillRect((1+x)*width*.5-size/2,(1-y)*height*.5-size/2,size,size);
        }
      } else {
        const ix=layer.idx;
        for(let j=0;j<ix.length;j+=3) {
          const a=ix[j]*3,b=ix[j+1]*3,c=ix[j+2]*3;
          ctx.beginPath();
          let last=c;
          for(const i of [a,b,c]) {
            const w=rw(i),z=rw(last);
            if((w>=m.near)!==(z>=m.near)) {
              const t=(m.near-z)/(w-z);
              ctx.lineTo((1+(rx(last)*(1-t)+rx(i)*t)/m.near)*width*.5,(1-(ry(last)*(1-t)+ry(i)*t)/m.near)*height*.5);
            }
            if(w>=m.near) ctx.lineTo((1+rx(i)/w)*width*.5,(1-ry(i)/w)*height*.5);
            last=i;
          }
          ctx.closePath();
          ctx.fillStyle=paint(layer,a);
          ctx.fill();
        }
      }
    }
  };
}
export function makeRenderer(canvas) {
  const gl=canvas.getContext('webgl2',{alpha:true,antialias:true,powerPreference:'low-power'});
  if (gl) return webGL(gl);
  return canvas2D(canvas);
}
