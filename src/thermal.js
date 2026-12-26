// Signatures thermiques infrarouges par matériau (injection GLSL via onBeforeCompile)
// Partage uIR (1 = WHOT/BHOT, 0 = TV) et uClock sans dupliquer les géométries ni altérer le mode TV.

import * as THREE from '../vendor/three.module.min.js';

export const thermalUniforms = {
  uIR: { value: 1.0 },
  uClock: { value: 0.0 },
};

/**
 * Ajoute à un matériau Three.js sa température apparente en infrarouge.
 * - heat : température de base (0 = noir froid, 1 = blanc chaud, >1 = saturation bloom)
 * - detail : part du contraste de la texture/albedo dans la lecture thermique
 * - light : part de l'éclairage directionnel (garde les volumes 3D et ombres lisibles)
 * - pulse : fréquence rad/s si la source clignote (ex: balises IR alliées)
 */
export function applyThermal(mat, { heat = 0.25, detail = 0.28, light = 0.24, pulse = 0 } = {}) {
  const heatVec = new THREE.Vector4(heat, detail, light, pulse);
  mat.userData.thermalHeat = heatVec;

  mat.customProgramCacheKey = () => 'ac130_thermal_v1';
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uIR = thermalUniforms.uIR;
    shader.uniforms.uClock = thermalUniforms.uClock;
    shader.uniforms.uHeat = { value: heatVec };

    shader.fragmentShader =
      `uniform float uIR;\nuniform float uClock;\nuniform vec4 uHeat;\n` +
      shader.fragmentShader;

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      `#include <opaque_fragment>
      if (uIR > 0.5) {
        float irTex = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
        float irLit = dot(outgoingLight, vec3(0.299, 0.587, 0.114));
        float irPulse = uHeat.w > 0.01 ? step(0.18, sin(uClock * uHeat.w)) : 1.0;
        float irVal = clamp(uHeat.x + (irTex - 0.35) * uHeat.y + (irLit - 0.22) * uHeat.z, 0.01, 2.4);
        if (uHeat.w > 0.01) {
          irVal = mix(0.25, irVal, irPulse);
        }
        gl_FragColor.rgb = vec3(irVal);
      }`
    );
  };
  mat.needsUpdate = true;
  return mat;
}

export function setThermalMode(mode) {
  thermalUniforms.uIR.value = mode === 'TV' ? 0.0 : 1.0;
}
