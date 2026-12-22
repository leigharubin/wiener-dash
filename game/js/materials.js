// Every surface in the street is a photograph lit by a baked sun, so the shaders
// here stay small: sample, multiply by light, add haze, grade.
import * as THREE from '../lib/three.module.js';

export const shared = {
  uBend: { value: new THREE.Vector2(0, 0) },     // makes the avenue curve where it really does
  uFogColor: { value: new THREE.Color(0.66, 0.77, 0.88) },
  uFog: { value: 1 / 520 },
  uExposure: { value: 1.06 },
  uTime: { value: 0 },
  uSun: { value: null },                         // fine sunlight map for the avenue
  uSunWide: { value: null },                     // coarse sunlight map for side streets
};

// Sunlight maps cover s = 220..2220 m. The fine one is folded into 10 strips.
const SUN_GLSL = /* glsl */`
uniform sampler2D uSun, uSunWide;
float sunAt(vec2 xs){                    // x across the street, s along it
  float s = clamp(xs.y - 220.0, 0.5, 1999.5);
  if (abs(xs.x) < 9.9) {
    float strip = floor(s / 200.0);
    vec2 uv = vec2((strip * 20.0 + xs.x + 10.0) / 200.0, 1.0 - (s - strip * 200.0) / 200.0);
    return texture2D(uSun, uv).r;
  }
  vec2 uv = vec2((clamp(xs.x, -84.0, 84.0) + 85.0) / 170.0, 1.0 - s / 2000.0);
  return texture2D(uSunWide, uv).r;
}
float skyAt(float s){ return 1.0 - 0.66 * smoothstep(366.0, 375.0, s) * (1.0 - smoothstep(407.0, 416.0, s)); }   // the bridge roofs the street
const vec3 SKYLIGHT = vec3(0.47, 0.535, 0.64);
const vec3 SUNLIGHT = vec3(1.27, 1.15, 0.97);
`;

/** The same light as the shaders use, for things that are lit as a whole. */
export const skyAt = (s) => { const e = (a, b) => { const t = Math.min(1, Math.max(0, (s - a) / (b - a))); return t * t * (3 - 2 * t); }; return 1 - 0.66 * e(366, 375) * (1 - e(407, 416)); };
export const tintFor = (sun, s, k = 1) => { const a = skyAt(s); return [(0.60 * a + 0.64 * sun) * k, (0.665 * a + 0.51 * sun) * k, (0.755 * a + 0.35 * sun) * k]; };

const VERT_COMMON = /* glsl */`
uniform vec2 uBend;
varying vec3 vView; float vDist;
vec4 finish(vec4 mv){
  float z = max(0.0, -mv.z);
  mv.x += uBend.x * z * z; mv.y += uBend.y * z * z;
  vView = mv.xyz; vDist = length(mv.xyz);
  return projectionMatrix * mv;
}
`;

const FRAG_COMMON = /* glsl */`
uniform vec3 uFogColor; uniform float uFog, uExposure;
varying vec3 vView;
#define vDist length(vView)
vec3 shoulder(vec3 c){                    // keep mid-tones photographic, roll off highlights
  const float a = 0.62;
  return mix(c, 1.0 - (1.0 - a) * exp(-(c - a) / (1.0 - a)), step(a, c));
}
vec4 grade(vec3 c, float alpha, float fogScale){
  float f = 1.0 - exp(-pow(vDist * uFog * fogScale, 1.55));
  c = mix(c, uFogColor, f);
  c = shoulder(c * uExposure);
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = max(vec3(0.0), mix(vec3(l), c, 1.10));
  c = mix(c * 12.92, 1.055 * pow(max(c, vec3(1e-5)), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
  return vec4(c, alpha);
}
`;

const base = (extra) => ({
  uBend: shared.uBend, uFogColor: shared.uFogColor, uFog: shared.uFog,
  uExposure: shared.uExposure, uTime: shared.uTime, uSun: shared.uSun, uSunWide: shared.uSunWide, ...extra,
});

