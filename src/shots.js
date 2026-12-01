// The film as a pure function of time: evaluate(t) -> full scene state (camera, acting, lights, grade).
import * as THREE from 'three';
import { pipPose } from './pip.js';
import { TRENCH_Y } from './world.js';

export const DURATION = 34.0;
const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const B = (x, y, z) => new THREE.Vector3(x, y + TRENCH_Y, z);
const lerp = (a, b, t) => a + (b - a) * t;

// Hermite spline through keys with Catmull-Rom tangents; extrema get flat tangents (no overshoot)
export function trk(keys) {
  const n = keys.length, isNum = typeof keys[0][1] === 'number';
  const T = keys.map((k) => k[0]);
  const P = keys.map((k) => (isNum ? [k[1]] : (k[1].isVector3 ? [k[1].x, k[1].y, k[1].z] : k[1])));
  const D = P[0].length;
  const M = P.map((p, i) => p.map((_, d) => {
    if (i === 0 || i === n - 1) return 0;
    const a = P[i][d] - P[i - 1][d], b = P[i + 1][d] - P[i][d];
    if (a * b <= 0) return 0;
    return (P[i + 1][d] - P[i - 1][d]) / (T[i + 1] - T[i - 1]);
  }));
  return (t) => {
    let r;
    if (t <= T[0]) r = P[0];
    else if (t >= T[n - 1]) r = P[n - 1];
    else {
      let i = 0; while (t > T[i + 1]) i++;
      const h = T[i + 1] - T[i], s = (t - T[i]) / h, s2 = s * s, s3 = s2 * s;
      const h00 = 2 * s3 - 3 * s2 + 1, h10 = s3 - 2 * s2 + s, h01 = -2 * s3 + 3 * s2, h11 = s3 - s2;
      r = [];
      for (let d = 0; d < D; d++) r.push(h00 * P[i][d] + h10 * h * M[i][d] + h01 * P[i + 1][d] + h11 * h * M[i + 1][d]);
    }
    if (isNum) return r[0];
    return D === 3 ? V(r[0], r[1], r[2]) : r.slice();
  };
}
// quick close, slower open
function blink(t, t0, dur = 0.22) {
  const u = (t - t0) / dur;
  if (u <= 0 || u >= 1) return 0;
  return u < 0.35 ? ss(0, 0.35, u) : 1 - ss(0.35, 1, u);
}
const withBlink = (lid, t, times) => { let b = 0; for (const t0 of times) b = Math.max(b, blink(t, t0)); return lid + (1 - lid) * b; };

