// Procedural PBR materials. All surface detail is evaluated in the shader from 3D noise in
// object or world space, so there is no UV seam, no tiling and no texture blur at any distance.
import * as THREE from 'three';
import { NOISE_GLSL } from './noise.js';

const COMMON = /* glsl */ `
varying vec3 vPO;
varying vec3 vPW;
${NOISE_GLSL}
float procRough = 0.5; float procMetal = 0.0; float procH = 0.0; float procBump = 0.0; vec3 procEmis = vec3(0.0);
vec3 procPerturb(vec3 surf_pos, vec3 surf_norm, float h, float scale){
  vec3 sx = dFdx(surf_pos); vec3 sy = dFdy(surf_pos);
  vec3 r1 = cross(sy, surf_norm); vec3 r2 = cross(surf_norm, sx);
  float det = dot(sx, r1);
  vec2 dh = scale * vec2(dFdx(h), dFdy(h));
  vec3 grad = sign(det) * (dh.x * r1 + dh.y * r2);
  return normalize(abs(det) * surf_norm - grad);
}
`;

const SURF = {
  // Pip's painted steel hull: warm paint, chipped edges, primer rings, rust streaks, grime, scratches, seams.
  paint: /* glsl */ `
    vec3 p = vPO; float fw = length(fwidth(p));
    float n1 = fbmA(p*2.5, 4, fw*2.5);
    float n2 = fbmA(p*8.0 + 7.3, 5, fw*8.0);
    float chipMask = n2*0.8 + 0.45*n1 + uWear + 0.18*smoothstep(0.0, -0.9, p.y) - 0.12;
    float chip = smoothstep(0.5, 0.53, chipMask);
    float chipEdge = smoothstep(0.44, 0.5, chipMask) - chip;
    float streakN = snoise(vec3(p.x*20.0, p.y*1.4, p.z*20.0))*0.5+0.5;
    float streak = smoothstep(0.6, 0.95, streakN) * smoothstep(0.5, -0.3, p.y) * (0.5+0.5*n1);
    float grime = clamp(smoothstep(0.1, -1.0, p.y)*0.7 + n1*0.25, 0.0, 1.0);
    float sc = 1.0 - abs(snoise(vec3(p.x*2.5 + p.y*36.0, p.z*2.5, p.y*1.5)));
    float scratch = smoothstep(0.965, 0.995, sc) * (1.0 - smoothstep(0.0, 0.5, fw*60.0));
    float seam = 0.0;
    if (uSeam > 0.5) {
      seam = (1.0 - smoothstep(0.0, 0.006, abs(p.y + 0.02))) * smoothstep(0.35, 0.2, p.z);
      seam += (1.0 - smoothstep(0.0, 0.006, abs(p.x))) * smoothstep(-0.1, -0.3, p.z);
      seam = clamp(seam, 0.0, 1.0) * (1.0 - smoothstep(0.0, 0.5, fw*80.0));
    }
    vec3 col = uBase * (0.88 + 0.22*n1);
    col = mix(col, vec3(0.42, 0.40, 0.36), chipEdge*0.85);
    col = mix(col, vec3(0.15, 0.14, 0.13), chip);
    col = mix(col, col*vec3(0.42, 0.31, 0.2), grime*0.55);
    col = mix(col, vec3(0.28, 0.11, 0.04), streak*0.65);
    col = mix(col, min(col*1.3 + 0.04, vec3(1.0)), scratch*0.5*(1.0-chip));
    col *= 1.0 - seam*0.6;
    diffuseColor.rgb = col;
    procRough = clamp(0.3 + 0.25*grime + 0.25*streak + 0.3*chip + 0.06*n2, 0.12, 0.95);
    procMetal = chip*0.85;
    procH = -chip*0.004 - chipEdge*0.0015 + n2*0.0007 - scratch*0.0005 - seam*0.003;
    procBump = 1.0;
  `,
  // brushed / weathered metal (rims, propeller, lamp housings)
  metal: /* glsl */ `
    vec3 p = vPO; float fw = length(fwidth(p));
    float n1 = fbmA(p*4.0, 4, fw*4.0);
    float br = snoise(vec3(p.x*3.0, p.y*3.0, p.z*160.0)) * (1.0 - smoothstep(0.0, 0.5, fw*160.0));
    float rust = smoothstep(0.25, 0.6, fbmA(p*6.0 + 2.0, 4, fw*6.0) + 0.2*n1);
    vec3 col = uBase * (0.85 + 0.3*n1);
    col = mix(col, vec3(0.22, 0.09, 0.03), rust*0.8);
    diffuseColor.rgb = col;
    procRough = clamp(0.28 + 0.1*br + 0.45*rust + 0.08*n1, 0.1, 0.95);
    procMetal = 1.0 - rust*0.8;
    procH = br*0.0004 + rust*0.0015;
    procBump = 1.0;
  `,
  rubber: /* glsl */ `
    vec3 p = vPO; float fw = length(fwidth(p));
    float n1 = fbmA(p*6.0, 4, fw*6.0);
    float n2 = fbmA(p*30.0, 3, fw*30.0);
    float wear = smoothstep(0.3, 0.55, n1 + 0.15);
    vec3 col = uBase * (0.85 + 0.25*n1);
    col = mix(col, col*0.55, wear*0.6);
    diffuseColor.rgb = col;
    procRough = 0.55 + 0.2*n2 + 0.15*wear;
    procMetal = 0.0;
    procH = n2*0.0006 + n1*0.001;
    procBump = 1.0;
  `,
  rock: /* glsl */ `
    vec3 p = vPW; float fw = length(fwidth(p));
    vec3 wN = normalize((vec4(vNormal, 0.0) * viewMatrix).xyz);
    float big = fbmA(p*0.12, 4, fw*0.12);
    float mid = fbmA(p*0.7 + 3.0, 5, fw*0.7);
    float fine = fbmA(p*3.5, 4, fw*3.5);
    float strata = sin(p.y*2.1 + big*5.0)*0.5 + 0.5;
    vec3 rA = vec3(0.060, 0.066, 0.072), rB = vec3(0.125, 0.115, 0.102);
    vec3 col = mix(rA, rB, smoothstep(-0.45, 0.45, mid + (strata - 0.5)*0.35));
    float sed = smoothstep(0.5, 0.85, wN.y + fine*0.25 + mid*0.2);
    col = mix(col, vec3(0.19, 0.195, 0.19) * (0.9 + 0.2*fine), sed*uSed);
    float crev = smoothstep(0.05, -0.45, mid);
    col *= 1.0 - 0.65*crev;
    float speck = smoothstep(0.72, 0.8, snoise(p*7.0)) * (1.0 - smoothstep(0.0, 0.35, fw*7.0));
    col += speck * vec3(0.09, 0.095, 0.09) * (1.0 - sed);
    diffuseColor.rgb = col;
    procRough = clamp(0.78 + 0.15*fine - 0.08*sed, 0.5, 1.0);
    procMetal = 0.0;
    procH = mid*0.12 + fine*0.025 + strata*0.025 - crev*0.05;
    procBump = 1.0;
  `,
  bone: /* glsl */ `
    vec3 p = vPO; float fw = length(fwidth(p));
    float n = fbmA(p*1.3, 5, fw*1.3);
    float pores = (1.0 - smoothstep(0.0, 0.09, abs(snoise(p*11.0)))) * (1.0 - smoothstep(0.0, 0.4, fw*11.0));
    float pits = smoothstep(0.55, 0.75, snoise(p*26.0)) * (1.0 - smoothstep(0.0, 0.4, fw*26.0));
    vec3 col = mix(vec3(0.66, 0.62, 0.52), vec3(0.40, 0.36, 0.28), smoothstep(-0.5, 0.5, n));
    float mat = smoothstep(0.25, 0.5, fbmA(p*0.6 + 5.0, 3, fw*0.6));
    col = mix(col, vec3(0.58, 0.36, 0.20), mat*0.55);
    float silt = smoothstep(0.55, 0.9, normalize((vec4(vNormal,0.0)*viewMatrix).xyz).y + n*0.3);
    col = mix(col, vec3(0.2, 0.2, 0.19), silt*0.6);
    col *= 1.0 - pores*0.35 - pits*0.25;
    diffuseColor.rgb = col;
    procRough = 0.55 + 0.2*n + pits*0.2;
    procMetal = 0.0;
    procH = n*0.03 - pores*0.008 - pits*0.004;
    procBump = 1.0;
    procEmis = col * 0.0;
  `,
  flesh: /* glsl */ `
    vec3 p = vPO; float fw = length(fwidth(p));
    float n = fbmA(p*2.0, 5, fw*2.0);
    float wr = 1.0 - abs(snoise(vec3(p.x*5.0, p.y*13.0 + n*2.0, p.z*5.0)));
    wr = pow(wr, 5.0) * (1.0 - smoothstep(0.0, 0.5, fw*13.0));
    float bumps = smoothstep(0.3, 0.8, snoise(p*8.0)) * (1.0 - smoothstep(0.0, 0.4, fw*8.0));
    float mott = smoothstep(-0.2, 0.5, fbmA(p*0.9 + 9.0, 3, fw*0.9));
    vec3 col = mix(vec3(0.05, 0.04, 0.042), vec3(0.16, 0.11, 0.095), mott);
    col = mix(col, vec3(0.17, 0.13, 0.12), bumps*0.45);
    float ph = smoothstep(0.9, 0.97, snoise(p*7.0)) * (1.0 - smoothstep(0.0, 0.3, fw*7.0)) * smoothstep(0.1, 0.5, p.y) * smoothstep(0.2, 0.7, snoise(p*0.8 + 4.0)*0.5+0.5);
    procEmis = vec3(0.2, 0.65, 1.0) * ph * uPhoto * 0.35;
    procRough = clamp(0.32 + 0.25*n - wr*0.1 + bumps*0.1, 0.15, 0.9);
    procH = wr*0.012 + bumps*0.008 + n*0.02;
    if (!gl_FrontFacing) {
      float ridges = 1.0 - abs(snoise(vec3(p.x*12.0, p.y*3.0, p.z*12.0)));
      col = mix(vec3(0.10, 0.012, 0.018), vec3(0.30, 0.05, 0.06), n*0.5 + 0.5) * (0.7 + 0.3*ridges);
      procEmis = vec3(0.0);
      procRough = 0.45;
      procH = ridges*0.02;
    }
    diffuseColor.rgb = col;
    procMetal = 0.0;
    procBump = 1.0;
  `,
  gum: /* glsl */ `
    vec3 p = vPO; float fw = length(fwidth(p));
    float n = fbmA(p*6.0, 4, fw*6.0);
    diffuseColor.rgb = mix(vec3(0.07, 0.015, 0.02), vec3(0.16, 0.04, 0.045), n*0.5+0.5);
    procRough = 0.25 + 0.1*n; procMetal = 0.0; procH = n*0.01; procBump = 1.0;
  `,
  tooth: /* glsl */ `
    vec3 p = vPO; float fw = length(fwidth(p));
    float n = fbmA(p*vec3(14.0, 3.0, 14.0) + uSeed, 4, fw*14.0);
    float tip = smoothstep(0.3, 1.0, p.y);
    vec3 col = mix(vec3(0.22, 0.17, 0.12), vec3(0.66, 0.62, 0.52), smoothstep(0.0, 0.45, p.y));
    col *= 0.9 + 0.15*n;
    diffuseColor.rgb = col;
    procRough = 0.22 + 0.15*n*(1.0 - tip);
    procMetal = 0.0;
    procH = n*0.003;
    procBump = 1.0;
    procEmis = vec3(0.55, 0.5, 0.4) * tip * 0.02 * uGlow;
  `,
};

