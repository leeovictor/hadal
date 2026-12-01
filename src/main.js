import * as THREE from 'three';
import { createPip } from './pip.js';
import { createAngler } from './angler.js';
import { createWorld, VL } from './world.js';
import { createPost } from './post.js';
import { evaluate, shotAt, CARDS, DURATION, SHOTS } from './shots.js';
import { buildScore } from './audio.js';

const ASPECT = 2.39;
const params = new URLSearchParams(location.search);
const canvas = document.getElementById('c');
const stage = document.getElementById('stage');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.NoToneMapping;
renderer.autoClear = true;
renderer.setClearColor(0x000000, 1);

const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0x000000, 0.05);
const camera = new THREE.PerspectiveCamera(35, ASPECT, 0.08, 600);
scene.add(camera);

const world = createWorld(scene);
const pip = createPip();
scene.add(pip.root);
const angler = createAngler();
scene.add(angler.root);

const hemi = new THREE.HemisphereLight(0xffffff, 0x000000, 0);
const rim = new THREE.DirectionalLight(0xffffff, 0);
const key = new THREE.DirectionalLight(0xffffff, 0);
scene.add(hemi, rim, rim.target, key, key.target);
window.__scene = scene;
const eyeCatch = new THREE.PointLight(0xffffff, 0, 7, 2);
const farGlow = new THREE.PointLight(0x88ccff, 0, 60, 2);
scene.add(eyeCatch, farGlow);

const post = createPost(renderer);
let renderScale = parseFloat(params.get('scale') || '1');

function resize() {
  const w = innerWidth, h = innerHeight;
  let cw = w, ch = w / ASPECT;
  if (ch > h) { ch = h; cw = h * ASPECT; }
  stage.style.width = cw + 'px'; stage.style.height = ch + 'px';
  const pr = Math.min(devicePixelRatio, 2) * renderScale;
  const W = Math.round(cw * pr), H = Math.round(ch * pr);
  renderer.setPixelRatio(1);
  renderer.setSize(W, H, false);
  post.setSize(W, H);
  world.snowU.uPx.value = H * 0.9;
  document.documentElement.style.setProperty('--ch', ch + 'px');
}
addEventListener('resize', resize);
resize();

// ------------------------------------------------------------------ state application
const tmpA = new THREE.Vector3(), tmpB = new THREE.Vector3();
const lampPos = new THREE.Vector3(), lampDir = new THREE.Vector3();
const prevVP = new THREE.Matrix4();
const qInv = new THREE.Quaternion();

function setCamera(cam, st) {
  const ov = window.__camOverride;
  if (ov && cam === camera) { st.cam.pos = new THREE.Vector3(...ov.pos); st.cam.look = new THREE.Vector3(...ov.look); st.cam.fov = ov.fov || 35; if (ov.focus) st.focus = ov.focus; }
  cam.position.copy(st.cam.pos);
  cam.up.set(0, 1, 0);
  cam.lookAt(st.cam.look);
  if (cam.fov !== st.cam.fov) { cam.fov = st.cam.fov; cam.updateProjectionMatrix(); }
  cam.updateMatrixWorld(true);
}

const shadowCam = new THREE.PerspectiveCamera(35, ASPECT, 0.08, 600);
function cameraVP(st, out) {
  setCamera(shadowCam, st);
  return out.multiplyMatrices(shadowCam.projectionMatrix, shadowCam.matrixWorldInverse);
}

function pipFollowThrough(t, st) {
  const dt = 1 / 30;
  const sh = shotAt(t);
  const s1 = t - dt >= sh.t0 ? evaluate(t - dt) : st;
  const s2 = t - 2 * dt >= sh.t0 ? evaluate(t - 2 * dt) : s1;
  if (!s1.pip || !s2.pip) return;
  const p0 = st.pip.pos, p1 = s1.pip.pos, p2 = s2.pip.pos;
  const vel = tmpA.copy(p0).sub(p1).divideScalar(dt);
  const acc = tmpB.copy(p0).addScaledVector(p1, -2).add(p2).divideScalar(dt * dt);
  qInv.setFromEuler(new THREE.Euler(st.pip.pitch, st.pip.yaw, st.pip.roll, 'YXZ')).invert();
  vel.applyQuaternion(qInv); acc.applyQuaternion(qInv);
  const yawRate = (st.pip.yaw - s1.pip.yaw) / dt;
  const sqRate = (st.pip.squash - s1.pip.squash) / dt;
  const cl = (x, m) => Math.max(-m, Math.min(m, x));
  st.pip.antX = cl(-acc.z * 0.018 - vel.z * 0.05 + acc.y * 0.004, 0.55);
  st.pip.antZ = cl(yawRate * 0.12 + acc.x * 0.015 + vel.x * 0.03, 0.55);
  st.pip.antX += cl(-sqRate * 0.15, 0.2);
  const flare = cl(-vel.y * 0.05 - acc.y * 0.006, 0.4);
  st.pip.finL += flare; st.pip.finR += flare;
}