// ------------------------------------------------------------------ shot definitions
const S1 = {
  pos: trk([[0, V(0.5, 7.2, -0.3)], [2.4, V(0.1, 0.78, 0.0)], [3.4, V(0.0, 0.6, 0.15)], [4.55, V(0, 0.62, 0.2)], [4.85, V(0, 0.86, 0.2)], [5.5, V(0.1, -4.2, -1.6)]]),
  yaw: trk([[0, 0.35], [2.1, 0.1], [2.65, 0.55], [3.05, 0.55], [3.45, -0.45], [3.85, -0.45], [4.2, 0], [5.5, 0]]),
  lookX: trk([[0, 0], [2.35, 0], [2.5, 0.85], [2.95, 0.6], [3.25, -0.95], [3.75, -0.7], [4.05, 0], [5.5, 0]]),
  lookY: trk([[0, -0.3], [2.3, -0.2], [3.9, -0.35], [4.6, -0.3], [4.9, -0.6], [5.5, -0.6]]),
  pitch: trk([[0, 0.2], [2.2, 0.15], [2.7, -0.05], [3.9, 0.2], [4.6, 0.18], [4.85, 0.05], [5.2, 1.05], [5.5, 1.1]]),
  squash: trk([[0, 1.03], [2.3, 1.02], [2.55, 0.93], [2.85, 1.035], [3.15, 1.0], [4.55, 1.0], [4.83, 0.9], [5.02, 1.13], [5.5, 1.06]]),
  roll: trk([[0, 0.05], [2.5, -0.05], [3.1, 0.12], [3.6, -0.1], [4.1, 0.15], [4.5, 0.0], [5.5, 0]]),
  cpos: trk([[0, V(0.45, -1.9, 7.8)], [5.5, V(0.12, -1.45, 6.5)]]),
  clook: trk([[0, V(0.3, 2.6, 0)], [2.5, V(0.08, 0.75, 0)], [4.6, V(0.02, 0.5, 0)], [5.5, V(0, 0.05, 0)]]),
};
function shot1(t) {
  const u = t - 3;
  const s = baseState('A', u, t);
  const pos = S1.pos(u);
  pos.y += 0.035 * Math.sin(u * 1.9) * ss(2.4, 3.2, u) * (1 - ss(4.5, 4.7, u));
  const happy = ss(3.95, 4.15, u) * (1 - ss(4.6, 4.85, u));
  const lampOn = u < 4.2 ? 0 : (u < 4.26 ? 1 : u < 4.31 ? 0.15 : u < 4.36 ? 1 : 1);
  s.pip = pipPose({
    pos, yaw: S1.yaw(u), pitch: S1.pitch(u), roll: S1.roll(u), squash: S1.squash(u),
    lookX: S1.lookX(u), lookY: S1.lookY(u),
    pupil: lerp(0.15, 0.2, happy) + 0.02 * ss(2.4, 2.6, u),
    warm: 0.35 * happy,
    lidU: withBlink(lerp(0.13, 0.3, happy), u, [1.3, 3.98]),
    lidL: lerp(0.04, 0.5, happy),
    finL: 0.22 + 0.16 * Math.sin(u * 5.5) * (1 - ss(2.3, 2.8, u)) + happy * (0.35 + 0.18 * Math.sin(u * 22)) - ss(4.8, 5.1, u) * 0.6,
    finR: 0.22 + 0.16 * Math.sin(u * 5.5 + 0.4) * (1 - ss(2.3, 2.8, u)) + happy * (0.35 + 0.18 * Math.sin(u * 22 + 1.2)) - ss(4.8, 5.1, u) * 0.6,
    finSweep: ss(4.8, 5.1, u) * 0.5,
    propAngle: t * (4 + ss(4.8, 5.0, u) * 18),
    lamp: lampOn, lampPower: 220, lampTilt: 0.5, bulb: 0.55 + 0.45 * lampOn,
  });
  s.cam.pos = S1.cpos(u); s.cam.look = S1.clook(u); s.cam.fov = 34;
  s.focus = s.cam.pos.distanceTo(pos); s.aperture = 7;
  s.exposure = 1.0; s.fade = ss(0, 0.9, u);
  s.fog = { color: 0x0a2f48, density: 0.05 };
  s.bg = { top: 0x3a8fbe, bot: 0x02101c, sun: 1.6 };
  s.hemi = { sky: 0x4f9ccc, ground: 0x061018, i: 1.6 };
  s.rim = { dir: V(-0.3, 0.8, -1.0), color: 0xa8dcff, i: 2.5 };
  s.key = { dir: V(0.35, 1, 0.45), color: 0xcfeaff, i: 2.6 };
  s.eyeCatch = { pos: S1.cpos(u).add(V(0.6, 0.8, -1.0)), i: 6.0, col: 0xbfe0ff };
  s.sun = 1; s.scatter = 0.12; s.ext = 0.05; s.snowAmb = 0.05; s.snowSun = 1;
  s.bubbles = { from: (b) => S1.pos(b).add(V(0, 0.1, -1.0)), t0: 3, t1: 8.5, n: 110, u };
  s.depth = Math.round(lerp(412, 1150, ss(0, 5.5, u)));
  return s;
}