const UNIFORM_DECL = /* glsl */ `
uniform vec3 uBase; uniform float uSeam; uniform float uWear; uniform float uSed; uniform float uPhoto; uniform float uSeed; uniform float uGlow;
`;

export function procMaterial(kind, opts = {}) {
  const base = Object.assign({ roughness: 0.5, metalness: 0.0 }, opts.physical || {});
  const m = new THREE.MeshPhysicalMaterial(base);
  const u = {
    uBase: { value: new THREE.Color(opts.base ?? 0x888888) },
    uSeam: { value: opts.seam ? 1 : 0 },
    uWear: { value: opts.wear ?? 0 },
    uSed: { value: opts.sed ?? 1 },
    uPhoto: { value: opts.photo ?? 0 },
    uSeed: { value: opts.seed ?? 0 },
    uGlow: { value: opts.glow ?? 1 },
  };
  m.userData.u = u;
  const rest = !!opts.rest;
  const instVary = opts.instVary !== false;
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vPO; varying vec3 vPW;\n${rest ? 'attribute vec3 aRest;' : ''}\n${opts.vertDecl || ''}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${opts.vertBegin || ''}`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>\n${opts.normBegin || ''}`)
      .replace('#include <fog_vertex>', `#include <fog_vertex>
        vPO = ${rest ? 'aRest' : 'transformed'};
        vec4 pwq = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          pwq = instanceMatrix * pwq;
          ${instVary ? 'vPO += instanceMatrix[3].xyz * 3.7;' : ''}
        #endif
        vPW = (modelMatrix * pwq).xyz;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\n${COMMON}\n${UNIFORM_DECL}\n${opts.fragDecl || ''}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${opts.surface || SURF[kind]}`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = procRough;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = procMetal;')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = procPerturb(-vViewPosition, normal, procH, procBump);')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += procEmis;');
    if (opts.extraUniforms) Object.assign(sh.uniforms, opts.extraUniforms);
  };
  m.customProgramCacheKey = () => kind + (rest ? 'R' : '') + (opts.key || '');
  return m;
}

