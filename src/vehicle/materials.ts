/** Materials of the vehicle and the launch sites, with a generated environment for reflections. */
import { Color, Vector3, type Side, FrontSide } from 'three';
import { MeshStandardNodeMaterial } from 'three/webgpu';
import { Fn, dot, float, max, mix, mx_noise_float, pow, smoothstep, texture, uniform, vec3 } from 'three/tsl';
import { lightWithLamps } from '../core/lamps';
import type { SurfaceTextures } from './textures';

/** The uniforms that describe the surroundings of the camera for reflections and ambient light. */
export function createEnvironment() {
  const up = uniform(new Vector3(0, 1, 0));
  const sun = uniform(new Vector3(0, 1, 0));
  /** From 0 (night) to 1 (day). */
  const day = uniform(1);
  /** From 0 (inside an atmosphere with a sky) to 1 (black sky). */
  const space = uniform(0);
  const ground = uniform(new Color(0x6b6256));
  /** The light of the sunlit ground, relative to `ground`. It is 1 far from the ground. */
  const bounce = uniform(1);
  /** The colors of the daylight sky. */
  const horizon = uniform(new Color(0.8, 0.84, 0.88));
  const zenith = uniform(new Color(0.28, 0.42, 0.72));
  /** The strength of the floodlights of the launch pad at night. */
  const flood = uniform(0);

  const node = Fn((builder: any) => {
    const direction = builder.context.getUV ? vec3(builder.context.getUV(null)) : vec3(0, 1, 0);
    const blur = builder.context.getTextureLevel ? float(builder.context.getTextureLevel(null)) : float(1);
    const h = dot(direction, up);
    const soft = blur.mul(blur).add(0.015);
    const dusk = mix(vec3(1.1, 0.72, 0.5), vec3(1, 1, 1), day);
    const sky = mix(horizon, zenith, pow(max(h, 0), 0.45)).mul(dusk);
    const clouds = smoothstep(0.05, 0.6, mx_noise_float(direction.mul(vec3(3, 9, 3)))).mul(float(1).sub(blur)).mul(0.35);
    const blackSky = vec3(0.012, 0.014, 0.02);
    const above = mix(sky.add(clouds).mul(day.mul(0.95).add(0.05)), blackSky, space);
    const patches = mx_noise_float(direction.mul(7)).mul(float(1).sub(blur)).mul(0.25).add(1);
    const below = ground.mul(patches).mul(day.mul(bounce).mul(0.9).add(0.1));
    const lit = space.mul(smoothstep(1, 2, bounce));
    const haze = mix(horizon.mul(1.03).mul(day).mul(float(1).sub(space)), below, lit);
    const base = mix(below, above, smoothstep(soft.negate(), soft, h));
    const edge = max(float(1).sub(h.abs().div(soft.add(0.09))), 0).mul(0.45);
    const studio = smoothstep(0.25, 0.9, dot(direction, sun)).mul(0.35).mul(day.max(space));
    const lamps = vec3(0.55, 0.5, 0.42).mul(flood).mul(max(float(1).sub(h.abs()), 0.15));
    return mix(base, haze, edge).add(studio).add(lamps);
  })();

  return { up, sun, day, space, ground, bounce, horizon, zenith, flood, node };
}

export type Environment = ReturnType<typeof createEnvironment>;

export interface PaintOptions {
  color?: number;
  roughness?: number;
  metalness?: number;
  emissive?: number;
  emissiveIntensity?: number;
  side?: Side;
}

export function paint(environment: Environment, options: PaintOptions = {}): MeshStandardNodeMaterial {
  const material = new MeshStandardNodeMaterial({
    color: options.color ?? 0xffffff,
    roughness: options.roughness ?? 0.6,
    metalness: options.metalness ?? 0,
    emissive: options.emissive ?? 0,
    emissiveIntensity: options.emissiveIntensity ?? 1,
    side: options.side ?? FrontSide,
  });
  material.envNode = environment.node;
  return lightWithLamps(material);
}

export function textured(environment: Environment, textures: SurfaceTextures, repeat: readonly [number, number] = [1, 1]): MeshStandardNodeMaterial {
  for (const t of [textures.map, textures.orm, textures.normal]) t.repeat.set(repeat[0], repeat[1]);
  const material = new MeshStandardNodeMaterial({ map: textures.map, normalMap: textures.normal, roughness: 1, metalness: 1 });
  material.roughnessMap = textures.orm;
  material.metalnessMap = textures.orm;
  material.envNode = environment.node;
  return lightWithLamps(material);
}

export function mapped(environment: Environment, map: ReturnType<typeof texture>['value'], roughness = 0.9): MeshStandardNodeMaterial {
  const material = new MeshStandardNodeMaterial({ map, roughness, metalness: 0 });
  material.envNode = environment.node;
  return lightWithLamps(material);
}

/** All materials that the parts share. */
export function createMaterials(environment: Environment) {
  return {
    steelDark: paint(environment, { color: 0x8d8f91, metalness: 1, roughness: 0.45 }),
    engine: paint(environment, { color: 0x55504c, metalness: 0.9, roughness: 0.42 }),
    black: paint(environment, { color: 0x101114, roughness: 0.75, metalness: 0.2 }),
    interior: paint(environment, { color: 0x222226, roughness: 0.9 }),
    glass: paint(environment, { color: 0x0a1624, roughness: 0.04, metalness: 0.85, emissive: 0x3a2a14, emissiveIntensity: 0.6 }),
    white: paint(environment, { color: 0xd9dad6, roughness: 0.55 }),
    gray: paint(environment, { color: 0x777a7c, roughness: 0.65, metalness: 0.4 }),
    tower: paint(environment, { color: 0x3c4046, roughness: 0.55, metalness: 0.7 }),
    orange: paint(environment, { color: 0xd86a1e, roughness: 0.6 }),
    yellow: paint(environment, { color: 0xe0b21c, roughness: 0.6 }),
    red: paint(environment, { color: 0xb3261e, roughness: 0.5, emissive: 0x70100a }),
    lamp: paint(environment, { color: 0xffffff, emissive: 0xfff1d0, emissiveIntensity: 3 }),
    warm: paint(environment, { color: 0x332a1e, emissive: 0xffc37a, emissiveIntensity: 0.9 }),
    solar: paint(environment, { color: 0x14224a, roughness: 0.2, metalness: 0.8 }),
    gold: paint(environment, { color: 0xc9a24a, roughness: 0.35, metalness: 1 }),
  };
}

export type Materials = ReturnType<typeof createMaterials>;