/** Photo facade. Starts on a tiny far texture and sharpens when the full one arrives. */
export function facadeMaterial(farTex, farRect) {
  return new THREE.ShaderMaterial({
    uniforms: base({
      uFar: { value: farTex }, uRect: { value: new THREE.Vector4(...farRect) },
      uNear: { value: null }, uMix: { value: 0 },
    }),
    side: THREE.DoubleSide,
    vertexShader: VERT_COMMON + /* glsl */`
      attribute float light; varying vec2 vUv; varying float vL;
      void main(){ vUv = uv; vL = light; gl_Position = finish(modelViewMatrix * vec4(position, 1.0)); }`,
    fragmentShader: FRAG_COMMON + /* glsl */`
      uniform sampler2D uFar, uNear; uniform vec4 uRect; uniform float uMix;
      varying vec2 vUv; varying float vL;
      void main(){
        vec2 q = clamp(vUv, 0.012, 0.988);
        vec4 t = texture2D(uFar, uRect.xy + vec2(q.x, 1.0 - q.y) * uRect.zw);
        if (uMix > 0.0) t = mix(t, texture2D(uNear, vUv), uMix);
        if (t.a < 0.5) discard;
        gl_FragColor = grade(t.rgb * vL, 1.0, 1.0);
      }`,
  });
}

/** Tiled walls, roofs, bridge steel: vertex light, repeating texture. */
export function tiledMaterial(map, opts = {}) {
  return new THREE.ShaderMaterial({
    uniforms: base({ uMap: { value: map }, uGrime: { value: opts.grime || null } }),
    side: THREE.DoubleSide,
    defines: { ...(opts.cutout ? { CUTOUT: 1 } : {}), ...(opts.grime ? { GRIME: 1 } : {}) },
    vertexShader: VERT_COMMON + /* glsl */`
      attribute vec3 light; varying vec2 vUv; varying vec3 vL; varying vec3 vW;
      void main(){ vUv = uv; vL = light; vW = position; gl_Position = finish(modelViewMatrix * vec4(position, 1.0)); }`,
    fragmentShader: FRAG_COMMON + /* glsl */`
      uniform sampler2D uMap, uGrime; varying vec2 vUv; varying vec3 vL; varying vec3 vW;
      void main(){
        vec4 t = texture2D(uMap, vUv);
        #ifdef CUTOUT
          if (t.a < 0.42) discard;
        #endif
        #ifdef GRIME
          float h = vW.x * 0.83 + vW.z, a = texture2D(uGrime, vec2(h * 0.021, vW.y * 0.034)).r, b = texture2D(uGrime, vec2(h * 0.16, vW.y * 0.011 + 0.4)).g;
          vec3 g = vec3(dot(t.rgb, vec3(0.30, 0.59, 0.11)));
          t.rgb = mix(g, t.rgb, 0.80) * (0.66 + 0.50 * a) * (0.84 + 0.30 * b) * mix(0.74, 1.0, smoothstep(0.0, 1.6, vW.y));
        #endif
        gl_FragColor = grade(t.rgb * vL, 1.0, 1.0);
      }`,
  });
}