// Pip's camera-eye: mechanical lens with glowing iris ring and a hexagonal aperture pupil.
export function eyeMaterial() {
  const extra = {
    uPupil: { value: 0.14 },
    uIrisCol: { value: new THREE.Color(0x58e6ff) },
    uEyeGlow: { value: 1.0 },
  };
  const surface = /* glsl */ `
    vec3 d = normalize(vPO);
    float ang = acos(clamp(d.z, -1.0, 1.0));
    vec2 dir2 = normalize(d.xy + 1e-5);
    float phi = atan(dir2.y, dir2.x);
    float seg = 3.14159265/3.0;
    float hexR = cos(seg*0.5) / cos(mod(phi + seg*0.5, seg) - seg*0.5);
    float pr = uPupil * mix(1.0, hexR, 0.55);
    float irisR = 0.37;
    float fw = fwidth(ang);
    float pupil = 1.0 - smoothstep(pr - fw, pr + fw, ang);
    float iris = smoothstep(pr - fw, pr + fw*2.0, ang) * (1.0 - smoothstep(irisR - 0.012, irisR + 0.004, ang));
    float fibers = snoise(vec3(dir2*7.0, ang*28.0)) * 0.5 + 0.5;
    float fibers2 = snoise(vec3(dir2*19.0, ang*6.0 + 3.0)) * 0.5 + 0.5;
    float tIris = clamp((ang - pr) / max(irisR - pr, 1e-3), 0.0, 1.0);
    float ringGlow = mix(1.6, 0.35, smoothstep(0.0, 0.85, tIris)) * (0.55 + 0.45*fibers) * (0.75 + 0.25*fibers2);
    float limbal = smoothstep(irisR - 0.06, irisR - 0.005, ang) * (1.0 - smoothstep(irisR, irisR + 0.01, ang));
    float grooves = sin(ang * 220.0) * (1.0 - smoothstep(0.0, 0.5, fw * 220.0));
    vec3 lens = vec3(0.025, 0.03, 0.04);
    vec3 col = mix(lens, vec3(0.01), pupil);
    col = mix(col, uIrisCol * 0.25, iris);
    diffuseColor.rgb = col;
    procEmis = uIrisCol * ringGlow * iris * (1.0 - limbal*0.8) * uEyeGlow * 1.1;
    procRough = mix(0.32, 0.12, pupil + iris);
    procMetal = (1.0 - pupil - iris) * 0.7;
    procH = grooves * 0.0004 * (1.0 - iris - pupil);
    procBump = 1.0;
  `;
  const m = procMaterial('eye', { surface, extraUniforms: extra, fragDecl: 'uniform float uPupil; uniform vec3 uIrisCol; uniform float uEyeGlow;', key: 'eye' });
  m.userData.eye = extra;
  return m;
}
