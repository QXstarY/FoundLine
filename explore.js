import {getModel, homePose, projection, makeRenderer} from './geometry.js?v=2';

const section=document.querySelector('#results');
const strip=section.querySelector('.scene-strip');
const box=section.querySelector('#explorer');
const $=s=>box.querySelector(s);
const frame=$('#map-frame'), surface=$('.map-surface'), canvas=$('canvas');
const photo=$('.map-photo'), curtain=$('.map-curtain'), split=curtain.querySelector('input');
const modal=document.querySelector('.map-dialog'), expand=$('#expand-map');
const layers=$('#layer-panel'), details=$('#scene-info');
const stroke=$('.stroke-setting input'), legend=$('.map-legend'), hint=$('#map-instructions');
const busy=$('.map-loading'), retry=$('#retry-map');
const all=s=>[...box.querySelectorAll(s)];
const modes=all('[data-view]'), steps=all('[data-step]'), areas=all('[data-area]');
const format=n=>n.toLocaleString('en-US');
const clamp=(v,min,max)=>Math.min(max,Math.max(min,v));
const navi=new Map();
const presets=[
  ['points','prior_planes'],
  ['initial_lines'],
  ['optimized_planes','optimized_lines'],
  ['final_base_lines','recovered_lines'],
  ['final_base_lines','recovered_lines']
];
const labels={
  points:'SfM points',prior_planes:'Plane priors',optimized_planes:'Optimized planes',
  initial_lines:'Initial lines',optimized_lines:'Optimized lines',
  final_base_lines:'Base lines',recovered_lines:'Augmented lines'
};
const navy=[17,39,63],orange=[238,94,11],fade=[152,168,184],white=[225,248,255];
let scene=strip.querySelector('[aria-pressed=true]').dataset.scene;
let area='local', mode='orbit', step=4, selected=new Set(presets[step]);
let model, pose, draw, suspended=false, ready=false, generation=0, waitingFrame=0, moving=false, settle;
const isPhoto=()=>mode==='photo';
const key=()=>scene==='aachen' && area==='full' && !isPhoto()?'aachen-full':scene;
const available=()=>['points',step<2?'prior_planes':'optimized_planes',
  ...(step<2?['initial_lines']:step===2?['optimized_lines']:['final_base_lines','recovered_lines'])];
const swatch=name=>name==='points'?'#547485':name.endsWith('planes')?
  'linear-gradient(135deg,#4aafaa 0 49%,#e092b6 50% 100%)':name==='recovered_lines'?'#ee5e0b':
    name==='final_base_lines' && step===3?'#98a8b8':'#11273f';

function press(group,choice) {
  for(const b of group) b.setAttribute('aria-pressed',String(choice(b)));
}
function group(buttons,click) {
  buttons.forEach((b,i)=>{
    b.addEventListener('click',()=>click(b));
    b.addEventListener('keydown',e=>{
      if(!['ArrowLeft','ArrowRight'].includes(e.key)) return;
      e.preventDefault();
      const dir=e.key==='ArrowLeft'?-1:1;
      let n=i;
      do n=(n+dir+buttons.length)%buttons.length;
      while(!buttons[n].getClientRects().length && n!==i);
      buttons[n].focus({preventScroll:true});buttons[n].click();
    });
  });
}
function pop(panel,show,focus=false) {
  const b=$('[aria-controls="'+panel.id+'"]');
  panel.hidden=!show;
  b.setAttribute('aria-expanded',String(show));
  if(focus) (show ? panel.querySelector('button') : b).focus({preventScroll:true});
}
function closePanels() {pop(layers,false);pop(details,false);}
for(const panel of [layers,details]) {
  const b=$('[aria-controls="'+panel.id+'"]');
  b.addEventListener('click',()=>{
    const open=panel.hidden;closePanels();pop(panel,open,true);
  });
  panel.querySelector('button').addEventListener('click',()=>pop(panel,false,true));
  document.addEventListener('pointerdown',e=>{
    if(!panel.contains(e.target)&&!b.contains(e.target)) pop(panel,false);
  });
}
document.addEventListener('keydown',e=>{
  if(e.key!=='Escape') return;
  for(const p of [layers,details]) if(!p.hidden){e.preventDefault();pop(p,false,true);}
});

