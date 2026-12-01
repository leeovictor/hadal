// The thing at the bottom: a colossal anglerfish. Skinned head (body / skull / jaw bones),
// interlocking curved fangs, wet wrinkled skin with faint photophores and a swaying lure.
import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { procMaterial } from './materials.js';
import { fbm3, rng } from './noise.js';

const ss = THREE.MathUtils.smoothstep;
const HINGE = new THREE.Vector3(0, 0.02, -1.0);

// unit-sphere direction -> sculpted head/body surface (rim at y=0 stays a clean curve shared by both halves)
function shape(x, y, z, upper) {
  const back = ss(-z, 0, 1);              // 0 at front, 1 at back
  const bl = ss(-z, -0.15, 0.15);
  let sz = THREE.MathUtils.lerp(upper ? 1.1 : 1.3, 1.2, bl) + 2.6 * back * back;
  let sx = 1.3 * (1 - 0.28 * back * back * back);
  let sy = (upper ? 0.84 : 0.72) * (1 + 0.12 * back);
  let X = x * sx, Y = y * sy, Z = z * sz;
  const rim = ss(Math.abs(y), 0.0, 0.25);
  let d = (0.07 * fbm3(x * 2.1 + (upper ? 0 : 9), y * 2.1, z * 2.1, 5) + 0.035 * Math.pow(Math.max(0, fbm3(x * 6 + 3, y * 6, z * 6, 2) + 0.1), 1.5)) * rim;
  if (upper) {
    const ax = Math.abs(x) - 0.52;
    d += 0.13 * Math.exp(-(ax * ax + (y - 0.5) ** 2 + (z - 0.58) ** 2) * 11) * rim; // brow ridges
    d -= 0.05 * Math.exp(-(x * x * 6 + (y - 0.75) ** 2 * 4 + (z - 0.4) ** 2 * 4)) * rim; // central furrow
  } else {
    d += 0.1 * Math.max(0, z) * ss(-y, 0.1, 0.7);           // heavy chin
  }
  const len = Math.hypot(X, Y, Z) || 1;
  return new THREE.Vector3(X + (X / len) * d, Y + (Y / len) * d, Z + (Z / len) * d);
}

function buildHalf(upper, jawBoneIndex) {
  let g = new THREE.SphereGeometry(1, 220, 110, 0, Math.PI * 2, upper ? 0 : Math.PI / 2, Math.PI / 2);
  g.deleteAttribute('uv'); g.deleteAttribute('normal');
  g = mergeVertices(g, 1e-5);
  const p = g.attributes.position;
  const rest = new Float32Array(p.count * 3);
  const si = [], sw = [];
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const v = shape(x, y, z, upper);
    p.setXYZ(i, v.x, v.y, v.z);
    rest[i * 3] = v.x; rest[i * 3 + 1] = v.y; rest[i * 3 + 2] = v.z;
    const w = ss(v.z, -1.35, -0.55);
    si.push(jawBoneIndex, 0, 0, 0); sw.push(w, 1 - w, 0, 0);
  }
  g.computeVertexNormals();
  g.setAttribute('aRest', new THREE.BufferAttribute(rest, 3));
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
  return g;
}

function toothGeometry() {
  const pts = [];
  pts.push(new THREE.Vector2(0.0001, -0.12));
  for (let i = 0; i <= 40; i++) {
    const y = i / 40;
    const r = 0.048 * Math.pow(1 - y, 1.1) * (1 + 0.5 * (1 - ss(y, 0, 0.2)));
    pts.push(new THREE.Vector2(Math.max(r, 0.0001), y));
  }
  let g = new THREE.LatheGeometry(pts, 28);
  g.deleteAttribute('uv'); g.deleteAttribute('normal');
  g = mergeVertices(g, 1e-6);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    p.setX(i, p.getX(i) + 0.38 * Math.max(0, y) * Math.max(0, y)); // fang hooks toward +x
  }
  g.computeVertexNormals();
  return g;
}

