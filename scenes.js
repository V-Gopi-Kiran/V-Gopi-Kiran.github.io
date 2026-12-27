/* =====================================================================
   scenes.js — the five machines.
   Every scene autoplays; scroll nudges the camera, drag orbits it.
   ===================================================================== */
'use strict';

const $ = id => document.getElementById(id);
let TMPV;   // created once the 3D library is confirmed present

/* Damping a heading with a plain lerp spins the long way round whenever the
   target angle crosses +/-pi — that was the drone's periodic backflip. */
function dampAngle(cur, target, lambda, dt){
  let d = target - cur;
  d = Math.atan2(Math.sin(d), Math.cos(d));
  return cur + d * (1 - Math.exp(-lambda*dt));
}

/* ---------------------------------------------------------------------
   shared bits
   --------------------------------------------------------------------- */
function stripeTexture(base, line, w, h, draw){
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d');
  g.fillStyle = base; g.fillRect(0,0,w,h);
  g.fillStyle = line; g.strokeStyle = line;
  draw(g, w, h);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.encoding = THREE.sRGBEncoding;
  return t;
}

/* rubber belt with moulded chevrons */
function beltTexture(){
  return stripeTexture('#1b1e26', '#262b36', 128, 128, (g,w,h)=>{
    g.lineWidth = 7;
    for (let i=-2;i<6;i++){
      const x = i*32;
      g.beginPath(); g.moveTo(x, 0); g.lineTo(x+22, h/2); g.lineTo(x, h); g.stroke();
    }
    g.globalAlpha = .5; g.fillStyle = '#0f1218';
    for (let i=0;i<220;i++) g.fillRect(Math.random()*w, Math.random()*h, 1.4, 1.4);
  });
}

/* A slatted wooden crate with a painted end plate in the grade's colour.
   Used by both grading lines so the two cells look like the same packhouse. */
function woodenCrate(accent, w, h, d){
  const g = new THREE.Group();
  const woodA = M.plastic(0x9a6436, 0.88), woodB = M.plastic(0x7d4e28, 0.9);
  const t = 0.05;
  [[-1,-1],[1,-1],[-1,1],[1,1]].forEach(([sx,sz])=>{
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.095,h,0.095), woodB);
    post.position.set(sx*(w/2-0.05), h/2, sz*(d/2-0.05));
    post.castShadow = true; g.add(post);
  });
  const rows = 3;
  for (let r=0;r<rows;r++){
    const y = 0.11 + r*(h-0.2)/(rows-1);
    [-1,1].forEach(sz=>{
      const sl = new THREE.Mesh(new THREE.BoxGeometry(w,0.13,t), r%2?woodA:woodB);
      sl.position.set(0,y,sz*(d/2)); sl.castShadow = true; g.add(sl);
    });
    [-1,1].forEach(sx=>{
      const sl = new THREE.Mesh(new THREE.BoxGeometry(t,0.13,d), r%2?woodB:woodA);
      sl.position.set(sx*(w/2),y,0); sl.castShadow = true; g.add(sl);
    });
  }
  const base = new THREE.Mesh(new THREE.BoxGeometry(w-0.04,0.05,d-0.04), woodB);
  base.position.y = 0.055; base.receiveShadow = true; g.add(base);
  const plate = new THREE.Mesh(new THREE.BoxGeometry(w*0.5,0.18,0.03), M.paint(accent,0.45));
  plate.position.set(0, h*0.58, d/2 + 0.025); g.add(plate);
  return g;
}

/* a conveyor: frame, rollers, moving belt. Returns {group, tex, top} */
function conveyor(len, wide, y, legs){
  const g = new THREE.Group();
  const tex = beltTexture();
  tex.repeat.set(Math.round(len/1.2), Math.max(1, Math.round(wide/1.2)));
  const belt = new THREE.Mesh(new THREE.BoxGeometry(len, 0.16, wide),
    new THREE.MeshStandardMaterial({map:tex, roughness:0.82, metalness:0.05, envMap:ENVMAP, envMapIntensity:0.3}));
  belt.position.y = y; belt.receiveShadow = true; belt.castShadow = true; g.add(belt);

  const railM = M.metal(0x8b93a5, 0.32);
  [-1,1].forEach(s=>{
    const rail = new THREE.Mesh(new THREE.BoxGeometry(len, 0.3, 0.1), railM);
    rail.position.set(0, y+0.12, s*(wide/2+0.06)); rail.castShadow = true; g.add(rail);
    const skirt = new THREE.Mesh(new THREE.BoxGeometry(len, 0.42, 0.07), M.metal(0x5d6477, 0.45));
    skirt.position.set(0, y-0.22, s*(wide/2+0.06)); g.add(skirt);
  });
  // end rollers
  [-1,1].forEach(s=>{
    const r = new THREE.Mesh(new THREE.CylinderGeometry(0.17,0.17,wide+0.1,16), M.metal(0xb6bdcc,0.25));
    r.rotation.x = Math.PI/2; r.position.set(s*len/2, y-0.04, 0); g.add(r);
  });
  // legs
  const legM = M.metal(0x4b5365, 0.5);
  for (let i=0;i<legs;i++){
    const x = -len/2 + 0.9 + i*((len-1.8)/(legs-1));
    [-1,1].forEach(s=>{
      const l = new THREE.Mesh(new THREE.BoxGeometry(0.12, y-0.1, 0.12), legM);
      l.position.set(x, (y-0.1)/2, s*(wide/2-0.1)); l.castShadow = true; g.add(l);
    });
    const cross = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.09, wide-0.2), legM);
    cross.position.set(x, 0.35, 0); g.add(cross);
  }
  return {group:g, tex, y};
}

/* A bunch of grapes as a single mesh: berry spheres merged into one buffer,
   so a vineyard full of them still costs one draw call each. */
function grapeBunchGeometry(){
  const berry = new THREE.IcosahedronGeometry(0.052, 0);
  const src = berry.attributes.position.array;
  const spots = [];
  const rows = [
    {y: 0.00, r: 0.105, k: 6},
    {y:-0.085, r: 0.098, k: 6},
    {y:-0.165, r: 0.082, k: 5},
    {y:-0.238, r: 0.063, k: 4},
    {y:-0.300, r: 0.042, k: 3},
    {y:-0.350, r: 0.020, k: 1}
  ];
  rows.forEach((row, ri)=>{
    for (let i=0;i<row.k;i++){
      const a = (i/row.k)*Math.PI*2 + ri*0.7;
      spots.push([Math.cos(a)*row.r, row.y + rnd(-0.012,0.012), Math.sin(a)*row.r]);
    }
    if (row.k > 3) spots.push([rnd(-0.03,0.03), row.y - 0.03, rnd(-0.03,0.03)]);
  });
  const out = new Float32Array(src.length * spots.length);
  spots.forEach((o, si)=>{
    const base = si * src.length;
    for (let i=0;i<src.length;i+=3){
      out[base+i]   = src[i]   + o[0];
      out[base+i+1] = src[i+1] + o[1];
      out[base+i+2] = src[i+2] + o[2];
    }
  });
  berry.dispose();
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(out, 3));
  geo.computeVertexNormals();
  return geo;
}

/* a clear day: graded blue with small white cloud clusters, and no sun disc */
function daySky(){
  const c = document.createElement('canvas'); c.width = 1024; c.height = 512;
  const g = c.getContext('2d');
  const sky = g.createLinearGradient(0,0,0,512);
  sky.addColorStop(0.00, '#1f6fd0');
  sky.addColorStop(0.34, '#4e9ae4');
  sky.addColorStop(0.62, '#8cc3ef');
  sky.addColorStop(0.84, '#aed3ec');
  sky.addColorStop(1.00, '#c2dff0');
  g.fillStyle = sky; g.fillRect(0,0,1024,512);
  // small cumulus: a few overlapping soft blobs per cloud, thinning toward the horizon
  for (let i=0;i<26;i++){
    const cx = Math.random()*1024, cy = 40 + Math.random()*250;
    const scale = 0.5 + Math.random()*0.9;
    const alpha = 0.5 - (cy/512)*0.3;
    for (let k=0;k<7;k++){
      const bx = cx + (Math.random()-0.5)*110*scale;
      const by = cy + (Math.random()-0.5)*26*scale;
      const r  = (16 + Math.random()*26)*scale;
      const gr = g.createRadialGradient(bx, by, 0, bx, by, r);
      gr.addColorStop(0, 'rgba(255,255,255,' + alpha.toFixed(2) + ')');
      gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.beginPath(); g.arc(bx, by, r, 0, 7); g.fill();
    }
  }
  const t = new THREE.CanvasTexture(c);
  if ('colorSpace' in t) t.colorSpace = THREE.SRGBColorSpace; else t.encoding = THREE.sRGBEncoding;
  return t;
}

/* Daylight for the sky dome. Same idea as the dusk one: a graded ramp with
   colour washes over it so it is not a flat blue, plus small cumulus. */
function daySkyDome(){
  const c = document.createElement('canvas'); c.width = 1024; c.height = 512;
  const g = c.getContext('2d');
  const grd = g.createLinearGradient(0,0,0,512);
  grd.addColorStop(0.00,'#0a3080');   // zenith
  grd.addColorStop(0.26,'#11409a');
  grd.addColorStop(0.41,'#1b5bb4');
  grd.addColorStop(0.456,'#2f7ccd');
  grd.addColorStop(0.478,'#5ba3e2');
  grd.addColorStop(0.492,'#a6cdea');
  grd.addColorStop(0.503,'#e0dfd0');  // the haze is only a sliver wide
  grd.addColorStop(0.55,'#bcc5a6');
  grd.addColorStop(1.00,'#6d7a56');   // below the skyline, hidden by the ground
  g.fillStyle = grd; g.fillRect(0,0,1024,512);
  [['#ffcf8e',0.17,256],['#2f63c6',0.1,40],['#9ad6e8',0.1,232],['#f6b9d0',0.08,244]].forEach(([col,a,y])=>{
    const w = g.createRadialGradient(512,y,0,512,y,640);
    w.addColorStop(0,col); w.addColorStop(1,'rgba(0,0,0,0)');
    g.globalAlpha = a; g.fillStyle = w; g.fillRect(0,0,1024,512);
  });
  g.globalAlpha = 1;
  for (let i=0;i<24;i++){
    const cx = Math.random()*1024, cy = 168 + Math.random()*84, sc = 0.4 + Math.random()*0.7;
    const alpha = 0.72 - (cy/512)*0.75;
    for (let k=0;k<7;k++){
      const bx = cx + (Math.random()-0.5)*125*sc, by = cy + (Math.random()-0.5)*26*sc;
      const r = (16 + Math.random()*27)*sc;
      const gr = g.createRadialGradient(bx, by, 0, bx, by, r);
      gr.addColorStop(0, 'rgba(255,255,255,' + Math.max(0.05,alpha).toFixed(2) + ')');
      gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.beginPath(); g.arc(bx, by, r, 0, 7); g.fill();
    }
  }
  const t = new THREE.CanvasTexture(c);
  if ('colorSpace' in t) t.colorSpace = THREE.SRGBColorSpace; else t.encoding = THREE.sRGBEncoding;
  return t;
}

/* Speckled vinyl tile, so the lab floor has grain and seams rather than
   being one flat grey. */
function labFloorTexture(){
  const c = document.createElement('canvas'); c.width = 512; c.height = 512;
  const g = c.getContext('2d');
  // poured epoxy, the dark satin kind a robotics lab actually has: seamless,
  // finely speckled, with a soft mottle where the resin pooled
  g.fillStyle = '#3f4652'; g.fillRect(0,0,512,512);
  for (let i=0;i<26;i++){
    const r = 60 + Math.random()*110;
    const grd = g.createRadialGradient(Math.random()*512, Math.random()*512, 0,
                                       Math.random()*512, Math.random()*512, r);
    grd.addColorStop(0, Math.random() < 0.5 ? 'rgba(80,90,104,0.16)' : 'rgba(44,49,58,0.18)');
    grd.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grd; g.fillRect(0,0,512,512);
  }
  for (let i=0;i<11000;i++){
    const t = Math.random();
    g.fillStyle = t < 0.40 ? 'rgba(28,32,39,0.45)'
                : t < 0.78 ? 'rgba(104,114,129,0.3)'
                           : 'rgba(132,124,108,0.16)';
    g.beginPath(); g.arc(Math.random()*512, Math.random()*512, 0.5 + Math.random()*1.5, 0, 7); g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(5,5);
  if ('colorSpace' in t) t.colorSpace = THREE.SRGBColorSpace; else t.encoding = THREE.sRGBEncoding;
  return t;
}

/* an editor full of training code on the workbench monitor */
function deskScreenTexture(){
  const c = document.createElement('canvas'); c.width = 384; c.height = 224;
  const g = c.getContext('2d');
  g.fillStyle = '#14181f'; g.fillRect(0,0,384,224);
  g.fillStyle = '#1d222b'; g.fillRect(0,0,384,18);
  ['#ff6b6b','#ffd166','#6fe08a'].forEach((col,i)=>{
    g.fillStyle = col; g.beginPath(); g.arc(12 + i*14, 9, 4, 0, 7); g.fill();
  });
  g.fillStyle = '#2a313d'; g.fillRect(0,18,26,206);
  const cols = ['#7fd8ff','#c792ea','#f6c177','#9ccfd8','#6a7385','#e0def4'];
  for (let i=0;i<17;i++){
    g.fillStyle = '#4b5366'; g.font = '9px monospace';
    g.fillText(String(i+1).padStart(2,' '), 4, 34 + i*11);
    let x = 32;
    const parts = 2 + ((Math.random()*4)|0);
    for (let k=0;k<parts;k++){
      const w = 18 + Math.random()*70;
      if (x + w > 372) break;
      g.fillStyle = cols[(Math.random()*cols.length)|0];
      g.globalAlpha = 0.8;
      g.fillRect(x, 27 + i*11, w, 5);
      g.globalAlpha = 1;
      x += w + 7;
    }
  }
  const t = new THREE.CanvasTexture(c);
  if ('colorSpace' in t) t.colorSpace = THREE.SRGBColorSpace; else t.encoding = THREE.sRGBEncoding;
  return t;
}

/* the key field, so the keyboard is not a black slab */
function keyboardTexture(){
  const c = document.createElement('canvas'); c.width = 256; c.height = 96;
  const g = c.getContext('2d');
  g.fillStyle = '#1b1e25'; g.fillRect(0,0,256,96);
  for (let r=0;r<5;r++) for (let k=0;k<16;k++){
    const w = (r === 4 && k > 4 && k < 11) ? 0 : 12;
    if (!w) continue;
    g.fillStyle = r === 0 ? '#343a45' : '#2c313b';
    g.fillRect(6 + k*15.4 + (r*2), 7 + r*17, w, 12);
  }
  g.fillStyle = '#2c313b'; g.fillRect(84, 75, 86, 12);
  const t = new THREE.CanvasTexture(c);
  if ('colorSpace' in t) t.colorSpace = THREE.SRGBColorSpace; else t.encoding = THREE.sRGBEncoding;
  return t;
}

/* patchy dry earth, so the orchard floor is not a flat colour */
function soilTexture(){
  const c = document.createElement('canvas'); c.width = 256; c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#6d5536'; g.fillRect(0,0,256,256);
  for (let i=0;i<2600;i++){
    const r = 1.5 + Math.random()*7;
    const tone = 0.62 + Math.random()*0.42;
    g.fillStyle = 'rgba(' + ((118+Math.random()*44)*tone|0) + ',' +
                            ((94+Math.random()*34)*tone|0) + ',' +
                            ((62+Math.random()*26)*tone|0) + ',0.16)';
    g.beginPath(); g.arc(Math.random()*256, Math.random()*256, r, 0, 7); g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(36,36);
  if ('colorSpace' in t) t.colorSpace = THREE.SRGBColorSpace; else t.encoding = THREE.sRGBEncoding;
  return t;
}

/* dusk sky: no sun, just graded colour and soft cloud banding */
function skyTexture(){
  const c = document.createElement('canvas'); c.width = 1024; c.height = 512;
  const g = c.getContext('2d');
  const grd = g.createLinearGradient(0,0,0,512);
  grd.addColorStop(0.00,'#0b0a1c');   // zenith
  grd.addColorStop(0.20,'#181433');
  grd.addColorStop(0.35,'#2f2447');
  grd.addColorStop(0.45,'#4d3252');
  grd.addColorStop(0.51,'#6f4252');   // horizon haze
  grd.addColorStop(0.56,'#8a5450');
  grd.addColorStop(0.64,'#6d4740');
  grd.addColorStop(1.00,'#33262a');
  g.fillStyle = grd; g.fillRect(0,0,1024,512);
  // broad colour wash so the sky is not a flat ramp
  [['#3c2a63',0.16,120],['#7a3f63',0.12,230],['#9c5a54',0.10,275]].forEach(([col,a,y])=>{
    const w = g.createRadialGradient(512,y,0,512,y,620);
    w.addColorStop(0, col); w.addColorStop(1,'rgba(0,0,0,0)');
    g.globalAlpha = a; g.fillStyle = w; g.fillRect(0,0,1024,512);
  });
  // cloud banding
  for (let i=0;i<18;i++){
    const y = 170 + Math.random()*110, w = 180 + Math.random()*420, h = 5 + Math.random()*13;
    g.globalAlpha = 0.10 + Math.random()*0.18;
    g.fillStyle = i%3 ? '#9b7390' : '#b0836d';
    g.beginPath(); g.ellipse(Math.random()*1024, y, w/2, h, 0, 0, Math.PI*2); g.fill();
  }
  g.globalAlpha = 1;
  const t = new THREE.CanvasTexture(c);
  t.encoding = THREE.sRGBEncoding;
  return t;
}

/* =====================================================================
   01 — BULLWORK : UGV spraying a vineyard
   ===================================================================== */
function buildVineyard(v){
  const s = v.scene;
  // The UGV crosses the frame quickly and throws a long shadow, so a shadow
  // map held back even a few frames reads as the shadow sliding off the
  // vehicle. This one keeps refreshing at full rate whatever else is going on.
  v.liveShadows = true;
  s.background = vGradient([[0,'#1a1726'],[0.38,'#3b2a3d'],[0.68,'#8a5340'],[0.88,'#d08a4e'],[1,'#f0b065']]);
  s.fog = new THREE.Fog(0x5d4248, 28, 84);
  const sky = new THREE.Mesh(new THREE.SphereGeometry(230, 40, 24),
    new THREE.MeshBasicMaterial({map: skyTexture(), side: THREE.BackSide, fog: false}));
  s.add(sky);
  studio(s, {keyPos:[16,13,-14], keyColor:0xffc2a4, keyI:1.55, sky:0xc49ba8, ground:0x241f22,
             hemi:0.62, fillColor:0x8fa6d8, fillI:0.55, shadowSize:16, shadowFar:70});
  v.target.set(0.2,1.5,0.6); v.dist = 20.5; v.az = -0.66; v.elev = 0.345; v.swing = 0.10;

  /* soil */
  const soil = stripeTexture('#5d4430', '#4a3526', 256, 256, (g,w,h)=>{
    for (let i=0;i<8;i++){ g.globalAlpha=.55; g.fillRect(i*32, 0, 14, h); }
    g.globalAlpha=.4; g.fillStyle='#6f5540';
    for (let i=0;i<900;i++) g.fillRect(Math.random()*w, Math.random()*h, 2, 2);
  });
  soil.repeat.set(10, 14);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(130,170),
    new THREE.MeshStandardMaterial({map:soil, roughness:1, metalness:0}));
  ground.rotation.x = -Math.PI/2; ground.receiveShadow = true; s.add(ground);

  /* ---- the vineyard scrolls past a stationary vehicle ---- */
  const world = new THREE.Group(); s.add(world);
  const ROWS = [-4.3, 4.3, -12.4, 12.4, -20.5, 20.5];
  const N = 24, SPACING = 2.8, SPAN = N*SPACING;
  const postM = M.matte(0x4a3a2b), wireM = M.metal(0x6c7484, 0.4);
  const leafM = new THREE.MeshStandardMaterial({color:0x4e6b2f, roughness:0.92, flatShading:true, envMap:ENVMAP, envMapIntensity:0.2});
  const leafM2= new THREE.MeshStandardMaterial({color:0x5f7d37, roughness:0.92, flatShading:true, envMap:ENVMAP, envMapIntensity:0.2});
  const grapeM= new THREE.MeshStandardMaterial({color:0x5a2a63, roughness:0.26, metalness:0.08, envMap:ENVMAP, envMapIntensity:1.1});

  const postG = new THREE.BoxGeometry(0.12, 2.3, 0.12);
  const leafG = new THREE.IcosahedronGeometry(0.62, 0);
  const grapeG= grapeBunchGeometry();
  const vines = [];
  ROWS.forEach((rx, ri)=>{
    // trellis wires run the length of the row
    [1.15, 1.75].forEach(h=>{
      const wire = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.03, SPAN+6), wireM);
      wire.position.set(rx, h, 0); world.add(wire);
    });
    for (let i=0;i<N;i++){
      const vine = new THREE.Group();
      vine.position.set(rx, 0, -SPAN/2 + i*SPACING);
      const post = new THREE.Mesh(postG, postM);
      post.position.y = 1.15; post.castShadow = true; vine.add(post);
      // canopy
      for (let k=0;k<3;k++){
        const leaf = new THREE.Mesh(leafG, k%2?leafM:leafM2);
        leaf.position.set(rnd(-0.16,0.16), 1.22 + k*0.30 + rnd(-0.07,0.07), rnd(-0.95,0.95));
        leaf.scale.set(rnd(0.42,0.66), rnd(0.62,0.92), rnd(1.15,1.8));
        leaf.rotation.set(rnd(0,3), rnd(0,3), rnd(0,3));
        leaf.castShadow = (ri < 2);
        vine.add(leaf);
      }
      // two hanging clusters — these are what the model looks for
      const clusters = [];
      for (let k=0;k<2;k++){
        const cl = new THREE.Mesh(grapeG, grapeM);
        cl.position.set(rx>0?-0.26:0.26, 1.12 + rnd(-0.07,0.07), -0.6 + k*1.2);
        cl.scale.setScalar(rnd(0.9,1.2));
        cl.rotation.y = rnd(0,6);
        cl.castShadow = (ri < 2);
        vine.add(cl); clusters.push(cl);
      }
      vine.userData.clusters = clusters;
      world.add(vine); vines.push(vine);
    }
  });
  // tyre tracks pressed into the soil, scrolling with the ground
  const trackTex = (()=>{
    const c = document.createElement('canvas'); c.width = 32; c.height = 128;
    const g = c.getContext('2d');
    g.fillStyle = '#000000'; g.globalAlpha = 0.0; g.fillRect(0,0,32,128);
    g.globalAlpha = 1;
    for (let i=0;i<16;i++){
      g.fillStyle = 'rgba(40,24,14,' + (0.5 + Math.random()*0.25).toFixed(2) + ')';
      g.fillRect(3, i*8 + 1, 26, 5);
    }
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(1, 26);
    return t;
  })();
  const tracks = [];
  [-1.12, 1.12].forEach(tx=>{
    const tr = new THREE.Mesh(new THREE.PlaneGeometry(0.46, SPAN),
      new THREE.MeshBasicMaterial({map:trackTex, transparent:true, opacity:0.5, depthWrite:false}));
    tr.rotation.x = -Math.PI/2; tr.position.set(tx, 0.015, 0);
    world.add(tr); tracks.push(tr);
  });

  // loose stones so the ground reads as moving too
  const stoneG = new THREE.DodecahedronGeometry(0.1, 0);
  const stoneM = M.matte(0x6b5742);
  const stones = new THREE.InstancedMesh(stoneG, stoneM, 90);
  const dummy = new THREE.Object3D();
  const sPos = [];
  for (let i=0;i<90;i++){
    sPos.push({x:rnd(-14,14), z:rnd(-SPAN/2, SPAN/2), s:rnd(0.5,1.6), r:rnd(0,6)});
  }
  world.add(stones);

  /* ---- the vehicle ---- */
  const ugv = new THREE.Group(); ugv.position.set(0,0,-0.7); s.add(ugv);
  const bodyM = M.paint(0xe0a21f, 0.42), darkM = M.paint(0x24282f, 0.5);
  const chassis = new THREE.Mesh(new THREE.BoxGeometry(1.66, 0.52, 2.9), bodyM);
  chassis.position.y = 0.72; chassis.castShadow = true; ugv.add(chassis);
  const belly = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.3, 2.5), darkM);
  belly.position.y = 0.46; ugv.add(belly);
  const batt = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.42, 1.5), darkM);
  batt.position.set(0, 1.12, 0.25); batt.castShadow = true; ugv.add(batt);
  // mast + stereo camera at the front, lidar on the roof
  const mast = new THREE.Mesh(new THREE.BoxGeometry(0.08,0.48,0.08), M.metal(0x9aa2b2,0.3));
  mast.position.set(0, 1.315, -1.15); ugv.add(mast);
  const camBar = new THREE.Mesh(new THREE.BoxGeometry(0.72,0.15,0.13), darkM);
  camBar.position.set(0, 1.62, -1.17); camBar.castShadow = true; ugv.add(camBar);
  [-0.25,0.25].forEach(x=>{
    const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.05,0.05,0.05,14), M.metal(0x11141a,0.15));
    lens.rotation.x = Math.PI/2; lens.position.set(x, 1.62, -1.24); ugv.add(lens);
  });
  const lidar = new THREE.Mesh(new THREE.CylinderGeometry(0.15,0.15,0.2,18), darkM);
  lidar.position.set(0, 1.45, -0.25); ugv.add(lidar);
  const lidarTop = new THREE.Mesh(new THREE.CylinderGeometry(0.13,0.15,0.08,18), M.glow(0x66e0ff, 0.5));
  lidarTop.position.set(0, 1.57, -0.25); ugv.add(lidarTop);
  const hitch = new THREE.Mesh(new THREE.BoxGeometry(0.16,0.14,0.4), M.metal(0x6a7284,0.4));
  hitch.position.set(0, 0.55, 1.6); ugv.add(hitch);

  // headlights
  const headlamps = [];
  [-0.62, 0.62].forEach(x=>{
    const housing = new THREE.Mesh(new THREE.BoxGeometry(0.32,0.21,0.09), darkM);
    housing.position.set(x, 0.74, -1.47); ugv.add(housing);
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.25,0.14,0.05), M.glow(0xfff3d2, 2.8));
    lamp.position.set(x, 0.74, -1.52); ugv.add(lamp); headlamps.push(lamp);
    const beam = new THREE.Mesh(new THREE.ConeGeometry(0.8, 4.4, 14, 1, true),
      new THREE.MeshBasicMaterial({color:0xffeec2, transparent:true, opacity:0.06,
        depthWrite:false, side:THREE.DoubleSide}));
    beam.rotation.x = Math.PI/2;              // apex at the lamp, opening forward
    beam.position.set(x, 0.72, -3.72); ugv.add(beam);
  });
  const lampGlow = new THREE.PointLight(0xffe7bb, 0.8, 9, 2);
  lampGlow.position.set(0, 0.8, -2.2); ugv.add(lampGlow);

  const wheels = [], trailerWheels = [];
  const tyreM = M.rubber(0x191c23), tyreRibM = M.rubber(0x24282f);

  /* ---- towed sprayer trailer ---- */
  // hitch is at ugv z=-0.7 + 1.6 = world 0.9; trailer frame starts at world 2.05,
  // so the drawbar has to span exactly that gap or the rig looks uncoupled
  const trailer = new THREE.Group(); trailer.position.set(0, 0, 3.0); s.add(trailer);
  const bar = new THREE.Mesh(new THREE.BoxGeometry(0.13,0.13,1.2), M.metal(0x7b8498,0.4));
  bar.position.set(0, 0.55, -1.53); bar.castShadow = true; trailer.add(bar);
  const tongue = new THREE.Mesh(new THREE.BoxGeometry(0.1,0.3,0.1), M.metal(0x5d6477,0.45));
  tongue.position.set(0, 0.52, -2.09); trailer.add(tongue);
  const coupler = new THREE.Mesh(new THREE.TorusGeometry(0.1,0.035,8,16), M.metal(0xb6bdcc,0.3));
  coupler.rotation.y = Math.PI/2; coupler.position.set(0, 0.55, -2.12); trailer.add(coupler);
  const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.03,0.03,0.22,8), M.metal(0xd4dae6,0.2));
  pin.position.set(0, 0.62, -2.12); trailer.add(pin);
  const frame = new THREE.Mesh(new THREE.BoxGeometry(1.5,0.22,1.9), M.paint(0x3a4150,0.5));
  frame.position.y = 0.66; frame.castShadow = true; trailer.add(frame);
  // the chemical tank now rides on the trailer
  const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.56,0.56,1.5,22), M.plastic(0xdfe4ec, 0.3));
  tank.rotation.z = Math.PI/2; tank.position.set(0,1.26,0); tank.castShadow = true; trailer.add(tank);
  const tankBand = new THREE.Mesh(new THREE.CylinderGeometry(0.58,0.58,0.1,22), M.metal(0x8f98a9,0.35));
  tankBand.rotation.z = Math.PI/2; tankBand.position.set(0,1.26,0); trailer.add(tankBand);
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.15,0.15,0.1,12), M.paint(0xe0a21f,0.4));
  cap.position.set(0,1.83,0); trailer.add(cap);
  const pump = new THREE.Mesh(new THREE.BoxGeometry(0.42,0.34,0.4), darkM);
  pump.position.set(0,0.95,-0.75); pump.castShadow = true; trailer.add(pump);
  [-1,1].forEach(sg=>{
    const w = new THREE.Group();
    const carc = new THREE.Mesh(new THREE.CylinderGeometry(0.4,0.4,0.26,16), tyreM);
    carc.rotation.z = Math.PI/2; carc.castShadow = true; w.add(carc);
    for (let i=0;i<18;i++){                     // shallow ribs, just enough to show it turning
      const a = (i/18)*Math.PI*2;
      const rib = new THREE.Mesh(new THREE.BoxGeometry(0.265, 0.022, 0.085), tyreRibM);
      rib.position.set(0, Math.cos(a)*0.4, Math.sin(a)*0.4);
      rib.rotation.x = -a;
      w.add(rib);
    }
    const hubT = new THREE.Mesh(new THREE.CylinderGeometry(0.15,0.15,0.28,12), M.metal(0xb6bdcb,0.3));
    hubT.rotation.z = Math.PI/2; w.add(hubT);
    w.position.set(sg*0.88, 0.4, 0.25); trailer.add(w);
    trailerWheels.push(w);
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.15,0.15,0.28,10), M.metal(0xc3cada,0.3));
    hub.rotation.z = Math.PI/2; hub.position.set(sg*0.88, 0.4, 0.25); trailer.add(hub);
  });
  // vertical spray masts: nozzles face sideways, into the canopy
  const nozzles = [];
  [-1,1].forEach(sg=>{
    const upright = new THREE.Mesh(new THREE.BoxGeometry(0.09,1.7,0.09), M.metal(0x8f98a9,0.35));
    upright.position.set(sg*0.85, 1.5, -0.2); trailer.add(upright);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.5,0.08,0.08), M.metal(0x8f98a9,0.35));
    arm.position.set(sg*1.05, 2.3, -0.2); trailer.add(arm);
    const hose = new THREE.Mesh(new THREE.CylinderGeometry(0.035,0.035,0.8,8), M.rubber(0x202530));
    hose.rotation.z = Math.PI/2; hose.position.set(sg*0.45, 0.95, -0.2); trailer.add(hose);
    [1.05, 1.55, 2.05].forEach(h=>{
      const nz = new THREE.Mesh(new THREE.ConeGeometry(0.06,0.14,8), darkM);
      nz.position.set(sg*0.95, h, -0.2); nz.rotation.z = sg*Math.PI/2; trailer.add(nz);
      nozzles.push({x: sg*1.04, y: h, z: -0.2, side: sg});
    });
  });
  // drive wheels: chunky off-road tread. Each wheel is a group (carcass + lugs
  // + hub) so the whole thing turns together.
  const tyreG = new THREE.CylinderGeometry(0.44,0.44,0.38,20);
  const lugG  = new THREE.BoxGeometry(0.44,0.1,0.17);
  const hubG  = new THREE.CylinderGeometry(0.2,0.2,0.4,12);
  const rimG  = new THREE.CylinderGeometry(0.27,0.27,0.3,14);
  const hubM  = M.metal(0xc3cada,0.3), rimM = M.paint(0xe0a21f,0.5);
  const WHEEL_X = 1.12;
  [[-WHEEL_X,1.0],[WHEEL_X,1.0],[-WHEEL_X,-0.95],[WHEEL_X,-0.95]].forEach(([x,z])=>{
    const w = new THREE.Group();
    const carcass = new THREE.Mesh(tyreG, tyreM);
    carcass.rotation.z = Math.PI/2; carcass.castShadow = true; w.add(carcass);
    for (let i=0;i<13;i++){                      // tread lugs round the circumference
      const a = (i/13)*Math.PI*2;
      const lug = new THREE.Mesh(lugG, tyreM);
      lug.position.set(0, Math.cos(a)*0.47, Math.sin(a)*0.47);
      lug.rotation.x = -a;
      lug.rotation.y = (i%2 ? 0.26 : -0.26);     // staggered chevron
      lug.castShadow = true;
      w.add(lug);
    }
    const rim = new THREE.Mesh(rimG, rimM); rim.rotation.z = Math.PI/2; w.add(rim);
    const hub = new THREE.Mesh(hubG, hubM);  hub.rotation.z = Math.PI/2; w.add(hub);
    w.position.set(x,0.47,z);
    ugv.add(w); wheels.push(w);

    // arch over the top of the wheel, plus a stub of body out to meet it, so
    // the tyre turns inside a cutout instead of inside the chassis
    const arch = new THREE.Group();
    arch.position.set(x, 0.47, z);
    const AR = 0.60, SEG = 12;
    for (let i=0;i<SEG;i++){
      const a = Math.PI*0.09 + (i/(SEG-1))*Math.PI*0.82;
      const seg = new THREE.Mesh(new THREE.BoxGeometry(0.47, 0.05, 0.19), bodyM);
      seg.position.set(0, Math.sin(a)*AR, Math.cos(a)*AR);
      seg.rotation.x = Math.PI/2 - a;
      seg.castShadow = true;
      arch.add(seg);
    }
    ugv.add(arch);
  });

  /* ---- spray particles ---- */
  const PC = 300;
  const sprayPos = new Float32Array(PC*3), sprayVel = [];
  for (let i=0;i<PC;i++){
    sprayVel.push({x:0,y:0,z:0,life:Math.random()*0.9});
    sprayPos[i*3+1] = -99;
  }
  const sprayGeo = new THREE.BufferGeometry();
  sprayGeo.setAttribute('position', new THREE.BufferAttribute(sprayPos,3));
  const spray = new THREE.Points(sprayGeo, new THREE.PointsMaterial({
    map:dotTexture(), color:0xbfe6ff, size:0.1, transparent:true, opacity:0.5,
    depthWrite:false, blending:THREE.AdditiveBlending, sizeAttenuation:true}));
  s.add(spray);

  /* ---- detection overlays ---- */
  const COL = 0xffb067;
  const markers = [];
  for (let i=0;i<4;i++){
    const grp = new THREE.Group();
    const box = outlineBox(0.62, 1.1, 0.62, COL);
    const lab = labelSprite(['0.94','0.91','0.88','0.96'][i], '#ffb067', 0.34);
    lab.position.y = 0.78;
    grp.add(box, lab); grp.visible = false; s.add(grp);
    markers.push({grp, box, lab, target:null, age:0});
  }

  /* ---- state ---- */
  let speed = 2.1, found = 0, sprayOn = true, detOn = true, flash = 0;
  const cCount = $('vg-count'), cState = $('vg-state');
  $('vg-det').addEventListener('click', e=>{ detOn = !detOn; e.target.classList.toggle('on', detOn); });
  $('vg-spray').addEventListener('click', e=>{ sprayOn = !sprayOn; e.target.classList.toggle('on', sprayOn); });
  const states = ['waypoint following · row 4','EKF: GNSS + wheel odom + IMU','canopy density logged','stereo depth 0.4–8 m'];

  v.update = (t, dt)=>{
    // scroll the world toward the camera
    const d = speed*dt;
    for (const vine of vines){
      vine.position.z += d;
      if (vine.position.z > SPAN/2){ vine.position.z -= SPAN; vine.userData.done = false; }
    }
    trackTex.offset.y += d*26/SPAN;
    for (let i=0;i<90;i++){
      const p = sPos[i];
      p.z += d; if (p.z > SPAN/2) { p.z -= SPAN; p.x = rnd(-14,14); }
      dummy.position.set(p.x, 0.04, p.z);
      dummy.rotation.set(p.r, p.r*1.7, 0);
      dummy.scale.setScalar(p.s);
      dummy.updateMatrix();
      stones.setMatrixAt(i, dummy.matrix);
    }
    stones.instanceMatrix.needsUpdate = true;

    // vehicle life
    wheels.forEach(w=> w.rotation.x -= d/0.47);
    trailerWheels.forEach(w=> w.rotation.x -= d/0.40);
    trailer.position.y = Math.sin(t*4.4 + 1.1)*0.016;
    trailer.rotation.z = Math.sin(t*2.0 + 0.7)*0.018;
    trailer.rotation.x = Math.sin(t*3.1 + 0.4)*0.009;
    ugv.position.y = Math.sin(t*5.1)*0.018;
    ugv.rotation.z = Math.sin(t*2.3)*0.012;
    ugv.rotation.x = Math.sin(t*3.7)*0.008;
    lidarTop.rotation.y = t*9;

    // spray
    const arr = sprayGeo.attributes.position.array;
    for (let i=0;i<PC;i++){
      const p = sprayVel[i];
      p.life -= dt;
      if (p.life <= 0){
        if (!sprayOn){ arr[i*3+1] = -99; continue; }
        const nz = nozzles[(Math.random()*nozzles.length)|0];
        arr[i*3]   = trailer.position.x + nz.x;
        arr[i*3+1] = trailer.position.y + nz.y + rnd(-0.03,0.03);
        arr[i*3+2] = trailer.position.z + nz.z + rnd(-0.07,0.07);
        // fired outward at the vine canopy rather than down at the soil
        p.x = nz.side * rnd(2.7, 4.0);
        p.y = rnd(-0.2, 0.5);
        p.z = rnd(-0.55, 0.55);
        p.life = rnd(0.55, 0.95);
      } else {
        arr[i*3]   += p.x*dt;
        arr[i*3+1] += p.y*dt;
        arr[i*3+2] += (p.z + speed)*dt;
        p.y -= 1.3*dt;
        p.x *= (1 - 0.7*dt);                       // air resistance on the droplet
        if (arr[i*3+1] < 0.12) p.life = 0;
      }
    }
    sprayGeo.attributes.position.needsUpdate = true;
    spray.material.opacity = sprayOn ? 0.5 : 0;

    // detections: a cluster crossing the camera line gets boxed
    if (detOn){
      for (const m of markers){
        if (m.target){
          m.target.getWorldPosition(m.grp.position);
          m.grp.position.y += 0.1;
          m.age += dt;
          const o = Math.min(1, m.age*5) * Math.max(0, 1 - Math.max(0, m.age-1.6)*1.4);
          m.box.material.opacity = o; m.lab.material.opacity = o;
          if (m.age > 2.4 || m.grp.position.z > 7){ m.target = null; m.grp.visible = false; }
        }
      }
      for (const vine of vines){
        if (!vine.userData.done && vine.position.z > -1.8 && Math.abs(vine.position.x) < 5){
          vine.userData.done = true;
          for (const cl of vine.userData.clusters){
            const free = markers.find(m=> !m.target);
            if (!free) break;
            free.target = cl; free.age = 0; free.grp.visible = true;
            found++; flash = 1;
          }
        }
      }
    } else {
      markers.forEach(m=>{ m.target = null; m.grp.visible = false; });
    }
    if (cCount) cCount.textContent = found;
    if (cState && (t|0) % 4 === 0) cState.textContent = states[((t/4)|0) % states.length];
  };
}