function styleKey(el,name) {
  el.style.setProperty('--key',swatch(name));
  el.dataset.mark=name==='points'?'dots':name.endsWith('planes')?'square':'line';
}
function layerOptions() {
  const list=$('.layer-list');
  list.replaceChildren();
  for(const name of available()) {
    const item=document.createElement('label'), icon=document.createElement('i');
    styleKey(icon,name);
    const input=document.createElement('input');
    input.type='checkbox';input.checked=selected.has(name);input.value=name;
    item.append(icon,labels[name],input);list.append(item);
  }
}
function describe() {
  const {meta,layers:l}=model;
  const total=[...selected].reduce((n,key)=>n+(l[key].kind===1?l[key].count:0),0);
  legend.replaceChildren();
  for(const input of all('.layer-list input')) input.disabled=input.checked && selected.size===1;
  if(total && step>=3 && selected.has('final_base_lines') && selected.has('recovered_lines')) {
    const el=document.createElement('strong');el.textContent=format(total)+' lines';legend.append(el);
  }
  for(const name of available().filter(name=>selected.has(name))) {
    const tag=document.createElement('span'),count=l[name].count;
    const suffix={points:'points',prior_planes:'prior planes',optimized_planes:'optimized planes',
      initial_lines:'initial lines',optimized_lines:'optimized lines',final_base_lines:'base',recovered_lines:'augmented'};
    tag.textContent=count?format(count)+' '+suffix[name]:labels[name];
    styleKey(tag,name);legend.append(tag);
  }
  const touch=matchMedia('(pointer: coarse)').matches;
  hint.textContent=isPhoto()?'Drag the divider to compare':touch?'Drag to orbit · Pinch to zoom · Two fingers to pan':
    'Drag to orbit · Scroll to zoom · Right-drag to pan';
  const id=meta.scene==='Aachen'?(meta.local?'Local area':'Full area'):meta.scene;
  details.querySelector('.popup-title span').textContent=meta.dataset+' · '+id;
  $('.map-source').textContent=meta.pipeline+' · Tracks supported by at least '+meta.minViews+' views.';
  const note=[];
  if(step>=3) note.push('Orange marks augmented tracks, including both new tracks and updates to existing ones.');
  if([...selected].some(k=>k.endsWith('planes'))) {
    note.push('Plane patches approximate support regions with convex hulls and can span openings.');
    if(step>=2) note.push(meta.scene==='ai_001_006'?'The plane mesh was reconstructed by rerunning joint optimization.':'Only optimized planes with recoverable geometry are shown.');
  }
  if(isPhoto()) note.push('The projection uses the calibrated camera and can include occluded geometry.');
  if(meta.local) note.push('This view covers the area around the input photograph. Select Full area in 3D view to see the wider map.');
  if(selected.has('points')) note.push('The point cloud is a display subset of the SfM reconstruction.');
  $('.map-note').textContent=note.join(' ');
  canvas.setAttribute('aria-label',meta.dataset+' '+id+', '+steps[step].getAttribute('aria-label')+'. Arrow keys rotate, Shift and arrows pan, plus and minus zoom, R resets.');
}
function getItems(width) {
  const dense=model.layers.final_base_lines.count;
  const factor=dense>50000 ? .52 : dense>15000 ? .65 : dense>5000 ? .78 : dense>1500 ? .94 : 1.09;
  const scale=Number(stroke.value)*(width<510 ? .84 : modal.open ? 1.26 : 1);
  return available().filter(name=>selected.has(name)).map(name=>{
    const layer=model.layers[name];
    if(layer.kind===0) return {layer,alpha:.92,weight:layer.count<10000?1.8:layer.count<70000?1.25:1.02};
    if(layer.kind===4) return {layer,alpha:isPhoto() ? .45 : .34,weight:1};
    const augmented=name==='recovered_lines', muted=step===3 && !augmented;
    const color=augmented?(isPhoto()?[255,132,35]:orange):muted?fade:isPhoto()?white:navy;
    const weight=factor*scale*(augmented?(step===3?1.48:1.18):1);
    return {layer,color,alpha:muted ? .60 : augmented ? .99 : .91,weight};
  });
}
function repaint(interacting=false) {
  if(interacting) {
    moving=true;clearTimeout(settle);
    settle=setTimeout(()=>{moving=false;repaint();},125);
  }
  if(!waitingFrame) waitingFrame=requestAnimationFrame(()=>{
    waitingFrame=0;
    if(!ready||suspended||!frame.clientWidth||!frame.clientHeight) return;
    let w=frame.clientWidth,h=frame.clientHeight;
    if(isPhoto()) {
      const [iw,ih]=model.meta.imageSize;
      const s=Math.min(w/iw,h/ih);
      w=iw*s;h=ih*s;
      surface.style.width=w+'px';surface.style.height=h+'px';
    } else {
      surface.style.width='';surface.style.height='';
    }
    const dpr=Math.min(2.5,Math.max(1.4,devicePixelRatio),4096/Math.max(w,h));
    const bw=Math.max(1,Math.round(w*dpr)),bh=Math.max(1,Math.round(h*dpr));
    if(canvas.width!==bw) canvas.width=bw;
    if(canvas.height!==bh) canvas.height=bh;
    if(!draw) draw=makeRenderer(canvas);
    draw(projection(model,pose,w,h,isPhoto()),getItems(w),dpr,moving);
  });
}
function updateCurtain() {
  const n=Number(split.value);
  surface.style.setProperty('--split',n+'%');
  $('.original-tag').hidden=n<22;$('.projection-tag').hidden=n>68;
  split.setAttribute('aria-valuetext',n+'% photo, '+(100-n)+'% projection');
}
split.addEventListener('input',updateCurtain);
function reset() {
  if(isPhoto()) {split.value=36;updateCurtain();}
  else if(model) {pose=homePose(model);navi.set(model.name,pose);repaint();}
}
function sceneUI() {
  box.dataset.mode=mode;
  photo.hidden=curtain.hidden=!isPhoto();
  $('#area-select').hidden=scene!=='aachen'||isPhoto();
  canvas.tabIndex=isPhoto()?-1:0;
  canvas.setAttribute('aria-hidden',String(isPhoto()));
  press(modes,b=>b.dataset.view===mode);
  press(steps,b=>Number(b.dataset.step)===step);
  press(areas,b=>b.dataset.area===area);
}
async function sync() {
  const id=++generation;
  sceneUI();
  ready=false;retry.hidden=true;busy.classList.remove('failure');
  busy.querySelector('span').textContent='Loading reconstruction…';
  const changed=model?.name!==key();
  if(changed) {legend.replaceChildren();hint.textContent='';surface.style.visibility='hidden';}
  const timer=setTimeout(()=>{if(id===generation) busy.hidden=false;},changed ? 0 : 120);
  try {
    if(isPhoto()) {
      const src='assets/recon/'+scene+'/photo.webp';
      if(photo.getAttribute('src')!==src) photo.src=src;
      photo.alt=strip.querySelector('[aria-pressed=true]').dataset.source+' input photograph';
      updateCurtain();
    }
    const data=await getModel(key());
    if(id!==generation) return;
    await Promise.all([selected.has('points')?data.getPoints():null, isPhoto()?photo.decode():null]);
    if(id!==generation) return;
    model=data;
    if(!navi.has(model.name)) navi.set(model.name,homePose(model));
    pose=navi.get(model.name);
    ready=true;
    busy.hidden=true;surface.style.visibility='';
    describe();repaint();
  } catch(error) {
    if(id!==generation) return;
    console.warn(error);
    surface.style.visibility='hidden';
    busy.hidden=false;busy.classList.add('failure');
    busy.querySelector('span').textContent='View unavailable.';
    retry.hidden=false;
    hint.textContent='Retry or choose another scene.';
  } finally {clearTimeout(timer);}
}
retry.addEventListener('click',()=>{if(isPhoto()) photo.removeAttribute('src');sync();});
function defaults() {selected=new Set(presets[step]);layerOptions();}
$('.restore-layers').addEventListener('click',()=>{stroke.value=1;defaults();sync();});
$('.layer-list').addEventListener('change',e=>{
  const input=e.target;
  if(input.checked) selected.add(input.value);
  else if(selected.size>1) selected.delete(input.value);
  else {input.checked=true;return;}
  sync();
});
stroke.addEventListener('input',()=>repaint(true));
group(modes,b=>{closePanels();mode=b.dataset.view;sync();});
group(steps,b=>{closePanels();step=Number(b.dataset.step);defaults();sync();});
group(areas,b=>{area=b.dataset.area;sync();});
const scenes=[...strip.querySelectorAll('button')];
for(const b of scenes) b.title=b.dataset.source;
group(scenes,b=>{
  if(b.dataset.scene===scene) return;
  scene=b.dataset.scene;
  press(scenes,item=>item===b);
  // Scroll only the horizontal strip, keeping the current camera in view.
  if(strip.scrollWidth>strip.clientWidth) {
    const item=b.getBoundingClientRect(), row=strip.getBoundingClientRect();
    strip.scrollLeft+=item.left+item.width/2-row.left-row.width/2;
  }
  closePanels();sync();
});
$('#reset-map').addEventListener('click',reset);
$('#reset-map').addEventListener('keydown',e=>{if(e.key==='r') reset();});