/** Road and pavement. Two scanned textures are mixed by noise so the tiling never shows. */
export function groundMaterial(kind, tex) {
  return new THREE.ShaderMaterial({
    uniforms: base({ uA: { value: tex.a }, uB: { value: tex.b }, uNoise: { value: tex.noise } }),
    defines: { [kind]: 1 },
    vertexShader: VERT_COMMON + /* glsl */`
      varying vec3 vW; varying vec3 vN;
      void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vN = normal; gl_Position = finish(viewMatrix * w); }`,
    fragmentShader: FRAG_COMMON + SUN_GLSL + /* glsl */`
      uniform sampler2D uA, uB, uNoise; varying vec3 vW; varying vec3 vN;
      float line(float v, float p, float w){ float d = abs(fract(v / p + 0.5) - 0.5) * p; float aa = fwidth(v) * 0.9 + 0.001; return 1.0 - smoothstep(w, w + aa, d); }
      void main(){
        vec2 p = vec2(vW.x, -vW.z);
        float n1 = texture2D(uNoise, p * 0.021).r, n2 = texture2D(uNoise, p * 0.0043 + 0.31).g, n3 = texture2D(uNoise, p * 0.11).b;
        vec3 c;
        float kerb = step(0.5, 1.0 - abs(vN.y));
        #ifdef ROAD
          vec3 a = texture2D(uA, p * 0.235).rgb, b = texture2D(uB, p.yx * 0.31 + 0.2).rgb;
          c = mix(a * 1.50, b * 0.72, smoothstep(0.36, 0.66, n1 * 0.6 + n2 * 0.4));
          c *= 0.80 + 0.36 * n2;
          // tyre-polished tracks and an oil-darkened lane centre
          c *= 1.0 + 0.10 * (exp(-pow((abs(p.x) - 1.0) * 2.0, 2.0)) - 0.6 * exp(-pow(p.x * 1.6, 2.0)));
          c *= vec3(1.0, 0.985, 0.96);
          c *= mix(0.62, 1.0, smoothstep(4.62, 4.0, abs(p.x)) + step(4.7, abs(p.x)));   // damp gutter
        #endif
        #ifdef WALK
          vec3 a = texture2D(uA, kerb > 0.5 ? vec2((p.x + p.y) * 0.30, vW.y * 0.30) : p * 0.30).rgb;
          vec2 slab = floor(vec2(p.x / 1.52, p.y / 1.52));
          float tone = fract(sin(dot(slab, vec2(12.9898, 78.233))) * 43758.5453);
          c = a * (1.02 + 0.34 * tone) * vec3(1.02, 1.0, 0.955);
          c *= 0.80 + 0.36 * n1;
          c *= 1.0 - 0.10 * smoothstep(0.58, 0.72, n3);
          float j = max(line(p.x, 1.52, 0.010), line(p.y, 1.52, 0.010));
          c *= 1.0 - 0.42 * j * (1.0 - kerb) * smoothstep(70.0, 25.0, vDist);
          float kj = line(p.x + p.y, 1.83, 0.012);                            // granite kerb stones
          c = mix(c, a * vec3(1.14, 1.13, 1.10) * (1.0 - 0.45 * kj) * mix(0.62, 1.0, smoothstep(0.0, 0.09, vW.y)), kerb);
          float rim = smoothstep(4.57, 4.60, abs(p.x)) * (1.0 - smoothstep(4.74, 4.77, abs(p.x)));
          c = mix(c, c * vec3(1.10, 1.09, 1.06), rim);
        #endif
        #ifdef GRASS
          vec3 a = texture2D(uA, p * 0.22).rgb; vec3 b = texture2D(uA, p.yx * 0.071).rgb;
          c = mix(a, b, 0.4) * (0.75 + 0.5 * n1) * vec3(0.74, 0.98, 0.62);
        #endif
        float s = sunAt(vec2(clamp(p.x, -84.0, 84.0), p.y));
        vec3 L = SKYLIGHT * skyAt(p.y) + SUNLIGHT * s;
        if (kerb > 0.5) L = SKYLIGHT * skyAt(p.y) * 0.9 + SUNLIGHT * s * (vN.x > 0.5 ? 0.62 : 0.0);
        gl_FragColor = grade(c * L * 1.02, 1.0, 1.0);
      }`,
  });
}

/** Paint and patches on the road. Paint wears away on the high points of the asphalt. */
export function decalMaterial(map, noise) {
  return new THREE.ShaderMaterial({
    uniforms: base({ uMap: { value: map }, uNoise: { value: noise } }),
    transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
    vertexShader: VERT_COMMON + /* glsl */`
      attribute vec4 tint; varying vec2 vUv; varying vec4 vT; varying vec3 vW;
      void main(){ vUv = uv; vT = tint; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = finish(viewMatrix * w); }`,
    fragmentShader: FRAG_COMMON + SUN_GLSL + /* glsl */`
      uniform sampler2D uMap, uNoise; varying vec2 vUv; varying vec4 vT; varying vec3 vW;
      void main(){
        vec2 p = vec2(vW.x, -vW.z);
        vec4 t = texture2D(uMap, vUv);
        float big = texture2D(uNoise, p * 0.09).b, fine = texture2D(uNoise, p * 2.3).r * 0.5 + texture2D(uNoise, p * 6.1).g * 0.5;
        float wear = 0.92 - 0.74 * smoothstep(0.56, 0.74, fine + (big - 0.5) * 0.5) - 0.14 * smoothstep(0.35, 0.7, big);
        float a = t.a * mix(1.0, wear, clamp(vT.a, 0.0, 1.0));
        if (a < 0.02) discard;
        vec3 L = SKYLIGHT * skyAt(p.y) + SUNLIGHT * sunAt(p);
        gl_FragColor = grade(t.rgb * vT.rgb * L, a, 1.0);
      }`,
  });
}

