/* =====================================================================
   engine.js — one WebGL renderer, many scenes.
   Each chapter owns a DOM "stage"; we render that scene into the stage's
   rectangle with the scissor test, so the whole page shares one context.
   ===================================================================== */
'use strict';

const clamp = (v,a,b)=> v<a?a:(v>b?b:v);
const lerp  = (a,b,t)=> a+(b-a)*t;
const damp  = (a,b,l,dt)=> lerp(a,b,1-Math.exp(-l*dt));
const smooth= t=>{ t=clamp(t,0,1); return t*t*(3-2*t); };
const ease  = t=> t<.5 ? 2*t*t : 1-Math.pow(-2*t+2,2)/2;
const rnd   = (a,b)=> a+Math.random()*(b-a);

let RENDER_OK = true;
let renderer, ENVMAP;
/* Render resolution adapts to the machine: a laptop on battery and a desktop
   with a real GPU get the same frame rate, one just gets fewer pixels. */
const DPR_CAP = Math.min(devicePixelRatio || 1, 1.5);
let dprScale = 1;
const VIEWS = [];

/* ---------- renderer ---------- */
function initRenderer(){
  const canvas = document.getElementById('gl');
  try {
    renderer = new THREE.WebGLRenderer({canvas, antialias:true, alpha:true, powerPreference:'high-performance'});
  } catch(e){ return false; }
  if (!renderer || !renderer.getContext()) return false;
  renderer.setPixelRatio(DPR_CAP);
  renderer.setSize(innerWidth, innerHeight, false);
  renderer.setClearColor(0x000000, 0);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  // The shadow pass redraws every caster. Refreshing it every third frame is
  // invisible on motion this slow and gives back most of that cost.
  renderer.shadowMap.autoUpdate = false;
  renderer.outputEncoding = THREE.sRGBEncoding;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.98;
  renderer.setScissorTest(true);
  _p = new THREE.Vector3();
  ENVMAP = buildEnv();
  addEventListener('resize', ()=>{
    renderer.setPixelRatio(DPR_CAP * dprScale);
    renderer.setSize(innerWidth, innerHeight, false);
  });
  return true;
}

/* soft studio reflections, generated rather than downloaded */
function buildEnv(){
  const c = document.createElement('canvas'); c.width = 128; c.height = 64;
  const g = c.getContext('2d');
  const grd = g.createLinearGradient(0,0,0,64);
  grd.addColorStop(0.00,'#e8eefc');
  grd.addColorStop(0.42,'#9aa8c4');
  grd.addColorStop(0.52,'#55607a');
  grd.addColorStop(1.00,'#1b1f2b');
  g.fillStyle = grd; g.fillRect(0,0,128,64);
  // a couple of soft "lamps" so metal has something to catch
  g.globalAlpha = 0.9;
  [[28,14,16],[96,10,12]].forEach(([x,y,r])=>{
    const l = g.createRadialGradient(x,y,0,x,y,r);
    l.addColorStop(0,'#ffffff'); l.addColorStop(1,'rgba(255,255,255,0)');
    g.fillStyle = l; g.fillRect(x-r,y-r,r*2,r*2);
  });
  const tex = new THREE.CanvasTexture(c);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  const rt = new THREE.WebGLCubeRenderTarget(128);
  rt.fromEquirectangularTexture(renderer, tex);
  tex.dispose();
  return rt.texture;
}

/* ---------- small texture helpers ---------- */
function vGradient(stops){
  const c = document.createElement('canvas'); c.width = 4; c.height = 256;
  const g = c.getContext('2d');
  const grd = g.createLinearGradient(0,0,0,256);
  stops.forEach(([p,col])=> grd.addColorStop(p,col));
  g.fillStyle = grd; g.fillRect(0,0,4,256);
  const t = new THREE.CanvasTexture(c);
  t.encoding = THREE.sRGBEncoding;
  return t;
}