/* =====================================================================
   02 — DEGLA : SAR drone finding and tracking a person
   ===================================================================== */
function buildDrone(v){
  const s = v.scene;
  const dayBG  = vGradient([[0,'#12203a'],[0.45,'#27405f'],[0.8,'#5b6f7e'],[1,'#8d8f84']]);
  const thermBG= vGradient([[0,'#05060c'],[1,'#0d0a1c']]);
  s.background = dayBG;
  s.fog = new THREE.Fog(0x44586a, 26, 95);
  const rig = studio(s, {keyPos:[-20,26,14], keyColor:0xdfe8ff, keyI:1.9, sky:0x9fc4ff, ground:0x1c2b22,
                         hemi:0.6, fillColor:0x6f86b8, fillI:0.4, shadowSize:30, shadowFar:120});
  v.target.set(0,4.5,-1); v.dist = 33; v.az = 0.45; v.elev = 0.38; v.swing = 0.30;

  const thermal = [];              // meshes that change appearance in thermal view
  const mark = (mesh, kind)=>{ mesh.userData.th = kind; thermal.push(mesh); return mesh; };

  /* terrain with gentle relief */
  const heightAt = (x,z)=> Math.sin(x*0.07)*1.7 + Math.cos(z*0.055)*2.1 + Math.sin((x+z)*0.028)*2.6;
  const geo = new THREE.PlaneGeometry(170,170,56,56);
  const pos = geo.attributes.position;
  for (let i=0;i<pos.count;i++){
    pos.setZ(i, heightAt(pos.getX(i), -pos.getY(i)));   // local +Y becomes world -Z
  }
  geo.computeVertexNormals();
  const terrain = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({color:0x37502f, roughness:1, flatShading:true}));
  terrain.rotation.x = -Math.PI/2; terrain.receiveShadow = true; s.add(terrain);
  mark(terrain, 'cold');

  /* Where everything that matters stands. The trees are placed around these,
     so nothing important can end up behind a canopy. */
  const FIRE_A = [-19,-16], FIRE_B = [1,-21], CAMP = [-4.6, 6.2];

  /* Trees. These used to be placed at random, which meant every reload was a
     fresh roll of the dice on whether a canopy sat in front of the drone, the
     person, the tent or a fire. Now the layout is fixed, and every candidate
     is tested against the sightline from the camera to each of those before
     it is allowed to stay. */
  const trunkG = new THREE.CylinderGeometry(0.15,0.25,1.9,6);
  const crownG = new THREE.ConeGeometry(1.45,4.0,7);
  const trunkM = M.matte(0x3a2a22), crownM = new THREE.MeshStandardMaterial({color:0x24401f, roughness:1, flatShading:true});
  const TREES = 130, FAR_TREES = 150, ALL_TREES = TREES + FAR_TREES;
  const trunks = new THREE.InstancedMesh(trunkG, trunkM, ALL_TREES);
  const crowns = new THREE.InstancedMesh(crownG, crownM, ALL_TREES);
  crowns.castShadow = true;

  // a fixed sequence, so the wood looks the same on every visit
  let seed = 20261216 >>> 0;
  const rr = (a,b)=>{ seed = (seed*1664525 + 1013904223) >>> 0; return a + (seed/4294967296)*(b-a); };

  // the camera positions this scene can ever be at, across its whole swing
  const CAMS = [];
  for (let k=-1;k<=1;k+=0.5){
    const az = 0.45 + k*0.30, el = 0.38, D = 33;
    CAMS.push([Math.sin(az)*Math.cos(el)*D, 4.5 + Math.sin(el)*D, -1 + Math.cos(az)*Math.cos(el)*D]);
  }
  // what must stay visible: the two fires, the camp, and the whole search box
  // at both head height and drone height
  const SUBJECTS = [[FIRE_A[0],2.5,FIRE_A[1]], [FIRE_B[0],2.5,FIRE_B[1]], [CAMP[0],1.6,CAMP[1]]];
  for (let bx=-8; bx<=8; bx+=4) for (let bz=-9; bz<=4; bz+=4.3)
    { SUBJECTS.push([bx,1.8,bz]); SUBJECTS.push([bx,7.5,bz]); }

  function blocksAnything(x, z, sc){
    const topY = heightAt(x,z) + 5.6*sc, clearR = 1.45*sc + 1.0;
    for (const C of CAMS){
      if (Math.hypot(C[0]-x, C[2]-z) < 13) return true;       // right in front of the lens
      for (const S of SUBJECTS){
        const dx = S[0]-C[0], dy = S[1]-C[1], dz = S[2]-C[2];
        for (let t=0.04; t<1; t+=0.035){
          const px = C[0]+dx*t, py = C[1]+dy*t, pz = C[2]+dz*t;
          if (py > topY) continue;                            // the ray passes over the canopy
          if (Math.hypot(px-x, pz-z) < clearR) return true;
        }
      }
    }
    return false;
  }

  const d2 = new THREE.Object3D();
  let placed = 0;
  function plant(x, z, sc){
    const h = heightAt(x,z);
    d2.position.set(x, h + 0.95*sc, z); d2.scale.setScalar(sc);
    d2.rotation.set(0, rr(0,6), 0); d2.updateMatrix();
    trunks.setMatrixAt(placed, d2.matrix);
    d2.position.y = h + 3.4*sc; d2.updateMatrix();   // canopy base overlaps the trunk top
    crowns.setMatrixAt(placed, d2.matrix);
    placed++;
  }
  for (let guard=0; guard<9000 && placed<TREES; guard++){
    const x = rr(-48,48), z = rr(-48,48), sc = rr(0.7,1.5);
    if (Math.hypot(x,z) < 11) continue;
    if (blocksAnything(x, z, sc)) continue;
    plant(x, z, sc);
  }
  // A thicker wood further out. Everything that matters sits in front of z=-26,
  // so trees beyond that are always behind the subjects and can never hide one
  // — no sightline test needed, and the distance reads as real forest.
  for (let guard=0; guard<9000 && placed<ALL_TREES; guard++){
    const x = rr(-62,62), z = rr(-62,-28), sc = rr(0.75,1.5);
    if (Math.hypot(x,z) > 66) continue;      // stay well inside the terrain
    plant(x, z, sc);
  }
  trunks.count = crowns.count = placed;
  v.__trees = placed;
  s.add(trunks, crowns); mark(trunks,'cool'); mark(crowns,'cool');

  /* the missing person */
  const person = new THREE.Group(); person.scale.setScalar(1.6); s.add(person);
  const skinM = M.plastic(0xe8bb93, 0.75);
  const coatM = new THREE.MeshStandardMaterial({color:0xff7a12, roughness:0.62, metalness:0.0,
    emissive:0xff4a00, emissiveIntensity:0.22, envMap:ENVMAP, envMapIntensity:0.3});
  const legM = M.plastic(0x23304d, 0.85);
  const torsoGeo = THREE.CapsuleGeometry ? new THREE.CapsuleGeometry(0.22,0.5,4,8)
                                         : new THREE.CylinderGeometry(0.22,0.22,0.74,10);
  const torso = new THREE.Mesh(torsoGeo, coatM);
  torso.position.y = 1.15; torso.castShadow = true; person.add(torso); mark(torso,'hot');
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.17,14,12), skinM);
  head.position.y = 1.62; head.castShadow = true; person.add(head); mark(head,'hot');
  const limbs = [];
  [[-0.14,'leg'],[0.14,'leg']].forEach(([x])=>{
    const l = new THREE.Mesh(new THREE.BoxGeometry(0.13,0.72,0.14), legM);
    l.geometry.translate(0,-0.36,0);
    l.position.set(x,0.82,0); l.castShadow = true; person.add(l); limbs.push(l); mark(l,'warm');
  });
  const arms = [];
  [-0.3,0.3].forEach(x=>{
    const a = new THREE.Mesh(new THREE.BoxGeometry(0.1,0.58,0.1), coatM);
    a.geometry.translate(0,-0.29,0);
    a.position.set(x,1.5,0); person.add(a); arms.push(a); mark(a,'hot');
  });

  /* the drone */
  const drone = new THREE.Group(); drone.scale.setScalar(2.2); s.add(drone);
  const hull = new THREE.Mesh(new THREE.BoxGeometry(0.78,0.22,1.0), M.paint(0x262b36,0.4));
  hull.castShadow = true; drone.add(hull); mark(hull,'warm');
  const rotors = [];
  [[-0.62,-0.62],[0.62,-0.62],[-0.62,0.62],[0.62,0.62]].forEach(([x,z])=>{
    const len = Math.hypot(x,z);
    const a2 = new THREE.Mesh(new THREE.BoxGeometry(0.085,0.06,len), M.paint(0x1d222c,0.5));
    a2.position.set(x/2,0,z/2); a2.lookAt(x,0,z); drone.add(a2); mark(a2,'warm');
    const pod = new THREE.Mesh(new THREE.CylinderGeometry(0.1,0.12,0.14,10), M.paint(0x3a4150,0.45));
    pod.position.set(x,0.03,z); drone.add(pod); mark(pod,'warm');
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.86,0.012,0.07), M.plastic(0x5a6273,0.5));
    blade.position.set(x,0.12,z); drone.add(blade); rotors.push(blade); mark(blade,'warm');
    const blade2 = new THREE.Mesh(new THREE.BoxGeometry(0.07,0.012,0.86), M.plastic(0x5a6273,0.5));
    blade2.position.set(x,0.12,z); drone.add(blade2); rotors.push(blade2); mark(blade2,'warm');
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.05,0.26,0.05), M.paint(0x1d222c,0.6));
    leg.position.set(x*0.7,-0.2,z*0.7); drone.add(leg);
  });
  // gimbal + thermal camera
  const gimbal = new THREE.Group(); gimbal.position.set(0,-0.16,0.26); drone.add(gimbal);
  const gBall = new THREE.Mesh(new THREE.SphereGeometry(0.15,14,12), M.paint(0x15181f,0.3));
  gimbal.add(gBall);
  const gLens = new THREE.Mesh(new THREE.CylinderGeometry(0.07,0.08,0.08,12), M.metal(0x0b0d12,0.12));
  gLens.position.y = -0.14; gimbal.add(gLens);
  const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.045,8,6), M.glow(0xff4d6a, 2.4));
  beacon.position.set(0,0.14,-0.42); drone.add(beacon);

  /* The drone flies about ten metres up. A shadow map gives it a hard, dark
     outline down there, which is wrong: at that distance the penumbra is metres
     wide and the core is almost gone. So it casts nothing, and a soft patch on
     the ground stands in — spreading and fading the higher it goes. */
  drone.traverse(o=>{ if (o.isMesh) o.castShadow = false; });
  const blobC = document.createElement('canvas'); blobC.width = blobC.height = 128;
  {
    const bg = blobC.getContext('2d');
    const grd = bg.createRadialGradient(64,64,0, 64,64,64);
    grd.addColorStop(0,    'rgba(0,0,0,0.85)');
    grd.addColorStop(0.45, 'rgba(0,0,0,0.38)');
    grd.addColorStop(1,    'rgba(0,0,0,0)');
    bg.fillStyle = grd; bg.fillRect(0,0,128,128);
  }
  const droneShadow = new THREE.Mesh(new THREE.PlaneGeometry(1,1),
    new THREE.MeshBasicMaterial({map: new THREE.CanvasTexture(blobC), transparent:true,
                                 opacity:0.1, depthWrite:false}));
  droneShadow.rotation.x = -Math.PI/2; s.add(droneShadow);

  // sensor cone
  const cone = new THREE.Mesh(new THREE.ConeGeometry(1,1,20,1,true),
    new THREE.MeshBasicMaterial({color:0xff85a8, transparent:true, opacity:0.085, depthWrite:false, side:THREE.DoubleSide}));
  s.add(cone);
  const footprint = new THREE.Mesh(new THREE.RingGeometry(0.9,1.05,40),
    new THREE.MeshBasicMaterial({color:0xff85a8, transparent:true, opacity:0.5, side:THREE.DoubleSide, depthWrite:false}));
  footprint.rotation.x = -Math.PI/2; s.add(footprint);

  /* thermal palette */
  const THERM = {
    cold: new THREE.MeshBasicMaterial({color:0x0b1030}),
    cool: new THREE.MeshBasicMaterial({color:0x1a1442}),
    warm: new THREE.MeshBasicMaterial({color:0x8a3a70}),
    hot:  new THREE.MeshBasicMaterial({color:0xfff0a0})
  };
  let thermOn = false;
  function setThermal(on){
    thermOn = on;
    thermal.forEach(m=>{
      if (on){ if (!m.userData.orig) m.userData.orig = m.material; m.material = THERM[m.userData.th]; }
      else if (m.userData.orig) m.material = m.userData.orig;
    });
    s.background = on ? thermBG : dayBG;
    s.fog.color.set(on ? 0x090a18 : 0x44586a);
    rig.hemi.intensity = on ? 0.1 : 0.6;
    rig.key.intensity  = on ? 0.15 : 1.9;
    rig.fill.intensity = on ? 0.05 : 0.4;
    cone.material.color.set(on ? 0xffd27a : 0xff85a8);
    footprint.material.color.set(on ? 0xffd27a : 0xff85a8);
  }

  /* the camp they walked away from, which is why anyone is out here */
  {
    const camp = new THREE.Group();
    const cx = CAMP[0], cz = CAMP[1];
    // ridge pointed at the camera, so the gable end gives it away as a tent
    camp.position.set(cx, heightAt(cx, cz), cz); camp.rotation.y = -1.12;
    camp.scale.setScalar(1.5); s.add(camp);
    const ridge = 1.3, half = 0.82, len = 1.15;
    const slope = Math.hypot(half, ridge), lean = Math.atan2(ridge, half);
    const flyA = M.matte(0xd1430d), flyB = M.matte(0xa83308);
    [[1, lean, flyA], [-1, Math.PI - lean, flyB]].forEach(([sg, rot, mat])=>{
      const panel = new THREE.Mesh(new THREE.BoxGeometry(len*2, 0.025, slope), mat);
      panel.position.set(0, ridge/2, sg*half/2);
      panel.rotation.x = rot;
      panel.castShadow = true; camp.add(panel);
    });
    // the triangular ends, as plain three-vertex geometry
    const triG = new THREE.BufferGeometry();
    triG.setAttribute('position', new THREE.BufferAttribute(new Float32Array([
      0, 0, -half,  0, 0, half,  0, ridge, 0 ]), 3));
    triG.computeVertexNormals();
    const triM = new THREE.MeshStandardMaterial({color:0x7a2d10, roughness:0.9,
                                                 side:THREE.DoubleSide});
    [-1,1].forEach(sg=>{
      const end = new THREE.Mesh(triG, triM);
      end.position.x = sg*len; end.castShadow = true; camp.add(end);
    });
    const ridgePole = new THREE.Mesh(new THREE.CylinderGeometry(0.035,0.035,ridge+0.1,6),
                                     M.metal(0xb9c0cc,0.3));
    ridgePole.position.y = (ridge+0.1)/2; camp.add(ridgePole);
    const guyM = M.matte(0xd9d2c4), UPV = new THREE.Vector3(0,1,0);
    for (let i=0;i<4;i++){                                  // guy lines pegged out
      const ga = Math.PI/4 + i*Math.PI/2;
      const top = new THREE.Vector3(Math.cos(ga)*len*0.8, ridge, 0);
      const peg = new THREE.Vector3(Math.cos(ga)*(len*0.8 + 0.7), 0, Math.sin(ga)*1.55);
      const dir = new THREE.Vector3().subVectors(peg, top);
      const guy = new THREE.Mesh(new THREE.CylinderGeometry(0.014,0.014,dir.length(),4), guyM);
      guy.position.copy(top).addScaledVector(dir, 0.5);
      guy.quaternion.setFromUnitVectors(UPV, dir.clone().normalize());
      camp.add(guy);
    }
    // a pack left outside, and a cold campfire ring
    const pack = new THREE.Mesh(new THREE.BoxGeometry(0.4,0.52,0.3), M.matte(0x37506b));
    pack.position.set(1.05, 0.26, 1.25); pack.rotation.y = 0.5; pack.castShadow = true; camp.add(pack);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.52, 0.09, 6, 14), M.matte(0x5c564e));
    ring.rotation.x = -Math.PI/2; ring.position.set(-1.6, 0.07, 1.6); camp.add(ring);
    const ash = new THREE.Mesh(new THREE.CircleGeometry(0.46, 12), M.matte(0x2b2622));
    ash.rotation.x = -Math.PI/2; ash.position.set(-1.6, 0.05, 1.6); camp.add(ash);
  }

  /* two burning sites in the distance, so the sweep reads as a real callout */
  const fires = [];
  [FIRE_A, FIRE_B].forEach(([fx, fz])=>{
    const grp = new THREE.Group();
    grp.position.set(fx, heightAt(fx, fz), fz); s.add(grp);
    const scorch = new THREE.Mesh(new THREE.CircleGeometry(3.6, 20),
      new THREE.MeshBasicMaterial({color:0x140e0b, transparent:true, opacity:0.75, depthWrite:false}));
    scorch.rotation.x = -Math.PI/2; scorch.position.y = 0.15; grp.add(scorch);
    const flames = [];
    for (let i=0;i<4;i++){
      const h = 4.6 - i*0.7;
      const fl = new THREE.Mesh(new THREE.ConeGeometry(1.45 - i*0.22, h, 7),
        new THREE.MeshBasicMaterial({color: i%2 ? 0xff4208 : 0xffaa1c,
          transparent:true, opacity:0.95, depthWrite:false, fog:false}));
      fl.position.set(rnd(-0.8,0.8), h/2 + 0.1, rnd(-0.8,0.8));
      grp.add(fl); flames.push({m:fl, h});
    }
    const glow = new THREE.PointLight(0xff8a2a, 3.0, 34, 2);
    glow.position.y = 2.4; grp.add(glow);
    const SM = 34, spos = new Float32Array(SM*3), life = [];
    for (let i=0;i<SM;i++) life.push(Math.random());
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(spos,3));
    const smoke = new THREE.Points(sg, new THREE.PointsMaterial({map:dotTexture(),
      color:0x74737c, size:5.4, transparent:true, opacity:0.42, depthWrite:false, sizeAttenuation:true}));
    grp.add(smoke);
    fires.push({flames, glow, sg, life, smoke, seed: Math.random()*9});
  });

  /* flight script */
  let phase = 'search', pt = 0, lock = 0;
  const dronePos = new THREE.Vector3(-6.5, 10, -7.5);
  const look = new THREE.Vector3();
  const elState = $('dr-state'), elAlt = $('dr-alt'), elNote = $('dr-note'), ret = $('dr-ret'), rtxt = $('dr-rtxt');
  $('dr-therm').addEventListener('click', e=>{ setThermal(!thermOn); e.target.classList.toggle('on', thermOn); });
  $('dr-reset').addEventListener('click', ()=>{ phase='search'; pt=0; lock=0; dronePos.set(-6.5,10,-7.5); });

  const SEARCH = [[-6.5,-7.5],[6.5,-7.5],[6.5,-2.5],[-6.5,-2.5],[-6.5,2.5],[6.5,2.5]];
  let leg = 0;

  v.update = (t, dt)=>{
    /* person walks */
    const wx = Math.sin(t*0.1)*4.6 + Math.sin(t*0.037)*2.2;
    const wz = Math.cos(t*0.082)*4.0 + 0.5;
    const px = wx, pz = wz, py = heightAt(wx,wz);
    const dx = Math.cos(t*0.1)*0.46, dz = -Math.sin(t*0.082)*0.33;
    person.position.set(px, py, pz);
    person.rotation.y = dampAngle(person.rotation.y, Math.atan2(dx, dz), 3, dt);
    const gait = Math.sin(t*4.4);
    limbs[0].rotation.x =  gait*0.5; limbs[1].rotation.x = -gait*0.5;
    arms[0].rotation.x  = -gait*0.4; arms[1].rotation.x  =  gait*0.4;
    person.position.y += Math.abs(Math.sin(t*4.4))*0.04;

    /* drone */
    pt += dt;
    rotors.forEach((r,i)=> r.rotation.y += dt*(i%2?48:-48));
    let tx, ty, tz, lookAt;
    if (phase === 'search'){
      const a = SEARCH[leg], b = SEARCH[(leg+1)%SEARCH.length];
      const segT = Math.min(1, pt/3.4);
      tx = lerp(a[0], b[0], ease(segT)); tz = lerp(a[1], b[1], ease(segT)); ty = 10.5;
      if (segT >= 1){ leg = (leg+1)%SEARCH.length; pt = 0; }
      // sweeping gaze
      look.set(tx + Math.sin(t*0.9)*2.5, heightAt(tx,tz), tz + Math.cos(t*0.7)*2.5);
      // detect when the sensor footprint lands near the person
      if (Math.hypot(dronePos.x-px, dronePos.z-pz) < 5.5 && t > 6){ phase = 'acquire'; pt = 0; }
    } else if (phase === 'acquire'){
      tx = lerp(dronePos.x, px, 0.04); tz = lerp(dronePos.z, pz, 0.04); ty = lerp(dronePos.y, 7, 0.03);
      look.set(px, py+1, pz);
      lock = Math.min(1, lock + dt*1.6);
      if (pt > 3.2){ phase = 'track'; pt = 0; }
    } else {
      tx = px - Math.sin(t*0.5)*2.2; tz = pz - Math.cos(t*0.5)*2.2; ty = heightAt(px,pz) + 5.2;
      look.set(px, py+1, pz);
      lock = 1;
      if (pt > 16){ phase = 'search'; pt = 0; lock = 0; leg = (leg+2)%SEARCH.length; }
    }
    dronePos.x = damp(dronePos.x, tx, 1.6, dt);
    dronePos.y = damp(dronePos.y, ty, 1.4, dt);
    dronePos.z = damp(dronePos.z, tz, 1.6, dt);
    drone.position.copy(dronePos);
    drone.position.y += Math.sin(t*2.2)*0.1;

    // the sun is up and off to one side, so the patch sits offset from straight down
    const shX = drone.position.x - drone.position.y*0.26;
    const shZ = drone.position.z - drone.position.y*0.26;
    const shGy = heightAt(shX, shZ);
    const alt = Math.max(0.5, drone.position.y - shGy);
    droneShadow.position.set(shX, shGy + 0.25, shZ);
    const spread = 1.8 + alt*0.42;
    droneShadow.scale.set(spread, spread, 1);
    droneShadow.material.opacity = clamp(0.26 - alt*0.019, 0.025, 0.26);
    drone.rotation.z = damp(drone.rotation.z, clamp((tx-dronePos.x)*0.06,-0.3,0.3), 3, dt);
    drone.rotation.x = damp(drone.rotation.x, clamp((tz-dronePos.z)*0.06,-0.3,0.3), 3, dt);
    drone.rotation.y = dampAngle(drone.rotation.y, Math.atan2(look.x-dronePos.x, look.z-dronePos.z), 2, dt);
    gimbal.lookAt(look);
    beacon.material.emissiveIntensity = (Math.sin(t*6)>0.6) ? 4 : 0.2;

    // sensor footprint on the ground
    const gy = heightAt(look.x, look.z);
    const h = Math.max(1, dronePos.y - gy);
    const rad = h*0.42;
    cone.position.set((dronePos.x+look.x)/2, (dronePos.y+gy)/2, (dronePos.z+look.z)/2);
    cone.scale.set(rad, h, rad);
    cone.lookAt(dronePos.x, dronePos.y, dronePos.z);
    cone.rotateX(Math.PI/2);
    footprint.position.set(look.x, gy+0.12, look.z);
    footprint.scale.setScalar(rad*(phase==='search'?1:0.55) * (1 + Math.sin(t*3)*0.03));

    // fires
    fires.forEach(f=>{
      f.flames.forEach((fl,i)=>{
        fl.m.scale.set(0.85 + Math.sin(t*(6+i*2)+f.seed+i)*0.18,
                       0.8 + Math.sin(t*(8+i)+f.seed)*0.3, 1);
        fl.m.material.opacity = 0.78 + Math.sin(t*(9+i*1.7)+i)*0.2;
      });
      f.glow.intensity = 1.7 + Math.sin(t*7 + f.seed)*0.7;
      const arr = f.sg.attributes.position.array;
      for (let i=0;i<f.life.length;i++){
        f.life[i] += dt*0.16;
        if (f.life[i] > 1) f.life[i] -= 1;
        const L = f.life[i];
        arr[i*3]   = Math.sin(L*5.5 + i)*3.2*L;
        arr[i*3+1] = 3.0 + L*18;
        arr[i*3+2] = Math.cos(L*4.5 + i*1.3)*2.8*L;
      }
      f.sg.attributes.position.needsUpdate = true;
      f.smoke.material.opacity = thermOn ? 0.16 : 0.4;
    });

    // HUD
    if (elAlt) elAlt.textContent = 'ALT ' + (dronePos.y - gy).toFixed(1) + ' m';
    if (elState){
      const txt = phase==='search' ? 'SEARCHING' : phase==='acquire' ? 'TARGET ACQUIRED' : 'TRACKING';
      if (elState.dataset.v !== txt){
        elState.dataset.v = txt;
        elState.innerHTML = '<span class="dot"></span>' + txt;
      }
    }
    if (elNote) elNote.textContent = phase==='search'
      ? 'lawnmower sweep · leg ' + (leg+1) + '/' + SEARCH.length
      : 'geolocated ' + px.toFixed(1) + ' E, ' + pz.toFixed(1) + ' N';
    if (ret){
      if (lock > 0.2 && v.visible){
        const p = toScreen(v, new THREE.Vector3(px, py+1.1, pz));
        if (!p.behind){
          ret.style.transform = `translate(${p.x}px,${p.y}px) scale(${lerp(1.8,1,lock)})`;
          ret.classList.add('on');
          if (rtxt) rtxt.textContent = (phase==='acquire'?'LOCKING ':'TRACKING ') + Math.round(lock*100) + '%';
        } else ret.classList.remove('on');
      } else ret.classList.remove('on');
    }
  };
}