const S2 = {
  pos: trk([[0, B(0.6, -1.0, 4.0)], [4, B(-0.9, -7.4, -5.8)]]),
  cpos: trk([[0, B(-3.4, 3.2, 17.5)], [4, B(-2.5, 1.2, 14.6)]]),
  clook: trk([[0, B(0.2, -5, -2.0)], [4, B(-0.6, -8.4, -8.0)]]),
};
function shot2(t) {
  const u = t - 8.5;
  const s = baseState('B', u, t);
  const pos = S2.pos(u);
  s.pip = pipPose({
    pos, yaw: Math.PI + 0.18, pitch: 0.42, roll: 0.06 * Math.sin(u * 1.3), squash: 1.02,
    lookY: -0.4, finL: 0.15 + 0.1 * Math.sin(u * 4.5), finR: 0.15 + 0.1 * Math.sin(u * 4.5 + 0.5),
    propAngle: t * 9, lamp: 1, lampPower: 600, lampTilt: 0.2, bulb: 1,
  });
  s.cam.pos = S2.cpos(u); s.cam.look = S2.clook(u); s.cam.fov = 40;
  s.focus = s.cam.pos.distanceTo(pos); s.aperture = 2.5;
  s.exposure = 2.2; s.volLamp = 1.6;
  s.scatter = 0.16; s.ext = 0.035; s.snowAmb = 0.012;
  s.rim = { dir: V(0.3, 1, 0.25), color: 0x5d90b4, i: 2.2 };
  s.hemi = { sky: 0x1d3a50, ground: 0x000000, i: 0.3 };
  s.depth = Math.round(lerp(10412, 10890, ss(0, 4, u)));
  return s;
}

const S3 = {
  z: trk([[0, -8.0], [1.8, -8.85], [2.4, -9.05], [4, -9.1]]),
  yaw: trk([[0, Math.PI], [2.15, Math.PI], [2.35, Math.PI + 0.12], [3.7, Math.PI - 2.0], [4, Math.PI - 2.1]]),
  lookX: trk([[0, 0.15], [1.7, 0.1], [1.9, -0.75], [2.3, -0.85], [3.3, -0.55], [4, -0.5]]),
};
function shot3(t) {
  const u = t - 12.5;
  const s = baseState('B', u, t);
  const pos = B(-1.5, -9.0 + 0.04 * Math.sin(u * 1.6), S3.z(u));
  const fear = ss(1.75, 2.0, u);
  s.pip = pipPose({
    pos, yaw: S3.yaw(u), pitch: 0.05 - fear * 0.08, roll: 0.04 * Math.sin(u * 1.1) * (1 - fear),
    squash: 1 - 0.045 * fear + 0.02 * ss(2.3, 2.5, u) - 0.02 * ss(2.5, 2.8, u),
    lookX: S3.lookX(u), lookY: -0.05 + 0.1 * fear,
    pupil: lerp(0.16, 0.075, fear), warm: 0,
    lidU: withBlink(lerp(0.12, 0.0, fear), u, [0.9]), lidL: lerp(0.06, 0.0, fear),
    finL: lerp(0.18, -0.4, ss(1.9, 2.6, u)), finR: lerp(0.18, -0.4, ss(1.95, 2.7, u)),
    finSweep: 0.3 * fear, propAngle: t * lerp(6, 1.5, fear),
    lamp: 1, lampPower: 170, lampTilt: 1.1, bulb: 1,
  });
  s.cam.pos = B(lerp(0.45, 0.25, u / 4), -8.72, lerp(-13.5, -13.0, ss(0, 4, u)));
  s.cam.look = pos.clone().add(V(0.25, 0.12, 0));
  s.cam.fov = 30;
  s.focus = s.cam.pos.distanceTo(pos) - 0.6; s.aperture = 11;
  s.exposure = 1.55;
  s.eel = { x: lerp(-26, 2, ss(0.3, 4.0, u)) + (u - 0.3) * 2.0, y: -8.0, z: 0.5 };
  s.farGlow = { pos: B(2, -6.5, 9), col: V(0.25, 0.55, 0.8), i: 260 };
  s.rim = { dir: V(0.1, 0.6, 1.0), color: 0x6fa8d0, i: 0.6 };
  s.hemi = { sky: 0x1d3a50, ground: 0x000000, i: 0.1 };
  s.eyeCatch = { pos: s.cam.pos.clone().add(V(0.5, 0.6, 0)), i: 1.2 };
  s.key = { dir: V(1, 0.6, -1), color: 0x9ec8e0, i: 0.9 };
  s.volLamp = 0.4;
  s.scatter = 0.13; s.ext = 0.04;
  return s;
}