/**
 * Camera-facing photo cut-outs, instanced. `aux` = (light, sway, frames, phase).
 * People, trees and props all face the runner, so a flat photograph is always seen from
 * the side it was taken from.
 */
export function spriteMaterial(map, opts = {}) {
  return new THREE.ShaderMaterial({
    uniforms: base({ uMap: { value: map }, uFps: { value: opts.fps || 0 }, uFadeNear: { value: opts.fadeNear || 0 } }),
    side: THREE.DoubleSide,
    transparent: !!opts.blend, depthWrite: !opts.blend, alphaToCoverage: !opts.blend,
    defines: opts.blend ? { BLEND: 1 } : {},
    vertexShader: VERT_COMMON + /* glsl */`
      attribute vec4 iPos;   // x, y, z, flip
      attribute vec2 iSize; attribute vec4 iRect; attribute vec4 aux; attribute vec3 iTint;
      uniform float uTime, uFps; varying vec2 vUv; varying vec3 vL; varying float vNear;
      void main(){
        vec3 right = normalize(vec3(viewMatrix[0][0], 0.0, viewMatrix[2][0]));
        float sway = aux.y * position.y * sin(uTime * (1.3 + fract(aux.w * 7.3) * 1.4) + aux.w * 6.283);
        vec3 w = iPos.xyz + right * ((position.x + sway) * iSize.x) + vec3(0.0, position.y * iSize.y, 0.0);
        float fr = uFps > 0.0 ? floor(mod(uTime * uFps + aux.w * aux.z, aux.z)) : 0.0;
        vec2 q = vec2(iPos.w > 0.0 ? uv.x : 1.0 - uv.x, 1.0 - uv.y);
        vUv = iRect.xy + (vec2(fr, 0.0) + q) * iRect.zw;
        vUv.y = 1.0 - vUv.y;
        vL = iTint * aux.x;
        gl_Position = finish(viewMatrix * vec4(w, 1.0));
        vNear = vDist;
      }`,
    fragmentShader: FRAG_COMMON + /* glsl */`
      uniform sampler2D uMap; uniform float uFadeNear; varying vec2 vUv; varying vec3 vL; varying float vNear;
      void main(){
        vec4 t = texture2D(uMap, vUv);
        float a = t.a;
        #ifdef BLEND
          if (a < 0.01) discard;
        #else
          float w = max(fwidth(a), 0.0001);
          a = clamp((a - 0.45) / w + 0.5, 0.0, 1.0);
          if (uFadeNear > 0.0) {                      // dissolve whatever the camera runs through
            float k = smoothstep(uFadeNear * 0.45, uFadeNear, vNear);
            a *= step(fract(dot(floor(gl_FragCoord.xy), vec2(0.7548777, 0.5698403))), k);
          }
          if (a < 0.05) discard;
        #endif
        gl_FragColor = grade(t.rgb * vL, a, 1.0);
      }`,
  });
}

/** Place names. They hold a readable size on screen and fade as you pass, like labels on a street-level map. */
export function labelMaterial(map) {
  return new THREE.ShaderMaterial({
    uniforms: { uMap: { value: map }, uBend: shared.uBend }, transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide,
    vertexShader: VERT_COMMON + /* glsl */`
      attribute vec4 iPos; attribute vec2 iSize; attribute vec4 iRect; varying vec2 vUv; varying float vA;
      void main(){
        vec4 c = viewMatrix * vec4(iPos.xyz, 1.0); float d = max(0.1, -c.z), k = clamp(d * 0.044, 0.80, 2.8);
        c.xy += vec2(position.x, position.y - 0.5) * iSize * k;
        vUv = iRect.xy + vec2(uv.x, 1.0 - uv.y) * iRect.zw; vUv.y = 1.0 - vUv.y;
        vA = smoothstep(6.0, 10.0, d) * (1.0 - smoothstep(56.0, 68.0, d));
        gl_Position = finish(c);
      }`,
    fragmentShader: /* glsl */`
      uniform sampler2D uMap; varying vec2 vUv; varying float vA;
      void main(){ vec4 t = texture2D(uMap, vUv, -0.4); float a = t.a * vA; if (a < 0.01) discard; vec3 c = t.rgb / max(t.a, 0.001);
        c = mix(c * 12.92, 1.055 * pow(max(c, vec3(1e-5)), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); gl_FragColor = vec4(c, a); }`,
  });
}