function blobTexture(){
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(64,64,0,64,64,64);
  grd.addColorStop(0,'rgba(0,0,0,.55)');
  grd.addColorStop(0.55,'rgba(0,0,0,.22)');
  grd.addColorStop(1,'rgba(0,0,0,0)');
  g.fillStyle = grd; g.fillRect(0,0,128,128);
  return new THREE.CanvasTexture(c);
}
let BLOB;
function blobShadow(size, opacity){
  if (!BLOB) BLOB = blobTexture();
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(size,size),
    new THREE.MeshBasicMaterial({map:BLOB, transparent:true, opacity:opacity===undefined?0.75:opacity, depthWrite:false})
  );
  m.rotation.x = -Math.PI/2;
  return m;
}

function dotTexture(){
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(32,32,0,32,32,32);
  grd.addColorStop(0,'rgba(255,255,255,1)');
  grd.addColorStop(0.4,'rgba(255,255,255,.5)');
  grd.addColorStop(1,'rgba(255,255,255,0)');
  g.fillStyle = grd; g.fillRect(0,0,64,64);
  return new THREE.CanvasTexture(c);
}

/* floating text label that always faces the camera */
function labelSprite(text, color, scale){
  const pad = 16, fs = 46;
  const c = document.createElement('canvas');
  const g = c.getContext('2d');
  g.font = `500 ${fs}px "JetBrains Mono", monospace`;
  const w = Math.ceil(g.measureText(text).width) + pad*2;
  c.width = w; c.height = fs + pad*2;
  const x = c.getContext('2d');
  x.font = `500 ${fs}px "JetBrains Mono", monospace`;
  x.fillStyle = 'rgba(8,11,18,.78)';
  roundRect(x, 1, 1, w-2, c.height-2, 12); x.fill();
  x.strokeStyle = color; x.lineWidth = 2;
  roundRect(x, 1, 1, w-2, c.height-2, 12); x.stroke();
  x.fillStyle = color; x.textBaseline = 'middle'; x.textAlign = 'center';
  x.fillText(text, w/2, c.height/2 + 2);
  const tex = new THREE.CanvasTexture(c);
  tex.encoding = THREE.sRGBEncoding;
  const spr = new THREE.Sprite(new THREE.SpriteMaterial({map:tex, transparent:true, depthTest:false, depthWrite:false}));
  const s = scale || 0.5;
  spr.scale.set(s * w/c.height, s, 1);
  spr.renderOrder = 10;
  return spr;
}
function roundRect(g,x,y,w,h,r){
  g.beginPath();
  g.moveTo(x+r,y); g.lineTo(x+w-r,y); g.quadraticCurveTo(x+w,y,x+w,y+r);
  g.lineTo(x+w,y+h-r); g.quadraticCurveTo(x+w,y+h,x+w-r,y+h);
  g.lineTo(x+r,y+h); g.quadraticCurveTo(x,y+h,x,y+h-r);
  g.lineTo(x,y+r); g.quadraticCurveTo(x,y,x+r,y); g.closePath();
}

/* wireframe box outline, for "the model saw this" overlays */
function outlineBox(w,h,d,color){
  const geo = new THREE.EdgesGeometry(new THREE.BoxGeometry(w,h,d));
  const mat = new THREE.LineBasicMaterial({color, transparent:true, opacity:0.95});
  return new THREE.LineSegments(geo, mat);
}

/* ---------- materials ---------- */
const M = {
  metal: (c,r)=> new THREE.MeshStandardMaterial({color:c, roughness:r===undefined?0.35:r, metalness:0.85, envMap:ENVMAP, envMapIntensity:1.0}),
  paint: (c,r)=> new THREE.MeshStandardMaterial({color:c, roughness:r===undefined?0.45:r, metalness:0.12, envMap:ENVMAP, envMapIntensity:0.6}),
  plastic:(c,r)=> new THREE.MeshStandardMaterial({color:c, roughness:r===undefined?0.6:r, metalness:0.0, envMap:ENVMAP, envMapIntensity:0.35}),
  rubber:(c)=> new THREE.MeshStandardMaterial({color:c===undefined?0x14161d:c, roughness:0.95, metalness:0.0}),
  glow:  (c,i)=> new THREE.MeshStandardMaterial({color:c, emissive:c, emissiveIntensity:i===undefined?1.4:i, roughness:0.4, metalness:0}),
  matte: (c)=> new THREE.MeshStandardMaterial({color:c, roughness:1, metalness:0})
};