expand.addEventListener('click',()=>{
  if(modal.open) {modal.close();return;}
  const height=section.offsetHeight;
  section.style.minHeight=height+'px';
  modal.append(box);
  modal.showModal();
  expand.title='Exit expanded view';expand.setAttribute('aria-label',expand.title);
  expand.focus({preventScroll:true});
  playIfVisible();
  repaint();
});
modal.addEventListener('close',()=>{
  closePanels();strip.after(box);section.style.minHeight='';
  expand.title='Expand viewer';expand.setAttribute('aria-label',expand.title);
  expand.focus({preventScroll:true});repaint();
});

function shift(dx,dy,pan) {
  if(pan) {pose.x+=2*dx/canvas.clientWidth;pose.y-=2*dy/canvas.clientHeight;}
  else {
    pose.yaw+=dx*.008;
    pose.pitch=clamp(pose.pitch+dy*.008,-1.55,1.55);
  }
  repaint(true);
}
function zoom(factor,x=0,y=0) {
  if(!ready || isPhoto()) return;
  const next=clamp(pose.zoom*factor,.15,25), k=next/pose.zoom;
  pose.x=x+(pose.x-x)*k;pose.y=y+(pose.y-y)*k;
  pose.zoom=next;repaint(true);
}
function zoomAt(factor,x,y) {
  const r=canvas.getBoundingClientRect();
  zoom(factor,(x-r.left)*2/r.width-1,1-(y-r.top)*2/r.height);
}
all('[data-factor]').forEach(b=>b.addEventListener('click',()=>zoom(Number(b.dataset.factor))));
const fingers=new Map();
function gesture() {
  const [a,b]=fingers.values();
  if(!b) return a;
  return {x:(a.x+b.x)/2,y:(a.y+b.y)/2,pinch:Math.hypot(a.x-b.x,a.y-b.y)};
}
canvas.addEventListener('pointerdown',e=>{
  if(!ready||isPhoto()||fingers.size>=2) return;
  canvas.setPointerCapture(e.pointerId);
  fingers.set(e.pointerId,{x:e.clientX,y:e.clientY});
});
canvas.addEventListener('pointermove',e=>{
  if(!fingers.has(e.pointerId)||!ready||isPhoto()) return;
  const from=gesture();
  fingers.set(e.pointerId,{x:e.clientX,y:e.clientY});
  const to=gesture();
  if(from.pinch && to.pinch) zoomAt(to.pinch/from.pinch,from.x,from.y);
  shift(to.x-from.x,to.y-from.y,fingers.size>1||e.shiftKey||!!(e.buttons&6));
});
for(const type of ['pointerup','pointercancel','lostpointercapture']) {
  canvas.addEventListener(type,e=>fingers.delete(e.pointerId));
}
canvas.addEventListener('contextmenu',e=>e.preventDefault());
canvas.addEventListener('dblclick',reset);
canvas.addEventListener('wheel',e=>{
  if(!ready||isPhoto()) return;
  e.preventDefault();
  zoomAt(Math.exp(-clamp(e.deltaY*(e.deltaMode===1?16:1),-220,220)*.0016),e.clientX,e.clientY);
},{passive:false});
canvas.addEventListener('keydown',e=>{
  if(!ready||isPhoto()||e.altKey||e.ctrlKey||e.metaKey) return;
  const move={ArrowUp:[0,-14],ArrowDown:[0,14],ArrowLeft:[-14,0],ArrowRight:[14,0]}[e.key];
  if(move) shift(...move,e.shiftKey);
  else if(['=','+','-'].includes(e.key)) zoom(e.key==='-' ? .8 : 1.25);
  else if(e.key.toLowerCase()==='r'||e.key==='Home') reset();
  else return;
  e.preventDefault();
});
canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();suspended=true;draw=null;});
canvas.addEventListener('webglcontextrestored',()=>{suspended=false;draw=null;repaint();});
new ResizeObserver(()=>repaint()).observe(frame);
all('svg').forEach(el=>el.setAttribute('aria-hidden','true'));
defaults();strip.hidden=false;box.hidden=false;sceneUI();
if('IntersectionObserver' in window) {
  const lazy=new IntersectionObserver(([entry])=>{
    if(entry.isIntersecting) {
      lazy.disconnect();
      if(!generation) sync();
    }
  },{rootMargin:'420px 0px'});
  lazy.observe(section);
} else sync();
