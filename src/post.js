// Pipeline de post-traitement capteur EO/IR autonome (WebGLRenderTarget + ShaderMaterial Three.js pur)
// Bloom/halation thermique multi-taps, contraste WHOT/BHOT, étalonnage filmique TV crépuscule,
// netteté fine (unsharp), scanlines ultra-subtiles, grain capteur et vignettage optique.

import * as THREE from '../vendor/three.module.min.js';

const VERT = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const FRAG = `
  precision highp float;
  varying vec2 vUv;

  uniform sampler2D tDiffuse;
  uniform vec2 uResolution;
  uniform float uTime;
  uniform int uMode; // 0 = WHOT, 1 = BHOT, 2 = TV
  uniform float uFlash; // flash d'exposition 105 mm / impact proche

  float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

  vec3 sampleBloom(vec2 uv, vec2 px) {
    vec3 sum = vec3(0.0);
    float r1 = 2.6;
    float r2 = 6.2;
    vec3 c;

    // Anneau proche
    c = texture2D(tDiffuse, uv + vec2( r1,  0.0) * px).rgb; sum += max(c - 0.82, 0.0);
    c = texture2D(tDiffuse, uv + vec2(-r1,  0.0) * px).rgb; sum += max(c - 0.82, 0.0);
    c = texture2D(tDiffuse, uv + vec2( 0.0,  r1) * px).rgb; sum += max(c - 0.82, 0.0);
    c = texture2D(tDiffuse, uv + vec2( 0.0, -r1) * px).rgb; sum += max(c - 0.82, 0.0);

    // Anneau large
    c = texture2D(tDiffuse, uv + vec2( r2,  r2) * px * 0.72).rgb; sum += max(c - 0.82, 0.0) * 0.75;
    c = texture2D(tDiffuse, uv + vec2(-r2,  r2) * px * 0.72).rgb; sum += max(c - 0.82, 0.0) * 0.75;
    c = texture2D(tDiffuse, uv + vec2( r2, -r2) * px * 0.72).rgb; sum += max(c - 0.82, 0.0) * 0.75;
    c = texture2D(tDiffuse, uv + vec2(-r2, -r2) * px * 0.72).rgb; sum += max(c - 0.82, 0.0) * 0.75;

    return sum / 7.0;
  }

  void main() {
    vec2 px = 1.0 / uResolution;
    vec3 col = texture2D(tDiffuse, vUv).rgb;

    // Micro-netteté (unsharp mask léger façon optique de visée FLIR)
    vec3 blur = (
      texture2D(tDiffuse, vUv + vec2( px.x, 0.0)).rgb +
      texture2D(tDiffuse, vUv + vec2(-px.x, 0.0)).rgb +
      texture2D(tDiffuse, vUv + vec2(0.0,  px.y)).rgb +
      texture2D(tDiffuse, vUv + vec2(0.0, -px.y)).rgb
    ) * 0.25;
    col += (col - blur) * (uMode == 2 ? 0.26 : 0.48);

    // Halation thermique / bloom
    vec3 bloom = sampleBloom(vUv, px);
    col += bloom * (uMode == 2 ? 0.48 : 0.72);

    // Flash d'explosion proche (réglage automatique du gain capteur AGC)
    col *= (1.0 + uFlash * 0.35);

    vec2 centered = vUv - 0.5;
    float r2 = dot(centered, centered);
    float vig = smoothstep(0.62, 0.14, r2);

    if (uMode == 0 || uMode == 1) {
      // Lecture infrarouge monochrome avec demi-teintes lisibles
      float lum = dot(col, vec3(0.299, 0.587, 0.114));
      lum = clamp(lum * 1.12, 0.0, 1.0);
      lum = mix(lum, smoothstep(0.02, 0.96, lum), 0.34);

      if (uMode == 1) {
        lum = 1.0 - lum;
        lum = mix(0.04, 0.92, lum);
      } else {
        lum = mix(0.04, 0.99, lum);
      }

      float noise = (hash12(gl_FragCoord.xy + fract(uTime * 17.3) * 100.0) - 0.5);
      float scan = sin(gl_FragCoord.y * 3.14159) * 0.011;
      lum += noise * (uMode == 0 ? 0.026 : 0.020) - scan;
      lum *= mix(0.80, 1.0, vig);

      vec3 tint = uMode == 0 ? vec3(0.97, 1.0, 0.99) : vec3(0.99, 1.0, 0.98);
      gl_FragColor = vec4(clamp(vec3(lum) * tint, 0.0, 1.0), 1.0);
    } else {
      // Mode TV couleur crépuscule doré réaliste
      col = max(col * 1.55, vec3(0.0));
      col = (col * (2.51 * col + 0.03)) / (col * (2.43 * col + 0.59) + 0.14);
      float lum = dot(col, vec3(0.299, 0.587, 0.114));
      col = mix(vec3(lum), col, 0.95);
      col *= vec3(1.04, 0.99, 0.93);
      col *= mix(0.82, 1.0, vig);
      float noise = (hash12(gl_FragCoord.xy + fract(uTime * 12.1) * 80.0) - 0.5) * 0.010;
      gl_FragColor = vec4(clamp(col + noise, 0.0, 1.0), 1.0);
    }
  }
`;

export class SensorPost {
  constructor(renderer) {
    this.renderer = renderer;
    this.mode = 'WHOT';
    this.flash = 0;

    const size = new THREE.Vector2();
    renderer.getDrawingBufferSize(size);
    const w = Math.max(2, Math.floor(size.x));
    const h = Math.max(2, Math.floor(size.y));

    const supportsHalfFloat =
      renderer.capabilities.isWebGL2 &&
      (renderer.extensions.has('EXT_color_buffer_float') ||
        renderer.extensions.has('EXT_color_buffer_half_float'));

    this.rt = new THREE.WebGLRenderTarget(w, h, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      format: THREE.RGBAFormat,
      type: supportsHalfFloat ? THREE.HalfFloatType : THREE.UnsignedByteType,
      depthBuffer: true,
    });

    this.quadScene = new THREE.Scene();
    this.quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

    this.material = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tDiffuse: { value: this.rt.texture },
        uResolution: { value: new THREE.Vector2(w, h) },
        uTime: { value: 0 },
        uMode: { value: 0 },
        uFlash: { value: 0 },
      },
    });

    const geo = new THREE.PlaneGeometry(2, 2);
    this.quad = new THREE.Mesh(geo, this.material);
    this.quadScene.add(this.quad);
  }

  setMode(mode) {
    this.mode = mode;
    this.material.uniforms.uMode.value = mode === 'WHOT' ? 0 : mode === 'BHOT' ? 1 : 2;
  }

  addFlash(strength = 0.6) {
    this.flash = Math.min(1.2, this.flash + strength);
  }

  resize() {
    const size = new THREE.Vector2();
    this.renderer.getDrawingBufferSize(size);
    const w = Math.max(2, Math.floor(size.x));
    const h = Math.max(2, Math.floor(size.y));
    this.rt.setSize(w, h);
    this.material.uniforms.uResolution.value.set(w, h);
  }

  render(scene, camera, dt) {
    this.material.uniforms.uTime.value += dt;
    this.flash *= Math.exp(-9.0 * dt);
    if (this.flash < 0.005) this.flash = 0;
    this.material.uniforms.uFlash.value = this.flash;

    this.renderer.setRenderTarget(this.rt);
    this.renderer.render(scene, camera);
    this.renderer.setRenderTarget(null);
    this.renderer.render(this.quadScene, this.quadCamera);
  }
}