/** One big sprite with its own uniforms: the dog. */
export function dogMaterial(map) {
  return new THREE.ShaderMaterial({
    uniforms: base({ uMap: { value: map }, uCell: { value: new THREE.Vector4(0, 0, 1, 1) }, uLight: { value: new THREE.Color(1, 1, 1) }, uFlash: { value: 0 } }),
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    vertexShader: VERT_COMMON + `varying vec2 vUv; uniform vec4 uCell;
      void main(){ vUv = vec2(uCell.x + uv.x * uCell.z, 1.0 - (uCell.y + (1.0 - uv.y) * uCell.w)); gl_Position = finish(modelViewMatrix * vec4(position, 1.0)); }`,
    fragmentShader: FRAG_COMMON + /* glsl */`
      uniform sampler2D uMap; uniform vec3 uLight; uniform float uFlash; varying vec2 vUv;
      void main(){
        vec4 t = texture2D(uMap, vUv);
        if (t.a < 0.012) discard;
        vec3 c = t.rgb * uLight; c += uFlash * vec3(0.9, 0.75, 0.35) * t.rgb;
        gl_FragColor = grade(c, t.a, 0.2);
      }`,
  });
}

/** Ground shadow cast by a sprite: the same cut-out, laid on the road and darkened. */
export function shadowMaterial(map) {
  return new THREE.ShaderMaterial({
    uniforms: base({ uMap: { value: map }, uCell: { value: new THREE.Vector4(0, 0, 1, 1) }, uOpacity: { value: 0.5 } }),
    transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8,
    vertexShader: VERT_COMMON + `varying vec2 vUv; uniform vec4 uCell;
      void main(){ vUv = vec2(uCell.x + uv.x * uCell.z, 1.0 - (uCell.y + (1.0 - uv.y) * uCell.w)); gl_Position = finish(modelViewMatrix * vec4(position, 1.0)); }`,
    fragmentShader: /* glsl */`
      uniform sampler2D uMap; uniform float uOpacity; varying vec2 vUv;
      void main(){ float a = texture2D(uMap, vUv, 1.5).a * uOpacity; if (a < 0.01) discard; gl_FragColor = vec4(0.02, 0.025, 0.04, a); }`,
  });
}

export function skyMaterial(map) {
  return new THREE.ShaderMaterial({
    uniforms: { uMap: { value: map }, uFogColor: shared.uFogColor, uTurn: { value: 0 } },
    side: THREE.BackSide, depthWrite: false, depthTest: false,
    vertexShader: `varying vec3 vD; void main(){ vD = position; vec4 p = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.0); gl_Position = p.xyww; }`,
    fragmentShader: /* glsl */`
      uniform sampler2D uMap; uniform vec3 uFogColor; uniform float uTurn; varying vec3 vD;
      void main(){
        vec3 d = normalize(vD);
        float u = atan(d.x, -d.z) / 6.2831853 + uTurn, v = asin(clamp(d.y, -1.0, 1.0)) / 1.5707963;
        vec2 du = vec2(fract(u), clamp(v, 0.004, 0.996));
        vec3 c = textureGrad(uMap, du, dFdx(vec2(d.x, d.y)) * 0.2, dFdy(vec2(d.x, d.y)) * 0.2).rgb;
        c.g += 0.26 * max(0.0, c.b - c.r); c.r += 0.05 * max(0.0, c.b - c.r);
        c = 1.0 - exp(-c * vec3(1.95, 1.90, 1.95));
        c = mix(uFogColor * 1.02, c, smoothstep(-0.02, 0.20, d.y));
        c = mix(c * 12.92, 1.055 * pow(max(c, vec3(1e-5)), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
        gl_FragColor = vec4(c, 1.0);
      }`,
    glslVersion: null,
  });
}