/* ---------- lighting rig ---------- */
function studio(scene, o){
  o = o || {};
  const hemi = new THREE.HemisphereLight(o.sky||0x9fb4de, o.ground||0x20242f, o.hemi===undefined?0.55:o.hemi);
  scene.add(hemi);
  const key = new THREE.DirectionalLight(o.keyColor||0xfff3e2, o.keyI===undefined?2.0:o.keyI);
  key.position.set.apply(key.position, o.keyPos||[8,14,8]);
  key.castShadow = true;
  const s = o.shadowSize||14;
  key.shadow.mapSize.set(1024,1024);
  key.shadow.camera.left=-s; key.shadow.camera.right=s;
  key.shadow.camera.top=s;  key.shadow.camera.bottom=-s;
  key.shadow.camera.near=0.5; key.shadow.camera.far=(o.shadowFar||60);
  key.shadow.bias = -0.0012;
  key.shadow.normalBias = 0.022;
  scene.add(key);
  const fill = new THREE.DirectionalLight(o.fillColor||0x9ec2ff, o.fillI===undefined?0.55:o.fillI);
  fill.position.set.apply(fill.position, o.fillPos||[-10,7,-6]);
  scene.add(fill);
  scene.environment = ENVMAP;
  return {hemi, key, fill};
}

/* ---------- inverse kinematics for a 2-link arm in a plane ---------- */
/* returns angles measured from the +horizontal axis; elbow is relative. */
function ik2(L1, L2, reach, rise){
  let d = Math.hypot(reach, rise);
  d = clamp(d, Math.abs(L1-L2)+0.001, L1+L2-0.001);
  const base = Math.atan2(rise, reach);
  const cosB = (d*d + L1*L1 - L2*L2) / (2*d*L1);
  const cosC = (L1*L1 + L2*L2 - d*d) / (2*L1*L2);
  return { a: base + Math.acos(clamp(cosB,-1,1)), b: Math.acos(clamp(cosC,-1,1)) - Math.PI };
}

/* =====================================================================
   VIEWS
   ===================================================================== */
function addView(el, build){
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 400);
  const v = {
    el, scene, camera,
    az:0, elev:0.35, dist:18, target:new THREE.Vector3(0,1,0),
    dragAz:0, dragEl:0, scrollAz:0, scrollEl:0,
    visible:false, progress:0, t:0, update:null, onVisible:null
  };
  build(v);
  VIEWS.push(v);
  bindDrag(v);
  return v;
}

function bindDrag(v){
  const grab = v.el.querySelector('.grab');
  if (!grab) return;
  let down = false, lx = 0, ly = 0, moved = 0;
  grab.addEventListener('pointerdown', e=>{
    down = true; moved = 0; lx = e.clientX; ly = e.clientY;
    grab.setPointerCapture(e.pointerId);
  });
  grab.addEventListener('pointermove', e=>{
    if (!down) return;
    const dx = e.clientX - lx, dy = e.clientY - ly;
    lx = e.clientX; ly = e.clientY;
    moved += Math.abs(dx) + Math.abs(dy);
    v.dragAz -= dx * 0.006;
    v.dragEl = clamp(v.dragEl + dy * 0.004, -0.28, 0.55);
    if (moved > 12) e.preventDefault();
  });
  const up = e=>{ down = false; try{ grab.releasePointerCapture(e.pointerId); }catch(_){} };
  grab.addEventListener('pointerup', up);
  grab.addEventListener('pointercancel', up);
}

function placeCamera(v){
  const az = v.az + v.dragAz + v.scrollAz;
  const el = clamp(v.elev + v.dragEl + v.scrollEl, 0.04, 1.3);
  const d  = v.dist;
  v.camera.position.set(
    v.target.x + d * Math.cos(el) * Math.sin(az),
    v.target.y + d * Math.sin(el),
    v.target.z + d * Math.cos(el) * Math.cos(az)
  );
  v.camera.lookAt(v.target);
}