function chain(len, r0, r1, n, mat) {
  const g = new THREE.CylinderGeometry(1, 1, len, 20, 80, true);
  g.translate(0, len / 2, 0);
  const p = g.attributes.position, si = [], sw = [], rest = [];
  const seg = len / n;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    const r = THREE.MathUtils.lerp(r0, r1, y / len);
    p.setX(i, p.getX(i) * r); p.setZ(i, p.getZ(i) * r);
    rest.push(p.getX(i), y, p.getZ(i));
    const f = Math.max(0, Math.min(y / seg, n - 1e-4)), b0 = Math.floor(f), fr = f - b0;
    if (fr < 0.5 && b0 > 0) { const w = 0.5 + 0.5 * ss(fr, 0, 0.5); si.push(b0, b0 - 1, 0, 0); sw.push(w, 1 - w, 0, 0); }
    else if (fr >= 0.5 && b0 < n - 1) { const w = 0.5 * ss(fr, 0.5, 1); si.push(b0, b0 + 1, 0, 0); sw.push(1 - w, w, 0, 0); }
    else { si.push(b0, 0, 0, 0); sw.push(1, 0, 0, 0); }
  }
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
  g.setAttribute('aRest', new THREE.Float32BufferAttribute(rest, 3));
  g.computeVertexNormals();
  const bones = [];
  for (let i = 0; i < n; i++) { const b = new THREE.Bone(); b.position.y = i ? seg : 0; if (i) bones[i - 1].add(b); bones.push(b); }
  const tip = new THREE.Bone(); tip.position.y = seg; bones[n - 1].add(tip);
  const mesh = new THREE.SkinnedMesh(g, mat);
  return { mesh, bones, tip };
}

