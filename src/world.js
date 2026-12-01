// Environments: open-water descent (set A) and the hadal trench (set B) with its whale fall,
// boulders, the eel, the watching eyes, the little jellyfish, marine snow and bubbles.
import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { procMaterial } from './materials.js';
import { fbm3, ridged3, rng } from './noise.js';
import { NOISE_GLSL } from './noise.js';

const ss = THREE.MathUtils.smoothstep;
export const TRENCH_Y = -200;

// shared light description used by volumetrics + particles
export const VL = {
  uSpotN: { value: 0 },
  uSpotPos: { value: [new THREE.Vector3(), new THREE.Vector3()] },
  uSpotDir: { value: [new THREE.Vector3(0, -1, 0), new THREE.Vector3(0, -1, 0)] },
  uSpotCone: { value: [new THREE.Vector2(0.8, 0.9), new THREE.Vector2(0.8, 0.9)] },
  uSpotCol: { value: [new THREE.Vector3(), new THREE.Vector3()] },
  uPtN: { value: 0 },
  uPtPos: { value: [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()] },
  uPtCol: { value: [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()] },
  uSunCol: { value: new THREE.Vector3() },
  uSunTop: { value: 30 },
  uTime: { value: 0 },
};

export const LIGHT_GLSL = /* glsl */ `
uniform int uSpotN; uniform vec3 uSpotPos[2]; uniform vec3 uSpotDir[2]; uniform vec2 uSpotCone[2]; uniform vec3 uSpotCol[2];
uniform int uPtN; uniform vec3 uPtPos[4]; uniform vec3 uPtCol[4];
uniform vec3 uSunCol; uniform float uSunTop; uniform float uTime;
float hgPhase(float c, float g){ float g2 = g*g; return (1.0 - g2) / (12.566 * pow(1.0 + g2 - 2.0*g*c, 1.5)); }
vec3 lightAt(vec3 p, vec3 viewDir, float gSpot, float gPt){
  vec3 li = vec3(0.0);
  for (int k = 0; k < 2; k++) {
    if (k >= uSpotN) break;
    vec3 dv = p - uSpotPos[k]; float r2 = dot(dv, dv); vec3 l = dv * inversesqrt(r2);
    float cone = smoothstep(uSpotCone[k].x, uSpotCone[k].y, dot(l, uSpotDir[k]));
    li += uSpotCol[k] * cone / (r2 + 0.6) * hgPhase(dot(l, -viewDir), gSpot);
  }
  for (int k = 0; k < 4; k++) {
    if (k >= uPtN) break;
    vec3 dv = p - uPtPos[k]; float r2 = dot(dv, dv); vec3 l = dv * inversesqrt(r2);
    li += uPtCol[k] / (r2 + 0.25) * hgPhase(dot(l, -viewDir), gPt);
  }
  return li;
}
float sunShaft(vec3 p){
  vec2 q = p.xz + vec2(0.25, 0.1) * (uSunTop - p.y);
  float n = snoise(vec3(q * 0.16, uTime * 0.07)) * 0.6 + snoise(vec3(q * 0.42, uTime * 0.11 + 4.0)) * 0.4;
  return pow(clamp(n * 0.5 + 0.55, 0.0, 1.0), 4.0) * 2.4 + 0.06;
}
`;

// --------------------------------------------------------------- terrain functions
export function wallX(side, y, z) {
  const d = 2.0 * (fbm3(z * 0.055, y * 0.07, side * 3.1, 4) * 0.5 + 0.5)
    + 1.3 * ridged3(z * 0.11 + 7, y * 0.16, side * 1.7, 3)
    + 0.35 * fbm3(z * 0.4, y * 0.4, side * 9.0, 3)
    + Math.max(0, y + 12) * 0.07
    + ss(-z, 26, 42) * 9.0;
  return side * (8 + d);
}
export function floorY(x, z) {
  return -12 + 0.45 * fbm3(x * 0.09, z * 0.09, 2.0, 4) + 0.12 * fbm3(x * 0.45, z * 0.45, 5.0, 3) + ss(Math.abs(x), 4.5, 9.5) * 1.6
    - 26 * ss(-z, 30.5, 44) + 1.2 * ridged3(x * 0.2, z * 0.2, 3.0, 2) * ss(-z, 30, 36);
}

