// Render pipeline: HDR scene (MSAA, depth) -> volumetric in-scattering (ray-marched against depth)
// -> composite -> depth-of-field (scatter-as-gather bokeh) -> camera motion blur -> bloom -> grade/tonemap.
import * as THREE from 'three';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { NOISE_GLSL } from './noise.js';
import { VL, LIGHT_GLSL } from './world.js';

const VERT = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

function fsQuad(material) {
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
  mesh.frustumCulled = false;
  const scene = new THREE.Scene(); scene.add(mesh);
  return { scene, mesh, material };
}
const ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

export function createPost(renderer) {
  const mk = (w, h, opts = {}) => new THREE.WebGLRenderTarget(w, h, Object.assign({ type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false }, opts));
  let W = 2, H = 2;
  const depthTex = new THREE.DepthTexture(W, H, THREE.UnsignedIntType);
  const rtScene = mk(W, H, { samples: 4, depthBuffer: true, depthTexture: depthTex });
  const rtVol = mk(W, H);
  const rtA = mk(W, H), rtB = mk(W, H);

  const common = { uInvProj: { value: new THREE.Matrix4() }, uCamWorld: { value: new THREE.Matrix4() }, uCamPos: { value: new THREE.Vector3() }, tDepth: { value: depthTex }, uRes: { value: new THREE.Vector2() } };
  const RECON = /* glsl */ `
    uniform sampler2D tDepth; uniform mat4 uInvProj; uniform mat4 uCamWorld; uniform vec3 uCamPos; uniform vec2 uRes;
    vec3 viewPosAt(vec2 uv){ float d = texture2D(tDepth, uv).x; vec4 c = vec4(uv*2.0-1.0, d*2.0-1.0, 1.0); vec4 v = uInvProj*c; return v.xyz / v.w; }
    float linZ(vec2 uv){ return -viewPosAt(uv).z; }`;

  // ---------------- volumetric in-scattering
  const volU = Object.assign({ uScatter: { value: 0.1 }, uExt: { value: 0.05 }, uMaxDist: { value: 40 }, uSunLvl: { value: 0 }, uFrame: { value: 0 } }, common, VL);
  const vol = fsQuad(new THREE.ShaderMaterial({
    uniforms: volU, vertexShader: VERT, depthTest: false, depthWrite: false,
    fragmentShader: `${NOISE_GLSL} ${LIGHT_GLSL} ${RECON}
      uniform float uScatter, uExt, uMaxDist, uSunLvl; varying vec2 vUv;
      void main(){
        vec3 vp = viewPosAt(vUv);
        vec3 wp = (uCamWorld * vec4(vp, 1.0)).xyz;
        vec3 rd = normalize(wp - uCamPos);
        float L = min(length(wp - uCamPos), uMaxDist);
        const int N = 40;
        float ds = L / float(N);
        float j = ign(gl_FragCoord.xy);
        vec3 acc = vec3(0.0);
        for (int i = 0; i < N; i++) {
          float s = (float(i) + j) * ds;
          vec3 p = uCamPos + rd * s;
          float T = exp(-uExt * s);
          vec3 li = lightAt(p, rd, 0.25, 0.2);
          if (uSunLvl > 0.0) li += uSunCol * sunShaft(p) * exp(-max(uSunTop - p.y, 0.0) * 0.045) * (0.3 + hgPhase(dot(vec3(-0.2,-1.0,-0.05), -rd), 0.55) * 6.0) * uSunLvl;
          acc += li * T * ds;
        }
        gl_FragColor = vec4(acc * uScatter, 1.0);
      }`,
  }));

  // ---------------- composite scene + volume
  const compU = { tColor: { value: rtScene.texture }, tVol: { value: rtVol.texture } };
  const comp = fsQuad(new THREE.ShaderMaterial({
    uniforms: compU, vertexShader: VERT, depthTest: false, depthWrite: false,
    fragmentShader: `uniform sampler2D tColor, tVol; varying vec2 vUv;
      void main(){ vec3 c = texture2D(tColor, vUv).rgb + texture2D(tVol, vUv).rgb; gl_FragColor = vec4(c, 1.0); }`,
  }));

  // ---------------- depth of field
  const dofU = Object.assign({ tColor: { value: rtA.texture }, uFocus: { value: 5 }, uAperture: { value: 8 }, uMaxCoc: { value: 18 } }, common);
  const dof = fsQuad(new THREE.ShaderMaterial({
    uniforms: dofU, vertexShader: VERT, depthTest: false, depthWrite: false,
    fragmentShader: `${RECON} uniform sampler2D tColor; uniform float uFocus, uAperture, uMaxCoc; varying vec2 vUv;
      float coc(float z){ return clamp(uAperture * abs(1.0 - uFocus / max(z, 0.01)), 0.0, uMaxCoc); }
      void main(){
        float z0 = linZ(vUv);
        float c0 = coc(z0);
        vec3 sum = texture2D(tColor, vUv).rgb; float wsum = 1.0;
        const int N = 56;
        for (int i = 0; i < N; i++) {
          float fi = float(i) + 0.5;
          float r = sqrt(fi / float(N)) * uMaxCoc;
          float a = fi * 2.39996323;
          vec2 uv = vUv + vec2(cos(a), sin(a)) * r / uRes;
          float z = linZ(uv);
          float cs = coc(z);
          if (z > z0) cs = min(cs, c0 * 2.0);
          float w = smoothstep(r - 1.5, r + 0.5, cs);
          sum += texture2D(tColor, uv).rgb * w; wsum += w;
        }
        gl_FragColor = vec4(sum / wsum, 1.0);
      }`,
  }));

  // ---------------- motion blur (camera reprojection)
  const mbU = Object.assign({ tColor: { value: rtB.texture }, uPrevVP: { value: new THREE.Matrix4() }, uShutter: { value: 0.5 } }, common);
  const mb = fsQuad(new THREE.ShaderMaterial({
    uniforms: mbU, vertexShader: VERT, depthTest: false, depthWrite: false,
    fragmentShader: `${RECON} ${NOISE_GLSL} uniform sampler2D tColor; uniform mat4 uPrevVP; uniform float uShutter; varying vec2 vUv;
      void main(){
        vec3 vp = viewPosAt(vUv);
        vec3 wp = (uCamWorld * vec4(vp, 1.0)).xyz;
        vec4 pc = uPrevVP * vec4(wp, 1.0);
        vec2 puv = pc.xy / pc.w * 0.5 + 0.5;
        vec2 vel = (vUv - puv) * uShutter;
        float l = length(vel * uRes);
        if (l > 60.0) vel *= 60.0 / l;
        vec3 sum = vec3(0.0);
        const int N = 14;
        float j = ign(gl_FragCoord.xy) - 0.5;
        for (int i = 0; i < N; i++) {
          float t = (float(i) + 0.5 + j*0.5) / float(N) - 0.5;
          sum += texture2D(tColor, vUv - vel * t).rgb;
        }
        gl_FragColor = vec4(sum / float(N), 1.0);
      }`,
  }));

  // ---------------- bloom
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.55, 0.65, 0.9);

  // ---------------- final grade
  const finU = { tColor: { value: rtA.texture }, uExposure: { value: 1 }, uFade: { value: 1 }, uTime: { value: 0 }, uWarm: { value: 0 }, uGrain: { value: 0.025 }, uRes: common.uRes, uCA: { value: 1 } };
  const fin = fsQuad(new THREE.ShaderMaterial({
    uniforms: finU, vertexShader: VERT, depthTest: false, depthWrite: false,
    fragmentShader: `${NOISE_GLSL} uniform sampler2D tColor; uniform float uExposure, uFade, uTime, uWarm, uGrain, uCA; uniform vec2 uRes; varying vec2 vUv;
      vec3 aces(vec3 x){ return clamp((x*(2.51*x+0.03))/(x*(2.43*x+0.59)+0.14), 0.0, 1.0); }
      float h12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
      void main(){
        vec2 dc = vUv - 0.5; float r2 = dot(dc, dc);
        vec2 off = dc * r2 * 0.012 * uCA;
        vec3 c = vec3(texture2D(tColor, vUv - off).r, texture2D(tColor, vUv).g, texture2D(tColor, vUv + off).b);
        c *= uExposure;
        // grade in linear: cool, desaturated shadows for tension, warm highlights when the mood turns
        float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
        c = mix(vec3(l), c, mix(0.85, 1.05, uWarm));
        c *= mix(vec3(0.92, 1.0, 1.08), vec3(1.08, 1.0, 0.9), uWarm);
        c = aces(c);
        c = pow(c, vec3(1.0/2.2));
        float vig = smoothstep(0.95, 0.2, length(dc * vec2(1.45, 1.0)));
        c *= mix(0.35, 1.0, vig);
        float g = h12(gl_FragCoord.xy + fract(uTime * 7.31) * 517.0) - 0.5;
        c += g * uGrain * (1.0 - c * 0.6);
        c *= uFade;
        c += (ign(gl_FragCoord.xy + fract(uTime*3.7)*91.0) - 0.5) / 255.0;
        gl_FragColor = vec4(c, 1.0);
      }`,
  }));

  function setSize(w, h) {
    W = w; H = h;
    rtScene.setSize(w, h);
    rtVol.setSize(Math.ceil(w / 2), Math.ceil(h / 2));
    rtA.setSize(w, h); rtB.setSize(w, h);
    bloom.setSize(w, h);
    common.uRes.value.set(w, h);
  }

  const tmpM = new THREE.Matrix4();
  function render(scene, camera, prevVP, p) {
    common.uInvProj.value.copy(camera.projectionMatrixInverse);
    common.uCamWorld.value.copy(camera.matrixWorld);
    common.uCamPos.value.setFromMatrixPosition(camera.matrixWorld);
    renderer.setRenderTarget(rtScene);
    renderer.clear();
    renderer.render(scene, camera);

    volU.uScatter.value = p.scatter; volU.uExt.value = p.ext; volU.uSunLvl.value = p.sun; volU.uMaxDist.value = p.maxDist;
    renderer.setRenderTarget(rtVol); renderer.render(vol.scene, ortho);
    renderer.setRenderTarget(rtA); renderer.render(comp.scene, ortho);

    dofU.uFocus.value = p.focus; dofU.uAperture.value = p.aperture * (H / 1000); dofU.uMaxCoc.value = Math.max(2, 22 * (H / 1000));
    renderer.setRenderTarget(rtB); renderer.render(dof.scene, ortho);

    mbU.uPrevVP.value.copy(prevVP);
    renderer.setRenderTarget(rtA); renderer.render(mb.scene, ortho);

    bloom.strength = p.bloom;
    bloom.render(renderer, null, rtA, 0, false);

    finU.uExposure.value = p.exposure; finU.uFade.value = p.fade; finU.uTime.value = p.time; finU.uWarm.value = p.warm;
    renderer.setRenderTarget(null);
    renderer.render(fin.scene, ortho);
  }

  return { setSize, render };
}
