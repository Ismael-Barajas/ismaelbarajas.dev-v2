import * as THREE from "three";
import type { Track } from "lib/orbit/positions";

/**
 * The globe's three.js objects: the Earth, and one THREE.Points holding every
 * satellite. Kept out of React so per-frame work is plain method calls and
 * everything on the GPU is freed in one place (`dispose`).
 *
 * Colors are written as they should look before the retro effect, which
 * darkens by 0.2 and rounds to a few levels (components/library/RetroEffect.tsx).
 */

type Rgb = [number, number, number];

const earthVertex = `
varying vec2 vUv;
varying vec3 vNormalView;
varying vec3 vToCamera;
void main() {
  vUv = uv;
  vNormalView = normalize(normalMatrix * normal);
  vec4 view = modelViewMatrix * vec4(position, 1.0);
  vToCamera = normalize(-view.xyz);
  gl_Position = projectionMatrix * view;
}
`;

const earthFragment = `
uniform sampler2D map;
uniform vec3 ocean;
uniform vec3 land;
uniform vec3 shadow;
uniform vec3 rim;
varying vec2 vUv;
varying vec3 vNormalView;
varying vec3 vToCamera;
void main() {
  float relief = texture2D(map, vUv).r;
  vec3 n = normalize(vNormalView);
  // Lit from over the camera's left shoulder, so the side facing the visitor
  // is always readable and the dither has a gradient to work with.
  float light = smoothstep(-0.25, 0.95, dot(n, normalize(vec3(-0.45, 0.5, 0.75))));
  vec3 color = mix(shadow, mix(ocean, land, relief), light);
  float edge = pow(1.0 - max(dot(n, normalize(vToCamera)), 0.0), 3.0);
  gl_FragColor = vec4(mix(color, rim, edge * 0.7), 1.0);
}
`;

const satelliteVertex = `
attribute vec3 next;
attribute float iss;
uniform float blend;
uniform float pixelRatio;
varying float vIss;
void main() {
  vIss = iss;
  // SGP4 couldn't place it: park it outside the view.
  if (dot(position, position) == 0.0 || dot(next, next) == 0.0) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    gl_PointSize = 0.0;
    return;
  }
  // The height goes separately, or the path would cut inside the orbit. Same
  // as Track.at in lib/orbit/positions.ts.
  vec3 at = normalize(mix(position, next, blend)) * mix(length(position), length(next), blend);
  vec4 view = modelViewMatrix * vec4(at, 1.0);
  gl_Position = projectionMatrix * view;
  // In front of the ships docked to it, which share its position.
  if (iss > 0.5) gl_Position.z -= 0.002 * gl_Position.w;
  float near = clamp(3.2 / -view.z, 0.75, 1.7);
  // Never under two of the retro effect's pixels, or it would flicker as the
  // effect samples around it.
  gl_PointSize = max((iss > 0.5 ? 18.0 : 5.0 * near) * pixelRatio, iss > 0.5 ? 14.0 : 4.0);
}
`;

const satelliteFragment = `
uniform vec3 color;
uniform vec3 issColor;
varying float vIss;
void main() {
  vec2 p = abs(gl_PointCoord - 0.5) * 2.0;
  if (vIss > 0.5) {
    // A truss with solar arrays at both ends, more or less.
    bool truss = p.y < 0.16;
    bool array = p.x > 0.5 && p.y < 0.85;
    bool body = p.x < 0.22 && p.y < 0.5;
    if (!(truss || array || body)) discard;
    gl_FragColor = vec4(issColor, 1.0);
    return;
  }
  if (dot(p, p) > 1.0) discard;
  gl_FragColor = vec4(color, 1.0);
}
`;

export interface Palette {
  background: Rgb;
  ocean: Rgb;
  land: Rgb;
  shadow: Rgb;
  rim: Rgb;
  iss: Rgb;
}

const gray = (v: number): Rgb => [v, v, v];