function smoothNormals(g) { g.deleteAttribute('normal'); g.deleteAttribute('uv'); const m = mergeVertices(g, 1e-5); m.computeVertexNormals(); return m; }

// tapered tube with rounded ends (no open caps)
function boneTube(points, r0, r1, seg = 140, radial = 28) {
  const curve = new THREE.CatmullRomCurve3(points, false, 'centripetal');
  const g = new THREE.TubeGeometry(curve, seg, 1, radial, false);
  const p = g.attributes.position;
  const ring = radial + 1;
  for (let i = 0; i <= seg; i++) {
    const u = i / seg;
    const c = curve.getPointAt(u);
    let r = THREE.MathUtils.lerp(r0, r1, u) * (1 + 0.12 * Math.sin(u * 23.0) * Math.sin(u * 7.0));
    const capL = 0.06;
    if (u < capL) r *= Math.sqrt(Math.max(0, 1 - ((capL - u) / capL) ** 2)) * 0.98 + 0.02;
    if (u > 1 - capL) r *= Math.sqrt(Math.max(0, 1 - ((u - 1 + capL) / capL) ** 2)) * 0.98 + 0.02;
    for (let j = 0; j < ring; j++) {
      const k = i * ring + j;
      const v = new THREE.Vector3(p.getX(k), p.getY(k), p.getZ(k)).sub(c);
      v.normalize().multiplyScalar(r);
      p.setXYZ(k, c.x + v.x, c.y + v.y, c.z + v.z);
    }
  }
  return smoothNormals(g);
}