/* =====================================================================
   03 — SAXION : two SO-101 arms folding a cloth (verlet sim)
   ===================================================================== */
function so101(flip){
  const g = new THREE.Group();
  const shellM = M.plastic(0x23262e, 0.55), trimM = M.plastic(0xe9ecf2, 0.5), accM = M.paint(0xff7a3c, 0.4);
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.21,0.24,0.07,24), shellM);
  base.position.y = 0.035; base.castShadow = true; g.add(base);
  const yaw = new THREE.Group(); yaw.position.y = 0.07; g.add(yaw);
  const hipA = new THREE.Mesh(new THREE.CylinderGeometry(0.11,0.11,0.17,18), trimM);
  hipA.rotation.z = Math.PI/2; hipA.position.y = 0.13; yaw.add(hipA);
  const hipB = new THREE.Mesh(new THREE.BoxGeometry(0.2,0.2,0.16), shellM);
  hipB.position.y = 0.07; yaw.add(hipB);

  const L1 = 0.70, L2 = 0.62;
  const shoulder = new THREE.Group(); shoulder.position.y = 0.13; yaw.add(shoulder);
  const upper = new THREE.Mesh(new THREE.BoxGeometry(0.13,0.13,L1), shellM);
  upper.position.z = L1/2; upper.castShadow = true; shoulder.add(upper);
  const upperTrim = new THREE.Mesh(new THREE.BoxGeometry(0.145,0.05,L1*0.62), trimM);
  upperTrim.position.set(0,0.055,L1/2); shoulder.add(upperTrim);

  const elbow = new THREE.Group(); elbow.position.z = L1; shoulder.add(elbow);
  const eJoint = new THREE.Mesh(new THREE.CylinderGeometry(0.085,0.085,0.15,16), accM);
  eJoint.rotation.z = Math.PI/2; elbow.add(eJoint);
  const fore = new THREE.Mesh(new THREE.BoxGeometry(0.11,0.11,L2), shellM);
  fore.position.z = L2/2; fore.castShadow = true; elbow.add(fore);

  const wrist = new THREE.Group(); wrist.position.z = L2; elbow.add(wrist);
  const wJoint = new THREE.Mesh(new THREE.CylinderGeometry(0.07,0.07,0.12,14), trimM);
  wJoint.rotation.z = Math.PI/2; wrist.add(wJoint);
  const palm = new THREE.Mesh(new THREE.BoxGeometry(0.1,0.1,0.1), shellM);
  palm.position.z = 0.08; wrist.add(palm);
  const fingers = [];
  [-1,1].forEach(sgn=>{
    const f = new THREE.Mesh(new THREE.BoxGeometry(0.028,0.075,0.16), trimM);
    f.position.set(sgn*0.05, 0, 0.19); wrist.add(f); fingers.push({mesh:f, sgn});
  });
  // wrist camera — what the policy actually sees from the hand
  const wcBody = new THREE.Mesh(new THREE.BoxGeometry(0.085,0.07,0.1), M.paint(0x15181f,0.4));
  wcBody.position.set(0, 0.1, 0.1); wrist.add(wcBody);
  const wcLens = new THREE.Mesh(new THREE.CylinderGeometry(0.026,0.031,0.035,10), M.metal(0x0a0c11,0.1));
  wcLens.rotation.x = Math.PI/2; wcLens.position.set(0, 0.1, 0.168); wrist.add(wcLens);
  const wcLed = new THREE.Mesh(new THREE.SphereGeometry(0.009,6,6), M.glow(0x74ff9a,2.4));
  wcLed.position.set(0.036, 0.128, 0.12); wrist.add(wcLed);

  const tip = new THREE.Object3D(); tip.position.z = 0.285; wrist.add(tip);
  const camMount = new THREE.Object3D();      // where the wrist camera looks from
  camMount.position.set(0, 0.1, 0.17); wrist.add(camMount);


  const api = {
    group:g, tip, camMount, L1, L2, H0:0.20,
    want:{yaw:0, a:0.9, b:-1.6, grip:1},
    solve(target){
      const loc = g.worldToLocal(target.clone());
      const k = ik2(L1, L2 + 0.285, Math.hypot(loc.x, loc.z), loc.y - api.H0);
      return {yaw: Math.atan2(loc.x, loc.z), a: k.a, b: k.b};
    },
    set(target){
      const j = api.solve(target);
      api.want.yaw = j.yaw; api.want.a = j.a; api.want.b = j.b;
    },
    step(dt, rate){
      const r = rate || 4;
      yaw.rotation.y = damp(yaw.rotation.y, api.want.yaw, r, dt);
      shoulder.rotation.x = damp(shoulder.rotation.x, -api.want.a, r, dt);
      elbow.rotation.x = damp(elbow.rotation.x, -api.want.b, r, dt);
      fingers.forEach(f=>{
        const open = lerp(0.018, 0.058, api.want.grip);
        f.mesh.position.x = damp(f.mesh.position.x, f.sgn*open, 10, dt);
      });
    }
  };
  return api;
}