const S4A = { yaw: trk([[0, -0.75], [0.4, -0.85], [2.3, -2.05]]) };
function shot4a(t) {
  const u = t - 16.5;
  const s = baseState('B', u, t);
  const pos = B(-1.5, -9.0, -9.6);
  s.pip = pipPose({
    pos, yaw: S4A.yaw(u), pitch: 0.06, squash: 0.97, lookX: -0.2, lookY: 0.05,
    pupil: 0.09, lidU: 0.02, lidL: 0.0, finL: -0.35, finR: -0.35, finSweep: 0.3,
    propAngle: t * 1.5, lamp: 1, lampPower: 420, lampTilt: 0.05, bulb: 1,
  });
  s.cam.pos = B(3.3, -8.0, -7.5).add(V(0.0, 0.08 * ss(0, 2.3, u), -0.25 * ss(0, 2.3, u)));
  s.cam.look = B(-8.5, -8.6, -14.0);
  s.volBulb = 0.15;
  s.cam.fov = 36;
  s.focus = 11.5; s.aperture = 7;
  s.exposure = 1.8;
  s.eyesOpen = ss(0.25, 2.1, u);
  s.scatter = 0.15; s.ext = 0.035; s.volLamp = 0.22;
  s.hemi = { sky: 0x1d3a50, ground: 0x000000, i: 0.06 };
  s.rim = { dir: V(0.6, 0.6, 0.5), color: 0x5d90b4, i: 0.25 };
  return s;
}

const S4B = {
  x: trk([[0, -1.5], [0.15, -1.5], [0.3, -1.62], [0.55, -1.05], [1.4, -0.95]]),
  sq: trk([[0, 1], [0.15, 1], [0.3, 0.93], [0.42, 1.1], [0.6, 0.92], [0.78, 1.02], [0.95, 1.0], [1.4, 1.0]]),
  yaw: trk([[0, -1.57], [0.85, -1.62], [1.0, -1.7], [1.4, -2.5]]),
  lookX: trk([[0, 0.0], [0.8, 0.05], [0.92, -0.85], [1.4, -0.9]]),
};
function shot4b(t) {
  const u = t - 18.8;
  const s = baseState('B', u, t);
  const pos = B(S4B.x(u), -9.0 + 0.05 * ss(0.3, 0.55, u), -9.6);
  const shock = ss(0.25, 0.4, u);
  s.pip = pipPose({
    pos, yaw: S4B.yaw(u), pitch: -0.08 * shock, roll: 0.05 * Math.sin(u * 40) * shock * (1 - ss(0.5, 1.0, u)),
    squash: S4B.sq(u), lookX: S4B.lookX(u), lookY: 0.08,
    pupil: lerp(0.09, 0.05, shock), lidU: lerp(0.02, -0.12, shock), lidL: 0.0,
    finL: lerp(-0.3, 0.55, shock) - ss(0.55, 0.9, u) * 0.9, finR: lerp(-0.3, 0.55, shock) - ss(0.55, 0.9, u) * 0.9,
    finSweep: lerp(0.3, 0.9, ss(0.5, 0.8, u)),
    propAngle: t * (2 + ss(0.9, 1.1, u) * 20), lamp: 1, lampPower: 150, lampTilt: 0.6, bulb: 1,
  });
  s.cam.pos = B(-4.0, -8.78, -9.85);
  s.cam.look = B(-1.3, -8.9, -9.62);
  s.cam.fov = 30;
  s.focus = s.cam.pos.distanceTo(pos) - 0.75; s.aperture = 10;
  s.exposure = 1.6;
  s.eyesOpen = 1;
  s.eyeCatch = { pos: B(-3.2, -8.0, -9.2), i: 2.0, col: 0xc8ffb0 };
  s.hemi = { sky: 0x1d3a50, ground: 0x000000, i: 0.08 };
  s.rim = { dir: V(0.5, 0.7, 0.2), color: 0x6fa8d0, i: 0.5 };
  s.scatter = 0.12; s.ext = 0.04;
  s.bubbles = { from: () => B(-1.6, -9.6, -9.6), t0: 19.1, t1: 19.5, n: 40, u: t, rise: 1.4 };
  return s;
}