export function createWorld(scene) {
  const R = rng(42);
  const setA = new THREE.Group(); // open water
  const setB = new THREE.Group(); // trench
  setB.position.y = TRENCH_Y;
  scene.add(setA, setB);

  // ---------- background gradient dome
  const bgU = { uTop: { value: new THREE.Color(0x000000) }, uBot: { value: new THREE.Color(0x000000) }, uSun: { value: 0 }, uTime: VL.uTime };
  const bg = new THREE.Mesh(new THREE.SphereGeometry(500, 64, 32), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false, uniforms: bgU,
    vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); vec4 p = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_Position = p.xyww; }`,
    fragmentShader: `${NOISE_GLSL}
      uniform vec3 uTop, uBot; uniform float uSun, uTime; varying vec3 vDir;
      void main(){ vec3 d = normalize(vDir);
        float h = smoothstep(-0.3, 1.0, d.y);
        vec3 c = mix(uBot, uTop, h*h);
        float sun = pow(max(dot(d, normalize(vec3(0.15, 1.0, 0.05))), 0.0), 18.0);
        float rip = snoise(vec3(d.xz / max(d.y, 0.15) * 3.0, uTime*0.25)) * 0.5 + 0.5;
        c += uSun * sun * (0.6 + 0.6*rip) * vec3(0.55, 0.85, 1.0);
        gl_FragColor = vec4(c, 1.0); }`,
  }));
  bg.renderOrder = -10;
  bg.frustumCulled = false;
  scene.add(bg);

  // ---------- trench walls
  const rockMat = procMaterial('rock', { physical: {} });
  for (const side of [-1, 1]) {
    let g = new THREE.PlaneGeometry(130, 56, 390, 168);
    g.rotateY(side < 0 ? Math.PI / 2 : -Math.PI / 2);
    g.translate(0, -12, -40);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) p.setX(i, wallX(side, p.getY(i), p.getZ(i)));
    g.computeVertexNormals();
    const wall = new THREE.Mesh(g, rockMat);
    wall.receiveShadow = true; wall.castShadow = true;
    setB.add(wall);
  }
  // floor
  {
    const g = new THREE.PlaneGeometry(46, 130, 184, 520);
    g.rotateX(-Math.PI / 2);
    g.translate(0, 0, -40);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) p.setY(i, floorY(p.getX(i), p.getZ(i)));
    g.computeVertexNormals();
    const floor = new THREE.Mesh(g, rockMat);
    floor.receiveShadow = true;
    setB.add(floor);
  }
  // boulders
  const boulderGeo = (() => {
    let g = new THREE.IcosahedronGeometry(1, 28);
    g = smoothNormals(g);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const v = new THREE.Vector3(p.getX(i), p.getY(i), p.getZ(i));
      const d = 1 + 0.28 * fbm3(v.x * 1.2, v.y * 1.2, v.z * 1.2, 5) + 0.12 * ridged3(v.x * 2, v.y * 2, v.z * 2, 3);
      v.multiplyScalar(d);
      v.y *= 0.7;
      p.setXYZ(i, v.x, v.y, v.z);
    }
    g.computeVertexNormals();
    return g;
  })();
  const boulderSpots = [[7.2, -19.2, 1.4], [5.0, -23.3, 1.2], [-6.2, -2, 1.6], [6.5, 4, 1.8], [-6.5, -27, 1.5], [6.8, -33, 2.0], [-5.8, -45, 1.7], [4.0, -48, 1.2], [-7.0, -14, 1.1], [7.0, -9, 1.3], [-4.2, -36, 0.9], [5.6, -28.5, 0.8]];
  for (const [x, z, s] of boulderSpots) {
    const b = new THREE.Mesh(boulderGeo, rockMat);
    b.position.set(x, floorY(x, z) + s * 0.25, z);
    b.scale.setScalar(s);
    b.rotation.y = R() * 6.28;
    b.castShadow = b.receiveShadow = true;
    setB.add(b);
  }

  // ---------- whale fall
  const boneMat = procMaterial('bone', { physical: { sheen: 0.3, sheenColor: new THREE.Color(0xfff0d0) } });
  const whale = new THREE.Group();
  setB.add(whale);
  const ribZ = [];
  for (let k = 0; k < 11; k++) ribZ.push(-4.5 - 1.2 * k);
  ribZ.forEach((z, k) => {
    const sc = 0.82 + 0.18 * Math.sin((k / 10) * Math.PI);
    const broken = k === 3 || k === 8;
    const pts = [[2.0, -11.3], [1.3, -8.6], [-0.4, -6.9], [-2.6, -6.6], [-4.3, -7.9], [-5.1, -10.2], [-5.3, floorY(-5.3, z) - 0.5]]
      .map(([x, y], i) => new THREE.Vector3(2.0 + (x - 2.0) * sc, -11.3 + (y + 11.3) * (i === 6 ? 1 : sc), z + Math.sin(i * 0.9 + k) * 0.12));
    pts[6].y = floorY(pts[6].x, z) - 0.5;
    const used = broken ? pts.slice(0, k === 3 ? 4 : 5) : pts;
    const rib = new THREE.Mesh(boneTube(used, 0.26, broken ? 0.16 : 0.12), boneMat);
    rib.castShadow = rib.receiveShadow = true;
    whale.add(rib);
  });
  // vertebrae
  const vertGeo = smoothNormals(new THREE.CapsuleGeometry(0.42, 0.45, 16, 40).rotateX(Math.PI / 2));
  const procGeo = smoothNormals(new THREE.CapsuleGeometry(0.12, 0.7, 12, 24));
  for (let i = 0; i < 18; i++) {
    const z = -3.6 - i * 0.78;
    const y = floorY(2.0, z) + 0.28;
    const v = new THREE.Mesh(vertGeo, boneMat);
    v.position.set(2.0, y, z); v.rotation.set(0.05 * Math.sin(i), 0.08 * Math.sin(i * 1.7), 0.1);
    whale.add(v);
    const pr = new THREE.Mesh(procGeo, boneMat);
    pr.position.set(2.15, y + 0.55, z); pr.rotation.set(-0.35, 0, -0.2);
    whale.add(pr);
    v.castShadow = v.receiveShadow = pr.castShadow = pr.receiveShadow = true;
  }
  // mandible lying on the floor
  {
    const pts = [];
    for (let i = 0; i <= 6; i++) { const z = -1.5 - i * 2.2; const x = 4.4 + Math.sin(i * 0.5) * 0.8; pts.push(new THREE.Vector3(x, floorY(x, z) + 0.12, z)); }
    const m = new THREE.Mesh(boneTube(pts, 0.34, 0.22, 200, 32), boneMat);
    m.castShadow = m.receiveShadow = true;
    whale.add(m);
  }

  // ---------- eel (passes behind Pip in shot 3)
  const eelU = { uTime: { value: 0 }, uAmp: { value: 1.6 } };
  const EEL_L = 36;
  const eelGeo = (() => {
    let g = new THREE.CylinderGeometry(1, 1, EEL_L, 40, 420, true);
    g.rotateX(Math.PI / 2);
    g = smoothNormals(g);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const u = p.getZ(i) / EEL_L + 0.5; // 0 tail .. 1 head
      let r = 1.35 * Math.pow(Math.sin(Math.PI * Math.min(1, u * 1.04)), 0.55) * (0.55 + 0.45 * u);
      r = Math.max(r, 0.002);
      p.setX(i, p.getX(i) * r);
      p.setY(i, p.getY(i) * r * 1.15);
    }
    g.computeVertexNormals();
    return g;
  })();
  const eelMat = procMaterial('flesh', {
    photo: 4.0, key: 'eel', extraUniforms: eelU, physical: { clearcoat: 0.5 },
    vertDecl: 'uniform float uTime; uniform float uAmp;',
    vertBegin: `{ float u = position.z / ${EEL_L.toFixed(1)} + 0.5; float a = uAmp * (0.25 + 0.75 * (1.0 - u)); transformed.x += a * sin(position.z * 0.33 - uTime * 2.2); }`,
    normBegin: `{ float u = position.z / ${EEL_L.toFixed(1)} + 0.5; float a = uAmp * (0.25 + 0.75 * (1.0 - u)); float sl = a * 0.33 * cos(position.z * 0.33 - uTime * 2.2); objectNormal = normalize(vec3(objectNormal.x, objectNormal.y, objectNormal.z - sl * objectNormal.x)); }`,
  });
  const eel = new THREE.Mesh(eelGeo, eelMat);
  eel.frustumCulled = false;
  setB.add(eel);

  // ---------- watching eyes on the left wall
  const EYE_N = 64;
  const eyeInst = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 24, 16), new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), EYE_N);
  eyeInst.frustumCulled = false;
  const eyeData = [];
  {
    const cols = [[1.0, 0.95, 0.55], [0.75, 1.0, 0.55], [1.0, 0.55, 0.35], [0.85, 0.95, 1.0]];
    for (let i = 0; i < EYE_N / 2; i++) {
      const z = -6 - R() * 22, y = -10.6 + R() * 8.5;
      const x = wallX(-1, y, z) + 0.9 + R() * 1.0;
      const s = 0.06 + Math.pow(R(), 3) * 0.22;
      const sep = s * (3.2 + R() * 1.5);
      const c = cols[Math.floor(R() * cols.length)];
      const delay = R();
      for (const e of [-1, 1]) eyeData.push({ pos: new THREE.Vector3(x, y, z + e * sep * 0.5), s, c, delay, blinkPhase: R() * 10 });
    }
    eyeData.forEach((d, i) => eyeInst.setColorAt(i, new THREE.Color(d.c[0] * 6, d.c[1] * 6, d.c[2] * 6)));
  }
  setB.add(eyeInst);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3();
  function setEyes(open, time) {
    eyeData.forEach((d, i) => {
      const o = ss(open, d.delay * 0.75, d.delay * 0.75 + 0.25);
      const blink = 1 - Math.pow(Math.max(0, Math.sin(time * 0.9 + d.blinkPhase * 7)), 60);
      sc.set(d.s * 0.55, d.s * Math.max(0.0001, o * blink), d.s);
      m4.compose(d.pos, q, sc);
      eyeInst.setMatrixAt(i, m4);
    });
    eyeInst.instanceMatrix.needsUpdate = true;
    eyeInst.visible = open > 0.001;
  }

  // ---------- jellyfish (ending)
  const jelly = new THREE.Group();
  setB.add(jelly);
  const jU = { uTime: { value: 0 }, uGlow: { value: 1 } };
  const bellPts = [];
  for (let i = 0; i <= 40; i++) {
    const t = i / 40;
    const a = t * Math.PI * 0.55;
    bellPts.push(new THREE.Vector2(Math.max(0.0005, Math.sin(a) * 0.42 * (1 + 0.1 * t)), Math.cos(a) * 0.34 - 0.06 * t * t));
  }
  const bellGeo = new THREE.LatheGeometry(bellPts, 64);
  const jellyMat = new THREE.ShaderMaterial({
    uniforms: jU, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    vertexShader: `uniform float uTime; varying vec3 vN; varying vec3 vV; varying vec3 vP;
      void main(){ vec3 p = position; float pulse = sin(uTime*2.6); float rim = smoothstep(0.1, 0.45, length(p.xz));
        p.xz *= 1.0 + 0.12*pulse*rim; p.y += -0.05*pulse*rim; vP = position;
        vec4 mv = modelViewMatrix * vec4(p,1.0); vN = normalize(normalMatrix*normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix*mv; }`,
    fragmentShader: `${NOISE_GLSL} uniform float uGlow; uniform float uTime; varying vec3 vN; varying vec3 vV; varying vec3 vP;
      void main(){ float f = 1.0 - abs(dot(normalize(vN), vV)); f = pow(f, 2.2);
        float ang = atan(vP.z, vP.x); float canals = pow(abs(sin(ang*4.0)), 30.0);
        float n = snoise(vP*9.0 + uTime*0.3)*0.5+0.5;
        vec3 warm = vec3(1.0, 0.55, 0.25), pink = vec3(1.0, 0.35, 0.5);
        vec3 c = mix(warm, pink, f) * (0.12 + f*1.4 + canals*0.5 + n*0.15) * uGlow;
        gl_FragColor = vec4(c, 1.0); }`,
  });
  const bell = new THREE.Mesh(bellGeo, jellyMat);
  jelly.add(bell);
  const core = new THREE.Mesh(new THREE.SphereGeometry(0.12, 32, 24), new THREE.MeshBasicMaterial({ color: new THREE.Color(3.0, 1.6, 0.7) }));
  core.position.y = 0.12;
  jelly.add(core);
  const tentMat = new THREE.ShaderMaterial({
    uniforms: jU, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `uniform float uTime; attribute float aU; varying float vU;
      void main(){ vec3 p = position; vU = aU; p.x += sin(uTime*2.0 - aU*7.0 + position.z*9.0)*0.06*aU; p.z += cos(uTime*1.7 - aU*6.0 + position.x*9.0)*0.06*aU;
        gl_Position = projectionMatrix*modelViewMatrix*vec4(p,1.0); }`,
    fragmentShader: `uniform float uGlow; varying float vU; void main(){ gl_FragColor = vec4(vec3(1.0,0.5,0.3)*(1.0-vU)*0.9*uGlow, 1.0); }`,
  });
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const r = 0.36;
    const pts = [];
    for (let j = 0; j <= 8; j++) pts.push(new THREE.Vector3(Math.cos(a) * r * (1 - j * 0.03), -0.05 - j * 0.12, Math.sin(a) * r * (1 - j * 0.03)));
    const g = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 48, 0.008, 6);
    const au = new Float32Array(g.attributes.position.count);
    for (let k = 0; k < au.length; k++) au[k] = Math.floor(k / 7) / 48;
    g.setAttribute('aU', new THREE.BufferAttribute(au, 1));
    jelly.add(new THREE.Mesh(g, tentMat));
  }
  const jellyLight = new THREE.PointLight(0xff9a55, 0, 14, 2);
  jellyLight.position.y = 0.1;
  jelly.add(jellyLight);

  // ---------- marine snow
  const SNOW_N = 9000, BOX = 26;
  const sp = new Float32Array(SNOW_N * 3), sd = new Float32Array(SNOW_N * 3);
  for (let i = 0; i < SNOW_N; i++) {
    sp[i * 3] = (R() - 0.5) * BOX; sp[i * 3 + 1] = (R() - 0.5) * BOX; sp[i * 3 + 2] = (R() - 0.5) * BOX;
    sd[i * 3] = R(); sd[i * 3 + 1] = R(); sd[i * 3 + 2] = R();
  }
  const snowGeo = new THREE.BufferGeometry();
  snowGeo.setAttribute('position', new THREE.BufferAttribute(sp, 3));
  snowGeo.setAttribute('aSeed', new THREE.BufferAttribute(sd, 3));
  const snowU = Object.assign({ uCamPos: { value: new THREE.Vector3() }, uBox: { value: BOX }, uPx: { value: 800 }, uAmb: { value: 0.02 }, uSunLvl: { value: 0 } }, VL);
  const snowMat = new THREE.ShaderMaterial({
    uniforms: snowU, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `${NOISE_GLSL} ${LIGHT_GLSL}
      attribute vec3 aSeed; uniform vec3 uCamPos; uniform float uBox, uPx, uAmb, uSunLvl;
      varying vec3 vCol; varying float vA;
      void main(){
        vec3 drift = vec3(sin(uTime*0.23 + aSeed.x*6.28)*0.25, -uTime*(0.08 + aSeed.y*0.06), cos(uTime*0.19 + aSeed.z*6.28)*0.25);
        vec3 p = position + drift;
        p = mod(p - uCamPos + uBox*0.5, uBox) - uBox*0.5 + uCamPos;
        vec4 mv = viewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        float dist = -mv.z;
        vec3 vd = normalize(p - cameraPosition);
        vec3 li = lightAt(p, vd, 0.35, 0.2) * 3.0 + uAmb + uSunLvl * sunShaft(p) * 0.08;
        float size = (0.012 + aSeed.y*aSeed.y*0.03) * uPx / max(dist, 0.1);
        float cs = max(size, 1.6);
        gl_PointSize = cs;
        vA = (size*size)/(cs*cs) * smoothstep(uBox*0.5, uBox*0.32, length(p - uCamPos)) * smoothstep(0.4, 1.2, dist);
        vCol = li * (0.6 + aSeed.x*0.6);
      }`,
    fragmentShader: `varying vec3 vCol; varying float vA;
      void main(){ float r = length(gl_PointCoord - 0.5) * 2.0; float a = smoothstep(1.0, 0.0, r); gl_FragColor = vec4(vCol * a * a * vA, 1.0); }`,
  });
  const snow = new THREE.Points(snowGeo, snowMat);
  snow.frustumCulled = false;
  scene.add(snow);

  // ---------- bubbles
  const BUB_N = 160;
  const bubGeo = new THREE.BufferGeometry();
  const bp = new Float32Array(BUB_N * 3), bs = new Float32Array(BUB_N);
  bubGeo.setAttribute('position', new THREE.BufferAttribute(bp, 3));
  bubGeo.setAttribute('aSize', new THREE.BufferAttribute(bs, 1));
  const bubU = { uPx: snowU.uPx, uLvl: { value: 1 } };
  const bubMat = new THREE.ShaderMaterial({
    uniforms: bubU, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `attribute float aSize; uniform float uPx; varying float vA;
      void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv;
        float size = aSize * uPx / max(-mv.z, 0.1); float cs = max(size, 1.6); gl_PointSize = cs; vA = min(1.0, (size*size)/(cs*cs)) * step(0.0001, aSize); }`,
    fragmentShader: `uniform float uLvl; varying float vA;
      void main(){ vec2 d = gl_PointCoord - 0.5; float r = length(d)*2.0;
        float ring = smoothstep(0.62, 0.92, r) * (1.0 - smoothstep(0.92, 1.0, r));
        float hi = smoothstep(0.25, 0.0, length(d - vec2(-0.16, -0.16)));
        gl_FragColor = vec4(vec3(0.65, 0.85, 1.0) * (ring*0.6 + hi*1.2) * vA * uLvl, 1.0); }`,
  });
  const bubbles = new THREE.Points(bubGeo, bubMat);
  bubbles.frustumCulled = false;
  scene.add(bubbles);
  function setBubbles(list) {
    for (let i = 0; i < BUB_N; i++) {
      const b = list[i];
      if (b) { bp[i * 3] = b.x; bp[i * 3 + 1] = b.y; bp[i * 3 + 2] = b.z; bs[i] = b.s; } else bs[i] = 0;
    }
    bubGeo.attributes.position.needsUpdate = true;
    bubGeo.attributes.aSize.needsUpdate = true;
  }

  return { setA, setB, bg, bgU, eel, eelU, setEyes, jelly, jU, jellyLight, snow, snowU, bubbles, bubU, setBubbles, whale };
}