function buildFold(v){
  const s = v.scene;
  // the cloth changes shape every frame, so its shadow has to be redrawn every
  // frame too — measured at 0.3 ms on this scene, which is nothing
  v.liveShadows = 1;
  s.background = vGradient([[0,'#aeb6c0'],[0.55,'#c2c8cf'],[1,'#d2d6da']]);
  studio(s, {keyPos:[3,5,3], keyColor:0xffffff, keyI:1.55, sky:0xcddcf7, ground:0x262a33,
             hemi:0.42, fillColor:0xa8bfe8, fillI:0.38, shadowSize:4, shadowFar:20});
  v.target.set(0.3,1.05,-0.05); v.dist = 8.2; v.az = 0.165; v.elev = 0.201; v.swing = 0.22;

  /* bench */
  const TY = 0.52;
  const top = new THREE.Mesh(new THREE.BoxGeometry(3.1,0.07,1.9), M.plastic(0xcbd1dc, 0.55));
  top.position.y = TY - 0.035; top.receiveShadow = true; top.castShadow = true; s.add(top);
  const edge = new THREE.Mesh(new THREE.BoxGeometry(3.14,0.02,1.94), M.metal(0x8f97a8,0.3));
  edge.position.y = TY - 0.072; s.add(edge);
  [[-1.4,-0.8],[1.4,-0.8],[-1.4,0.8],[1.4,0.8]].forEach(([x,z])=>{
    const l = new THREE.Mesh(new THREE.BoxGeometry(0.07,TY-0.08,0.07), M.metal(0x6a7284,0.4));
    l.position.set(x,(TY-0.08)/2,z); s.add(l);
  });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(16,16),
    new THREE.MeshStandardMaterial({map: labFloorTexture(), roughness:0.38, metalness:0.06,
                                    envMap:ENVMAP, envMapIntensity:0.45}));
  floor.rotation.x = -Math.PI/2; floor.receiveShadow = true; s.add(floor);
  [[0, 2.36, 4.8, 0.06], [-2.4, 0, 0.06, 4.8], [2.4, 0, 0.06, 4.8]].forEach(([bx,bz,bw,bd])=>{
    const st = new THREE.Mesh(new THREE.PlaneGeometry(bw,bd), M.matte(0xd8b23a));
    st.rotation.x = -Math.PI/2; st.position.set(bx, 0.004, bz); s.add(st);   // cell floor marking
  });

  /* ---------------- the room it all stands in ---------------- */
  const RW = 13, RD = 12, RH = 3.3;
  const wallM = M.plastic(0xa9aba4, 0.92), dadoM = M.plastic(0x46505e, 0.85);
  function wall(w, x, z, ry){
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, RH), wallM);
    m.position.set(x, RH/2, z); m.rotation.y = ry; m.receiveShadow = true; s.add(m);
    const d = new THREE.Mesh(new THREE.PlaneGeometry(w, 0.75), dadoM);
    d.position.set(x + Math.sin(ry)*0.005, 0.375, z + Math.cos(ry)*0.005);
    d.rotation.y = ry; s.add(d);
  }
  wall(RW, 0, -RD/2, 0);
  wall(RD, -RW/2, 0, Math.PI/2);
  wall(RD,  RW/2, 0, -Math.PI/2);
  // a painted band so the walls are not one flat tone
  [[RW, 0, -RD/2 + 0.01, 0], [RD, -RW/2 + 0.01, 0, Math.PI/2], [RD, RW/2 - 0.01, 0, -Math.PI/2]]
    .forEach(([w, bx, bz, ry])=>{
      const band = new THREE.Mesh(new THREE.PlaneGeometry(w, 0.13), M.plastic(0x2f6f78, 0.6));
      band.position.set(bx, 1.5, bz); band.rotation.y = ry; s.add(band);
    });
  const ceil = new THREE.Mesh(new THREE.PlaneGeometry(RW, RD), M.matte(0xc8cbc4));
  ceil.rotation.x = Math.PI/2; ceil.position.y = RH; s.add(ceil);

  for (let gx=-1; gx<=1; gx++) for (let gz=-1; gz<=1; gz++){
    const px = gx*3.6, pz = gz*3.4;
    const trim = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 0.8), M.matte(0x9aa2b0));
    trim.rotation.x = Math.PI/2; trim.position.set(px, RH-0.02, pz); s.add(trim);
    const panel = new THREE.Mesh(new THREE.PlaneGeometry(2.0, 0.62),
      new THREE.MeshBasicMaterial({color:0xf2f7ff}));
    panel.rotation.x = Math.PI/2; panel.position.set(px, RH-0.012, pz); s.add(panel);
    if (gz >= 0){
      const pl = new THREE.PointLight(0xdfeaff, 0.3, 11, 2);
      pl.position.set(px, RH-0.4, pz); s.add(pl);
    }
  }
  [[-RW/2+0.04, -3.2, Math.PI/2], [RW/2-0.04, -3.6, -Math.PI/2]].forEach(([bx,bz,ry])=>{
    const board = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 1.3), M.matte(0x30465e));
    board.position.set(bx, 1.5, bz); board.rotation.y = ry; s.add(board);
  });
  const rack = new THREE.Group(); rack.position.set(-4.9, 0, -4.6); s.add(rack);
  const rackBox = new THREE.Mesh(new THREE.BoxGeometry(0.78,1.9,0.78), M.plastic(0x2b303b,0.6));
  rackBox.position.y = 0.95; rackBox.castShadow = true; rack.add(rackBox);
  for (let i=0;i<7;i++){
    const u = new THREE.Mesh(new THREE.BoxGeometry(0.72,0.17,0.04), M.metal(0x6d7585,0.4));
    u.position.set(0, 0.35 + i*0.22, 0.4); rack.add(u);
    const led = new THREE.Mesh(new THREE.SphereGeometry(0.018,6,6),
      M.glow(i%3 ? 0x5effa0 : 0xffc24a, 2.2));
    led.position.set(0.27, 0.35 + i*0.22, 0.43); rack.add(led);
  }

  /* ---------------- a workbench between the cabinet and the window ---------------- */
  const desk = new THREE.Group(); desk.position.set(-3.45, 0, -5.25);
  desk.rotation.y = 0.1; s.add(desk);
  const dtop = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.055, 0.8), M.plastic(0x9c6f44, 0.72));
  dtop.position.y = 0.76; dtop.castShadow = true; dtop.receiveShadow = true; desk.add(dtop);
  [[-0.95,-0.33],[0.95,-0.33],[-0.95,0.33],[0.95,0.33]].forEach(([lx,lz])=>{
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.06,0.73,0.06), M.metal(0x4f5664,0.4));
    leg.position.set(lx, 0.365, lz); leg.castShadow = true; desk.add(leg);
  });
  const shelf = new THREE.Mesh(new THREE.BoxGeometry(2.0,0.03,0.62), M.plastic(0x6a7280,0.7));
  shelf.position.y = 0.3; desk.add(shelf);
  [[-0.62,0x2f7ad6],[-0.12,0xd8752f],[0.38,0x3f9e62]].forEach(([bx,col])=>{
    const bin = new THREE.Mesh(new THREE.BoxGeometry(0.42,0.2,0.48), M.plastic(col,0.6));
    bin.position.set(bx, 0.42, 0); bin.castShadow = true; desk.add(bin);
  });
  const mStand = new THREE.Mesh(new THREE.BoxGeometry(0.24,0.03,0.18), M.metal(0x3c424e,0.4));
  mStand.position.set(-0.12, 0.80, -0.24); desk.add(mStand);
  const mPost = new THREE.Mesh(new THREE.BoxGeometry(0.05,0.22,0.05), M.metal(0x3c424e,0.4));
  mPost.position.set(-0.12, 0.92, -0.24); desk.add(mPost);
  const mBez = new THREE.Mesh(new THREE.BoxGeometry(0.76,0.46,0.03), M.plastic(0x1a1d23,0.45));
  mBez.position.set(-0.12, 1.24, -0.24); mBez.castShadow = true; desk.add(mBez);
  const mScr = new THREE.Mesh(new THREE.PlaneGeometry(0.71,0.41),
    new THREE.MeshBasicMaterial({map: deskScreenTexture()}));
  mScr.position.set(-0.12, 1.24, -0.221); desk.add(mScr);
  const kb = new THREE.Mesh(new THREE.BoxGeometry(0.46,0.016,0.16), M.plastic(0x23262d,0.6));
  kb.position.set(-0.12, 0.794, 0.07); kb.castShadow = true; desk.add(kb);
  const keys = new THREE.Mesh(new THREE.PlaneGeometry(0.43,0.14),
    new THREE.MeshBasicMaterial({map: keyboardTexture()}));
  keys.rotation.x = -Math.PI/2; keys.position.set(-0.12, 0.803, 0.07); desk.add(keys);
  const mouse = new THREE.Mesh(new THREE.SphereGeometry(0.038, 10, 8), M.plastic(0x2b2f37,0.5));
  mouse.scale.set(0.78, 0.42, 1.15); mouse.position.set(0.21, 0.795, 0.08);
  mouse.castShadow = true; desk.add(mouse);
  const mug = new THREE.Mesh(new THREE.CylinderGeometry(0.036,0.032,0.088,12), M.plastic(0xd8552f,0.5));
  mug.position.set(0.52, 0.81, -0.06); mug.castShadow = true; desk.add(mug);
  const notes = new THREE.Mesh(new THREE.BoxGeometry(0.24,0.012,0.17), M.matte(0xe8e2d2));
  notes.position.set(0.66, 0.793, 0.1); notes.rotation.y = 0.22; desk.add(notes);
  // pegboard and tools above it
  const peg = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 0.78), M.plastic(0x4a5f6b, 0.85));
  peg.position.set(-3.45, 1.62, -RD/2 + 0.05); s.add(peg);
  [[-0.5,0.18,0xffc24a],[-0.18,0.12,0xd8552f],[0.16,0.2,0x7fd8ff],[0.48,0.14,0x6fe08a]]
    .forEach(([tx,th,col],i)=>{
      const tool = new THREE.Mesh(new THREE.BoxGeometry(0.05, th, 0.05), M.plastic(col, 0.5));
      tool.position.set(-3.45 + tx, 1.72 - (i%2)*0.3, -RD/2 + 0.09); s.add(tool);
    });

  /* ---------------- odds and ends that stop it reading all grey ---------------- */
  const ext = new THREE.Mesh(new THREE.CylinderGeometry(0.075,0.075,0.44,12), M.plastic(0xc0392b,0.4));
  ext.position.set(-2.6, 0.24, -RD/2 + 0.2); ext.castShadow = true; s.add(ext);
  const extTop = new THREE.Mesh(new THREE.CylinderGeometry(0.035,0.055,0.1,10), M.metal(0x2b2f37,0.4));
  extTop.position.set(-2.6, 0.5, -RD/2 + 0.2); s.add(extTop);
  // cable trunking along the base of the back wall
  const trunk = new THREE.Mesh(new THREE.BoxGeometry(RW-0.4, 0.1, 0.1), M.plastic(0xd8a23a, 0.6));
  trunk.position.set(0, 0.05, -RD/2 + 0.08); s.add(trunk);
  // a plant, because every lab has one
  const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.17,0.13,0.26,12), M.plastic(0xb0603a,0.6));
  pot.position.set(4.9, 0.13, -3.9); pot.castShadow = true; s.add(pot);
  for (let i=0;i<7;i++){
    const a = (i/7)*Math.PI*2;
    const leaf = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.5, 5), M.matte(0x3f7a44));
    leaf.position.set(4.9 + Math.cos(a)*0.1, 0.45 + (i%2)*0.1, -3.9 + Math.sin(a)*0.1);
    leaf.rotation.set(Math.cos(a)*0.4, a, Math.sin(a)*0.4);
    leaf.castShadow = true; s.add(leaf);
  }
  // a stack of blue totes by the right wall
  [0,1,2].forEach(k=>{
    const tote = new THREE.Mesh(new THREE.BoxGeometry(0.62,0.3,0.46), M.plastic(k%2?0x2f6fb8:0x3b82cc, 0.6));
    tote.position.set(4.35, 0.16 + k*0.31, -4.3); tote.rotation.y = 0.1*k;
    tote.castShadow = true; s.add(tote);
  });

  /* ---------------- the rest of the lab's hardware, all parked ---------------- */
  const shell = M.plastic(0xe6e9ee, 0.42), carbon = M.plastic(0x272b33, 0.55);
  const jointM = M.metal(0x9aa3b4, 0.3), accent = M.paint(0x2f7ad6, 0.35);
  const sprayY = M.paint(0xf0c021, 0.42);

  function humanoid(px, pz, ry){                         // a G1-class humanoid, standing
    const g = new THREE.Group(); g.position.set(px,0,pz); g.rotation.y = ry; s.add(g);
    [-1,1].forEach(sg=>{
      const foot = new THREE.Mesh(new THREE.BoxGeometry(0.13,0.045,0.26), carbon);
      foot.position.set(sg*0.11, 0.022, 0.02); foot.castShadow = true; g.add(foot);
      const shin = new THREE.Mesh(new THREE.CylinderGeometry(0.047,0.055,0.37,10), shell);
      shin.position.set(sg*0.11, 0.24, 0); shin.castShadow = true; g.add(shin);
      const knee = new THREE.Mesh(new THREE.SphereGeometry(0.055,10,8), jointM);
      knee.position.set(sg*0.11, 0.44, 0); g.add(knee);
      const thigh = new THREE.Mesh(new THREE.CylinderGeometry(0.058,0.05,0.36,10), shell);
      thigh.position.set(sg*0.11, 0.63, 0); thigh.castShadow = true; g.add(thigh);
      const hip = new THREE.Mesh(new THREE.SphereGeometry(0.06,10,8), jointM);
      hip.position.set(sg*0.11, 0.81, 0); g.add(hip);
    });
    const pelvis = new THREE.Mesh(new THREE.BoxGeometry(0.28,0.14,0.17), carbon);
    pelvis.position.y = 0.86; pelvis.castShadow = true; g.add(pelvis);
    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.33,0.42,0.21), shell);
    torso.position.y = 1.14; torso.castShadow = true; g.add(torso);
    const chest = new THREE.Mesh(new THREE.BoxGeometry(0.2,0.12,0.03), accent);
    chest.position.set(0, 1.2, 0.11); g.add(chest);
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.035,0.035,0.07,8), jointM);
    neck.position.y = 1.39; g.add(neck);
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.19,0.15,0.17), carbon);
    head.position.y = 1.5; head.castShadow = true; g.add(head);
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.15,0.05,0.02), M.glow(0x3ba3ff, 1.2));
    visor.position.set(0, 1.51, 0.09); g.add(visor);
    [-1,1].forEach(sg=>{
      const sh = new THREE.Mesh(new THREE.SphereGeometry(0.055,10,8), jointM);
      sh.position.set(sg*0.2, 1.3, 0); g.add(sh);
      const up = new THREE.Mesh(new THREE.CylinderGeometry(0.042,0.038,0.28,10), shell);
      up.position.set(sg*0.21, 1.15, 0.01); up.rotation.z = sg*0.07; up.castShadow = true; g.add(up);
      const el = new THREE.Mesh(new THREE.SphereGeometry(0.044,10,8), jointM);
      el.position.set(sg*0.23, 1.0, 0.01); g.add(el);
      const lo = new THREE.Mesh(new THREE.CylinderGeometry(0.035,0.03,0.26,10), shell);
      lo.position.set(sg*0.235, 0.86, 0.03); lo.rotation.x = -0.12; lo.castShadow = true; g.add(lo);
      const hand = new THREE.Mesh(new THREE.BoxGeometry(0.06,0.1,0.045), carbon);
      hand.position.set(sg*0.24, 0.71, 0.05); g.add(hand);
    });
    return g;
  }

  function quadruped(px, pz, ry){                        // a yellow inspection dog
    const g = new THREE.Group(); g.position.set(px,0,pz); g.rotation.y = ry; s.add(g);
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.34,0.19,0.78), sprayY);
    body.position.y = 0.53; body.castShadow = true; g.add(body);
    const spine = new THREE.Mesh(new THREE.BoxGeometry(0.26,0.06,0.6), carbon);
    spine.position.y = 0.64; g.add(spine);
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.2,0.14,0.16), sprayY);
    head.position.set(0, 0.54, 0.44); head.castShadow = true; g.add(head);
    const face = new THREE.Mesh(new THREE.BoxGeometry(0.15,0.08,0.02), M.paint(0x16181d,0.3));
    face.position.set(0, 0.55, 0.525); g.add(face);
    [[-1,1],[1,1],[-1,-1],[1,-1]].forEach(([sx,sz])=>{
      const hipJ = new THREE.Mesh(new THREE.SphereGeometry(0.058,10,8), carbon);
      hipJ.position.set(sx*0.19, 0.53, sz*0.3); g.add(hipJ);
      const upper = new THREE.Mesh(new THREE.BoxGeometry(0.055,0.26,0.075), carbon);
      upper.position.set(sx*0.21, 0.4, sz*0.3 - sz*0.03);
      upper.rotation.x = sz*0.3; upper.castShadow = true; g.add(upper);
      const lower = new THREE.Mesh(new THREE.BoxGeometry(0.04,0.3,0.05), M.plastic(0x3a3f49,0.6));
      lower.position.set(sx*0.21, 0.16, sz*0.3 + sz*0.04);
      lower.rotation.x = -sz*0.26; lower.castShadow = true; g.add(lower);
      const foot = new THREE.Mesh(new THREE.SphereGeometry(0.032,8,6), M.rubber(0x15171c));
      foot.position.set(sx*0.21, 0.03, sz*0.34); g.add(foot);
    });
    return g;
  }

  function turtlebot(px, pz, ry, waffle){                // Waffle is square, Burger is round
    const g = new THREE.Group(); g.position.set(px,0,pz); g.rotation.y = ry; s.add(g);
    const plateG = waffle ? new THREE.BoxGeometry(0.28,0.012,0.28)
                          : new THREE.CylinderGeometry(0.098,0.098,0.012,18);
    const baseG  = waffle ? new THREE.BoxGeometry(0.3,0.05,0.3)
                          : new THREE.CylinderGeometry(0.105,0.105,0.05,18);
    const base = new THREE.Mesh(baseG, M.plastic(0x23262d, 0.6));
    base.position.y = 0.075; base.castShadow = true; g.add(base);
    [-1,1].forEach(sg=>{
      const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.033,0.033,0.018,12), M.rubber(0x15171c));
      wheel.rotation.z = Math.PI/2; wheel.position.set(sg*(waffle?0.155:0.11), 0.033, 0); g.add(wheel);
    });
    const nLayers = waffle ? 3 : 4;
    for (let i=0;i<nLayers;i++){
      const pl = new THREE.Mesh(plateG, M.plastic(0x30343d, 0.6));
      pl.position.y = 0.12 + i*0.072; pl.castShadow = true; g.add(pl);
      for (let k=0;k<4;k++){
        const r = waffle ? 0.12 : 0.082, a = Math.PI/4 + k*Math.PI/2;
        const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.006,0.006,0.072,6), jointM);
        rod.position.set(Math.cos(a)*r, 0.156 + i*0.072, Math.sin(a)*r); g.add(rod);
      }
    }
    const lidarY = 0.12 + nLayers*0.072;
    const lidar = new THREE.Mesh(new THREE.CylinderGeometry(0.038,0.042,0.055,14), M.plastic(0x1b1e24,0.5));
    lidar.position.y = lidarY + 0.03; lidar.castShadow = true; g.add(lidar);
    const spin = new THREE.Mesh(new THREE.CylinderGeometry(0.034,0.034,0.016,14), M.metal(0x8d94a4,0.25));
    spin.position.y = lidarY + 0.062; g.add(spin);
    if (waffle){
      const cam = new THREE.Mesh(new THREE.BoxGeometry(0.11,0.028,0.022), carbon);
      cam.position.set(0, lidarY - 0.04, 0.14); g.add(cam);
    }
    return g;
  }

  humanoid(-2.95, -1.75,  0.5);
  humanoid( 1.95, -3.75, -0.34);
  quadruped(-3.05, -3.35,  0.4);
  quadruped(-1.75, -3.15,  0.26);
  quadruped( 0.35, -3.45, -0.1);
  turtlebot(-2.55,  0.95,  0.7, true);
  turtlebot( 3.45, -0.85, -0.85, false);

  /* ---------------- overhead camera rig ---------------- */
  const railM = M.metal(0x7b8498, 0.35);
  [-1.2, 1.2].forEach(x=>{
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.06,1.5,0.06), railM);
    post.position.set(x, TY + 0.75, -0.78); post.castShadow = true; s.add(post);
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.16,0.03,0.16), railM);
    foot.position.set(x, TY + 0.015, -0.78); s.add(foot);
  });
  const xbar = new THREE.Mesh(new THREE.BoxGeometry(2.46,0.06,0.06), railM);
  xbar.position.set(0, TY + 1.5, -0.78); s.add(xbar);
  const boom = new THREE.Mesh(new THREE.BoxGeometry(0.055,0.055,0.88), railM);
  boom.position.set(0, TY + 1.5, -0.34); s.add(boom);
  const oCam = new THREE.Mesh(new THREE.BoxGeometry(0.21,0.16,0.21), M.paint(0x15181f,0.4));
  oCam.position.set(0, TY + 1.44, 0.06); oCam.castShadow = true; s.add(oCam);
  const oLens = new THREE.Mesh(new THREE.CylinderGeometry(0.055,0.068,0.07,14), M.metal(0x0a0c11,0.1));
  oLens.position.set(0, TY + 1.33, 0.06); s.add(oLens);
  const oLed = new THREE.Mesh(new THREE.SphereGeometry(0.016,8,6), M.glow(0x74ff9a,2.4));
  oLed.position.set(0.085, TY + 1.5, 0.06); s.add(oLed);

  /* ---------------- the monitor beside the bench ----------------
     Three real camera feeds, rendered off-screen each frame from cameras that
     actually sit on the gantry and on both wrists, plus a joint-trace strip
     drawn on a canvas. Nothing here is a mock-up of a screenshot. */
  const FW = 320, FH = 180;
  const feeds = [];
  function makeFeed(label){
    const rt = new THREE.WebGLRenderTarget(FW, FH, {
      minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: true });
    const cam = new THREE.PerspectiveCamera(58, FW/FH, 0.03, 60);
    const f = {rt, cam, label};
    feeds.push(f); return f;
  }
  const feedTop   = makeFeed('top');
  const feedLeft  = makeFeed('wrist L');
  const feedRight = makeFeed('wrist R');
  // the gantry camera looks straight down the bench
  feedTop.cam.position.set(0, TY + 1.26, 0.06);
  feedTop.cam.up.set(0, 0, -1);
  feedTop.cam.lookAt(0, TY, 0.06);

  // joint traces, drawn on a canvas and refreshed as the arms move
  const sigC = document.createElement('canvas'); sigC.width = 640; sigC.height = 200;
  const sigG = sigC.getContext('2d');
  const sigTex = new THREE.CanvasTexture(sigC);
  const TRACES = [['#ff6b6b','shoulder_pan'],['#6fe08a','shoulder_lift'],['#5fb8ff','elbow_flex'],
                  ['#f07ce0','wrist_flex'],['#ffd166','wrist_roll'],['#8ad6d0','gripper']];
  const hist = TRACES.map(()=> new Array(150).fill(0.5));
  let sigT = 0;
  function drawSignals(){
    sigG.fillStyle = '#0d1016'; sigG.fillRect(0,0,640,200);
    sigG.strokeStyle = 'rgba(150,170,200,0.12)'; sigG.lineWidth = 1;
    for (let i=1;i<6;i++){ sigG.beginPath(); sigG.moveTo(0,i*33); sigG.lineTo(640,i*33); sigG.stroke(); }
    for (let i=1;i<8;i++){ sigG.beginPath(); sigG.moveTo(i*80,0); sigG.lineTo(i*80,200); sigG.stroke(); }
    hist.forEach((h, k)=>{
      sigG.strokeStyle = TRACES[k][0]; sigG.lineWidth = 1.8;
      sigG.beginPath();
      for (let i=0;i<h.length;i++){
        const x = (i/(h.length-1))*640, y = 190 - h[i]*180;
        i ? sigG.lineTo(x,y) : sigG.moveTo(x,y);
      }
      sigG.stroke();
    });
    sigG.font = '13px monospace'; sigG.textBaseline = 'top';
    TRACES.forEach(([col,name], k)=>{
      sigG.fillStyle = col;
      sigG.fillRect(8 + (k%3)*210, 6 + ((k/3)|0)*18, 16, 3);
      sigG.fillStyle = 'rgba(205,220,240,0.85)';
      sigG.fillText(name, 30 + (k%3)*210, 2 + ((k/3)|0)*18);
    });
    sigTex.needsUpdate = true;
  }
  drawSignals();

  const tv = new THREE.Group();
  tv.position.set(2.42, 0, -0.26); tv.rotation.y = -0.46; s.add(tv);
  const tvFoot = new THREE.Mesh(new THREE.BoxGeometry(0.5,0.035,0.34), M.metal(0x5f6675,0.35));
  tvFoot.position.y = 0.018; tvFoot.castShadow = true; tv.add(tvFoot);
  const tvPost = new THREE.Mesh(new THREE.BoxGeometry(0.07,0.82,0.07), M.metal(0x6d7585,0.35));
  tvPost.position.y = 0.42; tvPost.castShadow = true; tv.add(tvPost);
  const BW = 1.46, BH = 0.9, SY = 1.3;
  const bezel = new THREE.Mesh(new THREE.BoxGeometry(BW, BH, 0.045), M.plastic(0x15181e, 0.45));
  bezel.position.y = SY; bezel.castShadow = true; tv.add(bezel);
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(BW-0.05, BH-0.05),
    new THREE.MeshBasicMaterial({color:0x0b0e13}));
  glass.position.set(0, SY, 0.024); tv.add(glass);
  // three feeds across the top
  const pw = (BW-0.11)/3 - 0.014, ph = pw*FH/FW;
  feeds.forEach((f,i)=>{
    const px = -(BW-0.11)/2 + pw/2 + i*(pw+0.014) + 0.007;
    const py = SY + BH/2 - 0.085 - ph/2;
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(pw, ph),
      new THREE.MeshBasicMaterial({map: f.rt.texture}));
    scr.position.set(px, py, 0.026); tv.add(scr);
    const cap = labelSprite(f.label, '#8fd2ff', 0.07);
    cap.position.set(px, py + ph/2 + 0.045, 0.03); tv.add(cap);
  });
  // the trace strip underneath
  const sw = BW - 0.11, sh = 0.34;
  const sigPanel = new THREE.Mesh(new THREE.PlaneGeometry(sw, sh),
    new THREE.MeshBasicMaterial({map: sigTex}));
  sigPanel.position.set(0, SY - BH/2 + 0.085 + sh/2, 0.026); tv.add(sigPanel);
  const tvLed = new THREE.Mesh(new THREE.SphereGeometry(0.012,6,6), M.glow(0x5effa0, 2.2));
  tvLed.position.set(BW/2 - 0.06, SY - BH/2 + 0.035, 0.03); tv.add(tvLed);

  /* the engine calls this just before the stage is drawn, so the panels on the
     monitor are this frame's view from each camera */
  let feedTick = 0;
  v.offscreen = (renderer)=>{
    // One feed per pass, and none at all while the stage is still sliding in:
    // three monitor feeds a frame cost more than the room itself.
    if (v.shown < 0.45) return;
    feedTick++;
    if (feedTick % 2) return;
    const f = feeds[(feedTick >> 1) % feeds.length];
    const shadows = renderer.shadowMap.enabled;
    renderer.shadowMap.enabled = false;
    renderer.setScissorTest(false);
    renderer.setRenderTarget(f.rt);
    renderer.clear();
    renderer.render(s, f.cam);
    renderer.setRenderTarget(null);
    renderer.setScissorTest(true);
    renderer.shadowMap.enabled = shadows;
  };

  /* ---------------- cloth ---------------- */
  const N = 17, W = 0.95, D = 1.15;
  const XL = -W/2, XR = W/2, ZN = -D/2 + 0.12, ZF = ZN + D, ZM = (ZN + ZF)/2;
  const MID = (N-1) >> 1;                                   // the crease row
  const REST = 0.011;                                       // the weave sits proud of the bench
  const BX0 = -1.42, BX1 = 1.42, BZ0 = -0.84, BZ1 = 0.84;   // bench footprint

  const rest = [], P = [];
  for (let j=0;j<N;j++) for (let i=0;i<N;i++){
    const x = XL + (i/(N-1))*W, z = ZN + (j/(N-1))*D, y = TY + REST;
    P.push({x,y,z,px:x,py:y,pz:z,pin:null,i,j,lay:0});
    rest.push(x,y,z);
  }
  const idx = (i,j)=> j*N+i;
  const links = [];
  const link = (a,b,k)=> links.push({a,b,d:Math.hypot(P[a].x-P[b].x,P[a].y-P[b].y,P[a].z-P[b].z),k:k||1});
  for (let j=0;j<N;j++) for (let i=0;i<N;i++){
    if (i<N-1) link(idx(i,j), idx(i+1,j));
    if (j<N-1) link(idx(i,j), idx(i,j+1));
    if (i<N-1 && j<N-1){ link(idx(i,j), idx(i+1,j+1), 0.32); link(idx(i+1,j), idx(i,j+1), 0.32); }
    if (i<N-2) link(idx(i,j), idx(i+2,j), 0.022);
    if (j<N-2) link(idx(i,j), idx(i,j+2), 0.022);
  }
  const cGeo = new THREE.BufferGeometry();
  cGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N*N*3),3));
  const tri = [];
  for (let j=0;j<N-1;j++) for (let i=0;i<N-1;i++){
    const a=idx(i,j), b=idx(i+1,j), c=idx(i+1,j+1), d=idx(i,j+1);
    tri.push(a,d,c, a,c,b);
  }
  cGeo.setIndex(tri);
  const cloth = new THREE.Mesh(cGeo, new THREE.MeshStandardMaterial({
    color:0xd41e12, roughness:0.68, metalness:0.0, side:THREE.DoubleSide,
    envMap:ENVMAP, envMapIntensity:0.18,
    polygonOffset:true, polygonOffsetFactor:1, polygonOffsetUnits:1}));
  cloth.castShadow = true; cloth.receiveShadow = true; s.add(cloth);
  // a second shell just under the first gives the sheet real thickness, so it
  // still reads as cloth when the camera drops to table level
  const clothUnder = new THREE.Mesh(cGeo, new THREE.MeshStandardMaterial({
    color:0x8e1109, roughness:0.82, metalness:0.0, side:THREE.DoubleSide,
    envMap:ENVMAP, envMapIntensity:0.1,
    // a drop in Y separates the two shells where the sheet lies flat but not
    // where it stands up, so hold this one behind in depth as well
    polygonOffset:true, polygonOffsetFactor:3, polygonOffsetUnits:3}));
  clothUnder.position.y = -REST;
  clothUnder.receiveShadow = true; s.add(clothUnder);

  /* Cloth has thickness, so a folded layer should rest ON the one below rather
     than inside it — coincident faces are what made the overlap flicker.
     Work out how many layers are under each particle and give it a floor of
     its own. Heights are clustered first, so neighbours on the SAME layer come
     out with the same answer and the sheet is never pushed into corrugations.
     This only chooses a floor; it never moves a particle directly. */
  const CELL = 0.085, THICK = 0.016;
  const bins = new Map();
  let layerT = 0;
  function assignLayers(){
    for (const p of P) p.lay = 0;
    bins.clear();
    for (const p of P){
      const key = Math.floor(p.x/CELL) + ',' + Math.floor(p.z/CELL);
      let a = bins.get(key);
      if (!a){ a = []; bins.set(key, a); }
      a.push(p);
    }
    for (const a of bins.values()){
      if (a.length < 2) continue;
      a.sort((u,w)=> u.y - w.y);
      let rank = 0;
      for (let i=1;i<a.length;i++){
        // neighbours in the weave are the same layer however their heights sit;
        // anything else sharing this spot has been folded over on top of it
        const far = Math.abs(a[i].i - a[i-1].i) + Math.abs(a[i].j - a[i-1].j) > 2;
        if (far) rank++;
        a[i].lay = rank;
      }
    }
  }

  function simulate(dt){
    const g = -8.6, dmp = 0.992, h2 = dt*dt;
    for (const p of P){
      if (p.pin){ p.x = p.pin.x; p.y = p.pin.y; p.z = p.pin.z; p.px = p.x; p.py = p.y; p.pz = p.z; continue; }
      const vx=(p.x-p.px)*dmp, vy=(p.y-p.py)*dmp, vz=(p.z-p.pz)*dmp;
      p.px=p.x; p.py=p.y; p.pz=p.z;
      p.x+=vx; p.y+=vy+g*h2; p.z+=vz;
    }
    for (let it=0; it<7; it++){
      for (const L of links){
        const a=P[L.a], b=P[L.b];
        let dx=b.x-a.x, dy=b.y-a.y, dz=b.z-a.z;
        const d=Math.hypot(dx,dy,dz) || 1e-6;
        const diff=((d-L.d)/d)*0.5*L.k;
        dx*=diff; dy*=diff; dz*=diff;
        if (!a.pin){ a.x+=dx; a.y+=dy; a.z+=dz; }
        if (!b.pin){ b.x-=dx; b.y-=dy; b.z-=dz; }
      }
      for (const p of P){
        if (p.pin) continue;
        const fl = TY + REST + (p.lay||0)*THICK;
        if (p.y < fl) p.y = fl;
        if (p.y < fl + 0.041){                 // resting on the bench, or on a layer below it
          p.px = p.x - (p.x - p.px)*0.42;
          p.pz = p.z - (p.z - p.pz)*0.42;
          p.py = p.y - (p.y - p.py)*0.55;
        }
        p.x = clamp(p.x, BX0, BX1);
        p.z = clamp(p.z, BZ0, BZ1);
      }
    }
    assignLayers();      // cheap, and the floors must react the instant a fold lands
    const arr = cGeo.attributes.position.array;
    for (let i=0;i<P.length;i++){ arr[i*3]=P[i].x; arr[i*3+1]=P[i].y; arr[i*3+2]=P[i].z; }
    cGeo.attributes.position.needsUpdate = true;
    cGeo.computeVertexNormals();
  }

  /* ---------------- arms, flanking the cloth so either can reach across ---------------- */
  const armL = so101(), armR = so101();
  // the wrist cameras ride with the hands, looking out along the gripper
  feedLeft.cam.rotation.y  = Math.PI;  armL.camMount.add(feedLeft.cam);
  feedRight.cam.rotation.y = Math.PI;  armR.camMount.add(feedRight.cam);
  armL.group.position.set(-0.88, TY, 0.04);
  armR.group.position.set( 0.88, TY, 0.04);
  armL.group.rotation.y =  0.28;
  armR.group.rotation.y = -0.28;
  s.add(armL.group, armR.group);
  [armL,armR].forEach(a=>{
    const plate = new THREE.Mesh(new THREE.BoxGeometry(0.4,0.02,0.4), M.metal(0x3c4352,0.4));
    plate.position.copy(a.group.position); plate.position.y = TY + 0.005; s.add(plate);
  });

  /* ---------------- two halvings ----------------
     Fold 1 brings the near edge onto the far edge: the crease lands on row MID
     and the sheet is half as deep. Fold 2 then takes the LEFT edge of that
     folded stack — its two corners are row MID (the crease) and row N-1 (the
     bottom layer) — across to the right, halving it again.                */
  const V = (x,y,z)=> new THREE.Vector3(x,y,z);
  const FOLDS = [
    // single thickness: one corner each
    { label:'fold 1 of 2 · near edge to far edge', arc:0.52,
      a:{ps:[idx(0,0)],              t:V(XL, TY+0.014, ZF)},
      b:{ps:[idx(N-1,0)],            t:V(XR, TY+0.014, ZF)} },
    // now doubled: take the crease edge (row MID, both layers meet there) and
    // carry it to the far edge again — in half, then in half the same way
    { label:'fold 2 of 2 · crease edge to far edge', arc:0.38,
      a:{ps:[idx(0,MID)],            t:V(XL, TY+0.020, ZF+0.02)},
      b:{ps:[idx(N-1,MID)],          t:V(XR, TY+0.020, ZF+0.02)} }
  ];
  const STEPS = [];
  FOLDS.forEach(f=>{
    STEPS.push({d:1.8, k:'approach', f, label:'approach · locate corners'});
    STEPS.push({d:0.7, k:'close',    f, label:'close grippers'});
    STEPS.push({d:3.3, k:'fold',     f, label:f.label});
    STEPS.push({d:0.6, k:'open',     f, label:'release'});
    STEPS.push({d:2.2, k:'retreat',  f, label:'retreat · let it settle'});
  });
  STEPS.push({d:2.6, k:'done', f:null, label:'folded in half twice'});
  const TOTAL = STEPS.reduce((a,b)=> a+b.d, 0);
  function stepAt(t){
    let acc = 0;
    for (const st of STEPS){
      if (t < acc + st.d) return {st, u:(t-acc)/st.d};
      acc += st.d;
    }
    return {st:STEPS[STEPS.length-1], u:1};
  }

  const HOME_L = V(-0.60, TY+0.42, 0.26), HOME_R = V(0.60, TY+0.42, 0.26);
  const TA = V(0,0,0), TB = V(0,0,0);
  const pinA = {x:0,y:0,z:0}, pinB = {x:0,y:0,z:0};
  const startA = V(0,0,0), startB = V(0,0,0);
  let T = 0, episode = 1, held = false;
  let prevStep = null, blendL = null, blendR = null;
  const segA = new THREE.Vector3(), segB = new THREE.Vector3();
  const lerpAng = (a, b, t)=> a + Math.atan2(Math.sin(b-a), Math.cos(b-a))*t;
  function blendJoints(arm, from, to, e){
    arm.want.yaw = lerpAng(from.yaw, to.yaw, e);
    arm.want.a   = lerp(from.a, to.a, e);
    arm.want.b   = lerp(from.b, to.b, e);
  }
  let gA = [], gB = [];
  const elState = $('fd-state'), elEp = $('fd-ep');

  function release(){
    gA.forEach(i=> P[i].pin = null);
    gB.forEach(i=> P[i].pin = null);
    gA = []; gB = []; held = false;
  }
  $('fd-again').addEventListener('click', ()=>{ T = 0; release(); });

  v.update = (t, dt)=>{
    T += dt;
    if (T > TOTAL){
      T = 0; episode++; release();
      if (elEp) elEp.textContent = String(episode).padStart(2,'0');
    }
    const {st, u} = stepAt(T);
    if (st !== prevStep){
      segA.copy(TA); segB.copy(TB); prevStep = st;
      blendL = {yaw:armL.want.yaw, a:armL.want.a, b:armL.want.b};
      blendR = {yaw:armR.want.yaw, a:armR.want.a, b:armR.want.b};
    }
    let label = st.label, grip = 1, jointMove = false;

    if (st.k === 'done'){
      TA.copy(HOME_L); TB.copy(HOME_R);
      if (u > 0.6){                                  // flatten out for the next episode
        label = 'resetting · next episode';
        for (let i=0;i<P.length;i++){
          P[i].x = damp(P[i].x, rest[i*3],   5, dt);
          P[i].y = damp(P[i].y, rest[i*3+1], 5, dt);
          P[i].z = damp(P[i].z, rest[i*3+2], 5, dt);
          P[i].px = P[i].x; P[i].py = P[i].y; P[i].pz = P[i].z;
        }
      }
    } else {
      const f = st.f, pa = P[f.a.ps[0]], pb = P[f.b.ps[0]];
      if (st.k === 'approach'){
        release();
        TA.set(pa.x, pa.y + 0.22, pa.z);
        TB.set(pb.x, pb.y + 0.22, pb.z);
        const e = ease(u);                       // swing out of the home pose
        blendJoints(armL, blendL, armL.solve(TA), e);
        blendJoints(armR, blendR, armR.solve(TB), e);
        jointMove = true;
      } else if (st.k === 'close'){
        const e = ease(u);
        TA.set(pa.x, lerp(pa.y + 0.22, pa.y + 0.015, e), pa.z);
        TB.set(pb.x, lerp(pb.y + 0.22, pb.y + 0.015, e), pb.z);
        grip = 1 - u;
        if (u > 0.8 && !held){                        // pinch: the corners are ours now
          held = true; gA = f.a.ps.slice(); gB = f.b.ps.slice();
          pinA.x = pa.x; pinA.y = pa.y; pinA.z = pa.z;
          pinB.x = pb.x; pinB.y = pb.y; pinB.z = pb.z;
          gA.forEach(i=> P[i].pin = pinA);
          gB.forEach(i=> P[i].pin = pinB);
          startA.set(pinA.x, pinA.y, pinA.z);
          startB.set(pinB.x, pinB.y, pinB.z);
        }
      } else if (st.k === 'fold'){
        // the held corners follow a planned arc to a fixed target, and the arms
        // chase them — far steadier than steering the cloth with the grippers
        const e = ease(u), lift = Math.sin(u*Math.PI)*f.arc;
        pinA.x = lerp(startA.x, f.a.t.x, e); pinA.z = lerp(startA.z, f.a.t.z, e);
        pinB.x = lerp(startB.x, f.b.t.x, e); pinB.z = lerp(startB.z, f.b.t.z, e);
        pinA.y = f.a.t.y + lift; pinB.y = f.b.t.y + lift;
        TA.set(pinA.x, pinA.y, pinA.z); TB.set(pinB.x, pinB.y, pinB.z);
        grip = 0;
      } else if (st.k === 'open'){
        grip = u;
        if (u > 0.45 && held) release();
        TA.set(pinA.x, pinA.y + 0.16*u, pinA.z);
        TB.set(pinB.x, pinB.y + 0.16*u, pinB.z);
      } else {                                   // retreat: swing back to home
        const e = ease(u);
        blendJoints(armL, blendL, armL.solve(HOME_L), e);
        blendJoints(armR, blendR, armR.solve(HOME_R), e);
        TA.copy(HOME_L); TB.copy(HOME_R);
        jointMove = true;
      }
    }

    if (elState && elState.textContent !== label) elState.textContent = label;
    armL.want.grip = grip; armR.want.grip = grip;
    if (!jointMove){ armL.set(TA); armR.set(TB); }   // blended moves set the joints themselves
    armL.step(dt, 5); armR.step(dt, 5);

    // feed the monitor's traces from the joints the arms are actually holding
    sigT += dt;
    if (sigT > 0.05){
      sigT = 0;
      const vals = [
        (armL.want.yaw + 1.2)/2.4,
        (armL.want.a + 0.4)/2.6,
        (armL.want.b + 3.2)/3.6,
        (armR.want.yaw + 1.2)/2.4,
        (armR.want.a + 0.4)/2.6,
        0.12 + armL.want.grip*0.76
      ];
      hist.forEach((h,k)=>{ h.shift(); h.push(clamp(vals[k], 0.03, 0.97)); });
      drawSignals();
    }
    simulate(Math.min(dt, 1/50));
  };
}

/* =====================================================================
   04 — AWL : SCARA grading pointed peppers
   ===================================================================== */
/* A Dutch pointed pepper: broad at the shoulder, drawn out to a tip, with the
   three soft lobes and the slight curve a real one has. A lathe cannot do the
   lobes or the bend, so the surface is swept by hand. */
function pointedPepper(color){
  // A pepper is about 16 cm long next to a 1.3 m belt, so it is built small and
  // lying along +X: no group rotation for callers to clobber.
  const SEG = 26, RING = 14, LEN = 0.64, R0 = 0.108;
  const pos = new Float32Array((SEG+1)*RING*3);
  const idx = [];
  for (let i=0;i<=SEG;i++){
    const t = i/SEG;
    const prof = Math.sin(Math.PI * Math.pow(t, 0.42));     // fat shoulder, long taper
    const rad  = R0 * prof * (1 - 0.3*t*t);
    const bend = 0.1 * t * t;                              // it leans as it tapers
    const x = t*LEN;
    for (let j=0;j<RING;j++){
      const ang = (j/RING)*Math.PI*2;
      const lobe = 1 + 0.085*Math.cos(ang*3) * (1 - t*0.5); // three creases down the side
      const k = (i*RING + j)*3;
      pos[k]   = x;
      pos[k+1] = Math.sin(ang)*rad*lobe + bend;
      pos[k+2] = Math.cos(ang)*rad*lobe;
    }
  }
  for (let i=0;i<SEG;i++) for (let j=0;j<RING;j++){
    const q = i*RING + j, w = i*RING + (j+1)%RING;
    idx.push(q, q+RING, w, w, q+RING, w+RING);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();

  const g = new THREE.Group();
  const body = new THREE.Mesh(geo, new THREE.MeshStandardMaterial(
    {color, roughness:0.22, metalness:0.04, envMap:ENVMAP, envMapIntensity:1.1}));
  body.castShadow = true; g.add(body);
  const calyx = new THREE.Mesh(new THREE.SphereGeometry(0.078, 9, 6, 0, 6.3, 0, 1.2),
                               M.plastic(0x4a7a2e, 0.7));
  calyx.scale.set(0.62, 1, 1); calyx.rotation.z = Math.PI/2;
  calyx.position.x = 0.004; g.add(calyx);
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.014,0.021,0.1,7), M.plastic(0x44702a,0.72));
  stem.rotation.z = Math.PI/2 + 0.2; stem.position.set(-0.052, 0.008, 0); g.add(stem);
  return g;
}
const pepperMesh = pointedPepper;