// angler placement
const ANG_POS = B(0, -12.1, -42.3);
const ANG_SCALE = 8.0;
const S5A = {
  pos: trk([[0, B(-0.9, -8.95, -14.6)], [3.0, B(-0.35, -8.6, -21.6)]]),
};
function shot5a(t) {
  const u = t - 20.2;
  const s = baseState('B', u, t);
  const pos = S5A.pos(u);
  pos.y += 0.04 * Math.sin(u * 1.8);
  const calm = ss(0.5, 1.6, u);
  s.pip = pipPose({
    pos, yaw: Math.PI + 0.05 * Math.sin(u * 0.8), pitch: -0.05, roll: lerp(0, 0.22, ss(1.0, 1.6, u)) * (1 - ss(2.4, 3.0, u) * 0.5),
    squash: 1.0, lookX: 0, lookY: 0.12,
    pupil: lerp(0.08, 0.19, calm), warm: lerp(0, 0.75, ss(0.6, 2.0, u)),
    lidU: withBlink(lerp(0.03, 0.22, calm), u, [1.15]), lidL: lerp(0, 0.32, ss(1.1, 1.8, u)),
    finL: lerp(-0.3, 0.25, calm) + 0.08 * Math.sin(u * 3), finR: lerp(-0.3, 0.25, calm) + 0.08 * Math.sin(u * 3 + 1),
    propAngle: t * 7, lamp: 1, lampPower: 110, lampTilt: 0.35, bulb: 1,
  });
  s.cam.pos = pos.clone().add(V(-2.1, 0.7, 3.9));
  s.cam.look = pos.clone().lerp(B(0, -8.5, -28.6), 0.45);
  s.cam.fov = 34; s.volBulb = 0.35;
  s.focus = s.cam.pos.distanceTo(pos); s.aperture = 6;
  s.exposure = 1.6;
  s.angler = { pos: ANG_POS.clone(), scale: ANG_SCALE, jaw: 0.0, skull: 0, sway: 1, lure: 0.16 + 0.04 * Math.sin(u * 2.3), lightK: 0.35, photo: 0.0, eyeGlint: 0 };
  s.hemi = { sky: 0x1d3a50, ground: 0x000000, i: 0.05 };
  s.rim = { dir: V(0.2, 1, 0.3), color: 0x5d90b4, i: 0.2 };
  s.scatter = 0.13; s.ext = 0.06;
  return s;
}