/* =====================================================================
   WARM-UP

   The first time a scene is drawn, the driver compiles every shader it uses,
   links the programs and uploads the textures. Left alone that bill arrives
   mid-scroll, as a stall of a few hundred milliseconds exactly when the reader
   is moving — which is what makes a scrolling page feel broken rather than
   merely slow. Paying it here, one scene per idle slot while they are still on
   the hero, puts it somewhere nobody feels it.
   ===================================================================== */
function warmScenes(){
  if (!renderer || !VIEWS.length) return;
  const queue = VIEWS.slice();
  const rt = new THREE.WebGLRenderTarget(16, 16);
  const idle = window.requestIdleCallback
    ? (fn, o)=> requestIdleCallback(fn, o)
    : (fn)=> setTimeout(fn, 260);
  const step = ()=>{
    const v = queue.shift();
    if (!v){ rt.dispose(); return; }
    if (!v.visible){
      // compile() walks the whole scene, including anything the camera cannot
      // currently see; the tiny render then covers the depth programs that the
      // shadow pass needs, which compile() does not touch.
      try { renderer.compile(v.scene, v.camera); } catch(e){}
      try {
        renderer.setScissorTest(false);
        renderer.setRenderTarget(rt);
        renderer.shadowMap.needsUpdate = true;
        renderer.render(v.scene, v.camera);
        renderer.setRenderTarget(null);
        renderer.setScissorTest(true);
      } catch(e){ renderer.setRenderTarget(null); renderer.setScissorTest(true); }
    }
    idle(step, {timeout: 900});
  };
  idle(step, {timeout: 1500});
}

/* =====================================================================
   LOOP
   ===================================================================== */
let last = performance.now(), paused = false;
document.addEventListener('visibilitychange', ()=> paused = document.hidden);

/* While the page is actually moving, the eye is on the scroll, not on a
   shadow edge or a monitor feed. Both are deferred until it settles, which is
   where the frame budget is tightest. */
let lastScrollAt = -1e9;
addEventListener('scroll', ()=>{ lastScrollAt = performance.now(); }, {passive:true});