/* wire mesh for the cell guarding */
function guardMeshTexture(){
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d');
  g.clearRect(0,0,64,64);
  g.strokeStyle = 'rgba(214,224,240,0.95)'; g.lineWidth = 2.8;
  for (let i=-64;i<=64;i+=16){
    g.beginPath(); g.moveTo(i,0); g.lineTo(i+64,64); g.stroke();
    g.beginPath(); g.moveTo(i+64,0); g.lineTo(i,64); g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/* poured concrete with the usual bay joints */
function shopFloorTexture(){
  const c = document.createElement('canvas'); c.width = c.height = 512;
  const g = c.getContext('2d');
  g.fillStyle = '#3c414b'; g.fillRect(0,0,512,512);
  for (let i=0;i<9000;i++){
    const t = Math.random();
    g.fillStyle = t<0.5 ? 'rgba(45,49,57,0.45)' : 'rgba(96,103,116,0.3)';
    g.beginPath(); g.arc(Math.random()*512, Math.random()*512, 0.7+Math.random()*2.4, 0, 7); g.fill();
  }
  // poured-slab joints, with a lighter chamfer along one side
  g.strokeStyle = 'rgba(28,31,37,0.8)'; g.lineWidth = 3.5;
  g.beginPath(); g.moveTo(0,256); g.lineTo(512,256); g.stroke();
  g.beginPath(); g.moveTo(256,0); g.lineTo(256,512); g.stroke();
  g.strokeStyle = 'rgba(118,126,140,0.22)'; g.lineWidth = 1.4;
  g.beginPath(); g.moveTo(0,252); g.lineTo(512,252); g.stroke();
  g.beginPath(); g.moveTo(252,0); g.lineTo(252,512); g.stroke();
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(16,16);
  if ('colorSpace' in t) t.colorSpace = THREE.SRGBColorSpace; else t.encoding = THREE.sRGBEncoding;
  return t;
}

/* yellow-black hazard striping, for the floor borders */
function hazardTexture(){
  const c = document.createElement('canvas'); c.width = 128; c.height = 32;
  const g = c.getContext('2d');
  g.fillStyle = '#e3b312'; g.fillRect(0,0,128,32);
  g.fillStyle = '#23252b';
  for (let i=-32;i<160;i+=32){ g.beginPath(); g.moveTo(i,0); g.lineTo(i+16,0); g.lineTo(i+32,32); g.lineTo(i+16,32); g.closePath(); g.fill(); }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if ('colorSpace' in t) t.colorSpace = THREE.SRGBColorSpace; else t.encoding = THREE.sRGBEncoding;
  return t;
}

/* an industrial six-axis arm, posed by its joint angles each frame */
function sixAxis(bodyCol){
  const g = new THREE.Group();
  const shell = M.paint(bodyCol, 0.38), dark = M.paint(0x24282f, 0.45);
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.42,0.5,0.26,20), dark);
  base.position.y = 0.13; base.castShadow = true; g.add(base);
  const swivel = new THREE.Group(); swivel.position.y = 0.26; g.add(swivel);
  const hip = new THREE.Mesh(new THREE.CylinderGeometry(0.33,0.38,0.42,18), shell);
  hip.position.y = 0.21; hip.castShadow = true; swivel.add(hip);
  const shoulder = new THREE.Group(); shoulder.position.y = 0.46; swivel.add(shoulder);
  const shJoint = new THREE.Mesh(new THREE.CylinderGeometry(0.2,0.2,0.46,16), dark);
  shJoint.rotation.z = Math.PI/2; shoulder.add(shJoint);
  const upper = new THREE.Mesh(new THREE.BoxGeometry(0.26,1.18,0.3), shell);
  upper.position.y = 0.59; upper.castShadow = true; shoulder.add(upper);
  const elbow = new THREE.Group(); elbow.position.y = 1.18; shoulder.add(elbow);
  const elJoint = new THREE.Mesh(new THREE.CylinderGeometry(0.17,0.17,0.4,16), dark);
  elJoint.rotation.z = Math.PI/2; elbow.add(elJoint);
  const fore = new THREE.Mesh(new THREE.BoxGeometry(0.2,0.96,0.24), shell);
  fore.position.y = 0.48; fore.castShadow = true; elbow.add(fore);
  const wrist = new THREE.Group(); wrist.position.y = 0.96; elbow.add(wrist);
  const wJoint = new THREE.Mesh(new THREE.CylinderGeometry(0.13,0.13,0.26,14), dark);
  wJoint.rotation.z = Math.PI/2; wrist.add(wJoint);
  const flange = new THREE.Mesh(new THREE.CylinderGeometry(0.1,0.12,0.16,14), M.metal(0xb9c1cf,0.3));
  flange.position.y = 0.16; wrist.add(flange);
  const tool = new THREE.Group(); tool.position.y = 0.24; wrist.add(tool);
  return {group:g, swivel, shoulder, elbow, wrist, tool};
}

function forklift(){
  const g = new THREE.Group();
  const orange = M.paint(0xe2890f, 0.42), dark = M.paint(0x25292f, 0.5),
        steel = M.metal(0x9aa3b4, 0.32), tyre = M.plastic(0x16181c, 0.85);
  const body = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.72, 1.0), orange);
  body.position.set(-0.25, 0.68, 0); g.add(body);
  const counter = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.62, 0.96), dark);
  counter.position.set(-1.0, 0.62, 0); g.add(counter);
  const seat = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.1, 0.46), dark);
  seat.position.set(-0.45, 1.08, 0); g.add(seat);
  const seatBack = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.44, 0.46), dark);
  seatBack.position.set(-0.68, 1.3, 0); g.add(seatBack);
  // overhead guard
  [[-0.78,-0.44],[-0.78,0.44],[0.12,-0.44],[0.12,0.44]].forEach(([px,pz])=>{
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.07, 1.25, 0.07), orange);
    post.position.set(px, 1.72, pz); g.add(post);
  });
  const roof = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.07, 1.04), orange);
  roof.position.set(-0.33, 2.36, 0); g.add(roof);
  // mast and forks
  [-0.3, 0.3].forEach(pz=>{
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.1, 2.3, 0.1), steel);
    rail.position.set(0.5, 1.2, pz); g.add(rail);
  });
  const carriage = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.5, 0.8), steel);
  carriage.position.set(0.58, 0.55, 0); g.add(carriage);
  const forks = new THREE.Group(); forks.position.set(0.62, 0.3, 0); g.add(forks);
  [-0.26, 0.26].forEach(pz=>{
    const fk = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.06, 0.13), steel);
    fk.position.set(0.48, 0, pz); forks.add(fk);
  });
  // wheels
  [[-0.85,-0.52],[-0.85,0.52],[0.28,-0.5],[0.28,0.5]].forEach(([px,pz],i)=>{
    const r = i < 2 ? 0.2 : 0.3;
    const w = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.2, 12), tyre);
    w.rotation.x = Math.PI/2; w.position.set(px, r, pz); g.add(w);
  });
  const beacon = new THREE.Mesh(new THREE.CylinderGeometry(0.06,0.06,0.1,8), M.glow(0xffb020, 1.6));
  beacon.position.set(-0.33, 2.45, 0); g.add(beacon);
  return {group:g, forks};
}

function operator(vest, pose){
  const g = new THREE.Group();
  const skin = M.plastic(0x8d6a52, 0.7), trousers = M.plastic(0x2c3a4e, 0.8),
        vestM = M.plastic(vest, 0.6), boot = M.plastic(0x23262c, 0.72);
  [-1, 1].forEach(sg=>{
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.135, 0.76, 0.16), trousers);
    leg.position.set(sg*0.095, 0.44, 0); g.add(leg);
    const bt = new THREE.Mesh(new THREE.BoxGeometry(0.155, 0.11, 0.26), boot);
    bt.position.set(sg*0.095, 0.055, 0.035); g.add(bt);
  });
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.37, 0.52, 0.22), vestM);
  torso.position.y = 1.1; g.add(torso);
  // arms on shoulder and elbow pivots, so each figure can stand differently
  const POSES = [[-0.18, -0.25, 0.1, 0.35],    // hands loose at the sides
                 [-1.15, -0.1,  1.3, 0.2 ],    // one arm up holding a clipboard
                 [-0.75, -0.75, 1.5, 1.5 ],    // both forearms up, talking
                 [-0.3,  -0.95, 0.25, 1.1 ]];  // one hand on a rail
  const P = POSES[(pose || 0) % POSES.length];
  [-1, 1].forEach((sg, i)=>{
    const sh = new THREE.Group();
    sh.position.set(sg*0.225, 1.3, 0);
    sh.rotation.x = P[i]; sh.rotation.z = sg*0.12;
    g.add(sh);
    const upper = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.3, 0.12), vestM);
    upper.position.y = -0.15; sh.add(upper);
    const el = new THREE.Group(); el.position.y = -0.3; sh.add(el);
    el.rotation.x = P[i+2];
    const fore = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.34, 0.1), skin);
    fore.position.y = -0.17; el.add(fore);
    if ((pose || 0) % POSES.length === 1 && i === 0){
      const board = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.3, 0.02), M.plastic(0xd8c9a6, 0.75));
      board.position.set(sg*0.12, -0.3, 0.06); el.add(board);
    }
  });
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.115, 10, 8), skin);
  head.position.y = 1.47; g.add(head);
  const hat = new THREE.Mesh(new THREE.SphereGeometry(0.135, 10, 6, 0, 6.3, 0, 1.3),
                             M.plastic(0xf0f2f5, 0.5));
  hat.position.y = 1.5; g.add(hat);
  return g;
}


/* The hall behind the cells: long connected runs, racking, a crane and traffic,
   rather than rows of free-standing blocks. */
function factoryHall(s){
  const g = new THREE.Group(); s.add(g);
  const d = new THREE.Object3D();
  const put = (im, i, x, y, z, sx, sy, sz, ry)=>{
    d.position.set(x,y,z); d.rotation.set(0, ry||0, 0); d.scale.set(sx,sy,sz);
    d.updateMatrix(); im.setMatrixAt(i, d.matrix);
  };
  let seed = 7731;
  const rr = ()=>{ seed = (seed*1664525 + 1013904223) >>> 0; return seed/4294967296; };
  const BOX = new THREE.BoxGeometry(1,1,1);
  const steel = M.paint(0x6a7380, 0.44), pale = M.paint(0x8e97a5, 0.44),
        dark  = M.paint(0x343a45, 0.5), amber = M.paint(0xd98f1c, 0.44),
        blue  = M.paint(0x2f6fd0, 0.42), cream = M.paint(0xc3c9d2, 0.4);
  const api = {arms:[], crane:null, fork:null};

  /* shell */
  const wallMat = new THREE.MeshStandardMaterial({map: wallTexture(), roughness:0.92, metalness:0.02});
  const wall = new THREE.Mesh(new THREE.PlaneGeometry(120, 15), wallMat);
  wall.position.set(0, 7.5, -38); g.add(wall);
  const side = new THREE.Mesh(new THREE.PlaneGeometry(48, 15), wallMat);
  side.rotation.y = Math.PI/2; side.position.set(-46, 7.5, -16); g.add(side);
  // roller shutter doors and a signage band break the wall up
  [-26, 4, 30].forEach((dx,i)=>{
    const door = new THREE.Mesh(new THREE.PlaneGeometry(7.5, 5.6), M.paint(0x3f4854, 0.55));
    door.position.set(dx, 2.8, -37.9); g.add(door);
    const lintel = new THREE.Mesh(new THREE.BoxGeometry(8.1, 0.3, 0.3), amber);
    lintel.position.set(dx, 5.75, -37.8); g.add(lintel);
    if (i !== 1){
      const glowPanel = new THREE.Mesh(new THREE.PlaneGeometry(7.5, 5.6), M.glow(0x8c7f68, 0.4));
      glowPanel.position.set(dx, 2.8, -37.86); g.add(glowPanel);
    }
  });
  const band = new THREE.Mesh(new THREE.PlaneGeometry(120, 0.5), M.paint(0xd8c24a, 0.5));
  band.position.set(0, 6.4, -37.85); g.add(band);

  /* roof: trusses, light strips, a duct run and a cable tray */
  const BAYS = 9;
  const beam  = new THREE.InstancedMesh(BOX, steel, BAYS);
  const strip = new THREE.InstancedMesh(BOX, M.glow(0xfff1dc, 1.2), BAYS*2);
  const col   = new THREE.InstancedMesh(BOX, pale, BAYS*2);
  for (let i=0;i<BAYS;i++){
    const z = -5 - i*3.7;
    put(beam, i, 0, 12.0, z, 92, 0.34, 0.34);
    put(strip, i*2,   -14, 11.5, z, 26, 0.12, 0.34);
    put(strip, i*2+1,  14, 11.5, z, 26, 0.12, 0.34);
    put(col, i*2,   -25, 6.0, z, 0.5, 12.0, 0.5);
    put(col, i*2+1,  25, 6.0, z, 0.5, 12.0, 0.5);
  }
  const duct = new THREE.Mesh(new THREE.CylinderGeometry(0.5,0.5,78,12), M.metal(0x9099a8,0.3));
  duct.rotation.z = Math.PI/2; duct.position.set(-4, 9.6, -9.5); g.add(duct);
  const duct2 = new THREE.Mesh(new THREE.CylinderGeometry(0.34,0.34,60,10), M.metal(0x9099a8,0.3));
  duct2.rotation.z = Math.PI/2; duct2.position.set(0, 8.9, -22); g.add(duct2);
  const tray = new THREE.Mesh(new THREE.BoxGeometry(84, 0.14, 0.5), M.paint(0x50585f, 0.5));
  tray.position.set(-2, 8.3, -13.5); g.add(tray);

  /* overhead travelling crane: two long rails, a bridge girder and a hoist */
  [-7.5, -27].forEach(rz=>{
    const r = new THREE.Mesh(new THREE.BoxGeometry(88, 0.45, 0.5), M.paint(0x8a929e, 0.42));
    r.position.set(-2, 7.4, rz); g.add(r);
  });
  const crane = new THREE.Group(); g.add(crane);
  const girder = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.75, 20.2), amber);
  girder.position.set(0, 7.95, -17.25); crane.add(girder);
  [-7.5, -27].forEach(rz=>{
    const bogie = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.4, 1.1), dark);
    bogie.position.set(0, 7.5, rz); crane.add(bogie);
  });
  const trolley = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.6, 1.5), dark);
  trolley.position.set(0, 8.6, -17); crane.add(trolley);
  const rope = new THREE.Mesh(new THREE.CylinderGeometry(0.035,0.035,3.6,6), M.metal(0x767e8c,0.3));
  rope.position.set(0, 6.5, -17); crane.add(rope);
  const hook = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.45, 0.5), M.paint(0xcf5a1e, 0.45));
  hook.position.set(0, 4.55, -17); crane.add(hook);
  api.crane = {group:crane, trolley, rope, hook};

  /* pallet racking across the back: horizontal runs, not standing slabs */
  const RBAY = 13, LEVELS = 3;
  const upr = new THREE.InstancedMesh(BOX, M.paint(0x2f6fd0, 0.45), (RBAY+1)*2);
  const rbeam = new THREE.InstancedMesh(BOX, M.paint(0xd9701c, 0.45), RBAY*LEVELS*2);
  const rpal = new THREE.InstancedMesh(BOX, M.plastic(0x9c7340, 0.85), RBAY*LEVELS);
  const rbox = new THREE.InstancedMesh(BOX, M.plastic(0xc9a877, 0.8), RBAY*LEVELS);
  const RX0 = -32, RW = 4.0, RZ = -31.5;
  let ui=0, bi=0, pi2=0;
  for (let i=0;i<=RBAY;i++){
    [RZ-1.1, RZ+1.1].forEach(pz=> put(upr, ui++, RX0 + i*RW, 2.6, pz, 0.2, 5.2, 0.2));
  }
  for (let i=0;i<RBAY;i++) for (let L=0;L<LEVELS;L++){
    const y = 1.0 + L*1.55, x = RX0 + i*RW + RW/2;
    [RZ-1.1, RZ+1.1].forEach(pz=> put(rbeam, bi++, x, y, pz, RW, 0.16, 0.14));
    if (rr() < 0.82){
      put(rpal, pi2, x + (rr()-0.5)*0.5, y + 0.2, RZ, RW*0.78, 0.16, 1.9);
      const bh = 0.6 + rr()*0.7;
      put(rbox, pi2, x + (rr()-0.5)*0.5, y + 0.3 + bh/2, RZ, RW*0.62, bh, 1.55);
    } else {
      put(rpal, pi2, 0, -60, 0, 0.01,0.01,0.01);
      put(rbox, pi2, 0, -60, 0, 0.01,0.01,0.01);
    }
    pi2++;
  }

  /* line A: one continuous enclosed machine, 34 m of it, with a window band */
  const AZ = -15.5;
  const RUNS = [{x:-19.5, w:15}, {x:5.5, w:17}];      // a gap you can see through
  RUNS.forEach(R=>{
    const aPlinth = new THREE.Mesh(new THREE.BoxGeometry(R.w, 0.42, 2.4), dark);
    aPlinth.position.set(R.x, 0.21, AZ); g.add(aPlinth);
    const aBody = new THREE.Mesh(new THREE.BoxGeometry(R.w, 1.35, 2.1), M.paint(0x59616e, 0.45));
    aBody.position.set(R.x, 1.09, AZ); g.add(aBody);
    const aWin = new THREE.Mesh(new THREE.BoxGeometry(R.w-1, 0.6, 0.1), M.paint(0x1f252e, 0.35));
    aWin.position.set(R.x, 1.2, AZ + 1.1); g.add(aWin);
    const aCap = new THREE.Mesh(new THREE.BoxGeometry(R.w+0.4, 0.18, 2.4), M.paint(0x474f5c, 0.46));
    aCap.position.set(R.x, 1.85, AZ); g.add(aCap);
    const aRail = new THREE.Mesh(new THREE.BoxGeometry(R.w+3, 0.18, 0.7), M.metal(0x6c7584, 0.4));
    aRail.position.set(R.x, 0.95, AZ + 2.2); g.add(aRail);
  });
  const CO = 8;
  const cowl = new THREE.InstancedMesh(BOX, M.paint(0x39414d, 0.46), CO);
  const sLight = new THREE.InstancedMesh(BOX, M.glow(0x7fe6a4, 0.9), CO);
  const sPost = new THREE.InstancedMesh(BOX, M.paint(0x30363f, 0.5), CO);
  for (let i=0;i<CO;i++){
    const x = (i < 4 ? -25.5 + i*4.0 : -12.5 + i*4.0);
    put(cowl, i, x, 2.1, AZ - 0.2, 1.3, 0.4, 1.3);
    put(sPost, i, x + 1.1, 2.3, AZ + 0.7, 0.08, 0.8, 0.08);
    put(sLight, i, x + 1.1, 2.76, AZ + 0.7, 0.16, 0.3, 0.16);
  }

  /* line B: an open gantry run over a conveyor, a different silhouette */
  const BZ = -23.5;
  const bRail = new THREE.Mesh(new THREE.BoxGeometry(40, 0.3, 0.4), M.paint(0x8a929e, 0.42));
  bRail.position.set(-4, 3.4, BZ - 0.9); g.add(bRail);
  const bRail2 = new THREE.Mesh(new THREE.BoxGeometry(40, 0.3, 0.4), M.paint(0x8a929e, 0.42));
  bRail2.position.set(-4, 3.4, BZ + 0.9); g.add(bRail2);
  const BFR = 10;
  const bPost = new THREE.InstancedMesh(BOX, M.paint(0x8a929e, 0.42), BFR*2);
  const bHead = new THREE.InstancedMesh(BOX, blue, BFR);
  const bTote = new THREE.InstancedMesh(BOX, M.plastic(0x2d6b4f, 0.7), BFR);
  for (let i=0;i<BFR;i++){
    const x = -22 + i*4.2;
    put(bPost, i*2,   x, 1.75, BZ - 0.9, 0.18, 3.5, 0.18);
    put(bPost, i*2+1, x, 1.75, BZ + 0.9, 0.18, 3.5, 0.18);
    put(bHead, i, x + 1.1, 3.1, BZ, 0.7, 0.7, 0.9);
    put(bTote, i, x + (rr()-0.5)*2.4, 1.2, BZ, 0.8, 0.44, 0.6);
  }
  const bBelt = new THREE.Mesh(new THREE.BoxGeometry(40, 0.22, 1.1), M.metal(0x6b7482, 0.4));
  bBelt.position.set(-4, 0.95, BZ); g.add(bBelt);
  const bSkirt = new THREE.Mesh(new THREE.BoxGeometry(40, 0.5, 0.12), M.paint(0x3c434d, 0.5));
  bSkirt.position.set(-4, 0.62, BZ + 0.58); g.add(bSkirt);

  /* two more robot cells further back, fenced like the others */
  const fenceTex = guardMeshTexture();
  function backFence(x0, x1, z0, z1, h){
    const mk = (w, px, py, pz, ry, rep)=>{
      const t = fenceTex.clone(); t.needsUpdate = true;
      t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rep, h*2.0);
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial(
        {map:t, transparent:true, opacity:0.42, side:THREE.DoubleSide, depthWrite:false}));
      m.position.set(px, py, pz); m.rotation.y = ry; g.add(m);
      const rl = new THREE.Mesh(new THREE.BoxGeometry(w, 0.07, 0.07), M.paint(0xe3b312, 0.5));
      rl.position.set(px, py + h/2, pz); rl.rotation.y = ry; g.add(rl);
    };
    mk(x1-x0, (x0+x1)/2, h/2, z0, 0, Math.round((x1-x0)*1.7));
    mk(z1-z0, x0, h/2, (z0+z1)/2, Math.PI/2, Math.round((z1-z0)*1.7));
    mk(z1-z0, x1, h/2, (z0+z1)/2, Math.PI/2, Math.round((z1-z0)*1.7));
  }
  [[-22.5, -5.5, 0xd9701c], [14.5, -5.5, 0x2f6fd0]].forEach(([cx, cz, colr])=>{
    backFence(cx-2.6, cx+2.6, cz-2.4, cz+2.4, 2.3);
    const bench = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.12, 1.2), M.metal(0x6f7786, 0.4));
    bench.position.set(cx + 0.7, 0.92, cz + 0.5); g.add(bench);
    [[-1.0,-0.45],[1.0,-0.45],[-1.0,0.45],[1.0,0.45]].forEach(([lx,lz])=>{
      const lg = new THREE.Mesh(new THREE.BoxGeometry(0.1,0.9,0.1), M.metal(0x4b5365,0.45));
      lg.position.set(cx + 0.7 + lx, 0.45, cz + 0.5 + lz); g.add(lg);
    });
    const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.34,0.4,0.45,14), dark);
    ped.position.set(cx - 1.1, 0.22, cz - 0.6); g.add(ped);
    const arm = sixAxis(colr);
    arm.group.position.set(cx - 1.1, 0.45, cz - 0.6);
    arm.group.rotation.y = 0.5; g.add(arm.group);
    api.arms.push(arm);
  });

  /* traffic: a forklift with a load, an AGV, and people on the floor */
  const fk = forklift();
  fk.group.position.set(-7.2, 0, -7.6); fk.group.rotation.y = 1.0; fk.group.scale.setScalar(1.15); g.add(fk.group);
  const loadPal = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.16, 1.1), M.plastic(0x8c6736, 0.85));
  loadPal.position.set(0.92, 0.1, 0); fk.forks.add(loadPal);
  const load = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.8, 1.0), M.plastic(0xa88052, 0.82));
  load.position.set(0.92, 0.58, 0); fk.forks.add(load);
  api.fork = fk;

  // the next load, set down clear of the truck rather than inside it
  const WAIT = {x:-3.5, z:-8.7};
  const waitPal = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.16, 1.1), M.plastic(0x8c6736, 0.85));
  waitPal.position.set(WAIT.x, 0.08, WAIT.z); waitPal.rotation.y = 0.2; g.add(waitPal);
  const waitBox = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.95, 0.98), M.plastic(0xa88052, 0.82));
  waitBox.position.set(WAIT.x, 0.63, WAIT.z); waitBox.rotation.y = 0.2; g.add(waitBox);

  const people = [[-11.2, -6.4, 0xe8a317, 0.9, 1], [5.4, -6.0, 0x4fb36b, -0.6, 2],
                  [-17.6, -4.4, 0xe8a317, 2.3, 0], [13.0, -7.6, 0x4fb36b, 1.4, 3]];
  people.forEach(([px,pz,vest,ry,pose])=>{
    const op = operator(vest, pose); op.position.set(px, 0, pz); op.rotation.y = ry; g.add(op);
  });

  // parked in the front aisle
  [[-8.6, 8.2, 0x2a5f86], [12.4, 7.4, 0x8c6736]].forEach(([px,pz,c])=>{
    const pp = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.16, 1.1), M.plastic(0x8c6736, 0.85));
    pp.position.set(px, 0.08, pz); pp.rotation.y = 0.3; g.add(pp);
    const pb = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.85, 0.98), M.plastic(c, 0.7));
    pb.position.set(px, 0.58, pz); pb.rotation.y = 0.3; g.add(pb);
  });

  /* floor detail: traffic lanes, bollards, a fire point */
  [[-6, -7.2, 78, 0.12],[-6, -8.6, 78, 0.12]].forEach(([lx,lz,lw,lh])=>{
    const ln = new THREE.Mesh(new THREE.PlaneGeometry(lw, lh), M.matte(0xd8c24a));
    ln.rotation.x = -Math.PI/2; ln.position.set(lx, 0.006, lz); g.add(ln);
  });
  /* loads waiting on the floor: kraft cartons, blue totes and steel stillages,
     at mixed heights so they never line up into a row */
  const STK = 14;
  const stkPal  = new THREE.InstancedMesh(BOX, M.plastic(0x8c6736, 0.85), STK);
  const stkKr   = new THREE.InstancedMesh(BOX, M.plastic(0xa88052, 0.82), STK);
  const stkTote = new THREE.InstancedMesh(BOX, M.plastic(0x2a5f86, 0.6), STK);
  const stkStil = new THREE.InstancedMesh(BOX, M.paint(0x4a515c, 0.5), STK);
  const blank = (im, i)=> put(im, i, 0, -60, 0, 0.01, 0.01, 0.01);
  // keep the aisle around the truck and its next load clear, or stock ends up
  // parked through the forklift
  const CLEAR = [{x:-7.2, z:-7.6, r:4.0}, {x:WAIT.x, z:WAIT.z, r:1.9}];
  for (let i=0;i<STK;i++){
    let sx = -28 + i*4.3 + (rr()-0.5)*2.6;
    let sz = -4.4 - rr()*6.4;
    const sh = 0.42 + rr()*0.8, ry = (rr()-0.5)*0.7, kind = (rr()*3)|0;
    const hit = CLEAR.find(c=> Math.hypot(sx-c.x, sz-c.z) < c.r);
    if (hit){
      // push it straight out of the way along the line from the obstacle
      const dx = sx-hit.x, dz = sz-hit.z, d = Math.hypot(dx,dz) || 1;
      sx = hit.x + dx/d * hit.r * 1.12;
      sz = hit.z + dz/d * hit.r * 1.12;
    }
    if (CLEAR.some(c=> Math.hypot(sx-c.x, sz-c.z) < c.r*0.98)){
      blank(stkPal, i); [stkKr, stkTote, stkStil].forEach(im=> blank(im, i)); continue;
    }
    put(stkPal, i, sx, 0.08, sz, 1.2, 0.16, 1.0, ry);
    [stkKr, stkTote, stkStil].forEach((im,k)=>{
      if (k === kind) put(im, i, sx, 0.16 + sh/2, sz, 1.1, sh, 0.94, ry);
      else blank(im, i);
    });
  }
  const BOL = 14;
  const bol = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.1,0.12,1.0,8),
    M.paint(0xe3b312, 0.5), BOL);
  for (let i=0;i<BOL;i++) put(bol, i, -30 + i*4.6, 0.5, -9.6, 1, 1, 1);
  const fire = new THREE.Mesh(new THREE.BoxGeometry(0.9, 1.5, 0.3), M.paint(0xb3261e, 0.45));
  fire.position.set(-24.5, 0.75, -9.9); g.add(fire);
  const fireSign = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 0.4), M.glow(0xe8503a, 0.7));
  fireSign.position.set(-24.5, 1.75, -9.9); g.add(fireSign);

  [beam, strip, col, upr, rbeam, rpal, rbox, cowl, sLight, sPost, bPost, bHead, bTote, bol,
   stkPal, stkKr, stkTote, stkStil]
    .forEach(m=>{ m.instanceMatrix.needsUpdate = true; g.add(m); });

  g.traverse(o=>{ if (o.isMesh){ o.castShadow = false; o.receiveShadow = false; } });
  return api;
}