function shot5b(t) {
  const u = t - 23.2;
  const s = baseState('B', u, t);
  const notice = ss(0.55, 0.75, u);
  const pos = B(-0.3, -8.58 + 0.03 * Math.sin(u * 2), lerp(-21.9, -21.5, ss(1.1, 1.8, u)));
  s.pip = pipPose({
    pos, yaw: Math.PI, pitch: lerp(-0.05, -0.28, ss(0.7, 1.3, u)), roll: lerp(0.18, 0, notice),
    squash: lerp(1.0, 0.95, notice), lookX: 0, lookY: lerp(0.12, 0.75, ss(0.55, 0.8, u)),
    pupil: lerp(0.19, 0.06, ss(0.7, 0.95, u)), warm: lerp(0.75, 0, ss(0.7, 1.1, u)),
    lidU: lerp(0.22, -0.1, ss(0.7, 0.9, u)), lidL: lerp(0.32, 0, notice),
    finL: lerp(0.25, -0.45, ss(0.8, 1.3, u)), finR: lerp(0.25, -0.45, ss(0.85, 1.35, u)), finSweep: 0.4 * notice,
    propAngle: t * lerp(7, -3, notice), lamp: 1, lampPower: lerp(110, 1400, ss(0.75, 1.2, u)), lampTilt: lerp(0.35, -1.1, ss(0.75, 1.3, u)), bulb: 1,
  });
  s.cam.pos = trk([[0, B(4.2, -10.4, -17.6)], [1.8, B(5.0, -10.0, -15.2)]])(u);
  s.cam.look = trk([[0, B(-0.4, -8.2, -26.0)], [0.5, B(-0.4, -8.0, -27.0)], [1.8, B(-1.2, -6.4, -32.0)]])(u);
  s.volBulb = 0.4; s.volLure = 0.35; s.volLamp = 0.12;
  s.key = { dir: V(0.2, 1, 0.6), color: 0x7fb0d0, i: 0.8 };
  s.cam.fov = 42;
  s.focus = s.cam.pos.distanceTo(pos); s.aperture = 3;
  s.exposure = 1.7;
  s.angler = { pos: ANG_POS.clone().add(V(0, 0.8 * ss(0.9, 1.8, u), 0)), scale: ANG_SCALE, jaw: 0.28 * ss(0.9, 1.8, u), skull: 0.06 * ss(0.9, 1.8, u), sway: 1, lure: lerp(0.35, 1.0, ss(0.1, 0.6, u)), photo: ss(0.3, 1.2, u), eyeGlint: ss(0.65, 0.8, u) };
  s.hemi = { sky: 0x1d3a50, ground: 0x000000, i: 0.06 };
  s.rim = { dir: V(-0.3, 1, -0.6), color: 0x6fa8d0, i: 0.7 };
  s.scatter = 0.12; s.ext = 0.045;
  return s;
}