function applyState(st) {
  const t = st.t;
  VL.uTime.value = t;
  world.eelU.uTime.value = t;
  world.jU.uTime.value = t;
  world.setA.visible = st.env === 'A';
  world.setB.visible = st.env === 'B';
  world.snow.visible = !!st.env;
  world.bg.visible = !!st.env;

  scene.fog.color.set(st.env === 'A' ? st.fog.color : 0x010406);
  scene.fog.density = st.env === 'A' ? st.fog.density : 0.06;
  world.bgU.uTop.value.set(st.bg.top); world.bgU.uBot.value.set(st.bg.bot); world.bgU.uSun.value = st.bg.sun;
  hemi.color.set(st.hemi.sky); hemi.groundColor.set(st.hemi.ground); hemi.intensity = st.hemi.i;
  rim.color.set(st.rim.color); rim.intensity = st.rim.i;
  rim.position.copy(st.cam.look).addScaledVector(st.rim.dir.clone().normalize(), 30);
  rim.target.position.copy(st.cam.look);
  if (st.key) { key.color.set(st.key.color); key.intensity = st.key.i; key.position.copy(st.cam.look).addScaledVector(st.key.dir.clone().normalize(), 30); key.target.position.copy(st.cam.look); } else key.intensity = 0;
  if (st.eyeCatch) { eyeCatch.position.copy(st.eyeCatch.pos); eyeCatch.intensity = st.eyeCatch.i; eyeCatch.color.set(st.eyeCatch.col || 0xd8eeff); } else eyeCatch.intensity = 0;
  if (st.farGlow) { farGlow.position.copy(st.farGlow.pos); farGlow.intensity = 0.0; } else farGlow.intensity = 0;

  // pip
  pip.root.visible = !!st.pip;
  let spots = 0, pts = 0;
  if (st.pip) {
    pipFollowThrough(t, st);
    pip.apply(st.pip, t);
    pip.root.updateMatrixWorld(true);
    if (st.pip.lamp > 0.001) {
      pip.lampWorld(lampPos, lampDir);
      VL.uSpotPos.value[0].copy(lampPos); VL.uSpotDir.value[0].copy(lampDir);
      VL.uSpotCone.value[0].set(Math.cos(0.5), Math.cos(0.5 * 0.35));
      const k = st.pip.lamp * st.pip.lampPower * 0.2 * (st.volLamp ?? 1);
      VL.uSpotCol.value[0].set(0.85 * k, 0.95 * k, 1.0 * k);
      spots = 1;
    }
    if (st.pip.bulb > 0.001) {
      pip.bulbWorld(VL.uPtPos.value[pts]);
      const k = st.pip.bulb * 0.6 * (st.volBulb ?? 1);
      VL.uPtCol.value[pts].set(1.0 * k, 0.62 * k, 0.3 * k); pts++;
    }
  }
  // angler
  angler.root.visible = !!st.angler;
  if (st.angler) {
    angler.apply(st.angler, t);
    angler.root.updateMatrixWorld(true);
    angler.lureWorld(VL.uPtPos.value[pts]);
    const k = st.angler.lure * 6.0 * (st.volLure ?? 1);
    VL.uPtCol.value[pts].set(0.75 * k, 1.0 * k, 0.85 * k); pts++;
  }
  // eel
  world.eel.visible = !!st.eel;
  if (st.eel) { world.eel.position.set(st.eel.x, st.eel.y - 200 + 200, st.eel.z); world.eel.position.y = st.eel.y; world.eel.rotation.set(0, Math.PI / 2, 0.08); }
  world.setEyes(st.eyesOpen, t);
  // jelly
  world.jelly.visible = !!st.jelly;
  if (st.jelly) {
    world.jelly.position.copy(st.jelly.pos).sub(world.setB.position);
    world.jU.uGlow.value = st.jelly.glow;
    world.jellyLight.intensity = st.jelly.light;
    world.jelly.updateMatrixWorld(true);
    world.jellyLight.getWorldPosition(VL.uPtPos.value[pts]);
    const k = st.jelly.light * 0.35;
    VL.uPtCol.value[pts].set(1.0 * k, 0.6 * k, 0.33 * k); pts++;
  }
  if (st.farGlow) {
    VL.uPtPos.value[pts].copy(st.farGlow.pos);
    const k = st.farGlow.i * 0.05;
    VL.uPtCol.value[pts].set(st.farGlow.col.x * k, st.farGlow.col.y * k, st.farGlow.col.z * k); pts++;
  }
  VL.uSpotN.value = spots; VL.uPtN.value = Math.min(pts, 4);
  VL.uSunCol.value.set(0.35, 0.75, 1.0).multiplyScalar(st.sun * 0.35);
  VL.uSunTop.value = 40;
  world.snowU.uAmb.value = st.snowAmb;
  world.snowU.uSunLvl.value = st.snowSun;

  // bubbles
  const list = [];
  if (st.bubbles) {
    const b = st.bubbles;
    const sh = shotAt(t);
    for (let i = 0; i < b.n; i++) {
      const h = Math.sin(i * 91.7) * 43758.5453; const r = h - Math.floor(h);
      const birth = b.t0 + ((i + r * 0.8) / b.n) * (b.t1 - b.t0);
      const age = t - birth;
      if (age < 0 || age > 2.6) continue;
      const p = b.from(birth - sh.t0);
      const rise = (b.rise || 0.9) * age + 0.3 * age * age;
      p.x += Math.sin(age * 7 + i) * 0.05 * age + (r - 0.5) * 0.3;
      p.z += Math.cos(age * 6 + i * 1.3) * 0.05 * age + (r - 0.5) * 0.2;
      p.y += rise;
      list.push({ x: p.x, y: p.y, z: p.z, s: (0.025 + 0.05 * r) * Math.min(1, age * 8) });
    }
  }
  world.setBubbles(list);
  world.bubU.uLvl.value = st.env === 'A' ? 1.2 : 0.5;

  // camera
  setCamera(camera, st);
  world.snowU.uCamPos.value.copy(camera.position);
}