/** Light mode inverts the relief: pale seas, dark land, like the page around it. */
export const PALETTES: Record<"dark" | "light", Palette> = {
  dark: {
    // Low enough to come out flat; just above, the effect dots it.
    background: gray(0.18),
    ocean: gray(0.27),
    land: gray(0.78),
    shadow: gray(0.2),
    rim: gray(0.5),
    iss: gray(1.2),
  },
  light: {
    // 10/14 after the effect: a flat tone, next to the page's #e0e0e0.
    background: gray(0.897),
    ocean: gray(0.75),
    land: gray(0.46),
    shadow: gray(0.5),
    rim: gray(0.62),
    iss: gray(0.2),
  },
};

export class World {
  readonly group = new THREE.Group();
  readonly background = new THREE.Color();
  private readonly earthGeometry = new THREE.SphereGeometry(1, 96, 64);
  private readonly earthMaterial = new THREE.ShaderMaterial({
    vertexShader: earthVertex,
    fragmentShader: earthFragment,
    uniforms: {
      map: { value: null },
      ocean: { value: new THREE.Color() },
      land: { value: new THREE.Color() },
      shadow: { value: new THREE.Color() },
      rim: { value: new THREE.Color() },
    },
  });
  private readonly satelliteGeometry = new THREE.BufferGeometry();
  private readonly satelliteMaterial = new THREE.ShaderMaterial({
    vertexShader: satelliteVertex,
    fragmentShader: satelliteFragment,
    uniforms: {
      blend: { value: 0 },
      pixelRatio: { value: 1 },
      color: { value: new THREE.Color() },
      issColor: { value: new THREE.Color() },
    },
  });
  private uploaded = 0;

  constructor(
    private readonly track: Track,
    issIndex: number,
  ) {
    const iss = new Float32Array(track.count);
    if (issIndex >= 0) iss[issIndex] = 1;
    const moving = (array: Float32Array) =>
      new THREE.BufferAttribute(array, 3).setUsage(THREE.DynamicDrawUsage);
    this.satelliteGeometry.setAttribute("position", moving(track.from));
    this.satelliteGeometry.setAttribute("next", moving(track.to));
    this.satelliteGeometry.setAttribute("iss", new THREE.BufferAttribute(iss, 1));

    const points = new THREE.Points(this.satelliteGeometry, this.satelliteMaterial);
    // The bounds change every second and the globe fills the view anyway.
    points.frustumCulled = false;
    this.group.add(new THREE.Mesh(this.earthGeometry, this.earthMaterial), points);
  }

  setMap(map: THREE.Texture) {
    this.earthMaterial.uniforms.map.value = map;
  }

  setColors(palette: Palette, accent: Rgb) {
    const earth = this.earthMaterial.uniforms;
    earth.ocean.value.setRGB(...palette.ocean);
    earth.land.value.setRGB(...palette.land);
    earth.shadow.value.setRGB(...palette.shadow);
    earth.rim.value.setRGB(...palette.rim);
    this.background.setRGB(...palette.background);
    this.satelliteMaterial.uniforms.color.value.setRGB(...accent);
    this.satelliteMaterial.uniforms.issColor.value.setRGB(...palette.iss);
  }

  /** Before each frame: `blend` is how far the track is into its step. */
  update(blend: number, pixelRatio: number) {
    this.satelliteMaterial.uniforms.blend.value = blend;
    this.satelliteMaterial.uniforms.pixelRatio.value = pixelRatio;
    if (this.uploaded === this.track.version) return;
    this.uploaded = this.track.version;
    // The track swaps its two arrays each step, so point at them afresh.
    const { position, next } = this.satelliteGeometry.attributes as Record<
      string,
      THREE.BufferAttribute
    >;
    position.array = this.track.from;
    next.array = this.track.to;
    position.needsUpdate = true;
    next.needsUpdate = true;
  }

  dispose() {
    this.earthGeometry.dispose();
    this.earthMaterial.dispose();
    this.satelliteGeometry.dispose();
    this.satelliteMaterial.dispose();
  }
}