const S5C = {
  jaw: trk([[0, 0.28], [0.42, 0.78], [0.62, 0.82], [0.86, 0.7], [0.97, -0.02], [1.0, -0.03]]),
  skull: trk([[0, 0.06], [0.42, 0.16], [0.86, 0.14], [0.97, 0.0], [1.0, 0.0]]),
  lunge: trk([[0, 0], [0.42, -0.6], [0.52, -0.55], [0.95, 8.6], [1.0, 8.9]]),
  pz: trk([[0, -21.4], [0.12, -21.5], [0.3, -21.1], [1.0, -20.3]]),
  yaw: trk([[0, 0.75], [0.22, 0.05], [1.0, -0.05]]),
};
function shot5c(t) {
  const u = t - 25.0;
  const s = baseState('B', u, t);
  const shock = ss(0.0, 0.15, u);
  const pos = B(-0.3, -8.55 + 0.15 * ss(0.3, 1.0, u), S5C.pz(u));
  s.pip = pipPose({
    pos, yaw: S5C.yaw(u), pitch: 0.12 * ss(0.3, 0.6, u), roll: 0.04 * Math.sin(u * 30) * (1 - ss(0.2, 0.6, u)),
    squash: trk([[0, 0.97], [0.12, 0.88], [0.26, 1.12], [0.45, 0.96], [0.6, 1.03], [1, 1.0]])(u),
    lookX: trk([[0, -0.5], [0.15, 0.0], [0.5, 0.05], [0.7, -0.6], [1, -0.7]])(u), lookY: 0.05,
    pupil: 0.045, warm: 0, lidU: -0.12, lidL: 0,
    finL: lerp(-0.45, 0.65, shock) - 0.9 * ss(0.3, 0.5, u), finR: lerp(-0.45, 0.65, shock) - 0.9 * ss(0.3, 0.5, u), finSweep: 0.95 * ss(0.25, 0.45, u),
    propAngle: t * 30, lamp: 1, lampPower: 140, lampTilt: 0.5, bulb: 1,
  });
  const ap = ANG_POS.clone(); ap.z += S5C.lunge(u); ap.y += 0.8 + 2.4 * ss(0.3, 0.9, u);
  s.angler = { pos: ap, pitch: -0.05 * ss(0.4, 0.9, u), scale: ANG_SCALE, jaw: S5C.jaw(u), skull: S5C.skull(u), sway: 1.5, lure: 0.85, photo: 1, eyeGlint: 1, stalkPull: ss(0.5, 0.9, u) };
  s.cam.pos = trk([[0, B(1.4, -7.7, -16.6)], [0.45, B(1.35, -7.72, -16.8)], [1.0, B(0.9, -7.9, -17.5)]])(u);
  s.cam.look = trk([[0, B(-0.5, -8.2, -23.0)], [1.0, B(-0.4, -8.4, -22.5)]])(u);
  s.cam.fov = 36;
  s.focus = s.cam.pos.distanceTo(pos) - 0.8; s.aperture = 5;
  s.exposure = 1.9; s.shutter = 0.6; s.volLure = 0.4; s.volBulb = 0.3; s.volLamp = 0.2;
  s.key = { dir: V(1.0, 0.5, 1.2), color: 0x9ec8e0, i: 1.1 };
  s.eyeCatch = { pos: s.cam.pos.clone().add(V(0.3, 0.4, 0)), i: 2.5 };
  s.hemi = { sky: 0x1d3a50, ground: 0x000000, i: 0.08 };
  s.rim = { dir: V(-0.3, 1, -1), color: 0x6fa8d0, i: 1.2 };
  s.scatter = 0.1; s.ext = 0.04;
  return s;
}

const P7 = B(6.0, -9.6, -21.0);
const S7 = {
  jelly: trk([[0, P7.clone().add(V(1.9, 2.1, -1.4))], [2.5, P7.clone().add(V(1.0, 1.35, -0.1))], [5, P7.clone().add(V(0.55, 1.15, 0.55))]]),
};
function shot7(t) {
  const u = t - 29.0;
  const s = baseState('B', u, t);
  const bulbOn = u < 0.4 ? 0 : u < 0.47 ? 0.8 : u < 0.55 ? 0.1 : u < 0.62 ? 0.5 : u < 0.7 ? 0.2 : ss(0.7, 1.0, u);
  const wake = ss(1.0, 1.6, u), wonder = ss(1.9, 2.4, u), joy = ss(2.5, 2.9, u);
  const jp = S7.jelly(u);
  jp.y += 0.06 * Math.sin(u * 2.6);
  const pos = P7.clone(); pos.y += 0.03 * Math.sin(u * 1.4);
  s.pip = pipPose({
    pos, yaw: -0.46 + 0.1 * wonder, pitch: lerp(0.1, -0.15, wonder), roll: lerp(0, 0.2, joy) + 0.04 * Math.sin(u * 2.2) * joy,
    squash: lerp(0.94, 1.0, wake) + 0.03 * Math.sin(u * 7) * joy * (1 - ss(3.6, 4.2, u)),
    lookX: lerp(0, 0.55, ss(1.3, 1.8, u)), lookY: lerp(-0.1, 0.55, ss(1.3, 1.8, u)),
    pupil: lerp(0.12, 0.22, wonder), warm: lerp(0.2, 1.0, ss(1.8, 2.8, u)), eyeGlow: wake,
    lidU: withBlink(lerp(1.0, lerp(0.45, lerp(0.1, 0.3, joy), wonder), wake), u, [3.6]),
    lidL: lerp(0.0, 0.66, joy),
    finL: lerp(-0.5, -0.2, wake) + joy * (0.7 + 0.15 * Math.sin(u * 18)), finR: lerp(-0.5, -0.2, wake) + joy * (0.7 + 0.15 * Math.sin(u * 18 + 1)),
    propAngle: t * 1.0, lamp: 0, bulb: bulbOn,
  });
  s.cam.pos = P7.clone().add(V(-2.3, 0.35, 4.9)).lerp(P7.clone().add(V(-1.9, 0.42, 4.1)), ss(0, 5, u));
  s.cam.look = P7.clone().add(V(0.25, 0.35, 0)).lerp(jp.clone().lerp(P7, 0.62), ss(1.5, 4.0, u));
  s.cam.fov = 34;
  s.focus = s.cam.pos.distanceTo(P7) - 0.7; s.aperture = 9;
  s.exposure = 1.7; s.warm = ss(1.5, 3.0, u);
  s.jelly = { pos: jp, glow: ss(1.0, 2.0, u), light: ss(1.0, 2.0, u) * 5.5 };
  s.hemi = { sky: 0x1d3a50, ground: 0x000000, i: 0.04 };
  s.rim = { dir: V(0.5, 1, -0.6), color: 0x6fa8d0, i: 0.12 };
  s.eyeCatch = { pos: s.cam.pos.clone().add(V(0.4, 0.5, 0)), i: 0.8, col: 0xffd2a0 };
  s.scatter = 0.12; s.ext = 0.05;
  s.fade = 1 - ss(32.9, 33.9, t);
  return s;
}