let shadowBeat = 0, costAcc = 0, costN = 0;
function frame(now){
  requestAnimationFrame(frame);
  if (paused) { last = now; return; }
  const raw = now - last;
  const dt = Math.min(raw/1000, 0.05);
  last = now;
  shadowBeat++;

  // Watch the real frame time and trade pixels for smoothness. Scrolling is
  // what suffers first when a frame runs long, because the page scrolls on the
  // compositor while this canvas is redrawn here.
  costAcc += Math.min(raw, 100); costN++;
  if (costN >= 36){
    const avg = costAcc / costN; costAcc = 0; costN = 0;
    let next = dprScale;
    if (avg > 22) next = Math.max(0.7, dprScale - 0.15);
    else if (avg < 13) next = Math.min(1, dprScale + 0.1);
    if (Math.abs(next - dprScale) > 0.01){
      dprScale = next;
      renderer.setPixelRatio(DPR_CAP * dprScale);
      renderer.setSize(innerWidth, innerHeight, false);
    }
  }

  // Wipe the whole canvas. three.js caches the clear colour, and some render
  // paths leave GL's actual clear colour dirty (we saw it stuck at opaque
  // white, which painted the entire page white and never recovered, because
  // the cache thought it was already transparent). So force both in step.
  renderer.setScissorTest(false);
  renderer.setClearColor(0x000000, 0);
  renderer.getContext().clearColor(0, 0, 0, 0);
  renderer.clear();
  renderer.setScissorTest(true);

  const vh = innerHeight;
  const moving = (now - lastScrollAt) < 220;
  let vIndex = -1;
  for (const v of VIEWS){
    vIndex++;
    const r = v.el.getBoundingClientRect();
    // No slack: a stage whose last pixel has left the viewport costs a full
    // scene render for nothing, and that was happening on every scroll.
    const on = r.bottom > 0 && r.top < vh && r.width > 0;
    if (on !== v.visible){ v.visible = on; if (on && v.onVisible) v.onVisible(); }
    if (!on) continue;
    // how much of the stage is actually on screen, for work that can wait
    v.shown = r.height ? (Math.min(r.bottom, vh) - Math.max(r.top, 0)) / r.height : 0;

    // 0 at entry, 1 when the stage has travelled a full viewport
    v.progress = clamp((vh - r.top) / (vh + r.height), 0, 1);
    v.scrollAz = (v.progress - 0.5) * (v.swing === undefined ? 0.5 : v.swing);
    v.scrollEl = (v.progress - 0.5) * 0.14;
    v.t += dt;
    if (v.update) v.update(v.t, dt, v.progress);
    placeCamera(v);
    // a view may render its own off-screen passes first (camera feeds on a monitor)
    if (v.offscreen && !moving) v.offscreen(renderer);

    const w = Math.round(r.width), h = Math.round(r.height);
    const x = Math.round(r.left), y = Math.round(vh - r.bottom);
    renderer.setViewport(x, y, w, h);
    renderer.setScissor(x, y, w, h);
    if (v.camera.aspect !== w/h){ v.camera.aspect = w/h; v.camera.updateProjectionMatrix(); }
    // Each scene owns its own shadow map, and three.js clears needsUpdate on the
    // first render of the frame — so the flag has to be set per view, or every
    // scene after the first keeps a stale map. The phase offset spreads the
    // refreshes over consecutive frames instead of stacking them on one, and a
    // stage that is only a sliver on screen keeps the map it already has: the
    // shadow pass redraws every caster and is the most expensive thing a
    // half-scrolled scene does.
    // A scene can opt out of both savings when something in it moves fast
    // enough that a stale shadow shows.
    // liveShadows is a stride: 1 rebuilds the shadow map every frame, 3 every
    // third. A scene whose geometry deforms each frame (the cloth) needs 1, or
    // its shadow lags the thing casting it and the surface appears to crawl.
    const stride = v.liveShadows === true ? 3 : (v.liveShadows || 0);
    renderer.shadowMap.needsUpdate = stride
      ? ((shadowBeat + vIndex) % stride) === 0
      : v.shown > 0.3 && ((shadowBeat + vIndex) % (moving ? 12 : 4)) === 0;
    renderer.render(v.scene, v.camera);
  }
  renderer.shadowMap.needsUpdate = false;
}

/* project a world point into stage-local CSS pixels (for DOM overlays) */
let _p;   // built in initRenderer, so this file still parses without the 3D library
function toScreen(v, world){
  const r = v.el.getBoundingClientRect();
  _p.copy(world).project(v.camera);
  return { x: (_p.x*0.5+0.5)*r.width, y: (-_p.y*0.5+0.5)*r.height, behind: _p.z > 1 };
}

/* =====================================================================
   PAGE CHROME (works with or without WebGL)
   ===================================================================== */
function initChrome(){
  const io = new IntersectionObserver(es=>{
    es.forEach(e=>{ if (e.isIntersecting){ e.target.classList.add('in'); io.unobserve(e.target); } });
  }, {threshold:0.12});
  document.querySelectorAll('.reveal').forEach(n=> io.observe(n));

  const nav = document.getElementById('nav');
  const links = [...document.querySelectorAll('#nav a[href^="#"]')];
  const spy = new IntersectionObserver(es=>{
    es.forEach(e=>{
      if (!e.isIntersecting) return;
      links.forEach(a=> a.classList.toggle('on', a.getAttribute('href') === '#' + e.target.id));
    });
  }, {rootMargin:'-45% 0px -50% 0px'});
  // the hero is watched too, so coming back to the top clears the lit link
  // instead of leaving the last section glowing
  document.querySelectorAll('#hero, section[id]').forEach(s=> spy.observe(s));

  addEventListener('scroll', ()=> nav.classList.toggle('stuck', scrollY > 30), {passive:true});
  // snapping is done in CSS now (scroll-snap-type); the JS version fought the wheel
}

/* One flick = exactly one section, and it has to feel immediate.

   Two things were wrong before. The glide was 950ms on an ease that starts
   slow, so the page sat still for a moment after every scroll — that was the
   lag. And the "same gesture" window was 160ms, but trackpad momentum thins
   out as it decays, so a long flick's tail would open a gap wider than that
   and buy itself a second section.

   Now: a short glide on an ease that moves at once, and the wheel is ours for
   the whole of the glide plus a settle afterwards. Every wheel event is
   swallowed while locked, so no amount of scrolling can skip past a section. */
