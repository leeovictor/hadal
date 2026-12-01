// "Pip" — a small, brave deep-sea drone. One big mechanical eye, ear-like fins, a little
// antenna lamp. All expression lives in the eye (lids, pupil aperture, iris colour), the fins and
// the body (squash/stretch, tilt). Antenna is a skinned 5-bone chain driven by follow-through.
import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { procMaterial, eyeMaterial } from './materials.js';

const EYE_Z = 0.25;           // eye pivot (inside hull)
const R_EYE = 0.755, R_GLASS = 0.77, R_LLID = 0.783, R_ULID = 0.797;
const HOLE = 0.55;            // angular radius of the eye opening in the hull

function shadowAll(o) { o.traverse((c) => { if (c.isMesh) { c.castShadow = true; c.receiveShadow = true; } }); }

export function createPip() {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const paint = procMaterial('paint', { base: 0xf08a24, seam: true, physical: { clearcoat: 0.35, clearcoatRoughness: 0.35 } });
  const lidPaint = procMaterial('paint', { base: 0xe47e22, wear: -0.08, physical: { clearcoat: 0.35, clearcoatRoughness: 0.35, side: THREE.DoubleSide }, key: 'lid' });
  const steel = procMaterial('metal', { base: 0x7a7468 });
  const brass = procMaterial('metal', { base: 0x9a7444, key: 'b' });
  const rubber = procMaterial('rubber', { base: 0xb8452c, physical: { sheen: 0.6, sheenRoughness: 0.5, sheenColor: new THREE.Color(0xff9070) } });

  // ---- hull: sphere with a clean round opening for the eye
  const hullGeo = new THREE.SphereGeometry(1, 192, 128, 0, Math.PI * 2, HOLE, Math.PI - HOLE);
  hullGeo.rotateX(Math.PI / 2);
  const hull = new THREE.Mesh(hullGeo, paint);
  body.add(hull);

  // eye rim (brass bezel) + rivets
  const holeR = Math.sin(HOLE), holeZ = Math.cos(HOLE);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(holeR, 0.07, 48, 192), brass);
  rim.position.z = holeZ;
  body.add(rim);
  const rivetGeo = new THREE.SphereGeometry(0.024, 20, 14);
  const rivets = new THREE.InstancedMesh(rivetGeo, steel, 16);
  const m4 = new THREE.Matrix4();
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2 + 0.1;
    m4.makeTranslation(Math.cos(a) * holeR, Math.sin(a) * holeR, holeZ + 0.066);
    rivets.setMatrixAt(i, m4);
  }
  body.add(rivets);

  // ---- eye assembly
  const eye = new THREE.Group();
  eye.position.z = EYE_Z;
  body.add(eye);
  const eyeMat = eyeMaterial();
  const eyeball = new THREE.Mesh(new THREE.SphereGeometry(R_EYE, 128, 96).rotateX(Math.PI / 2), eyeMat);
  eye.add(eyeball);
  const glass = new THREE.Mesh(
    new THREE.SphereGeometry(R_GLASS, 128, 48, 0, Math.PI * 2, 0, 1.0).rotateX(Math.PI / 2),
    new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.04, transmission: 1, thickness: 0.03, ior: 1.45, specularIntensity: 1, envMapIntensity: 0 })
  );
  eye.add(glass);

  // lids: spherical shells hinged on the eye pivot. Lower lid has an arched rim -> "smile" when raised.
  const upperLid = new THREE.Group(); eye.add(upperLid);
  const ulGeo = new THREE.SphereGeometry(R_ULID, 160, 48, 0, Math.PI * 2, 0, Math.PI / 2);
  upperLid.add(new THREE.Mesh(ulGeo, lidPaint));
  const ulLip = new THREE.Mesh(new THREE.TorusGeometry(R_ULID, 0.012, 16, 160, Math.PI).rotateX(Math.PI / 2), lidPaint);
  upperLid.add(ulLip);

  const lowerLid = new THREE.Group(); eye.add(lowerLid);
  const ARCH = 0.42;
  const archAt = (x, y, z, r) => {
    // rotate front vertices about X so the rim arches upward in the middle
    const elev = Math.asin(THREE.MathUtils.clamp(y / r, -1, 1)); // 0 at rim, -pi/2 at pole
    const w = 1 + elev / (Math.PI / 2);
    const front = THREE.MathUtils.clamp(z / r * 2.0, 0, 1);
    const xx = x / r;
    const b = -ARCH * Math.max(0, 1 - xx * xx) * w * w * front;
    const cy = Math.cos(b), sy = Math.sin(b);
    return [x, y * cy - z * sy, y * sy + z * cy];
  };
  const llGeo = new THREE.SphereGeometry(R_LLID, 160, 48, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2);
  {
    const p = llGeo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const [x, y, z] = archAt(p.getX(i), p.getY(i), p.getZ(i), R_LLID);
      p.setXYZ(i, x, y, z);
    }
    llGeo.computeVertexNormals();
    // sphere normals are radial; keep them exact (vertices stay on the sphere)
    const n = llGeo.attributes.normal;
    for (let i = 0; i < p.count; i++) { const v = new THREE.Vector3(p.getX(i), p.getY(i), p.getZ(i)).normalize(); n.setXYZ(i, v.x, v.y, v.z); }
  }
  lowerLid.add(new THREE.Mesh(llGeo, lidPaint));
  {
    const pts = [];
    for (let i = 0; i <= 128; i++) {
      const a = (i / 128) * Math.PI; // front half
      pts.push(new THREE.Vector3(...archAt(Math.cos(a) * R_LLID, 0, Math.sin(a) * R_LLID, R_LLID)));
    }
    const lip = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 160, 0.008, 12, false), lidPaint);
    lowerLid.add(lip);
  }

  // ---- side fins ("ears")
  const finShape = new THREE.Shape();
  finShape.moveTo(-0.08, -0.16);
  finShape.bezierCurveTo(0.2, -0.2, 0.5, -0.12, 0.62, -0.02);
  finShape.bezierCurveTo(0.7, 0.06, 0.62, 0.14, 0.5, 0.15);
  finShape.bezierCurveTo(0.3, 0.17, 0.1, 0.24, -0.08, 0.2);
  finShape.closePath();
  const finGeo = new THREE.ExtrudeGeometry(finShape, { depth: 0.02, bevelEnabled: true, bevelThickness: 0.022, bevelSize: 0.02, bevelSegments: 8, curveSegments: 96 });
  finGeo.translate(0, 0, -0.01);
  finGeo.rotateX(Math.PI / 2); // lie flat: span along +X, chord along Z
  const fins = [];
  for (const s of [1, -1]) {
    const pivot = new THREE.Group();
    pivot.position.set(s * 0.93, 0.12, -0.12);
    const m = new THREE.Mesh(finGeo, rubber);
    m.scale.x = s;
    m.rotation.x = -0.55; // tilt the blade so its face reads from the front
    pivot.add(m);
    // root collar so the fin reads as mounted (fully embedded in hull at the base)
    const collar = new THREE.Mesh(new THREE.SphereGeometry(0.11, 48, 32), steel);
    collar.scale.set(0.8, 0.55, 1.4);
    pivot.add(collar);
    body.add(pivot);
    fins.push(pivot);
  }

  // ---- rear propeller in a shroud
  const back = new THREE.Group();
  back.position.z = -0.93;
  body.add(back);
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.13, 0.36, 48, 1).rotateX(Math.PI / 2), steel);
  hub.position.z = -0.1;
  back.add(hub);
  const shroud = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.045, 32, 128), brass);
  shroud.scale.z = 2.2;
  shroud.position.z = -0.24;
  back.add(shroud);
  for (let i = 0; i < 3; i++) {
    const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.3, 16), steel);
    const a = (i / 3) * Math.PI * 2 + Math.PI / 2;
    strut.position.set(Math.cos(a) * 0.17, Math.sin(a) * 0.17, -0.24);
    strut.rotation.z = a - Math.PI / 2;
    back.add(strut);
  }
  const prop = new THREE.Group();
  prop.position.z = -0.27;
  back.add(prop);
  const bladeShape = new THREE.Shape();
  bladeShape.moveTo(0, -0.035);
  bladeShape.bezierCurveTo(0.12, -0.07, 0.24, -0.05, 0.25, 0.0);
  bladeShape.bezierCurveTo(0.24, 0.05, 0.12, 0.06, 0, 0.035);
  const bladeGeo = new THREE.ExtrudeGeometry(bladeShape, { depth: 0.006, bevelEnabled: true, bevelThickness: 0.005, bevelSize: 0.005, bevelSegments: 4, curveSegments: 32 });
  for (let i = 0; i < 4; i++) {
    const b = new THREE.Mesh(bladeGeo, brass);
    b.rotation.set(0.5, 0, (i / 4) * Math.PI * 2);
    prop.add(b);
  }
  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.07, 32, 24), steel);
  prop.add(nose);

  // ---- chin lamp
  const lampDir = new THREE.Vector3(0, -0.6, 0.8).normalize();
  const lampHousing = new THREE.Group();
  lampHousing.position.copy(lampDir).multiplyScalar(0.95);
  lampHousing.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), lampDir);
  body.add(lampHousing);
  const hous = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.155, 0.2, 64, 1), steel);
  lampHousing.add(hous);
  const lampRing = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.016, 16, 96).rotateX(Math.PI / 2), brass);
  lampRing.position.y = 0.1;
  lampHousing.add(lampRing);
  const lensMat = new THREE.MeshStandardMaterial({ color: 0x111111, emissive: new THREE.Color(0xdff4ff), emissiveIntensity: 0, roughness: 0.1 });
  const lens = new THREE.Mesh(new THREE.SphereGeometry(0.115, 48, 16, 0, Math.PI * 2, 0, 0.6), lensMat);
  lens.position.y = 0.03;
  lampHousing.add(lens);
  const spot = new THREE.SpotLight(0xd9f0ff, 0, 45, 0.5, 0.65, 2);
  spot.castShadow = true;
  spot.shadow.mapSize.set(2048, 2048);
  spot.shadow.bias = -0.0004;
  spot.shadow.normalBias = 0.03;
  spot.shadow.camera.near = 0.2;
  spot.shadow.camera.far = 45;
  spot.shadow.radius = 5;
  spot.shadow.blurSamples = 16;
  spot.position.set(0, 0.16, 0);
  lampHousing.add(spot);
  const spotTarget = new THREE.Object3D();
  body.add(spotTarget);
  spot.target = spotTarget;

  // ---- antenna (skinned) + bulb
  const ANT_L = 0.56, ANT_BONES = 5;
  const antGeo = new THREE.CylinderGeometry(1, 1, ANT_L, 24, 60, true);
  antGeo.translate(0, ANT_L / 2, 0);
  {
    const p = antGeo.attributes.position;
    const si = [], sw = [], rest = [];
    const seg = ANT_L / ANT_BONES;
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i);
      const r = THREE.MathUtils.lerp(0.03, 0.017, y / ANT_L);
      p.setX(i, p.getX(i) * r); p.setZ(i, p.getZ(i) * r);
      rest.push(p.getX(i), y, p.getZ(i));
      // symmetric blending around each joint -> continuous weights, smooth bends
      const f = Math.max(0, Math.min(y / seg, ANT_BONES - 1e-4));
      const b0 = Math.floor(f), fr = f - b0;
      if (fr < 0.5 && b0 > 0) {
        const w = 0.5 + 0.5 * THREE.MathUtils.smoothstep(fr, 0, 0.5);
        si.push(b0, b0 - 1, 0, 0); sw.push(w, 1 - w, 0, 0);
      } else if (fr >= 0.5 && b0 < ANT_BONES - 1) {
        const w = 0.5 * THREE.MathUtils.smoothstep(fr, 0.5, 1.0);
        si.push(b0, b0 + 1, 0, 0); sw.push(1 - w, w, 0, 0);
      } else { si.push(b0, 0, 0, 0); sw.push(1, 0, 0, 0); }
    }
    antGeo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
    antGeo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
    antGeo.setAttribute('aRest', new THREE.Float32BufferAttribute(rest, 3));
    antGeo.computeVertexNormals();
  }
  const bones = [];
  for (let i = 0; i < ANT_BONES; i++) {
    const b = new THREE.Bone();
    b.position.y = i === 0 ? 0 : ANT_L / ANT_BONES;
    if (i > 0) bones[i - 1].add(b);
    bones.push(b);
  }
  const tipBone = new THREE.Bone();
  tipBone.position.y = ANT_L / ANT_BONES;
  bones[ANT_BONES - 1].add(tipBone);
  const antMat = procMaterial('metal', { base: 0x6e6a60, rest: true, key: 'ant' });
  const antenna = new THREE.SkinnedMesh(antGeo, antMat);
  const antBase = new THREE.Group();
  const antDir = new THREE.Vector3(0, 1, -0.22).normalize();
  antBase.position.copy(antDir).multiplyScalar(0.97);
  antBase.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), antDir);
  body.add(antBase);
  antBase.add(bones[0]);
  antBase.add(antenna);
  root.updateMatrixWorld(true);
  antenna.bind(new THREE.Skeleton([...bones]));
  const antCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.075, 0.08, 32), brass);
  antCollar.position.y = 0.0;
  antBase.add(antCollar);
  const bulbGlass = new THREE.Mesh(new THREE.SphereGeometry(0.085, 48, 32), new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.05, transmission: 0.9, thickness: 0.05, ior: 1.4 }));
  bulbGlass.position.y = 0.07;
  const bulbCoreMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffb35c) });
  const bulbCore = new THREE.Mesh(new THREE.SphereGeometry(0.04, 32, 24), bulbCoreMat);
  bulbCore.position.y = 0.07;
  const bulbLight = new THREE.PointLight(0xffb060, 0, 12, 2);
  bulbLight.position.y = 0.07;
  tipBone.add(bulbGlass, bulbCore, bulbLight);
  const bulbSocket = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.022, 0.04, 24), brass);
  bulbSocket.position.y = 0.0;
  tipBone.add(bulbSocket);

  shadowAll(body);
  glass.castShadow = false; bulbGlass.castShadow = false; bulbCore.castShadow = false;
  lens.castShadow = false; hous.castShadow = false; lampRing.castShadow = false;

  // ------------------------------------------------------------------ pose API
  const tmpV = new THREE.Vector3();
  const irisCool = new THREE.Color(0x52e2ff), irisWarm = new THREE.Color(0xffb054);
  function apply(s, time) {
    root.position.copy(s.pos);
    root.rotation.set(0, 0, 0);
    root.rotation.order = 'YXZ';
    root.rotation.y = s.yaw; root.rotation.x = s.pitch; root.rotation.z = s.roll;
    // volume-preserving squash/stretch along local Y
    const k = s.squash;
    body.scale.set(1 / Math.sqrt(k), k, 1 / Math.sqrt(k));
    // eye look (eyes lead the head)
    eyeball.rotation.set(-s.lookY * 0.38, s.lookX * 0.38, 0);
    eyeMat.userData.eye.uPupil.value = s.pupil;
    eyeMat.userData.eye.uIrisCol.value.copy(irisCool).lerp(irisWarm, s.warm);
    eyeMat.userData.eye.uEyeGlow.value = s.eyeGlow;
    // lids: upper open = -1.25 rad, closed = +0.14 ; lower open = +1.25, raised (smile) = ~0.2
    upperLid.rotation.set(THREE.MathUtils.lerp(-1.28, 0.14, s.lidU), 0, s.lidRoll || 0);
    lowerLid.rotation.set(THREE.MathUtils.lerp(1.3, 0.12, s.lidL), 0, 0);
    // fins
    fins[0].rotation.set(0, s.finSweep, s.finR);
    fins[1].rotation.set(0, -s.finSweep, -s.finL);
    prop.rotation.z = s.propAngle;
    // antenna follow-through
    for (let i = 0; i < bones.length; i++) {
      const fall = (i + 1) / bones.length;
      bones[i].rotation.set(s.antX * (0.5 + fall * 0.7), 0, s.antZ * (0.5 + fall * 0.7));
    }
    // lights
    spot.intensity = s.lamp * s.lampPower;
    lensMat.emissiveIntensity = s.lamp * 2.5;
    bulbLight.intensity = s.bulb * 2.2;
    bulbCoreMat.color.setRGB(1.0 * (0.2 + s.bulb * 8), 0.7 * (0.2 + s.bulb * 8), 0.36 * (0.2 + s.bulb * 8));
    spotTarget.position.set(0, -0.35 - s.lampTilt, 2.5);
  }

  function lampWorld(outPos, outDir) {
    spot.getWorldPosition(outPos);
    spotTarget.getWorldPosition(tmpV);
    outDir.copy(tmpV).sub(outPos).normalize();
  }
  function bulbWorld(out) { return bulbCore.getWorldPosition(out); }

  return { root, apply, lampWorld, bulbWorld, spot, bulbLight };
}

// neutral pose defaults
export function pipPose(o = {}) {
  return Object.assign({
    pos: new THREE.Vector3(), yaw: 0, pitch: 0, roll: 0, squash: 1,
    lookX: 0, lookY: 0, pupil: 0.14, warm: 0, eyeGlow: 1,
    lidU: 0.12, lidL: 0.05, lidRoll: 0,
    finL: 0.1, finR: 0.1, finSweep: 0, propAngle: 0,
    antX: 0, antZ: 0, lamp: 0, lampPower: 260, lampTilt: 0, bulb: 0,
  }, o);
}