function blackShot(t) {
  const s = baseState(null, 0, t);
  s.fade = 0;
  return s;
}

function baseState(env, u, t) {
  return {
    env, t, u,
    cam: { pos: V(0, 0, 5), look: V(0, 0, 0), fov: 35 },
    focus: 5, aperture: 5, exposure: 1.4, fade: 1, warm: 0, bloom: 0.6, shutter: 0.5,
    scatter: 0.12, ext: 0.045, sun: 0, maxDist: 45,
    fog: { color: 0x010508, density: 0.06 },
    bg: { top: 0x01070c, bot: 0x000000, sun: 0 },
    hemi: { sky: 0x1d3a50, ground: 0x000000, i: 0.1 },
    rim: { dir: V(0, 1, 0), color: 0x6fa8d0, i: 0 },
    key: null, eyeCatch: null, farGlow: null, pip: null, angler: null, eel: null, eyesOpen: 0, jelly: null, bubbles: null,
    snowAmb: 0.012, snowSun: 0, depth: null,
  };
}

export const SHOTS = [
  { id: 'black', t0: 0, t1: 3, fn: blackShot },
  { id: 's1', t0: 3, t1: 8.5, fn: shot1 },
  { id: 's2', t0: 8.5, t1: 12.5, fn: shot2 },
  { id: 's3', t0: 12.5, t1: 16.5, fn: shot3 },
  { id: 's4a', t0: 16.5, t1: 18.8, fn: shot4a },
  { id: 's4b', t0: 18.8, t1: 20.2, fn: shot4b },
  { id: 's5a', t0: 20.2, t1: 23.2, fn: shot5a },
  { id: 's5b', t0: 23.2, t1: 25.0, fn: shot5b },
  { id: 's5c', t0: 25.0, t1: 26.0, fn: shot5c },
  { id: 'title', t0: 26.0, t1: 29.0, fn: blackShot },
  { id: 's7', t0: 29.0, t1: 34.5, fn: shot7 },
];

export function shotAt(t) { for (const s of SHOTS) if (t < s.t1) return s; return SHOTS[SHOTS.length - 1]; }
export function evaluate(t) { const sh = shotAt(t); const st = sh.fn(t); st.shot = sh.id; return st; }

// on-screen cards: [id, t0, t1]
export const CARDS = [
  ['c1', 0.5, 2.8],
  ['c2', 9.0, 12.2],
  ['title', 26.45, 28.85],
  ['tag', 27.3, 28.85],
  ['end', 32.7, 34.3],
];
