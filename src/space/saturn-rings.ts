import { BufferAttribute, BufferGeometry, CustomBlending, DataTexture, DoubleSide, LinearFilter, LinearMipmapLinearFilter, Mesh, OneFactor, OneMinusSrcAlphaFactor, SRGBColorSpace, TextureLoader, ZeroFactor, type Texture } from 'three';
import { abs, cross, dot, float, Fn, length, max, mix, positionLocal, select, smoothstep, step, texture, vec2, vec3, vec4 } from 'three/tsl';
import { NodeMaterial } from 'three/webgpu';
import type { GameContext } from '../core/types';
import { BODIES } from './bodies';
import type { PlanetParts } from './planets';
import { SUN_IRRADIANCE as E, type Float, type Vec3 } from './shading';

/** The distances in m from the center of Saturn that the ring map covers. */
export const RING_INNER = 74500e3;
export const RING_OUTER = 140200e3;
/** The camera height in km above the ring plane below which the thin rings fade out. */
const EDGE_FADE = 20;

function createRingTexture(data: Texture): Texture {
  data.colorSpace = SRGBColorSpace;
  data.magFilter = LinearFilter;
  data.minFilter = LinearMipmapLinearFilter;
  data.generateMipmaps = true;
  data.needsUpdate = true;
  return data;
}

/** The ring map. It is clear until Saturn is near. */
const ringMap = texture(createRingTexture(new DataTexture(new Uint8Array(4), 1, 1)));

/** The color and the cover of the rings at a distance from the center in km. */
function ringAt(distance: Float) {
  const u = distance.sub(RING_INNER * 0.001).div((RING_OUTER - RING_INNER) * 0.001);
  const sample = ringMap.sample(vec2(u, 0.5));
  return vec4(sample.rgb, sample.a.mul(step(0, u)).mul(step(u, 1)));
}

/** The part of the sunlight that the rings let through to a point. `point` is in km in the body-fixed frame. */
export function ringShadow(point: Vec3, sun: Vec3): Float {
  const reach = point.y.negate().div(sun.y);
  const cover = ringAt(length(point.add(sun.mul(reach)).xz)).a;
  return float(1).sub(cover.mul(step(0, reach)).mul(0.84));
}

function ringGeometry(): BufferGeometry {
  const segments = 512;
  const radii = [RING_INNER * 0.999, RING_OUTER * 1.001];
  const positions = new Float32Array((segments + 1) * 2 * 3);
  const indices: number[] = [];
  for (let i = 0; i <= segments; i++) {
    const angle = ((i % segments) / segments) * 2 * Math.PI;
    radii.forEach((r, j) => positions.set([r * Math.cos(angle), 0, r * Math.sin(angle)], (i * 2 + j) * 3));
    if (i < segments) indices.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  return geometry;
}

/** The rings in the equator plane of Saturn. `visible` is the part that the clouds do not hide. */
export function createRings(ctx: GameContext, { frame }: PlanetParts, visible: Float) {
  const radius = BODIES.saturn.radius * 0.001;
  const material = new NodeMaterial();
  material.fragmentNode = Fn(() => {
    const point = positionLocal.mul(0.001).toVar();
    const ring = ringAt(length(point.xz));
    const sun = frame.sun;
    const behind = dot(point, sun).lessThan(0);
    const shadow = select(behind, smoothstep(radius - 120, radius + 120, length(cross(point, sun))), float(1));
    const elevation = abs(sun.y);
    const reflected = elevation.pow(0.35).mul(0.75).add(0.25).mul(1.25);
    const transmitted = ring.a.mul(-0.75).add(1).mul(0.4).add(0.06);
    const lit = select(frame.camera.y.mul(sun.y).greaterThan(0), reflected, transmitted);
    const color = ring.rgb.mul(vec3(1.55, 1.4, 1.18)).mul(lit.mul(shadow).mul(E * 0.36).add(0.004));
    const alpha = ring.a.mul(mix(float(0), float(1), smoothstep(0, EDGE_FADE, abs(frame.camera.y)))).mul(max(visible, 0));
    return vec4(color.mul(alpha), alpha);
  })();
  material.side = DoubleSide;
  material.transparent = true;
  material.depthWrite = false;
  material.blending = CustomBlending;
  material.blendSrc = OneFactor;
  material.blendDst = OneMinusSrcAlphaFactor;
  // The same as for the sky: the frame buffer alpha must not change.
  material.blendSrcAlpha = ZeroFactor;
  material.blendDstAlpha = OneFactor;
  const mesh = new Mesh(ringGeometry(), material);
  mesh.frustumCulled = false;
  mesh.renderOrder = -9;
  mesh.name = 'saturn rings';

  let asked = false;
  const load = async () => {
    asked = true;
    try {
      const loaded = createRingTexture(await new TextureLoader().setPath(`${import.meta.env.BASE_URL}textures/`).loadAsync('4k_saturn_ring.png'));
      loaded.anisotropy = Math.min(8, ctx.renderer.getMaxAnisotropy());
      ringMap.value = loaded;
    } catch {
      console.warn('The texture 4k_saturn_ring.png did not load.');
    }
  };

  return {
    mesh,
    update() {
      const apparent = RING_OUTER / frame.fromCenter.length();
      if (!asked && apparent > 2e-4) void load();
      mesh.visible = apparent > 0.001;
      ctx.toRender(frame.center, mesh.position);
      mesh.quaternion.copy(frame.toBody).invert();
    },
  };
}