function wallTexture(){
  const c = document.createElement('canvas'); c.width = 128; c.height = 256;
  const g = c.getContext('2d');
  const grd = g.createLinearGradient(0,0,0,256);
  grd.addColorStop(0, '#5b6474'); grd.addColorStop(0.55, '#4b5361'); grd.addColorStop(1, '#3d4450');
  g.fillStyle = grd; g.fillRect(0,0,128,256);
  g.strokeStyle = 'rgba(32,37,45,0.55)'; g.lineWidth = 2;
  for (let x=0;x<=128;x+=16){ g.beginPath(); g.moveTo(x,0); g.lineTo(x,256); g.stroke(); }
  g.strokeStyle = 'rgba(126,136,152,0.22)'; g.lineWidth = 1;
  for (let x=6;x<=128;x+=16){ g.beginPath(); g.moveTo(x,0); g.lineTo(x,256); g.stroke(); }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(12,1);
  if ('colorSpace' in t) t.colorSpace = THREE.SRGBColorSpace; else t.encoding = THREE.sRGBEncoding;
  return t;
}

function buildScara(v){
  const s = v.scene;
  s.background = vGradient([[0,'#0d111a'],[0.46,'#18202e'],[1,'#2b3341']]);
  s.fog = new THREE.Fog(0x222a36, 34, 72);
  studio(s, {keyPos:[7,12,8], keyColor:0xfff2de, keyI:1.45, sky:0x9fb8dd, ground:0x343841,
             hemi:0.5, fillColor:0x8fa9cf, fillI:0.34, shadowSize:16, shadowFar:52});
  v.target.set(-0.9,2.25,-1.2); v.dist = 23.6; v.az = 0.33; v.elev = 0.25; v.swing = 0.32;

  /* ---------------- shop floor ---------------- */
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(90,90),
    new THREE.MeshStandardMaterial({map: shopFloorTexture(), roughness:0.52, metalness:0.06,
                                    envMap:ENVMAP, envMapIntensity:0.35}));
  floor.rotation.x = -Math.PI/2; floor.receiveShadow = true; s.add(floor);

  const hazTex = hazardTexture();
  function hazardStrip(x, z, w, d, rep){
    const t = hazTex.clone(); t.needsUpdate = true;
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rep, 1);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d),
      new THREE.MeshBasicMaterial({map:t}));
    m.rotation.x = -Math.PI/2; m.position.set(x, 0.006, z); s.add(m);
  }
  function walkway(x, z, w, d){                    // painted lane edges
    [-1,1].forEach(sg=>{
      const line = new THREE.Mesh(new THREE.PlaneGeometry(w, 0.1), M.matte(0xd8c24a));
      line.rotation.x = -Math.PI/2; line.position.set(x, 0.005, z + sg*d/2); s.add(line);
    });
  }
  const hall = factoryHall(s);
  walkway(0, 6.4, 54, 2.6);
  const CELL = {x0:-7.6, x1:6.0, z0:-3.0, z1:2.9};
  hazardStrip((CELL.x0+CELL.x1)/2, CELL.z1 + 0.25, CELL.x1-CELL.x0, 0.3, 26);
  hazardStrip(CELL.x0 - 0.25, (CELL.z0+CELL.z1)/2, 0.3, CELL.z1-CELL.z0, 1);
  hazardStrip(CELL.x1 + 0.25, (CELL.z0+CELL.z1)/2, 0.3, CELL.z1-CELL.z0, 1);

  /* ---------------- the line, kept tight ---------------- */
  const BY = 1.05, LEN = 9.2, WIDE = 1.3;
  const belt = conveyor(LEN, WIDE, BY, 4);
  belt.group.position.x = -0.6;                    // spans -5.2 .. 4.0
  s.add(belt.group);
  const BELT_X0 = -5.2, BELT_X1 = 4.0;

  /* infeed tray */
  const TRAY_X = -6.3, LIP_X = -5.0;
  const trayG = new THREE.Group(); trayG.position.set(TRAY_X, 0, 0); s.add(trayG);
  const TILT = -0.15, trayM = M.metal(0x8b93a5,0.35);
  const bed = new THREE.Mesh(new THREE.BoxGeometry(2.1,0.08,1.4), trayM);
  bed.position.set(0, BY+0.56, 0); bed.rotation.z = TILT;
  bed.castShadow = true; bed.receiveShadow = true; trayG.add(bed);
  [-1,1].forEach(sg=>{
    const w = new THREE.Mesh(new THREE.BoxGeometry(2.1,0.3,0.06), trayM);
    w.position.set(0, BY+0.72, sg*0.7); w.rotation.z = TILT; trayG.add(w);
  });
  const backW = new THREE.Mesh(new THREE.BoxGeometry(0.06,0.46,1.4), trayM);
  backW.position.set(-1.02, BY+0.84, 0); trayG.add(backW);
  [[-0.7,0.58],[-0.7,-0.58],[0.7,0.58],[0.7,-0.58]].forEach(([lx,lz])=>{
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.09, BY+0.5, 0.09), M.metal(0x4b5365,0.5));
    leg.position.set(lx, (BY+0.5)/2, lz); leg.castShadow = true; trayG.add(leg);
  });

  /* inspection arch */
  const ARCH_X = -3.0;
  const arch = new THREE.Group(); arch.position.x = ARCH_X; s.add(arch);
  [-1,1].forEach(sg=>{
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.1,1.45,0.1), M.metal(0x7b8498,0.35));
    leg.position.set(0, BY+0.72, sg*0.92); arch.add(leg);
  });
  const beam = new THREE.Mesh(new THREE.BoxGeometry(0.12,0.12,1.95), M.metal(0x7b8498,0.35));
  beam.position.y = BY+1.45; arch.add(beam);
  const camBox = new THREE.Mesh(new THREE.BoxGeometry(0.4,0.28,0.4), M.paint(0x202530,0.4));
  camBox.position.y = BY+1.26; camBox.castShadow = true; arch.add(camBox);
  const camLens = new THREE.Mesh(new THREE.CylinderGeometry(0.1,0.12,0.12,14), M.metal(0x0c0f15,0.1));
  camLens.position.y = BY+1.08; arch.add(camLens);
  const led = new THREE.Mesh(new THREE.BoxGeometry(0.1,0.06,1.6), M.glow(0xeaf4ff, 1.6));
  led.position.y = BY+1.34; arch.add(led);
  const scan = new THREE.Mesh(new THREE.PlaneGeometry(1.8,0.85),
    new THREE.MeshBasicMaterial({color:0x74ecb0, transparent:true, opacity:0, side:THREE.DoubleSide, depthWrite:false}));
  scan.rotation.y = Math.PI/2; scan.position.set(0, BY+0.42, 0); arch.add(scan);

  /* ---------------- Delta-series SCARA beside the line ----------------
     Column, two horizontal links, a ball-screw spline that slides through the
     second arm's head, and the corrugated cable conduit arcing over the top. */
  const BX = 1.0, BZ = -1.5;            // column centre
  const L1 = 2.25, L2 = 1.7;            // link lengths
  const ARM_Y = 2.02;                   // the J1 arm's centre height
  const whiteM = M.paint(0xeff2f6, 0.24), blueM = M.paint(0x1a86c8, 0.3),
        greyM  = M.paint(0x97a0ae, 0.34), steelM = M.metal(0x8d96a8, 0.34),
        darkM  = M.paint(0x262b33, 0.4);

  // pedestal and fixed column
  const foot = new THREE.Mesh(new THREE.BoxGeometry(0.92,0.1,0.92), M.metal(0x4e5666,0.45));
  foot.position.set(BX, 0.05, BZ); foot.castShadow = foot.receiveShadow = true; s.add(foot);
  const column = new THREE.Mesh(new THREE.BoxGeometry(0.6, ARM_Y-0.34, 0.6), whiteM);
  column.position.set(BX, (ARM_Y-0.34)/2 + 0.1, BZ); column.castShadow = true; s.add(column);
  const colBand = new THREE.Mesh(new THREE.BoxGeometry(0.63, 0.1, 0.63), blueM);
  colBand.position.set(BX, ARM_Y-0.3, BZ); s.add(colBand);
  const colCap = new THREE.Mesh(new THREE.CylinderGeometry(0.33,0.33,0.22,20), whiteM);
  colCap.position.set(BX, ARM_Y-0.14, BZ); colCap.castShadow = true; s.add(colCap);
  // controller cabinet at the foot of the column
  const ctrl = new THREE.Mesh(new THREE.BoxGeometry(0.62,0.78,0.84), greyM);
  ctrl.position.set(BX - 0.95, 0.39, BZ - 0.1); ctrl.castShadow = true; s.add(ctrl);
  const ctrlFace = new THREE.Mesh(new THREE.BoxGeometry(0.03,0.5,0.6), darkM);
  ctrlFace.position.set(BX - 0.65, 0.46, BZ - 0.1); s.add(ctrlFace);
  const ctrlLed = new THREE.Mesh(new THREE.BoxGeometry(0.02,0.05,0.26), M.glow(0x56e08a, 1.4));
  ctrlLed.position.set(BX - 0.635, 0.62, BZ - 0.1); s.add(ctrlLed);

  // J1: the first arm swings about the column
  const j1g = new THREE.Group(); j1g.position.set(BX, ARM_Y, BZ); s.add(j1g);
  const link1 = new THREE.Mesh(new THREE.BoxGeometry(L1+0.34, 0.3, 0.42), whiteM);
  link1.position.x = L1/2; link1.castShadow = true; j1g.add(link1);
  const l1Band = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.32, 0.44), blueM);
  l1Band.position.x = L1 - 0.1; j1g.add(l1Band);
  const j1Hub = new THREE.Mesh(new THREE.CylinderGeometry(0.28,0.28,0.36,20), whiteM);
  j1Hub.castShadow = true; j1g.add(j1Hub);

  // J2: the second arm carries the Z head
  const j2g = new THREE.Group(); j2g.position.x = L1; j1g.add(j2g);
  const link2 = new THREE.Mesh(new THREE.BoxGeometry(L2+0.3, 0.46, 0.4), whiteM);
  link2.position.set(L2/2, 0.02, 0); link2.castShadow = true; j2g.add(link2);
  const j2Hub = new THREE.Mesh(new THREE.CylinderGeometry(0.24,0.24,0.5,20), whiteM);
  j2Hub.castShadow = true; j2g.add(j2Hub);
  // the head: a tall white housing with a blue collar, the spline running through it
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.78, 0.44), whiteM);
  head.position.set(L2, 0.16, 0); head.castShadow = true; j2g.add(head);
  const headBand = new THREE.Mesh(new THREE.CylinderGeometry(0.2,0.2,0.09,18), blueM);
  headBand.position.set(L2, -0.24, 0); j2g.add(headBand);
  const headTop = new THREE.Mesh(new THREE.CylinderGeometry(0.17,0.17,0.08,18), greyM);
  headTop.position.set(L2, 0.58, 0); j2g.add(headTop);

  // the ball-screw spline slides through the head, so it pokes out above when the tool is up
  const SPLINE_L = 1.75;
  const spline = new THREE.Mesh(new THREE.CylinderGeometry(0.052,0.052,SPLINE_L,14),
    M.metal(0xc3cad6, 0.18));
  spline.castShadow = true; j2g.add(spline);
  const splineNut = new THREE.Mesh(new THREE.CylinderGeometry(0.085,0.085,0.14,14), darkM);
  j2g.add(splineNut);

  // the tool: flange, two fingers, wrist camera
  const tcp = new THREE.Group(); s.add(tcp);
  const flange = new THREE.Mesh(new THREE.CylinderGeometry(0.1,0.085,0.09,14), M.metal(0xaab3c2,0.28));
  flange.position.y = 0.24; tcp.add(flange);
  const gripBody = new THREE.Mesh(new THREE.BoxGeometry(0.22,0.17,0.17), darkM);
  gripBody.position.y = 0.12; tcp.add(gripBody);
  const fingers = [];
  [-1,1].forEach(sg=>{
    const f = new THREE.Mesh(new THREE.BoxGeometry(0.032,0.2,0.1), M.metal(0xb6bfcd,0.3));
    f.position.set(sg*0.1, -0.03, 0); f.castShadow = true; tcp.add(f); fingers.push({m:f, sg});
  });
  const wcam = new THREE.Mesh(new THREE.BoxGeometry(0.13,0.085,0.1), M.paint(0x16191f,0.35));
  wcam.position.set(0, 0.11, 0.17); tcp.add(wcam);
  const wlens = new THREE.Mesh(new THREE.CylinderGeometry(0.028,0.033,0.04,10), M.metal(0x0a0c11,0.1));
  wlens.rotation.x = Math.PI/2; wlens.position.set(0, 0.07, 0.19); tcp.add(wlens);
  const wmount = new THREE.Object3D(); wmount.position.set(0, 0.05, 0.18); tcp.add(wmount);

  // corrugated cable conduit, column top to head top, re-aimed each frame
  const CSEG = 15, conduit = [];
  for (let i=0;i<CSEG;i++){
    const seg = new THREE.Mesh(new THREE.CylinderGeometry(0.052,0.052,1,8), M.plastic(0x1b1e24, 0.6));
    s.add(seg); conduit.push(seg);
    if (i % 2 === 0){
      const rib = new THREE.Mesh(new THREE.CylinderGeometry(0.063,0.063,0.045,8), M.plastic(0x2a2e36, 0.6));
      s.add(rib); conduit.push(rib);
    }
  }
  const UP = new THREE.Vector3(0,1,0);
  function aim(mesh, from, to, fixedLen){
    const dx = to.x-from.x, dy = to.y-from.y, dz = to.z-from.z;
    const L = Math.hypot(dx,dy,dz) || 1e-4;
    mesh.position.set(from.x + dx*0.5, from.y + dy*0.5, from.z + dz*0.5);
    if (fixedLen === undefined) mesh.scale.y = L;
    TMPV.set(dx/L, dy/L, dz/L);
    mesh.quaternion.setFromUnitVectors(UP, TMPV);
  }
  const cA = new THREE.Vector3(), cB = new THREE.Vector3(), cC = new THREE.Vector3(),
        cP = new THREE.Vector3(), cQ = new THREE.Vector3();

  /* SCARA inverse kinematics in the floor plane. Local +x of a group rotated by
     rotation.y points at (cos, 0, -sin), so the plane is (u = x, w = -z). */
  const P = new THREE.Vector3(BX + L1, 1.95, BZ + L2);   // commanded grip point
  let j1a = 0, j2a = 0;
  function poseArm(){
    const du = P.x - BX, dw = -(P.z - BZ);
    let d = Math.hypot(du, dw);
    d = clamp(d, Math.abs(L1-L2) + 0.05, L1 + L2 - 0.05);
    const c2 = clamp((d*d - L1*L1 - L2*L2) / (2*L1*L2), -1, 1);
    j2a = Math.acos(c2);                                  // elbow always the same way
    j1a = Math.atan2(dw, du) - Math.atan2(L2*Math.sin(j2a), L1 + L2*Math.cos(j2a));
    j1g.rotation.y = j1a;
    j2g.rotation.y = j2a;

    // the spline slides so its tip sits at the grip point
    const headY = ARM_Y + 0.16;
    const tipY = P.y + 0.3;                               // flange top
    const centre = tipY + SPLINE_L/2;
    spline.position.set(L2, centre - ARM_Y, 0);
    splineNut.position.set(L2, tipY + 0.07 - ARM_Y, 0);
    tcp.position.copy(P);
    tcp.rotation.y = j1a + j2a;                           // J4 follows the arm

    // conduit: a bezier from the column cap to the head top
    cA.set(BX, ARM_Y + 0.22, BZ);
    cC.set(BX + Math.cos(j1a)*L1 + Math.cos(j1a + j2a)*L2,
           headY + 0.46,
           BZ - Math.sin(j1a)*L1 - Math.sin(j1a + j2a)*L2);
    cB.set((cA.x + cC.x)/2, Math.max(cA.y, cC.y) + 0.78, (cA.z + cC.z)/2);
    let k = 0;
    for (let i=0;i<CSEG;i++){
      const t0 = i/CSEG, t1 = (i+1)/CSEG;
      bez(cP, cA, cB, cC, t0); bez(cQ, cA, cB, cC, t1);
      aim(conduit[k++], cP, cQ);
      if (i % 2 === 0){ const r = conduit[k++]; r.position.copy(cP); r.quaternion.copy(conduit[k-2].quaternion); }
    }
  }
  function bez(out, a, b, c, t){
    const m = 1-t;
    out.set(m*m*a.x + 2*m*t*b.x + t*t*c.x,
            m*m*a.y + 2*m*t*b.y + t*t*c.y,
            m*m*a.z + 2*m*t*b.z + t*t*c.z);
  }

  /* ---------------- crates, taller, inside the arm's reach ---------------- */
  const CRATE_Z = 1.55;
  const CLASSES = [
    {name:'RED', col:0xd2342a, x:-0.38},
    {name:'YEL', col:0xe9b429, x: 1.00},
    {name:'GRN', col:0x5aa63c, x: 2.38}
  ];
  const crates = CLASSES.map(c=>{
    const g = new THREE.Group(); g.position.set(c.x, 0, CRATE_Z); s.add(g);
    g.add(woodenCrate(c.col, 1.3, 0.8, 1.2));
    const lab = labelSprite(c.name, '#' + c.col.toString(16).padStart(6,'0'), 0.3);
    lab.position.set(0, 1.3, 0); g.add(lab);
    return {...c, z:CRATE_Z, group:g, n:0, held:[],
            cx:c.x, cz:CRATE_Z, hw:0.27, hd:0.4, cy:0.1};
  });

  /* ---------------- cell guarding on three sides ---------------- */
  const guardTex = guardMeshTexture();
  function guardPanel(w, h, x, y, z, ry, repX){
    const t = guardTex.clone(); t.needsUpdate = true;
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repX, h*2.2);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial(
      {map:t, transparent:true, opacity:0.5, side:THREE.DoubleSide, depthWrite:false}));
    m.position.set(x, y, z); m.rotation.y = ry; s.add(m);
    [h/2, -h/2].forEach(dy=>{
      const rail = new THREE.Mesh(new THREE.BoxGeometry(w, 0.07, 0.07), M.paint(0xe3b312, 0.5));
      rail.position.set(x, y + dy, z); rail.rotation.y = ry; s.add(rail);
    });
  }
  const GH = 2.7;
  guardPanel(CELL.x1-CELL.x0, GH, (CELL.x0+CELL.x1)/2, GH/2, CELL.z0, 0, 26);
  guardPanel(CELL.z1-CELL.z0, GH, CELL.x0, GH/2, (CELL.z0+CELL.z1)/2, Math.PI/2, 12);
  guardPanel(CELL.z1-CELL.z0, GH, CELL.x1, GH/2, (CELL.z0+CELL.z1)/2, Math.PI/2, 12);
  [[CELL.x0,CELL.z0],[CELL.x1,CELL.z0],[CELL.x0,CELL.z1],[CELL.x1,CELL.z1],
   [CELL.x0,0],[CELL.x1,0],[-2.5,CELL.z0],[2.5,CELL.z0]].forEach(([px,pz])=>{
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.1, GH+0.1, 0.1), M.paint(0xe3b312, 0.5));
    post.position.set(px, (GH+0.1)/2, pz); post.castShadow = true; s.add(post);
  });

  /* the neighbouring cells are fenced the same way */
  function fencedCell(x0, x1, z0, z1, h){
    guardPanel(x1-x0, h, (x0+x1)/2, h/2, z0, 0, Math.round((x1-x0)*1.9));
    guardPanel(z1-z0, h, x0, h/2, (z0+z1)/2, Math.PI/2, Math.round((z1-z0)*1.9));
    guardPanel(z1-z0, h, x1, h/2, (z0+z1)/2, Math.PI/2, Math.round((z1-z0)*1.9));
    [[x0,z0],[x1,z0],[x0,z1],[x1,z1]].forEach(([px,pz])=>{
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.1, h+0.1, 0.1), M.paint(0xe3b312, 0.5));
      post.position.set(px, (h+0.1)/2, pz); post.castShadow = true; s.add(post);
    });
    hazardStrip((x0+x1)/2, z1 + 0.25, x1-x0, 0.3, Math.round((x1-x0)*2));
  }
  const PAL_CELL = {x0:-12.3, x1:-7.9, z0:-3.0, z1:2.9};
  const WLD_CELL = {x0: 6.8, x1: 11.9, z0:-3.0, z1:2.9};
  fencedCell(PAL_CELL.x0, PAL_CELL.x1, PAL_CELL.z0, PAL_CELL.z1, 2.5);
  fencedCell(WLD_CELL.x0, WLD_CELL.x1, WLD_CELL.z0, WLD_CELL.z1, 2.5);

  /* ---------------- top camera, on a boom over the pick zone ---------------- */
  const CAM_X = 0.35, CAM_Y = 3.05, CAM_Z = -0.15;
  const camPost = new THREE.Mesh(new THREE.BoxGeometry(0.11, CAM_Y+0.35, 0.11), steelM);
  camPost.position.set(-1.7, (CAM_Y+0.35)/2, -1.5); camPost.castShadow = true; s.add(camPost);
  const camBoom = new THREE.Mesh(new THREE.BoxGeometry(2.25, 0.09, 0.09), steelM);
  camBoom.position.set(-0.62, CAM_Y+0.3, -1.5); camBoom.castShadow = true; s.add(camBoom);
  const camArm = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 1.45), steelM);
  camArm.position.set(CAM_X, CAM_Y+0.3, -0.85); s.add(camArm);
  const tcBox = new THREE.Mesh(new THREE.BoxGeometry(0.3,0.24,0.3), M.paint(0x1d212a,0.4));
  tcBox.position.set(CAM_X, CAM_Y, CAM_Z); tcBox.castShadow = true; s.add(tcBox);
  const tcLens = new THREE.Mesh(new THREE.CylinderGeometry(0.08,0.1,0.12,14), M.metal(0x0a0c11,0.1));
  tcLens.position.set(CAM_X, CAM_Y-0.17, CAM_Z); s.add(tcLens);
  const tcRing = new THREE.Mesh(new THREE.TorusGeometry(0.17,0.022,8,20), M.glow(0xeaf4ff, 1.3));
  tcRing.rotation.x = Math.PI/2; tcRing.position.set(CAM_X, CAM_Y-0.2, CAM_Z); s.add(tcRing);

  /* ---------------- live feeds for the operator monitor ---------------- */
  const FW = 224, FH = 126, feeds = [];
  function makeFeed(label){
    const rt = new THREE.WebGLRenderTarget(FW, FH, {
      minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: true });
    const cam = new THREE.PerspectiveCamera(56, FW/FH, 0.04, 70);
    const f = {rt, cam, label}; feeds.push(f); return f;
  }
  const feedTop = makeFeed('top'), feedWrist = makeFeed('wrist');
  feedTop.cam.position.set(CAM_X, CAM_Y - 0.22, CAM_Z);
  feedTop.cam.up.set(0,0,-1);
  feedTop.cam.lookAt(CAM_X, BY + 0.2, CAM_Z + 0.02);
  feedWrist.cam.rotation.set(-1.0, 0, 0); wmount.add(feedWrist.cam);

  /* ---------------- operator desk, outside the cell ---------------- */
  const desk = new THREE.Group(); desk.position.set(-5.3, 0, 4.5); s.add(desk);
  const dtop = new THREE.Mesh(new THREE.BoxGeometry(2.5,0.07,1.05), M.plastic(0x8d6a45, 0.7));
  dtop.position.y = 0.78; dtop.castShadow = true; dtop.receiveShadow = true; desk.add(dtop);
  [[-1.15,-0.44],[1.15,-0.44],[-1.15,0.44],[1.15,0.44]].forEach(([lx,lz])=>{
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.07,0.75,0.07), M.metal(0x4f5664,0.4));
    leg.position.set(lx, 0.375, lz); leg.castShadow = true; desk.add(leg);
  });
  const mStand = new THREE.Mesh(new THREE.BoxGeometry(0.3,0.04,0.2), M.metal(0x3c424e,0.4));
  mStand.position.set(-0.25, 0.82, -0.3); desk.add(mStand);
  const mPost = new THREE.Mesh(new THREE.BoxGeometry(0.06,0.34,0.06), M.metal(0x3c424e,0.4));
  mPost.position.set(-0.25, 0.99, -0.3); desk.add(mPost);
  const MW = 1.52, MH = 0.9;
  const mBez = new THREE.Mesh(new THREE.BoxGeometry(MW, MH, 0.04), M.plastic(0x15181e,0.45));
  mBez.position.set(-0.25, 1.52, -0.3); mBez.castShadow = true; desk.add(mBez);
  const mGlass = new THREE.Mesh(new THREE.PlaneGeometry(MW-0.05, MH-0.05),
    new THREE.MeshBasicMaterial({color:0x0a0d12}));
  mGlass.position.set(-0.25, 1.52, -0.276); desk.add(mGlass);
  feeds.forEach((f,i)=>{
    const pw = (MW-0.1)/2 - 0.015, ph = pw*FH/FW;
    const px = -0.25 - (MW-0.1)/4 + i*(pw+0.02) + 0.008;
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(pw, ph),
      new THREE.MeshBasicMaterial({map:f.rt.texture}));
    scr.position.set(px, 1.64, -0.272); desk.add(scr);
    const cap = labelSprite(f.label, '#8fd2ff', 0.062);
    cap.position.set(px, 1.64 + ph/2 + 0.05, -0.27); desk.add(cap);
  });
  const stats = new THREE.Mesh(new THREE.PlaneGeometry(MW-0.1, 0.26),
    new THREE.MeshBasicMaterial({map: deskScreenTexture()}));
  stats.position.set(-0.25, 1.25, -0.272); desk.add(stats);
  // laptop beside it
  const lapBase = new THREE.Mesh(new THREE.BoxGeometry(0.46,0.022,0.33), M.plastic(0x5e6673,0.45));
  lapBase.position.set(0.78, 0.8, 0.02); lapBase.rotation.y = -0.3; lapBase.castShadow = true; desk.add(lapBase);
  const lapLid = new THREE.Mesh(new THREE.BoxGeometry(0.46,0.3,0.018), M.plastic(0x5e6673,0.45));
  lapLid.position.set(0.86, 0.94, -0.12); lapLid.rotation.set(-0.28, -0.3, 0); lapLid.castShadow = true; desk.add(lapLid);
  const lapScr = new THREE.Mesh(new THREE.PlaneGeometry(0.42,0.26),
    new THREE.MeshBasicMaterial({map: deskScreenTexture()}));
  lapScr.position.set(0.858, 0.942, -0.108); lapScr.rotation.set(-0.28, -0.3, 0); desk.add(lapScr);
  const kb = new THREE.Mesh(new THREE.BoxGeometry(0.5,0.018,0.17), M.plastic(0x23262d,0.6));
  kb.position.set(-0.25, 0.818, 0.14); kb.castShadow = true; desk.add(kb);
  const keys = new THREE.Mesh(new THREE.PlaneGeometry(0.46,0.15),
    new THREE.MeshBasicMaterial({map: keyboardTexture()}));
  keys.rotation.x = -Math.PI/2; keys.position.set(-0.25, 0.828, 0.14); desk.add(keys);
  const mouse = new THREE.Mesh(new THREE.SphereGeometry(0.04,10,8), M.plastic(0x2b2f37,0.5));
  mouse.scale.set(0.78,0.42,1.15); mouse.position.set(0.14, 0.818, 0.15); mouse.castShadow = true; desk.add(mouse);
  const chair = new THREE.Group(); chair.position.set(-5.3, 0, 5.7); s.add(chair);
  const seat = new THREE.Mesh(new THREE.CylinderGeometry(0.26,0.24,0.09,14), M.plastic(0x2e3440,0.6));
  seat.position.y = 0.5; seat.castShadow = true; chair.add(seat);
  const backr = new THREE.Mesh(new THREE.BoxGeometry(0.44,0.44,0.07), M.plastic(0x2e3440,0.6));
  backr.position.set(0, 0.78, 0.22); backr.rotation.x = 0.16; chair.add(backr);
  const cpost = new THREE.Mesh(new THREE.CylinderGeometry(0.045,0.045,0.46,10), M.metal(0x6b7383,0.35));
  cpost.position.y = 0.23; chair.add(cpost);

  /* ---------------- neighbouring cells ----------------
     Both arms are driven by the same two-link solve as the main cell, so the
     torch actually sits on the seam and the gripper actually sits on the box. */
  const SH_Y = 0.72, UPL = 1.18, FRL = 0.96, TOOL_DROP = 0.695;
  const _ik = new THREE.Vector3();
  function driveSixAxis(api, wx, wy, wz){
    _ik.set(wx, wy + TOOL_DROP, wz);
    api.group.worldToLocal(_ik);
    const hr = Math.hypot(_ik.x, _ik.z), ty = _ik.y - SH_Y;
    const k = ik2(UPL, FRL, hr, ty);
    const t1 = Math.PI/2 - k.a, t2 = -k.b;
    api.swivel.rotation.y   = Math.atan2(_ik.x, _ik.z);
    api.shoulder.rotation.x = t1;
    api.elbow.rotation.x    = t2;
    api.wrist.rotation.x    = Math.PI - (t1 + t2);
  }

  // --- palletising: cartons off an infeed line onto a pallet ---
  const pal = sixAxis(0xe8731c); pal.group.position.set(-10.0, 0, -1.4);
  pal.group.rotation.y = 0.35; s.add(pal.group);
  const padL = new THREE.Mesh(new THREE.BoxGeometry(0.22,0.34,0.1), M.metal(0xaeb6c4,0.3));
  padL.position.set(-0.14, 0.17, 0); pal.tool.add(padL);
  const padR = padL.clone ? null : null;
  const padB = new THREE.Mesh(new THREE.BoxGeometry(0.22,0.34,0.1), M.metal(0xaeb6c4,0.3));
  padB.position.set(0.14, 0.17, 0); pal.tool.add(padB);

  const cartonM = M.plastic(0xb0804e, 0.82);
  const PAL_X = -8.75, PAL_Z = 0.9;
  const palletG = new THREE.Group(); palletG.position.set(PAL_X, 0, PAL_Z); s.add(palletG);
  for (let k=0;k<4;k++){
    const pl = new THREE.Mesh(new THREE.BoxGeometry(1.5,0.06,0.2), M.plastic(0x8a6a44,0.85));
    pl.position.set(0, 0.12, -0.6 + k*0.4); palletG.add(pl);
  }
  [-0.55,0,0.55].forEach(bz=>{
    const br = new THREE.Mesh(new THREE.BoxGeometry(1.5,0.1,0.12), M.plastic(0x7a5c3a,0.85));
    br.position.set(0, 0.05, bz); palletG.add(br);
  });
  const BW = 0.62, BH = 0.4, BD = 0.52;
  const slots = [];
  for (let layer=0; layer<3; layer++) for (let i=0;i<4;i++){
    const bx = (i%2 ? 0.34 : -0.34), bz = (i<2 ? -0.3 : 0.3);
    const box = new THREE.Mesh(new THREE.BoxGeometry(BW,BH,BD), cartonM);
    box.position.set(bx, 0.35 + layer*0.42, bz);
    box.visible = false; box.castShadow = true; palletG.add(box);
    slots.push({mesh:box, x:PAL_X+bx, y:0.35+layer*0.42, z:PAL_Z+bz});
  }
  const feedConv = conveyor(3.6, 0.8, 0.92, 3);
  feedConv.group.position.set(-11.5, 0, 0.9); feedConv.group.rotation.y = Math.PI/2; s.add(feedConv.group);
  const PICK = {x:-11.5, y:1.22, z:0.2};
  const flyBox = new THREE.Mesh(new THREE.BoxGeometry(BW,BH,BD), cartonM);
  flyBox.castShadow = true; s.add(flyBox);
  // a couple of cartons queued on the infeed so the line looks fed
  for (let i=0;i<3;i++){
    const q = new THREE.Mesh(new THREE.BoxGeometry(BW,BH,BD), cartonM);
    q.position.set(-11.5, 1.21, 1.15 + i*0.68); q.castShadow = true; s.add(q);
  }

  // --- welding: a torch running a seam on a part in a jig ---
  const weldPed = new THREE.Mesh(new THREE.CylinderGeometry(0.46,0.54,0.55,18), M.paint(0x3b4250,0.5));
  weldPed.position.set(9.4, 0.275, -0.55); weldPed.castShadow = true; s.add(weldPed);
  const weld = sixAxis(0x2f6fd0); weld.group.position.set(9.4, 0.55, -0.55); s.add(weld.group);
  const torch = new THREE.Mesh(new THREE.CylinderGeometry(0.032,0.06,0.4,10), M.metal(0x9aa3b4,0.3));
  torch.position.y = 0.2; weld.tool.add(torch);
  const torchTip = new THREE.Mesh(new THREE.CylinderGeometry(0.017,0.028,0.07,8), M.metal(0xc8905a,0.3));
  torchTip.position.y = 0.42; weld.tool.add(torchTip);
  const torchHose = new THREE.Mesh(new THREE.CylinderGeometry(0.03,0.03,0.5,8), M.plastic(0x1b1e24,0.6));
  torchHose.position.set(0, 0.06, -0.22); torchHose.rotation.x = 1.1; weld.tool.add(torchHose);
  const wireSpool = new THREE.Mesh(new THREE.CylinderGeometry(0.2,0.2,0.16,16), M.paint(0x2f6fd0,0.4));
  wireSpool.rotation.z = Math.PI/2; wireSpool.position.set(9.4, 1.5, -1.0); s.add(wireSpool);
  const jigT = new THREE.Mesh(new THREE.BoxGeometry(1.9,0.1,1.15), M.metal(0x6b7383,0.4));
  jigT.position.set(9.4, 0.86, 0.75); jigT.castShadow = true; s.add(jigT);
  [[-0.82,-0.44],[0.82,-0.44],[-0.82,0.44],[0.82,0.44]].forEach(([lx,lz])=>{
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.1,0.82,0.1), M.metal(0x4f5664,0.45));
    leg.position.set(9.4+lx, 0.41, 0.75+lz); s.add(leg);
  });
  const part = new THREE.Mesh(new THREE.BoxGeometry(1.4,0.17,0.56), M.metal(0x8992a3,0.42));
  part.position.set(9.4, 1.0, 0.75); part.castShadow = true; s.add(part);
  // the two clamps that hold it down
  [[-0.58],[0.58]].forEach(([cx])=>{
    const cl = new THREE.Mesh(new THREE.BoxGeometry(0.12,0.3,0.14), M.paint(0xd6a21e,0.45));
    cl.position.set(9.4+cx, 1.19, 0.52); s.add(cl);
  });
  const SEAM_Y = 1.09, SEAM_Z = 0.62, SEAM_X0 = 8.82, SEAM_X1 = 9.98;
  const bead = new THREE.Mesh(new THREE.BoxGeometry(1, 0.035, 0.07), M.metal(0x6d6050, 0.5));
  bead.position.set(SEAM_X0, SEAM_Y, SEAM_Z); s.add(bead);
  const arc = new THREE.Mesh(new THREE.SphereGeometry(0.07,10,8),
    new THREE.MeshBasicMaterial({color:0xcfe4ff, transparent:true, opacity:0}));
  s.add(arc);
  const arcLight = new THREE.PointLight(0x9fc6ff, 0, 6, 2); s.add(arcLight);
  const SPK = 24, spkPos = new Float32Array(SPK*3), spkLife = [];
  for (let i=0;i<SPK;i++) spkLife.push(Math.random());
  const spkGeo = new THREE.BufferGeometry();
  spkGeo.setAttribute('position', new THREE.BufferAttribute(spkPos,3));
  const sparks = new THREE.Points(spkGeo, new THREE.PointsMaterial({map:dotTexture(),
    color:0xffc46a, size:0.1, transparent:true, opacity:0.9, depthWrite:false}));
  s.add(sparks);
  const curtain = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 1.85),
    new THREE.MeshBasicMaterial({color:0xa8442c, transparent:true, opacity:0.22, side:THREE.DoubleSide}));
  curtain.position.set(9.4, 1.1, -2.6); s.add(curtain);
  const curRail = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.07, 0.07), M.metal(0x7c8597,0.4));
  curRail.position.set(9.4, 2.06, -2.6); s.add(curRail);
  [-1.85, 1.85].forEach(cx=>{
    const cp = new THREE.Mesh(new THREE.BoxGeometry(0.08, 2.1, 0.08), M.metal(0x7c8597,0.4));
    cp.position.set(9.4+cx, 1.05, -2.6); s.add(cp);
  });

  /* ---------------- peppers ---------------- */
  const PEPPER_MAT = {};
  CLASSES.forEach(c=> PEPPER_MAT[c.name] = new THREE.MeshStandardMaterial(
    {color:c.col, roughness:0.22, metalness:0.04, envMap:ENVMAP, envMapIntensity:1.1}));
  const POOL = 30, items = [];
  for (let i=0;i<POOL;i++){
    const cls = CLASSES[(Math.random()*3)|0];
    const m = pointedPepper(cls.col);
    m.children[0].material = PEPPER_MAT[cls.name];
    m.visible = false; s.add(m);
    items.push({mesh:m, cls, x:-99, y:BY+0.22, z:0, vx:0, vy:0, vz:0, r:0.17,
                yaw:rnd(-0.3,0.3), roll:rnd(-0.3,0.3), spin:rnd(0,6), still:0, asleep:false,
                state:'idle', seen:false, label:null, host:null, shrink:0});
  }
  for (let i=0;i<15;i++){
    const colI = i % 5, row = (i/5)|0;
    const cls = CLASSES[i % CLASSES.length];
    const px = -0.74 + colI*0.37 + rnd(-0.04,0.04);
    const pz = -0.44 + row*0.44 + rnd(-0.05,0.05);
    const pep = pointedPepper(cls.col);
    pep.position.set(px, BY + 0.62 - Math.sin(-TILT)*px, pz);
    pep.rotation.set(rnd(-0.3,0.3), rnd(0,6.3), rnd(-0.12,0.12));
    pep.scale.setScalar(rnd(0.9,1.08)); trayG.add(pep);
  }

  /* settle peppers in a crate the way the pomegranate line does */
  function settleCrate(st, dt){
    const H = st.held;
    if (!H.length) return;
    let awake = false;
    for (const f of H){
      if (f.asleep) continue;
      awake = true;
      f.vy -= 11*dt;
      f.y += f.vy*dt; f.x += f.vx*dt; f.z += f.vz*dt;
      f.vx *= 0.85; f.vz *= 0.85;
    }
    if (!awake) return;
    for (let it=0; it<3; it++){
      for (let i=0;i<H.length;i++) for (let j=i+1;j<H.length;j++){
        const A = H[i], B = H[j];
        let dx = B.x-A.x, dy = B.y-A.y, dz = B.z-A.z;
        let d = Math.hypot(dx,dy,dz);
        if (d < 1e-3){ dx = 0.004; dy = 0.01; dz = 0.004; d = Math.hypot(dx,dy,dz); }
        const need = A.r + B.r;
        if (d < need){
          const push = Math.min((need-d)*0.3, 0.01), k = push/d;
          A.x-=dx*k; A.y-=dy*k; A.z-=dz*k;
          B.x+=dx*k; B.y+=dy*k; B.z+=dz*k;
          if (push > 5e-4){ A.asleep = B.asleep = false; A.still = B.still = 0; }
        }
      }
      for (const f of H){
        // a pepper lies along x, so x is bounded by its half length and z by its girth
        f.x = clamp(f.x, st.cx-st.hw, st.cx+st.hw);
        f.z = clamp(f.z, st.cz-st.hd, st.cz+st.hd);
        if (f.y < st.cy + f.r) f.y = st.cy + f.r;
      }
    }
    for (const f of H){
      if (!f.asleep){
        if (f.y <= st.cy + f.r + 1e-3 && f.vy < 0){ f.vy = 0; f.vx *= 0.6; f.vz *= 0.6; }
        const sp = Math.abs(f.vx)+Math.abs(f.vy)+Math.abs(f.vz);
        f.still = sp < 0.06 ? f.still + dt : 0;
        if (f.still > 0.45){ f.asleep = true; f.vx = f.vy = f.vz = 0; }
      }
      f.mesh.position.set(f.x, f.y, f.z);
    }
  }
  function retire(f){ f.state = 'retire'; f.shrink = 0; f.host = null; f.asleep = false; }
  function clearBatch(){
    for (const c of crates){ for (const f of c.held) retire(f); c.held.length = 0; c.n = 0; }
  }

  let spawnT = 0, rate = 0.625, nextIn = 1.0;
  const elCounts = $('sc-counts'), elState = $('sc-state');
  const rateEl = $('sc-rate');
  if (rateEl) rateEl.addEventListener('input', ()=> rate = +rateEl.value/16);

  /* ---------------- pick and place ---------------- */
  const HOVER = 1.95, GRAB = BY + 0.22, DROP = 1.2;
  const TGT = new THREE.Vector3(BX + L1*0.6, HOVER, BZ + L2);
  let mode = 'wait', held = null, mt = 0, grip = 1, target = null;
  const PICK_X = 0.55;
  v.__crates = crates;
  v.__placed = 0; v.__spawned = 0;
  v.__pal = {arm: pal, box: flyBox};
  v.__weld = {arm: weld, seam: [SEAM_X0, SEAM_X1, SEAM_Y, SEAM_Z],
                      fk: {SH_Y, UPL, FRL, TOOL_DROP}};
  v.layout = {scara:[BX,BZ], L1, L2, armY:ARM_Y, crates:CLASSES.map(c=>[c.x,CRATE_Z]),
              pick:[PICK_X,0], grab:GRAB, drop:DROP};

  let palT = 0, weldT = 0, palSlot = 0;

  v.update = (t, dt)=>{
    belt.tex.offset.x -= (rate*1.25*dt)/1.2;
    feedConv.tex.offset.x -= dt*0.2;

    /* spawn */
    spawnT += dt;
    if (spawnT > nextIn){
      spawnT = 0; nextIn = rnd(1.2,1.9)/Math.max(0.35, rate/0.85);
      // never drop one on top of the last: the belt needs clear air between fruit
      const tail = items.reduce((m,o)=> o.state === 'belt' && o.x < m ? o.x : m, 1e9);
      if (tail < BELT_X0 + 0.55) { spawnT = nextIn * 0.6; }
      const f = tail < BELT_X0 + 0.55 ? null : items.find(o=> o.state === 'idle');
      if (f){
        const cls = CLASSES[(Math.random()*3)|0];
        f.cls = cls;
        f.mesh.children[0].material = PEPPER_MAT[cls.name];
        f.x = BELT_X0 - 0.2; f.z = rnd(-0.3,0.3); f.y = BY + 0.18;
        f.vx = f.vy = f.vz = 0; f.still = 0; f.asleep = false;
        f.yaw = rnd(-0.5,0.5); f.roll = rnd(-1,1); f.seen = false; f.state = 'belt';
        f.mesh.visible = true; f.mesh.scale.setScalar(1); v.__spawned++;
      }
    }

    /* crates full → the batch goes out and a new one starts */
    let heldTotal = 0;
    for (const c of crates) heldTotal += c.held.length;
    if (heldTotal >= 18) clearBatch();

    /* parts on the belt */
    let flash = 0;
    for (const f of items){
      if (f.state === 'belt'){
        f.x += rate*1.25*dt;
        if (!f.seen && f.x > ARCH_X){ f.seen = true; flash = 1; }
        if (f.x > BELT_X1 - 0.5){ f.state = 'idle'; f.mesh.visible = false; }
        f.mesh.position.set(f.x, f.y, f.z);
        f.mesh.rotation.set(0, f.yaw, f.roll*0.25);
      } else if (f.state === 'carried'){
        f.mesh.position.set(P.x, P.y, P.z);
        f.mesh.rotation.set(0, tcp.rotation.y + Math.PI/2, 0);
      } else if (f.state === 'retire'){
        f.shrink += dt;
        const k = Math.max(0, 1 - f.shrink/0.4);
        f.mesh.scale.setScalar(k);
        if (k <= 0){ f.state='idle'; f.mesh.visible=false; f.mesh.scale.setScalar(1); }
      }
    }
    scan.material.opacity = damp(scan.material.opacity, flash ? 0.5 : 0, 7, dt);

    /* the delta's cycle */
    mt += dt;
    if (mode === 'wait'){
      TGT.set(PICK_X - 0.5, HOVER, 0);
      const cand = items.filter(o=> o.state==='belt' && o.seen && o.x < PICK_X - 0.05 && o.x > PICK_X - 3.0)
                        .sort((a,b)=> b.x - a.x)[0];
      if (cand){ held = cand; mode = 'track'; mt = 0; }
    } else if (mode === 'track'){
      TGT.set(held.x + rate*1.25*0.26, GRAB + 0.34, held.z);
      if (Math.abs(P.x - held.x) < 0.3 && mt > 0.25){ mode='down'; mt=0; }
      if (held.state !== 'belt'){ mode='wait'; held=null; }
    } else if (mode === 'down'){
      TGT.set(held.x + rate*1.25*0.12, GRAB, held.z);
      grip = 1;
      if (mt > 0.22){ mode='grip'; mt=0; }
    } else if (mode === 'grip'){
      TGT.set(held.x, GRAB, held.z);
      grip = 1 - Math.min(1, mt/0.18);
      if (mt > 0.2){
        held.state = 'carried';
        target = crates.find(c=> c.name === held.cls.name);
        mode = 'lift'; mt = 0;
      }
    } else if (mode === 'lift'){
      TGT.set(P.x, HOVER, P.z); grip = 0;
      if (mt > 0.18){ mode='move'; mt=0; }
    } else if (mode === 'move'){
      TGT.set(target.x, HOVER, target.z); grip = 0;
      if (P.distanceTo(TGT) < 0.28){ mode='place'; mt=0; }
    } else if (mode === 'place'){
      TGT.set(target.x, DROP, target.z); grip = 0;
      if (mt > 0.2 && P.y < DROP + 0.18){ mode='release'; mt=0; }
    } else if (mode === 'release'){
      grip = Math.min(1, mt/0.16);
      if (mt > 0.1 && held){
        held.state = 'crated'; held.host = target;
        held.x = P.x; held.y = P.y; held.z = P.z;
        held.vy = -0.3; held.vx = rnd(-0.1,0.1); held.vz = rnd(-0.1,0.1);
        held.still = 0; held.asleep = false;
        held.mesh.rotation.set(rnd(-0.18,0.18),
                               rnd(-0.26,0.26) + (Math.random()<0.5 ? 0 : Math.PI),
                               rnd(-0.14,0.14));
        for (const o of target.held){ o.asleep = false; o.still = 0; }
        target.held.push(held); target.n++; v.__placed++;
        if (target.held.length > 6) retire(target.held.shift());
        held = null;
      }
      if (mt > 0.22){ mode='wait'; mt=0; }
    }
    // the tool eases toward its command, so nothing snaps
    P.x = damp(P.x, TGT.x, 10, dt);
    P.y = damp(P.y, TGT.y, 11, dt);
    P.z = damp(P.z, TGT.z, 10, dt);
    poseArm();
    fingers.forEach(f=>{
      f.m.position.x = damp(f.m.position.x, f.sg*lerp(0.072, 0.14, grip), 12, dt);
    });

    for (const c of crates) if (c.held.length) settleCrate(c, dt);

    /* palletiser next door: a carton off the infeed, onto the next slot */
    palT += dt*0.2;
    if (palT >= 1){
      palT -= 1;
      palSlot++;
      if (palSlot >= slots.length){ palSlot = 0; slots.forEach(sl=> sl.mesh.visible = false); }
    }
    {
      const sl = slots[palSlot];
      const carrying = palT < 0.5;
      const u = carrying ? ease(palT/0.5) : ease((palT-0.5)/0.5);
      const from = carrying ? PICK : sl, to = carrying ? sl : PICK;
      const lift = Math.sin(u*Math.PI) * 0.9;
      const tx = lerp(from.x, to.x, u),
            tz = lerp(from.z, to.z, u),
            ty = lerp(from.y, to.y, u) + lift + (carrying ? BH/2 : 0.1);
      driveSixAxis(pal, tx, ty, tz);
      flyBox.position.set(tx, ty - BH/2, tz);
      flyBox.rotation.y = pal.swivel.rotation.y + pal.group.rotation.y;
      flyBox.visible = carrying;
      if (!carrying) sl.mesh.visible = true;
      for (let i=0;i<palSlot;i++) slots[i].mesh.visible = true;
    }

    /* welder next door: the torch tracks the seam and lays a bead behind it */
    weldT = (weldT + dt*0.26) % 1;
    const running = weldT < 0.72;
    const along = running ? weldT/0.72 : 1 - (weldT-0.72)/0.28;
    const seamX = lerp(SEAM_X0, SEAM_X1, along);
    driveSixAxis(weld, seamX, SEAM_Y + (running ? 0.012 : 0.22), SEAM_Z);
    const grown = running ? Math.max(0.02, seamX - SEAM_X0) : 0.02;
    bead.scale.x = grown;
    bead.position.x = SEAM_X0 + grown/2;
    bead.visible = running;
    arc.position.set(seamX, SEAM_Y + 0.02, SEAM_Z);
    const flick = running ? 0.55 + Math.random()*0.45 : 0;
    arc.material.opacity = flick;
    arc.scale.setScalar(0.7 + Math.random()*0.8);
    arcLight.position.copy(arc.position); arcLight.intensity = flick*4.5;
    const sp = spkGeo.attributes.position.array;
    for (let i=0;i<SPK;i++){
      spkLife[i] += dt*(1.5 + (i%5)*0.22);
      if (spkLife[i] > 1) spkLife[i] -= 1;
      const L = spkLife[i];
      sp[i*3]   = arc.position.x + Math.sin(i*2.1)*L*0.85;
      sp[i*3+1] = arc.position.y + L*0.75 - L*L*1.25;
      sp[i*3+2] = arc.position.z + Math.cos(i*1.7)*L*0.85;
    }
    spkGeo.attributes.position.needsUpdate = true;
    sparks.material.opacity = running ? 0.9 : 0;

    /* the hall keeps moving: the crane tracks across, the AGV runs its lane,
       and the two back cells work their benches */
    const ht = t * 0.25;
    hall.crane.group.position.x = Math.sin(ht*0.5) * 9;
    hall.crane.trolley.position.z = -17 + Math.sin(ht*0.8) * 5;
    hall.crane.rope.position.z = hall.crane.trolley.position.z;
    hall.crane.hook.position.z = hall.crane.trolley.position.z;
    const hoist = 4.55 + Math.sin(ht*0.6) * 0.9;
    hall.crane.hook.position.y = hoist;
    hall.crane.rope.position.y = hoist + 1.95;
    hall.crane.rope.scale.y = (8.3 - hoist) / 3.6;
    hall.arms.forEach((arm, i)=>{
      const ph = t*0.7 + i*2.1;
      arm.swivel.rotation.y   = Math.sin(ph)*0.75;
      arm.shoulder.rotation.x = -0.35 + Math.sin(ph*1.3)*0.3;
      arm.elbow.rotation.x    = 1.15 + Math.sin(ph*1.1)*0.28;
      arm.wrist.rotation.x    = -arm.shoulder.rotation.x - arm.elbow.rotation.x + 0.4;
    });
    hall.fork.forks.position.y = 0.3 + (Math.sin(t*0.35)*0.5 + 0.5) * 0.85;

    if (elCounts) elCounts.textContent = crates.map(c=> c.name + ' ' + c.n).join(' · ');
    if (elState) elState.textContent =
      mode === 'wait' ? 'waiting for part' :
      mode === 'track' || mode === 'down' ? 'tracking on the belt' :
      mode === 'grip' ? 'grip' :
      mode === 'release' || mode === 'place' ? 'place · ' + (target ? target.name : '') : mode;
  };

  /* The shadow pass redraws every caster, so only the cell's own silhouette
     casts: the neighbouring machines, the desk and the fruit read fine lit. */
  [pal.group, palletG, feedConv.group, weld.group, desk, chair, trayG]
    .forEach(g=> g.traverse(o=>{ if (o.isMesh) o.castShadow = false; }));
  for (const f of items) f.mesh.traverse(o=>{ if (o.isMesh) o.castShadow = false; });
  jigT.castShadow = part.castShadow = true;
  dtop.castShadow = true;

  /* the two feeds on the operator monitor */
  let feedTick = 0;
  v.offscreen = (renderer)=>{
    // one feed per pass, alternating, and nothing while the stage is still
    // sliding in: a second full render of the cell every frame is what the
    // monitor would otherwise cost
    if (v.shown < 0.45) return;
    feedTick++;
    if (feedTick % 2) return;
    const f = feeds[(feedTick >> 1) % feeds.length];
    const shadows = renderer.shadowMap.enabled;
    renderer.shadowMap.enabled = false;
    renderer.setScissorTest(false);
    renderer.setRenderTarget(f.rt);
    renderer.clear();
    renderer.render(s, f.cam);
    renderer.setRenderTarget(null);
    renderer.setScissorTest(true);
    renderer.shadowMap.enabled = shadows;
  };
}