// ------------------------------------------------------------------ overlay
const cardEls = Object.fromEntries(CARDS.map(([id]) => [id, document.getElementById(id)]));
const depthEl = document.getElementById('depth');
function overlay(t, st) {
  const ss = (a, b, x) => { const u = Math.min(1, Math.max(0, (x - a) / (b - a))); return u * u * (3 - 2 * u); };
  for (const [id, a, b] of CARDS) {
    const el = cardEls[id]; if (!el) continue;
    const o = ss(a, a + 0.6, t) * (1 - ss(b - 0.5, b, t));
    el.style.opacity = o.toFixed(3);
    el.style.transform = `translateY(-50%) scale(${(1 + 0.03 * ss(a, b, t)).toFixed(4)})`;
  }
  if (st.depth != null) {
    depthEl.style.opacity = '0.8';
    depthEl.textContent = `DEPTH  ${st.depth.toLocaleString('en-US').padStart(6, ' ')} m`;
  } else depthEl.style.opacity = '0';
}

// ------------------------------------------------------------------ frame
function renderAt(t) {
  const st = evaluate(t);
  applyState(st);
  if (window.__camOverride) setCamera(camera, st);
  // motion-blur reference: camera at t - 1/48 within the same shot
  const sh = shotAt(t);
  const tp = t - 1 / 48;
  if (tp >= sh.t0 && !window.__camOverride) cameraVP(evaluate(tp), prevVP); else prevVP.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  // rescale shutter for the shot
  if (st.fade <= 0.0001) {
    renderer.setRenderTarget(null); renderer.setClearColor(0, 1); renderer.clear();
  } else {
    post.render(scene, camera, prevVP, {
      scatter: st.scatter, ext: st.ext, sun: st.sun, maxDist: st.maxDist,
      focus: Math.max(0.3, st.focus), aperture: st.aperture,
      bloom: st.bloom, exposure: st.exposure, fade: st.fade, time: t, warm: st.warm,
    });
  }
  overlay(t, st);
}