function initSectionSnap(){
  const sections = [...document.querySelectorAll('#hero, .chapter')];
  if (!sections.length) return;
  const root = document.documentElement;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const GLIDE  = 460;   // ms of travel — short enough to read as a response
  const SETTLE = 140;   // ms after landing, to eat the tail of the same flick
  const QUIET  = 240;   // a gap this long means they let go and started again
  let lastWheel = 0, lastMag = 0, freeAt = 0, raf = 0;

  const centreOf = el => {
    const r = el.getBoundingClientRect();
    return Math.round(scrollY + r.top + r.height/2 - innerHeight/2);
  };
  const currentIndex = ()=>{
    let best = 0, bestD = Infinity;
    sections.forEach((sec,i)=>{
      const d = Math.abs(centreOf(sec) - scrollY);
      if (d < bestD){ bestD = d; best = i; }
    });
    return best;
  };

  function glideTo(el){
    const from = scrollY, dist = centreOf(el) - from;
    if (!dist){ freeAt = performance.now(); return; }
    if (reduce){ scrollTo(0, from + dist); freeAt = performance.now() + SETTLE; return; }
    root.style.scrollSnapType  = 'none';    // don't let CSS snap fight the glide
    root.style.scrollBehavior  = 'auto';    // nor the CSS smooth-scroll
    freeAt = Infinity;                      // locked until this lands
    const t0 = performance.now();
    cancelAnimationFrame(raf);
    const step = (now)=>{
      const p = Math.min(1, (now - t0) / GLIDE);
      const e = 1 - Math.pow(1 - p, 3);     // easeOutCubic: off the mark at once
      scrollTo({top: from + dist*e, behavior: 'instant'});
      if (p < 1) raf = requestAnimationFrame(step);
      else {
        root.style.scrollSnapType = '';
        root.style.scrollBehavior = '';
        freeAt = performance.now() + SETTLE;
      }
    };
    raf = requestAnimationFrame(step);
  }

  addEventListener('wheel', e=>{
    if (innerWidth <= 980) return;          // stacked layout scrolls normally
    if (e.ctrlKey) return;                  // pinch-zoom
    if (e.target.closest){
      if (e.target.closest('#tools, #pubs, #more, #offduty, footer')) return;
      const panel = e.target.closest('.copy');
      if (panel && panel.scrollHeight > panel.clientHeight + 2) return;
    }
    // below the last chapter the page is ordinary reading, so leave it alone
    if (scrollY > centreOf(sections[sections.length-1]) + innerHeight*0.6) return;

    const dir = Math.sign(e.deltaY);
    if (!dir) return;
    const next = currentIndex() + dir;
    if (next < 0 || next >= sections.length) return;   // hand back at the ends

    e.preventDefault();                     // from here the wheel belongs to us
    const now = performance.now();
    const gap = now - lastWheel, mag = Math.abs(e.deltaY), prev = lastMag;
    lastWheel = now; lastMag = mag;
    if (now < freeAt) return;               // mid-glide, or settling after one
    // Two things look alike here: a hand still turning the wheel, and the tail of
    // a flick coasting on its own. A coasting tail only ever loses strength, so a
    // push that holds or gains is the hand — and that keeps scrolling alive instead
    // of freezing the page until they stop.
    if (gap < QUIET && (mag < 4 || mag < prev)) return;
    glideTo(sections[next]);
  }, {passive:false});
}

function noWebGL(){
  document.querySelectorAll('.stage').forEach(s=>{
    s.style.height = 'auto';
    s.style.minHeight = '0';
    s.style.position = 'static';
    s.innerHTML = '<div style="padding:26px;border:1px solid var(--line);border-radius:18px;' +
      'font-family:\'JetBrains Mono\',monospace;font-size:12px;color:var(--faint);line-height:1.7">' +
      'This chapter has a live 3D machine, which needs WebGL — your browser has it switched off, ' +
      'so the written version below is the whole story.</div>';
  });
}