/* =====================================================================
   05 — POMOGRADER : camera tunnel + three solenoid pushers
   ===================================================================== */
function pomegranate(){
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.27, 18, 14),
    new THREE.MeshStandardMaterial({color:0xa5201f, roughness:0.38, metalness:0.05, envMap:ENVMAP, envMapIntensity:0.9}));
  body.scale.set(1, 0.94, 1); body.castShadow = true; g.add(body);
  const crown = new THREE.Group(); crown.position.y = 0.24; g.add(crown);
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.07,0.1,0.07,10), M.plastic(0x7d2a20,0.6));
  crown.add(neck);
  for (let i=0;i<5;i++){
    const p = new THREE.Mesh(new THREE.ConeGeometry(0.03,0.1,5), M.plastic(0x8a3324,0.6));
    const a = i/5*Math.PI*2;
    p.position.set(Math.cos(a)*0.06, 0.06, Math.sin(a)*0.06);
    p.rotation.z = Math.cos(a)*0.5; p.rotation.x = -Math.sin(a)*0.5;
    crown.add(p);
  }
  return g;
}

function buildPomo(v){
  const s = v.scene;
  s.background = vGradient([[0,'#1a56b4'],[0.5,'#6fb0e4'],[1,'#bedbe8']]);
  studio(s, {keyPos:[-17,8.5,7], keyColor:0xffdcaa, keyI:2.5, sky:0xa6d2ff, ground:0x7a5e3c,
             hemi:0.6, fillColor:0xbcd8ff, fillI:0.34, shadowSize:18, shadowFar:70});
  v.target.set(-1.4,2.0,1.1); v.dist = 21; v.az = 0.40; v.elev = 0.49; v.swing = 0.16;
  // a dome rather than fog: the ground then meets a clean skyline, with none of
  // the white haze band that a fogged horizon was leaving behind
  const dome = new THREE.Mesh(new THREE.SphereGeometry(230, 40, 24),
    new THREE.MeshBasicMaterial({map: daySkyDome(), side: THREE.BackSide, fog: false}));
  s.add(dome);

  const floor = new THREE.Mesh(new THREE.PlaneGeometry(50,50), M.matte(0x7a6040));
  floor.rotation.x = -Math.PI/2; floor.receiveShadow = true; s.add(floor);

  const BY = 1.0, LEN = 10.6, WIDE = 1.2;
  const belt = conveyor(LEN, WIDE, BY, 5);
  belt.group.position.x = -2.3;                 // belt runs from -7.6 to 3.0
  s.add(belt.group);
  const BELT_X1 = 3.0;

  /* ---- the orchard this line sits in ---- */
  const soil = new THREE.Mesh(new THREE.PlaneGeometry(200,200),
    new THREE.MeshStandardMaterial({map:soilTexture(), roughness:0.96, metalness:0}));
  soil.rotation.x = -Math.PI/2; soil.position.set(0, 0.012, -30);
  soil.receiveShadow = true; s.add(soil);
  const barkM  = M.matte(0x4a3828);
  const leafM  = M.matte(0x2d5a34), leafM2 = M.matte(0x3a6e41);
  const berryG = new THREE.SphereGeometry(0.15, 8, 6);
  const berryM = new THREE.MeshStandardMaterial({color:0xaa2a22, roughness:0.4,
                    metalness:0.05, envMap:ENVMAP, envMapIntensity:0.8});
  function pomTree(tx, tz, near){
    const tr = new THREE.Group(); tr.position.set(tx, 0, tz); s.add(tr);
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.13,0.2,1.5,8), barkM);
    trunk.position.y = 0.75; trunk.castShadow = near; tr.add(trunk);
    for (let k=0;k<3;k++){
      const blob = new THREE.Mesh(new THREE.IcosahedronGeometry(0.92,0), k%2?leafM:leafM2);
      blob.position.set(rnd(-0.5,0.5), 1.75 + k*0.4, rnd(-0.5,0.5));
      blob.scale.set(rnd(0.85,1.2), rnd(0.7,1.0), rnd(0.85,1.2));
      blob.rotation.set(rnd(0,3), rnd(0,3), rnd(0,3));
      blob.castShadow = near; tr.add(blob);
    }
    for (let k=0;k<5;k++){
      const b = new THREE.Mesh(berryG, berryM);
      b.position.set(rnd(-0.85,0.85), 1.5 + rnd(0,1.1), rnd(-0.85,0.85));
      tr.add(b);
    }
    return tr;
  }
  for (let r=0;r<4;r++) for (let i=0;i<9;i++)
    pomTree(-23 + i*5.4 + rnd(-1,1), -8.5 - r*4.8 + rnd(-1.2,1.2), r === 0);
  // a far treeline, so the horizon recedes into something instead of a blank fade
  // a near-side row, kept out wide so it frames the shot instead of blocking it
  [[-17.5, 7.5], [-14.5, 12.5], [-21, 13], [15.5, 7], [19, 12], [13, 13.5]]
    .forEach(([tx,tz])=> pomTree(tx + rnd(-1,1), tz + rnd(-1,1), false));

  // grass tufts, taller weeds and dirt clods, thinned out where the line stands
  const clearOf = (x,z)=> !(Math.abs(z) < 3.6 && x > -11.5 && x < 10.5);
  // Weeds grow in clumps, not evenly spaced. Scattering them one by one over
  // the whole field was what made the ground look pricked with green spikes.
  function clumps(geo, mat, patches, per, sy, spread){
    const im = new THREE.InstancedMesh(geo, mat, patches*per);
    const d = new THREE.Object3D();
    let k = 0;
    for (let c=0; c<patches*4 && k < patches*per; c++){
      const cx = rnd(-30,28), cz = rnd(-28,15);
      if (!clearOf(cx,cz)) continue;
      const nHere = 2 + ((Math.random()*per)|0);
      for (let i=0;i<nHere && k<patches*per;i++){
        d.position.set(cx + rnd(-spread,spread), sy, cz + rnd(-spread,spread));
        d.rotation.set(rnd(-0.16,0.16), rnd(0,6), rnd(-0.16,0.16));
        d.scale.set(rnd(0.6,1.15), rnd(0.5,1.25), rnd(0.6,1.15));
        d.updateMatrix(); im.setMatrixAt(k++, d.matrix);
      }
    }
    im.count = k; s.add(im); return im;
  }
  clumps(new THREE.ConeGeometry(0.14, 0.14, 6), M.matte(0x3a4a1a), 140, 7, 0.07, 0.45);
  clumps(new THREE.ConeGeometry(0.04, 0.3, 3),  M.matte(0x4c5c24), 48, 4, 0.15, 0.28);

  /* ---- infeed tray: a full crate of fruit tipping onto the belt ---- */
  const TRAY_X = -8.6, LIP_X = -7.3;
  const tray = new THREE.Group(); tray.position.set(TRAY_X, 0, 0); s.add(tray);
  const TILT = -0.16;                                   // tipped so fruit runs out at +x
  const trayM = M.metal(0x8b93a5, 0.35);
  const bed = new THREE.Mesh(new THREE.BoxGeometry(2.7,0.09,1.7), trayM);
  bed.position.set(0, BY+0.62, 0); bed.rotation.z = TILT;
  bed.receiveShadow = true; bed.castShadow = true; tray.add(bed);
  [-1,1].forEach(sg=>{
    const w = new THREE.Mesh(new THREE.BoxGeometry(2.7,0.36,0.07), trayM);
    w.position.set(0, BY+0.79, sg*0.85); w.rotation.z = TILT; tray.add(w);
  });
  const backW = new THREE.Mesh(new THREE.BoxGeometry(0.07,0.55,1.7), trayM);
  backW.position.set(-1.33, BY+0.95, 0); tray.add(backW);
  [[-0.95,0.72],[-0.95,-0.72],[0.95,0.72],[0.95,-0.72]].forEach(([lx,lz])=>{
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.1, BY+0.55, 0.1), M.metal(0x4b5365,0.5));
    leg.position.set(lx, (BY+0.55)/2, lz); leg.castShadow = true; tray.add(leg);
  });
  // the heap waiting to be graded
  const heap = [];
  for (let i=0;i<9;i++){
    const col = i % 3, row = (i/3)|0;
    const fx = -0.95 + col*0.52;
    const pg = pomegranate();
    pg.scale.setScalar(rnd(0.9,1.04));
    pg.position.set(fx, BY + 0.62 - Math.sin(-TILT)*fx + 0.33, -0.5 + row*0.5 + rnd(-0.05,0.05));
    pg.rotation.set(rnd(0,6), rnd(0,6), rnd(0,6));
    tray.add(pg); heap.push(pg);
  }

  /* ---- camera tunnel: three Pi cameras in a light box ---- */
  const TUNNEL_X = -5.0;
  const tun = new THREE.Group(); tun.position.x = TUNNEL_X; s.add(tun);
  const shellM = M.paint(0x2a3140, 0.45);
  const roof = new THREE.Mesh(new THREE.BoxGeometry(2.2,0.1,2.0), shellM);
  roof.position.y = BY+1.5; roof.castShadow = true; tun.add(roof);
  [-1,1].forEach(sg=>{
    const w = new THREE.Mesh(new THREE.BoxGeometry(2.2,1.5,0.1), shellM);
    w.position.set(0, BY+0.75, sg*0.95); w.castShadow = true; tun.add(w);
  });
  // diffuse interior lighting
  const insideLight = new THREE.Mesh(new THREE.BoxGeometry(2.0,0.05,1.8), M.glow(0xf4f8ff, 1.2));
  insideLight.position.y = BY+1.42; tun.add(insideLight);
  const tunLamp = new THREE.PointLight(0xf0f6ff, 0.9, 5, 2);
  tunLamp.position.set(0, BY+1.2, 0); tun.add(tunLamp);
  // three cameras: top, and two at 45 degrees
  const cams = [];
  [[0, BY+1.28, 0, 0, 0], [0, BY+1.05, -0.62, 0.7, 1], [0, BY+1.05, 0.62, -0.7, 2]].forEach(([x,y,z,tilt],i)=>{
    const c = new THREE.Group(); c.position.set(x,y,z); c.rotation.x = tilt; tun.add(c);
    const bodyC = new THREE.Mesh(new THREE.BoxGeometry(0.22,0.22,0.16), M.paint(0x11151d,0.4));
    c.add(bodyC);
    const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.055,0.07,0.1,12), M.metal(0x0a0c11,0.1));
    lens.rotation.x = Math.PI/2; lens.position.z = -0.12; c.add(lens);
    const pwr = new THREE.Mesh(new THREE.SphereGeometry(0.018,6,6), M.glow(0x74ff9a, 2));
    pwr.position.set(0.08,0.08,0.09); c.add(pwr);
    // ribbon cable up to the roof
    const rib = new THREE.Mesh(new THREE.BoxGeometry(0.12,0.01,0.3), M.plastic(0xd8c08a,0.6));
    rib.position.set(0,0.1,0.14); c.add(rib);
    cams.push(c);
  });
  const flashPlane = new THREE.Mesh(new THREE.BoxGeometry(1.9,1.3,0.02),
    new THREE.MeshBasicMaterial({color:0xffffff, transparent:true, opacity:0, depthWrite:false}));
  flashPlane.rotation.y = Math.PI/2; flashPlane.position.set(0, BY+0.7, 0); tun.add(flashPlane);
  // a little controller box on the frame
  const pi = new THREE.Mesh(new THREE.BoxGeometry(0.5,0.1,0.34), M.paint(0x1d6b3f,0.5));
  pi.position.set(0, BY+1.62, 0.5); tun.add(pi);

  /* ---- three solenoid stations ---- */
  const GRADES = [
    {name:'Sun burn',        short:'SUN',    col:0xffa23d, x:-2.8},
    {name:'Bacteria blight', short:'BLIGHT', col:0xc07ce8, x:-0.7},
    {name:'Semi ripe',       short:'SEMI',   col:0xffd166, x:1.4}
  ];
  const stations = GRADES.map(g=>{
    const grp = new THREE.Group(); grp.position.set(g.x, 0, 0); s.add(grp);
    // solenoid body on the far side
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.17,0.17,0.72,16), M.metal(0x737c90,0.3));
    body.rotation.x = Math.PI/2; body.position.set(0, BY+0.3, -1.42); body.castShadow = true; grp.add(body);
    const coil = new THREE.Mesh(new THREE.CylinderGeometry(0.2,0.2,0.34,16), M.paint(0x2a3040,0.5));
    coil.rotation.x = Math.PI/2; coil.position.set(0, BY+0.3, -1.5); grp.add(coil);
    const bracket = new THREE.Mesh(new THREE.BoxGeometry(0.3,0.5,0.1), M.metal(0x5d6578,0.4));
    bracket.position.set(0, BY+0.1, -1.78); grp.add(bracket);
    // stand and brace, so the actuator is carried by something
    const stand = new THREE.Mesh(new THREE.BoxGeometry(0.13, BY+0.34, 0.13), M.metal(0x5d6578,0.4));
    stand.position.set(0, (BY+0.34)/2, -1.92); stand.castShadow = true; grp.add(stand);
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.44,0.06,0.44), M.metal(0x4b5365,0.5));
    foot.position.set(0, 0.03, -1.92); foot.receiveShadow = true; grp.add(foot);
    const brace = new THREE.Mesh(new THREE.BoxGeometry(0.08,0.08,1.25), M.metal(0x5d6578,0.4));
    brace.position.set(0, BY-0.06, -1.3); grp.add(brace);          // back to the belt frame
    const strut = new THREE.Mesh(new THREE.BoxGeometry(0.07,0.62,0.07), M.metal(0x5d6578,0.4));
    strut.position.set(0, BY+0.2, -1.86); strut.rotation.x = -0.35; grp.add(strut);
    const clampB = new THREE.Mesh(new THREE.BoxGeometry(0.3,0.26,0.16), M.metal(0x6b7486,0.4));
    clampB.position.set(0, BY+0.3, -1.68); grp.add(clampB);
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.055,0.055,1.0,10), M.metal(0xd4dae6,0.15));
    rod.rotation.x = Math.PI/2; rod.position.set(0, BY+0.3, -0.88); grp.add(rod);
    const pad = new THREE.Mesh(new THREE.BoxGeometry(0.34,0.3,0.07), M.rubber(0x262b36));
    pad.position.set(0, BY+0.3, -0.42); grp.add(pad);
    // chute on the near side
    const chute = new THREE.Mesh(new THREE.BoxGeometry(0.9,0.04,1.9), M.metal(0x97a0b2,0.3));
    chute.position.set(0, BY-0.14, 1.52); chute.rotation.x = 0.55; chute.receiveShadow = true; grp.add(chute);
    [-1,1].forEach(sg=>{
      const w = new THREE.Mesh(new THREE.BoxGeometry(0.04,0.24,1.9), M.metal(0x97a0b2,0.3));
      w.position.set(sg*0.45, BY-0.03, 1.52); w.rotation.x = 0.55; grp.add(w);
    });
    // bin
    const bin = new THREE.Group(); bin.position.set(0,0,2.5); grp.add(bin);
    bin.add(woodenCrate(g.col, 1.45, 0.74, 1.2));
    const lab = labelSprite(g.name.toUpperCase(), '#' + g.col.toString(16).padStart(6,'0'), 0.3);
    lab.position.set(0, 1.2, 0); bin.add(lab);
    return {...g, grp, rod, pad, fire:0, n:0, held:[], cap:5, cx:g.x, cz:2.5, hw:0.58, hd:0.46, cy:0.1};
  });

  /* ---- size grader: two diverging poles. Fruit rides the gap until it is
         wider than the fruit, so the small ones drop first and the big ones
         carry on to the far end. ---- */
  const SX = 2.9, EX = 7.1, SY = BY + 0.19, EY = BY + 0.02;
  const G0 = 0.3064, G1 = 0.5065;
  const gapAt  = x => G0 + (G1-G0)*clamp((x-SX)/(EX-SX), 0, 1);
  const railY  = x => SY + (EY-SY)*clamp((x-SX)/(EX-SX), 0, 1);
  const poleM  = M.metal(0xc2cad8, 0.22);
  const frameM = M.metal(0x6b7486, 0.4);
  const UP = new THREE.Vector3(0,1,0);
  [-1,1].forEach(sg=>{
    const a = new THREE.Vector3(SX, SY, sg*G0/2), b = new THREE.Vector3(EX, EY, sg*G1/2);
    const d = new THREE.Vector3().subVectors(b, a);
    const m = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, d.length(), 10), poleM);
    m.position.copy(a).addScaledVector(d, 0.5);
    m.quaternion.setFromUnitVectors(UP, d.clone().normalize());
    m.castShadow = true; s.add(m);
  });
  [[SX, SY], [(SX+EX)/2, (SY+EY)/2], [EX, EY]].forEach(([px, py])=>{
    [-1,1].forEach(sg=>{
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.08, py, 0.08), frameM);
      leg.position.set(px, py/2, sg*0.88); leg.castShadow = true; s.add(leg);
    });
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 1.84), frameM);
    bar.position.set(px, py, 0); s.add(bar);
  });

  const SIZES = [
    {name:'A1', col:0x74ecb0, x:4.0},
    {name:'A2', col:0x6fb6ff, x:5.2},
    {name:'A3', col:0xff9ec4, x:6.4}
  ];
  const sizers = SIZES.map(g=>{
    const grp = new THREE.Group(); grp.position.set(g.x, 0, 0); s.add(grp);
    grp.add(woodenCrate(g.col, 1.16, 0.74, 1.18));
    const lab = labelSprite(g.name, '#' + g.col.toString(16).padStart(6,'0'), 0.32);
    lab.position.set(0, 1.2, 0); grp.add(lab);
    return {...g, grp, n:0, held:[], cap:4, cx:g.x, cz:0, hw:0.44, hd:0.45, cy:0.1};
  });

  /* ---- yard clutter: empties waiting to be filled ---- */
  [[-6.2, 5.4, 0.4], [-4.9, 7.05, -0.25], [8.8, 3.2, 1.1]].forEach(([sx, sz, ry], i)=>{
    const stack = new THREE.Group();
    stack.position.set(sx, 0, sz); stack.rotation.y = ry; s.add(stack);
    for (let k=0;k<2+(i%2);k++){
      const c = woodenCrate(0xb08a5a, 1.1, 0.5, 0.95);
      c.position.y = k*0.5; c.rotation.y = rnd(-0.1,0.1);
      stack.add(c);
    }
  });
  // one crate already filled, waiting to go
  const fullCrate = new THREE.Group();
  fullCrate.position.set(-3.5, 0, 5.55); fullCrate.rotation.y = 0.22; s.add(fullCrate);
  fullCrate.add(woodenCrate(0xb08a5a, 1.2, 0.56, 1.0));
  for (let i=0;i<9;i++){
    const row = (i/4)|0, col = i % 4;
    const pg = pomegranate();
    const sc = rnd(0.66, 0.9);
    pg.scale.setScalar(sc);
    pg.position.set(-0.36 + col*0.25 + rnd(-0.03,0.03),
                    0.14 + row*0.17 + 0.27*sc,
                    -0.2 + row*0.22 + rnd(-0.04,0.04));
    pg.rotation.set(rnd(0,6), rnd(0,6), rnd(0,6));
    pg.castShadow = true;
    fullCrate.add(pg);
  }

  const pallet = new THREE.Group(); pallet.position.set(1.0, 0, 5.6); pallet.rotation.y = 0.3; s.add(pallet);
  for (let k=0;k<5;k++){
    const plank = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.05, 0.18), M.plastic(0x8a6a44, 0.9));
    plank.position.set(0, 0.14, -0.5 + k*0.25); plank.castShadow = true; pallet.add(plank);
  }
  [-0.55, 0, 0.55].forEach(bz=>{
    const bearer = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.1, 0.1), M.plastic(0x7a5c3a, 0.9));
    bearer.position.set(0, 0.06, bz); pallet.add(bearer);
  });

  /* ---- someone working the near tree into the infeed tray ---- */
  pomTree(-11.6, -3.1, true);
  const picker = new THREE.Group(); picker.position.set(-10.2, 0, 1.5);
  picker.rotation.y = -0.75; picker.scale.setScalar(1.12); s.add(picker);
  const skinM = M.matte(0xc08a62), shirtM = M.matte(0x44709e), legM = M.matte(0x2c3140);
  const strawM = M.matte(0xd3bd82);
  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.19,0.23,0.62,10), shirtM);
  torso.position.y = 1.06; torso.castShadow = true; picker.add(torso);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.145,12,10), skinM);
  head.position.y = 1.5; head.castShadow = true; picker.add(head);
  const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.32,0.32,0.03,14), strawM);
  brim.position.y = 1.59; brim.castShadow = true; picker.add(brim);
  const crownH = new THREE.Mesh(new THREE.CylinderGeometry(0.14,0.16,0.14,12), strawM);
  crownH.position.y = 1.655; picker.add(crownH);
  [-1,1].forEach(sg=>{
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.075,0.062,0.76,8), legM);
    leg.position.set(sg*0.095, 0.38, 0); leg.castShadow = true; picker.add(leg);
  });
  const idleArm = new THREE.Mesh(new THREE.CylinderGeometry(0.058,0.05,0.58,8), skinM);
  idleArm.position.set(-0.25, 1.03, 0.02); idleArm.rotation.z = 0.14; picker.add(idleArm);
  const armPivot = new THREE.Group(); armPivot.position.set(0.21, 1.3, 0.02); picker.add(armPivot);
  const armUp = new THREE.Mesh(new THREE.CylinderGeometry(0.058,0.05,0.6,8), skinM);
  armUp.position.y = -0.3; armUp.castShadow = true; armPivot.add(armUp);
  const pHand = new THREE.Mesh(new THREE.SphereGeometry(0.072,8,6), skinM);
  pHand.position.y = -0.62; armPivot.add(pHand);
  const picked = new THREE.Mesh(new THREE.SphereGeometry(0.1,10,8), berryM);
  picked.position.y = -0.72; picked.visible = false; armPivot.add(picked);
  let pickT = 0;

  /* ---- fruit ---- */
  const POOL = 22, fruit = [];
  for (let i=0;i<POOL;i++){
    const m = pomegranate(); m.visible = false; s.add(m);
    fruit.push({mesh:m, x:0, y:BY+0.36, z:0, vx:0, vz:0, vz2:0, vy:0, r:0.27, grade:null,
                inspected:false, host:null, shrink:0, still:0, asleep:false,
                state:'idle', label:null, spin:rnd(0,6)});
  }
  /* Fruit in a crate is not posed on a grid — it falls in, bounces off the
     boards and pushes the fruit already there out of the way, so the pile
     looks like a pile. Six to a crate, then the oldest is taken away. */
  function settleCrate(st, dt){
    const H = st.held;
    if (!H.length) return;
    let awake = false;
    for (const f of H){
      if (f.asleep) continue;
      awake = true;
      f.vy -= 11*dt;
      f.y += f.vy*dt; f.x += f.vx*dt; f.z += f.vz2*dt;
      f.vx *= 0.85; f.vz2 *= 0.85;
    }
    if (!awake) return;
    // push apart, then let the crate have the last word — doing it the other
    // way round is what used to launch a full crate into the air
    for (let it=0; it<3; it++){
      for (let i=0;i<H.length;i++) for (let j=i+1;j<H.length;j++){
        const a = H[i], b = H[j];
        let dx=b.x-a.x, dy=b.y-a.y, dz=b.z-a.z;
        let d = Math.hypot(dx,dy,dz);
        if (d < 1e-3){ dx = 0.004; dy = 0.01; dz = 0.004; d = Math.hypot(dx,dy,dz); }
        const need = a.r + b.r;
        if (d < need){
          // resolve a little at a time: correcting a deep overlap in one go is
          // what made a settled pile pop when the next fruit dropped in
          const push = Math.min((need-d)*0.3, 0.01);
          const k = push/d;
          a.x-=dx*k; a.y-=dy*k; a.z-=dz*k;
          b.x+=dx*k; b.y+=dy*k; b.z+=dz*k;
          if (push > 5e-4){ a.asleep = b.asleep = false; a.still = b.still = 0; }
        }
      }
      for (const f of H){
        const hw = Math.max(0.02, st.hw - f.r), hd = Math.max(0.02, st.hd - f.r);
        f.x = clamp(f.x, st.cx-hw, st.cx+hw);
        f.z = clamp(f.z, st.cz-hd, st.cz+hd);
        if (f.y < st.cy + f.r) f.y = st.cy + f.r;
      }
    }
    for (const f of H){
      if (!f.asleep){
        if (f.y <= st.cy + f.r + 1e-3 && f.vy < 0){ f.vy = 0; f.vx *= 0.6; f.vz2 *= 0.6; }
        const sp = Math.abs(f.vx) + Math.abs(f.vy) + Math.abs(f.vz2);
        f.still = sp < 0.06 ? f.still + dt : 0;
        if (f.still > 0.45){ f.asleep = true; f.vx = f.vy = f.vz2 = 0; }
        f.mesh.rotation.y += (f.vx + f.vz2)*dt*0.6;
      }
      f.mesh.position.set(f.x, f.y, f.z);
    }
  }
  function land(st, f, vy, vx, vz){
    f.state = 'inCrate'; f.host = st;
    f.vy = vy; f.vx = vx; f.vz2 = vz; f.still = 0; f.asleep = false;
    for (const o of st.held){ o.asleep = false; o.still = 0; }   // a new arrival wakes the pile
    st.held.push(f);
    if (st.held.length > (st.cap || 5)) retire(st.held.shift());
  }
  function retire(f){ f.state = 'retire'; f.shrink = 0; f.host = null; f.asleep = false; }
  function clearBatch(){
    for (const st of CRATES){
      for (const f of st.held) retire(f);
      st.held.length = 0;
      st.n = 0;
    }
    graded = 0; rejects = 0;
  }

  let rate = 0.7, spawnT = 0, nextIn = 0.8, graded = 0, rejects = 0, startT = 0;
  const elCounts = $('pg-counts'), elTp = $('pg-tp'), elState = $('pg-state');
  const rateEl = $('pg-rate');
  if (rateEl) rateEl.addEventListener('input', ()=> rate = +rateEl.value/10);
  const notes = ['HOG + LBP + Gabor → transformer head','3-view capture · 1280×720 @ 30 fps',
                 'solenoid offset 240 ms from trigger','edge inference on Raspberry Pi'];

  const CRATES = [...stations, ...sizers];
  v.__sizers = sizers;
  v.__crates = CRATES;
  v.update = (t, dt)=>{
    startT += dt;
    belt.tex.offset.x -= (rate*1.25*dt)/1.2;

    // once the crates are full the batch goes off to packing and a new one starts
    let heldNow = 0;
    for (const st of CRATES) heldNow += st.held.length;
    if (heldNow >= 16) clearBatch();

    spawnT += dt;
    if (spawnT > nextIn){
      spawnT = 0; nextIn = rnd(0.9,1.5)/Math.max(0.35, rate);
      const f = fruit.find(o=> o.state==='idle');
      if (f){
        const sc = rnd(0.62, 0.92);
        f.mesh.scale.setScalar(sc); f.r = 0.27*sc;
        f.x = LIP_X; f.z = rnd(-0.2,0.2); f.y = BY + 0.74;
        f.vz = 0; f.vy = 0; f.vx = 0; f.vz2 = 0; f.still = 0; f.asleep = false;
        f.grade = null; f.inspected = false; f.host = null;
        f.state = 'drop'; f.mesh.visible = true;
      }
    }

    let flashing = false;
    for (const f of fruit){
      if (f.state === 'drop'){                 // rolling off the tray lip onto the belt
        f.vy -= 9.0*dt;
        f.y += f.vy*dt;
        f.x += rate*1.6*dt;
        f.mesh.rotation.z -= dt*4;
        if (f.y <= BY + 0.36){ f.y = BY + 0.36; f.vy = 0; f.state = 'belt'; }
        f.mesh.position.set(f.x, f.y, f.z);
        continue;
      }
      if (f.state === 'size'){                 // riding the two diverging poles
        f.x += rate*1.9*dt;
        f.mesh.rotation.z -= rate*1.9*dt/0.27;
        const half = gapAt(f.x)/2;
        if (half >= f.r){                      // the gap has opened past its width
          f.state = 'sizedrop'; f.vy = -0.25; f.vx = rate*0.9; f.vz2 = rnd(-0.1,0.1);
        } else {
          f.y = railY(f.x) + Math.sqrt(Math.max(0, f.r*f.r - half*half));
          f.z = damp(f.z, 0, 7, dt);
          f.mesh.position.set(f.x, f.y, f.z);
        }
        if (f.x > EX + 0.5){ f.state='idle'; f.mesh.visible=false; }
        continue;
      }
      if (f.state === 'sizedrop'){
        f.vy -= 11*dt;
        f.y += f.vy*dt; f.x += f.vx*dt; f.vx *= 0.95;
        f.mesh.rotation.x += dt*3;
        f.mesh.position.set(f.x, f.y, f.z);
        if (f.y < 0.80){          // down inside the crate
          const st = sizers.reduce((best,c)=> Math.abs(c.x-f.x) < Math.abs(best.x-f.x) ? c : best, sizers[0]);
          st.n++;
          land(st, f, f.vy, f.vx*0.4, rnd(-0.1,0.1));
        }
        continue;
      }
      if (f.state === 'inCrate') continue;      // settleCrate drives these
      if (f.state === 'retire'){
        f.shrink += dt;
        const k = Math.max(0, 1 - f.shrink/0.4);
        f.mesh.scale.setScalar((f.r/0.27)*k);
        if (k <= 0){ f.state='idle'; f.mesh.visible=false; f.mesh.scale.setScalar(1); }
        continue;
      }
      if (f.state === 'belt'){
        f.x += rate*1.25*dt;
        f.mesh.rotation.z -= rate*1.25*dt/0.27;
        // inspected inside the tunnel: most fruit is sound and goes on to the sizer
        if (!f.inspected && f.x > TUNNEL_X){
          f.inspected = true; graded++; flashing = true;
          let txt = 'PASS', col = '#74ecb0';
          if (Math.random() < 0.45){
            f.grade = GRADES[(Math.random()*3)|0];
            rejects++;
            txt = f.grade.short; col = '#' + f.grade.col.toString(16).padStart(6,'0');
          }
          const lab = labelSprite(txt, col, 0.3);
          s.add(lab); f.label = {spr:lab, age:0};
        }
        // sound fruit runs off the belt end onto the sizing poles
        if (!f.grade && f.x > SX){
          f.state = 'size';
          f.mesh.position.set(f.x, f.y, f.z);
          continue;
        }
        // the matching solenoid fires
        if (f.grade){
          const st = stations.find(x=> x.name === f.grade.name);
          if (f.x > st.x - 0.1 && f.x < st.x + 0.3 && f.state === 'belt'){
            st.fire = 1; st.n++;
            f.state = 'pushed'; f.vz = 2.9;
          }
        }
        if (f.x > BELT_X1 + 0.4){ f.state='idle'; f.mesh.visible=false; }
      } else if (f.state === 'pushed'){
        f.z += f.vz*dt;
        f.x += rate*0.7*dt;
        f.mesh.rotation.x -= f.vz*dt/0.27;
        if (f.z > 0.75){                       // runs out onto the chute
          f.y = BY + 0.36 - (f.z-0.75)*0.62;
          f.vz = Math.max(1.6, f.vz*0.995);
        }
        if (f.z > 2.34){                       // off the end of the ramp into the crate
          const st = stations.find(x=> x.name === f.grade.name);
          land(st, f, -0.3, rnd(-0.15,0.15), 0.5);
        }
      }
      if (f.state === 'belt' || f.state === 'pushed') f.mesh.position.set(f.x, f.y, f.z);
      if (f.state === 'drop') f.mesh.position.set(f.x, f.y, f.z);
      if (f.label){
        f.label.age += dt;
        f.label.spr.position.set(f.x, f.y + 0.5 + f.label.age*0.2, f.z);
        f.label.spr.material.opacity = Math.max(0, 1 - f.label.age/1.5);
        if (f.label.age > 1.5){ s.remove(f.label.spr); f.label = null; }
      }
    }

    // solenoid pistons
    for (const st of stations){
      if (st.fire > 0) st.fire = Math.max(0, st.fire - dt*5);
      const ext = Math.sin(st.fire*Math.PI) * 0.62;
      st.rod.position.z = -0.88 + ext;
      st.pad.position.z = -0.42 + ext;
    }

    for (const st of stations) if (st.held.length) settleCrate(st, dt);
    for (const st of sizers)   if (st.held.length) settleCrate(st, dt);

    // the picker: reach into the tree, take one, drop it in the tray, repeat
    pickT = (pickT + dt) % 4.4;
    const ph = pickT / 4.4;
    const ease = k => k<0.5 ? 2*k*k : 1 - Math.pow(-2*k+2,2)/2;
    let swing;
    if (ph < 0.28){ swing = -2.0*ease(ph/0.28);            picked.visible = false; }
    else if (ph < 0.42){ swing = -2.0;                      picked.visible = ph > 0.35; }
    else if (ph < 0.72){ swing = -2.0 + 2.6*ease((ph-0.42)/0.30); picked.visible = true; }
    else if (ph < 0.80){ swing = 0.6;                       picked.visible = false; }
    else { swing = 0.6 - 0.6*ease((ph-0.80)/0.20);          picked.visible = false; }
    armPivot.rotation.z = swing;
    picker.rotation.y = -0.75 + Math.sin(ph*Math.PI*2)*0.22;

    heap.forEach((pg,i)=>{ pg.rotation.y += dt*0.12*(i%2?1:-1); });
    flashPlane.material.opacity = damp(flashPlane.material.opacity, flashing ? 0.55 : 0, 9, dt);
    insideLight.material.emissiveIntensity = flashing ? 5 : 1.2;
    tunLamp.intensity = flashing ? 3 : 0.9;

    if (elCounts) elCounts.textContent = sizers.map(x=> x.name + ' ' + x.n).join(' · ') + ' · rej ' + rejects;
    if (elTp) elTp.textContent = Math.round(graded / Math.max(1, startT) * 60) + ' / min';
    if (elState && (startT|0) % 5 === 0) elState.textContent = notes[((startT/5)|0) % notes.length];
  };
}

/* =====================================================================
   BOOT
   ===================================================================== */
initChrome();

if (typeof THREE === 'undefined' || !initRenderer()){
  noWebGL();
} else {
  TMPV = new THREE.Vector3();
  const BUILD = {vineyard:buildVineyard, drone:buildDrone, fold:buildFold, scara:buildScara, pomo:buildPomo};
  document.querySelectorAll('[data-scene]').forEach(sec=>{
    const stage = sec.querySelector('[data-stage]');
    const fn = BUILD[sec.dataset.scene];
    if (stage && fn) addView(stage, fn);
  });
  requestAnimationFrame(frame);
  warmScenes();
}