// ------------------------------------------------------------------ playback
let audioCtx = null, startAt = 0, playing = false, buffer = null, src = null;
let pausedT = parseFloat(params.get('t') || '0');
window.__seek = (t) => { pausedT = t; renderAt(t); return evaluate(t).shot; };
window.__state = (t) => evaluate(t);

function now() {
  if (!playing) return pausedT;
  const lat = audioCtx.outputLatency || audioCtx.baseLatency || 0;
  return audioCtx.currentTime - startAt - lat;
}
let warming = false;
function loop() {
  requestAnimationFrame(loop);
  if (warming) return;
  let t = now();
  if (playing && t >= DURATION) { playing = false; pausedT = DURATION; document.getElementById('start').classList.remove('hidden'); document.getElementById('play').textContent = 'Play again'; }
  t = Math.max(0, Math.min(DURATION, t));
  renderAt(t);
}

// Pre-render a few frames of every shot behind the start screen so every shader program
// (each material x light/shadow configuration a shot uses), shadow map and GPU buffer is
// compiled and uploaded before playback — no hitches at shot changes.
async function warmup(btn) {
  const gl = renderer.getContext();
  const px = new Uint8Array(4);
  const times = [];
  for (const sh of SHOTS) for (const f of [0.02, 0.5, 0.98]) times.push(sh.t0 + (sh.t1 - sh.t0) * f);
  for (let i = 0; i < times.length; i++) {
    btn.textContent = `Preparing ${Math.round((i / times.length) * 100)}%`;
    renderAt(Math.min(times[i], DURATION - 0.01));
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); // block until the GPU has really finished
    await new Promise((r) => requestAnimationFrame(r));
  }
  renderAt(pausedT);
}

async function prepareAudio() {
  const btn = document.getElementById('play');
  try {
    const score = buildScore();           // offline audio renders on its own thread meanwhile
    warming = true;
    await warmup(btn);
    warming = false;
    btn.textContent = 'Composing score…';
    buffer = await score;
    btn.disabled = false; btn.textContent = 'Play';
  } catch (e) {
    console.error(e); btn.disabled = false; btn.textContent = 'Play (no audio)';
  }
}
function play() {
  audioCtx = audioCtx || new AudioContext({ latencyHint: 'playback', sampleRate: 48000 });
  if (src) { try { src.stop(); } catch (e) { /* ignore */ } }
  src = audioCtx.createBufferSource();
  if (buffer) src.buffer = buffer;
  src.connect(audioCtx.destination);
  const t0 = audioCtx.currentTime + 0.15;
  src.start(t0);
  startAt = t0;
  playing = true;
  document.getElementById('start').classList.add('hidden');
}
document.getElementById('play').addEventListener('click', play);
addEventListener('keydown', (e) => {
  if (e.key === 'f') { document.documentElement.requestFullscreen?.(); }
});

if (params.has('t')) document.getElementById('start').classList.add('hidden');
prepareAudio();
loop();

// dev: contact sheet of several frames  (__sheet([t1,t2,...], cols))
window.__sheet = (times, cols = 2) => {
  let el = document.getElementById('sheet');
  if (!el) { el = document.createElement('canvas'); el.id = 'sheet'; el.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;object-fit:contain;z-index:99;background:#222'; document.body.appendChild(el); }
  const w = canvas.width / 2, h = canvas.height / 2, rows = Math.ceil(times.length / cols);
  el.width = w * cols; el.height = h * rows;
  const g = el.getContext('2d');
  times.forEach((t, i) => { renderAt(t); g.drawImage(canvas, (i % cols) * w, Math.floor(i / cols) * h, w, h); g.fillStyle = '#ff0'; g.font = '20px monospace'; g.fillText(t.toFixed(2), (i % cols) * w + 8, Math.floor(i / cols) * h + 24); });
  el.style.display = 'block';
  return 'ok';
};
window.__unsheet = () => { const el = document.getElementById('sheet'); if (el) el.style.display = 'none'; };
