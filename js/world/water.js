// Ocean surface: animated normals, sky reflection, sun glitter, translucent shallows.
import * as THREE from 'three';
import { atmo, ATMO_GLSL } from './atmosphere.js';

export class Water {
  constructor(scene) {
    const geo = new THREE.PlaneGeometry(1, 1, 1, 1).rotateX(-Math.PI / 2);
    const mat = new THREE.ShaderMaterial({
      uniforms: { ...atmo },
      transparent: true,
      depthWrite: false,
      fog: false,
      vertexShader: /* glsl */ `
        varying vec3 vW;
        void main() {
          vec4 w = modelMatrix * vec4(position, 1.0);
          vW = w.xyz;
          gl_Position = projectionMatrix * viewMatrix * w;
        }`,
      fragmentShader: /* glsl */ `
        ${ATMO_GLSL}
        uniform sampler2D uNormalTex;
        uniform sampler2D uNoiseTex;
        uniform float uTime;
        varying vec3 vW;
        void main() {
          vec3 rel = vW - cameraPosition;
          float dist = length(rel);
          vec3 V = -rel / dist;
          vec2 p = vW.xz;
          float t = uTime;
          vec3 n1 = texture2D(uNormalTex, p / 19.0 + vec2(t * 0.045, t * 0.03)).xyz * 2.0 - 1.0;
          vec3 n2 = texture2D(uNormalTex, p / 71.0 + vec2(-t * 0.021, t * 0.027)).xyz * 2.0 - 1.0;
          vec3 n3 = texture2D(uNormalTex, p / 420.0 + vec2(t * 0.006, -t * 0.004)).xyz * 2.0 - 1.0;
          vec3 n4 = texture2D(uNormalTex, p / 2900.0 - vec2(t * 0.0012)).xyz * 2.0 - 1.0;
          float near = exp(-dist / 900.0);
          vec2 nn = n1.xy * 0.55 * near + n2.xy * 0.5 * (0.35 + 0.65 * exp(-dist / 5000.0)) + n3.xy * 0.42 + n4.xy * 0.3;
          vec3 N = normalize(vec3(nn.x, 1.6, nn.y));
          float ndv = max(dot(N, V), 0.0);
          float fres = 0.02 + 0.98 * pow(1.0 - ndv, 5.0);
          vec3 R = reflect(-V, N);
          R.y = abs(R.y);
          vec3 refl = atmoSky(R);
          // body colour: deep water with a little light scattered back
          float sunUp = clamp(uLightDir.y * 2.0 + 0.2, 0.0, 1.0);
          vec3 deep = vec3(0.004, 0.035, 0.07);
          vec3 scatter = vec3(0.0, 0.11, 0.13);
          float wPatch = texture2D(uNoiseTex, p / 9000.0).r;
          vec3 body = (mix(deep, scatter, 0.18 + 0.25 * wPatch) * (0.25 + sunUp) ) * (uLightCol * 0.22 + uAmbientCol * 0.5);
          vec3 col = mix(body, refl, fres);
          // sun / moon glitter
          vec3 H = normalize(uLightDir + V);
          float spec = pow(max(dot(N, H), 0.0), 520.0) * 11.0 + pow(max(dot(N, H), 0.0), 60.0) * 0.14;
          col += uLightCol * spec * smoothstep(0.0, 0.08, uLightDir.y);
          // whitecaps on the open sea
          float cap = smoothstep(0.80, 0.95, texture2D(uNoiseTex, p / 140.0 + vec2(t * 0.01, 0.0)).g * 0.7 + texture2D(uNoiseTex, p / 31.0 - vec2(0.0, t * 0.02)).r * 0.4);
          col = mix(col, (uLightCol * 0.25 + uAmbientCol * 0.6), cap * 0.5 * exp(-dist / 6000.0));
          float alpha = mix(0.80, 1.0, max(fres, smoothstep(300.0, 2500.0, dist)));
          col = applyAtmosphere(col, rel, cameraPosition.y);
          gl_FragColor = vec4(col, alpha);
        }`,
    });
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.scale.set(260000, 1, 260000);
    this.mesh.renderOrder = 1;
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
  }

  update(cam) {
    this.mesh.position.set(cam.x, 0, cam.z);
  }
}