export function createAngler() {
  const root = new THREE.Group();
  const skin = procMaterial('flesh', { rest: true, photo: 1.0, physical: { side: THREE.DoubleSide, clearcoat: 0.35, clearcoatRoughness: 0.3, sheen: 0.25, sheenRoughness: 0.6, sheenColor: new THREE.Color(0x553333) } });
  const gumMat = procMaterial('gum', { physical: { clearcoat: 0.8, clearcoatRoughness: 0.2 } });
  const toothMat = procMaterial('tooth', { instVary: false, physical: { clearcoat: 1, clearcoatRoughness: 0.15, sheen: 0.3, sheenColor: new THREE.Color(0xfff2dd) } });

  const rootBone = new THREE.Bone();
  const jaw = new THREE.Bone(); jaw.position.copy(HINGE);
  const skull = new THREE.Bone(); skull.position.copy(HINGE);
  rootBone.add(jaw, skull);
  root.add(rootBone);

  const upper = new THREE.SkinnedMesh(buildHalf(true, 2), skin);
  const lower = new THREE.SkinnedMesh(buildHalf(false, 1), skin);
  root.add(upper, lower);
  root.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton([rootBone, jaw, skull]);
  upper.bind(skeleton); lower.bind(skeleton);

  // throat darkness
  const throat = new THREE.Mesh(new THREE.SphereGeometry(0.55, 48, 32), new THREE.MeshBasicMaterial({ color: 0x050001 }));
  throat.position.set(0, 0.0, -0.55);
  root.add(throat);

  // gums + teeth
  const toothGeo = toothGeometry();
  const R = rng(7);
  function jawSet(isUpper, bone, count, span) {
    const rimPts = [];
    for (let i = 0; i <= 120; i++) {
      const a = -span + (2 * span * i) / 120;
      const v = shape(Math.sin(a), 0, Math.cos(a), isUpper);
      v.y += isUpper ? 0.01 : -0.01;
      rimPts.push(v.sub(HINGE));
    }
    const gum = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(rimPts), 240, 0.055, 16, false), gumMat);
    bone.add(gum);
    // rounded caps on gum ends
    for (const e of [rimPts[0], rimPts[rimPts.length - 1]]) { const c = new THREE.Mesh(new THREE.SphereGeometry(0.055, 24, 16), gumMat); c.position.copy(e); bone.add(c); }
    const inst = new THREE.InstancedMesh(toothGeo, toothMat, count);
    const m = new THREE.Matrix4(), X = new THREE.Vector3(), Y = new THREE.Vector3(), Z = new THREE.Vector3();
    for (let i = 0; i < count; i++) {
      const u = (i + 0.5) / count;
      const a = -span * 0.92 + 2 * span * 0.92 * u + (R() - 0.5) * 0.04;
      const P = shape(Math.sin(a), 0, Math.cos(a), isUpper).sub(HINGE);
      const front = 1 - Math.abs(a) / span;
      const inward = new THREE.Vector3(-Math.sin(a), 0, -Math.cos(a));
      const big = R() < 0.3;
      const len = (isUpper ? 0.34 : 0.46) * (0.4 + 0.7 * front) * (big ? 1.25 + 0.3 * R() : 0.35 + 0.45 * R());
      Y.set((R() - 0.5) * 0.35, isUpper ? -1 : 1, (R() - 0.5) * 0.25).addScaledVector(inward, isUpper ? 0.55 : 0.15).normalize();
      X.copy(inward).addScaledVector(Y, -inward.dot(Y)).normalize();
      if (!isUpper) X.negate().negate();
      Z.crossVectors(X, Y);
      m.makeBasis(X.multiplyScalar(len), Y.multiplyScalar(len), Z.multiplyScalar(len));
      m.setPosition(P.x, P.y + (isUpper ? -0.015 : 0.015), P.z);
      inst.setMatrixAt(i, m);
    }
    inst.castShadow = true;
    bone.add(inst);
    return inst;
  }
  jawSet(true, skull, 44, 1.85);
  jawSet(false, jaw, 38, 1.75);
  // dermal filaments / barbels: ragged silhouette
  const filMat = procMaterial('flesh', { key: 'fil', photo: 0.0, physical: { clearcoat: 0.3 } });
  for (let i = 0; i < 26; i++) {
    const onJaw = i < 12;
    const a = (R() - 0.5) * (onJaw ? 2.6 : 3.4);
    const el = onJaw ? -(0.35 + R() * 0.5) : (0.25 + R() * 0.65);
    const dir = new THREE.Vector3(Math.sin(a) * Math.cos(el), Math.sin(el), Math.cos(a) * Math.cos(el)).normalize();
    if (!onJaw && dir.z < -0.2) continue;
    const base = shape(dir.x, dir.y, dir.z, !onJaw).sub(HINGE);
    const n = dir.clone(); const L = (onJaw ? 0.25 : 0.12) + R() * (onJaw ? 0.35 : 0.18);
    const pts = [base.clone().addScaledVector(n, -0.02)];
    const droop = new THREE.Vector3(0, -1, 0);
    for (let k = 1; k <= 4; k++) { const f = k / 4; pts.push(base.clone().addScaledVector(n, L * f * (onJaw ? 0.3 : 0.8)).addScaledVector(droop, L * f * f * (onJaw ? 1 : 0.4)).add(new THREE.Vector3((R() - 0.5) * 0.03, 0, (R() - 0.5) * 0.03))); }
    const g = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, 1, 8);
    { const p = g.attributes.position; const c = new THREE.CatmullRomCurve3(pts); for (let s = 0; s <= 24; s++) { const cc = c.getPointAt(s / 24); const r = 0.012 * (1 - s / 24) + 0.001; for (let j = 0; j <= 8; j++) { const k = s * 9 + j; const v = new THREE.Vector3(p.getX(k), p.getY(k), p.getZ(k)).sub(cc).normalize().multiplyScalar(r).add(cc); p.setXYZ(k, v.x, v.y, v.z); } } g.computeVertexNormals(); }
    (onJaw ? jaw : skull).add(new THREE.Mesh(g, filMat));
  }

  // eyes: small, milky, set back on the skull
  const eyeMat = new THREE.MeshPhysicalMaterial({ color: 0x0b1012, roughness: 0.05, clearcoat: 1, clearcoatRoughness: 0.02, emissive: new THREE.Color(0x3a6a5a), emissiveIntensity: 0.2 });
  const pupilMat = new THREE.MeshStandardMaterial({ color: 0x020202, roughness: 0.1 });
  const angEyes = [];
  for (const s of [1, -1]) {
    const dir = new THREE.Vector3(s * 0.62, 0.42, 0.66).normalize();
    const p = shape(dir.x, dir.y, dir.z, true);
    const e = new THREE.Mesh(new THREE.SphereGeometry(0.06, 48, 32), eyeMat);
    e.position.copy(p).sub(HINGE);
    const pu = new THREE.Mesh(new THREE.SphereGeometry(0.03, 24, 16), pupilMat);
    pu.position.copy(dir).multiplyScalar(0.048);
    pu.scale.set(0.5, 1.4, 0.5);
    e.add(pu);
    skull.add(e);
    angEyes.push(e);
  }

  // illicium (lure stalk) + esca
  const stalkMat = procMaterial('flesh', { rest: true, key: 'stalk', physical: { clearcoat: 0.5 } });
  const stalk = chain(3.2, 0.05, 0.018, 7, stalkMat);
  const stalkBase = new THREE.Group();
  const sb = shape(0, 0.97, 0.26, true);
  stalkBase.position.copy(sb).sub(HINGE);
  stalkBase.rotation.x = -0.15;
  skull.add(stalkBase);
  stalkBase.add(stalk.bones[0]);
  stalkBase.add(stalk.mesh);
  root.updateMatrixWorld(true);
  stalk.mesh.bind(new THREE.Skeleton(stalk.bones));
  const esca = new THREE.Group();
  stalk.tip.add(esca);
  const escaShell = new THREE.Mesh(new THREE.SphereGeometry(0.13, 48, 32), new THREE.MeshPhysicalMaterial({ color: 0xbfe8ff, roughness: 0.15, transmission: 0.95, thickness: 0.2, ior: 1.35, emissive: new THREE.Color(0x9fe0ff), emissiveIntensity: 0.6 }));
  escaShell.position.y = 0.1;
  const escaCoreMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(6, 7.5, 6.5) });
  const escaCore = new THREE.Mesh(new THREE.SphereGeometry(0.06, 32, 24), escaCoreMat);
  escaCore.position.y = 0.1;
  const lureLight = new THREE.PointLight(0xd8ffe8, 0, 60, 2);
  lureLight.position.y = 0.1;
  esca.add(escaShell, escaCore, lureLight);
  // little filaments hanging from the esca
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const c = new THREE.CatmullRomCurve3([
      new THREE.Vector3(Math.cos(a) * 0.08, 0.16, Math.sin(a) * 0.08),
      new THREE.Vector3(Math.cos(a) * 0.13, 0.28, Math.sin(a) * 0.13),
      new THREE.Vector3(Math.cos(a + 0.4) * 0.1, 0.42, Math.sin(a + 0.4) * 0.1),
    ]);
    esca.add(new THREE.Mesh(new THREE.TubeGeometry(c, 24, 0.008, 8), new THREE.MeshStandardMaterial({ color: 0x223, emissive: new THREE.Color(0x6fd8ff), emissiveIntensity: 0.25 })));
  }

  root.traverse((c) => { if (c.isMesh && c !== escaCore && c !== escaShell) { c.castShadow = true; c.receiveShadow = true; } });

  const stalkRest = [0.25, 0.4, 0.5, 0.7, 0.9, 0.4, 0.1];
  function apply(s, time) {
    root.position.copy(s.pos);
    root.rotation.set(s.pitch || 0, s.yaw || 0, 0);
    root.scale.setScalar(s.scale);
    jaw.rotation.x = s.jaw;        // + opens (lower jaw down)
    skull.rotation.x = -s.skull;    // lifts upper head
    for (let i = 0; i < stalk.bones.length; i++) {
      const ph = time * 1.3 - i * 0.45;
      stalk.bones[i].rotation.x = stalkRest[i] + Math.sin(ph) * 0.03 * s.sway + (s.stalkPull || 0) * (i < 3 ? -0.08 : 0.05);
      stalk.bones[i].rotation.z = Math.sin(ph * 0.7 + 1.0) * 0.04 * s.sway;
    }
    lureLight.intensity = s.lure * 70 * (s.lightK ?? 1);
    const k = 0.1 + s.lure * 0.38;
    escaCoreMat.color.setRGB(5.5 * k, 7.0 * k, 6.2 * k);
    skin.userData.u.uPhoto.value = s.photo;
    eyeMat.emissiveIntensity = 0.2 + s.eyeGlint * 1.5;
  }
  function lureWorld(out) { return escaCore.getWorldPosition(out); }
  return { root, apply, lureWorld, lureLight };
}
