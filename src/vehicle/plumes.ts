/** Engine plumes and glows. */
import { AdditiveBlending, CanvasTexture, Color, CylinderGeometry, DoubleSide, Group, Mesh, NormalBlending, Sprite } from 'three';
import { MeshBasicNodeMaterial, SpriteNodeMaterial } from 'three/webgpu';
import { abs, dot, fract, max, mix, modelViewMatrix, mx_noise_float, normalView, positionGeometry, positionViewDirection, pow, smoothstep, sin, texture, uniform, vec3, vec4 } from 'three/tsl';

/**
 * One shape of a plume in m. The plume starts at y = 0 and goes toward -Y.
 * `diamonds` is the strength of the shock diamonds from 0 to 1, and `spacing` is their distance in m.
 */
export interface PlumeShape {
  radius: number;
  endRadius: number;
  length: number;
  intensity: number;
  diamonds: number;
  spacing: number;
}

export interface PlumeStyle {
  /** The flame covers the background, so that it is visible against a bright sky. */
  solid?: boolean;
  /** The edges are bright and the middle is transparent. */
  rim?: boolean;
  /** The fraction of the length before the flame reaches its full strength. */
  delay?: number;
  /** A factor on the color. Values above 1 overexpose the middle of the flame. */
  brightness?: number;
  /** The exponent of the fade toward the end. A small value keeps the flame strong along its length. */
  falloff?: number;
  /** The plume disappears when the camera looks along it, because its shell is hollow. */
  hideEndOn?: boolean;
  /** How much the flame between the shock diamonds loses its brightness, from 0 to 1. */
  contrast?: number;
}

/** The linear color of the flame between the shock diamonds. */
const between = [0.95, 0.2, 0.03] as const;

export function createPlume(core: number, tail: number, style: PlumeStyle = {}) {
  const { solid = false, rim = false, delay = 0, brightness = solid ? 2.2 : 1, falloff = 1.7, contrast = 0, hideEndOn = false } = style;
  const u = {
    radius: uniform(1), endRadius: uniform(2), length: uniform(10), intensity: uniform(0), diamonds: uniform(0), spacing: uniform(2), time: uniform(0),
    core: uniform(new Color(core)), tail: uniform(new Color(tail)),
  };
  const geometry = new CylinderGeometry(1, 1, 1, 32, 48, true).translate(0, -0.5, 0);
  const material = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: solid ? NormalBlending : AdditiveBlending, side: DoubleSide });
  const t = positionGeometry.y.negate().clamp(0, 1);
  const swell = sin(t.min(0.45).div(0.45).mul(Math.PI / 2));
  const radius = mix(u.radius, u.endRadius, mix(t, swell, u.diamonds.oneMinus().mul(0.5)));
  const wobble = mx_noise_float(vec3(positionGeometry.x.mul(2), t.mul(9).sub(u.time.mul(21)), positionGeometry.z.mul(2))).mul(t).mul(0.16).add(1);
  const r = radius.mul(wobble);
  material.positionNode = vec3(positionGeometry.x.mul(r), positionGeometry.y.mul(u.length), positionGeometry.z.mul(r));

  const along = abs(dot(modelViewMatrix.mul(vec4(0, 1, 0, 0)).xyz.normalize(), positionViewDirection));
  const facing = abs(dot(normalView, positionViewDirection));
  const soft = rim ? smoothstep(0.02, 0.2, facing).mul(pow(facing.oneMinus(), 1.4).add(0.03)) : pow(facing, 1.6);
  const distance = t.mul(u.length);
  const flow = mx_noise_float(vec3(positionGeometry.x.mul(3), distance.mul(0.28).sub(u.time.mul(34)), positionGeometry.z.mul(3))).mul(0.45).add(1);
  const fade = pow(t.oneMinus(), falloff).mul(smoothstep(0, delay || 0.015, t).mul(delay ? 1 : 0.5).add(delay ? 0 : 0.5));
  const cell = abs(fract(distance.div(u.spacing)).mul(2).sub(1)).oneMinus();
  const offAxis = facing.mul(facing).oneMinus().max(0).sqrt();
  const shocks = u.diamonds.mul(max(t.mul(-2).add(1), 0));
  const inside = smoothstep(-0.12, 0.16, cell.mul(0.8).sub(offAxis));
  const diamond = inside.mul(shocks);
  const dark = inside.oneMinus().mul(shocks).mul(contrast);
  const flame = mix(u.core, u.tail, smoothstep(0, 0.65, t)).mul(brightness);
  material.colorNode = mix(flame, vec3(...between), dark).add(vec3(1, 0.93, 0.85).mul(diamond).mul(1.6));
  material.opacityNode = soft.mul(fade).mul(flow).mul(u.intensity).add(diamond.mul(u.intensity).mul(0.6)).mul(solid ? 0.8 : 0.62).min(1).mul(hideEndOn ? smoothstep(0.45, 0.85, along).oneMinus() : 1);

  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 10;
  mesh.visible = false;
  return {
    mesh,
    set(shape: PlumeShape, time: number) {
      mesh.visible = shape.intensity > 0.002;
      u.radius.value = shape.radius;
      u.endRadius.value = shape.endRadius;
      u.length.value = shape.length;
      u.intensity.value = shape.intensity;
      u.diamonds.value = shape.diamonds;
      u.spacing.value = shape.spacing;
      u.time.value = time % 100;
    },
  };
}

export type Plume = ReturnType<typeof createPlume>;

/** A soft round light around a bright source. With `bleed`, the light shows through the clouds in front of it. */
export function createGlow(puff: CanvasTexture, color: number, bleed = false) {
  const strength = uniform(0);
  const material = new SpriteNodeMaterial({ transparent: true, depthWrite: false, depthTest: !bleed, blending: AdditiveBlending });
  const order = bleed ? 13 : 11;
  material.colorNode = uniform(new Color(color));
  material.opacityNode = texture(puff).a.mul(strength);
  const sprite = new Sprite(material);
  sprite.visible = false;
  sprite.renderOrder = order;
  return {
    sprite,
    set(size: number, value: number) {
      sprite.visible = value > 0.002;
      sprite.scale.setScalar(size);
      strength.value = value;
    },
  };
}

export interface Cluster {
  nozzles: readonly { x: number; z: number; radius: number }[];
  exitY: number;
  /** The radius in m of the circle that contains all nozzles. */
  radius: number;
  /** The length in m of the plume at sea level and full throttle. */
  length: number;
}

/** The exhaust of a group of engines. `coreNozzles` get their own narrow flame with shock diamonds. */
export function createExhaust(halo: CanvasTexture, cluster: Cluster, coreNozzles: number) {
  const group = new Group();
  const core = createPlume(0xfff0d8, 0xffa040, { solid: true, brightness: 3.5 });
  const step = Math.max(cluster.nozzles.length / coreNozzles, 1);
  const cores = Array.from({ length: Math.min(coreNozzles, cluster.nozzles.length) }, (_, i) => cluster.nozzles[Math.floor(i * step)]!);
  const flames = cores.map((nozzle) => {
    const flame = core.mesh.clone();
    flame.position.set(nozzle.x, cluster.exitY, nozzle.z);
    group.add(flame);
    return flame;
  });
  const column = createPlume(0xfff8ee, 0xffb048, { solid: true, brightness: 6, falloff: 0.55, contrast: 1 });
  const sheath = createPlume(0x7040ff, 0xe83cb0, { rim: true, brightness: 2.6, falloff: 0.8 });
  const tail = createPlume(0xffc06a, 0xd9521a, { solid: true, delay: 0.3, brightness: 1.8 });
  const vacuum = createPlume(0x86a6ff, 0x3b4f9e);
  for (const plume of [tail, sheath, column, vacuum]) {
    plume.mesh.position.y = cluster.exitY;
    group.add(plume.mesh);
  }
  column.mesh.renderOrder = 10;
  sheath.mesh.renderOrder = 11;
  const glow = createGlow(halo, 0xffb070);
  glow.sprite.position.y = cluster.exitY - 2;
  group.add(glow.sprite);
  const nozzle = cores[0]!.radius;

  return {
    group,
    /** `air` is from 0 (vacuum) to 1 (sea level). `room` is the free distance in m below the engines. */
    set(throttle: number, air: number, time: number, room = Infinity) {
      const flicker = 1 + Math.sin(time * 47) * 0.025 + Math.sin(time * 91) * 0.02;
      const power = throttle > 0 ? 0.35 + 0.65 * throttle : 0;
      const thin = 1 - air;
      const clip = (length: number) => Math.min(length, room + 4);
      const long = cluster.length * power * flicker;
      core.set({ radius: nozzle * 0.9, endRadius: nozzle * (0.35 + thin * 4), length: clip(cluster.length * (0.16 + 0.2 * thin) * power * flicker), intensity: power * (0.25 + 0.3 * air), diamonds: air, spacing: nozzle * 2.7 }, time);
      for (const flame of flames) flame.visible = core.mesh.visible;
      column.set({ radius: cluster.radius * 0.72, endRadius: cluster.radius * (1.05 + thin), length: clip(long * 0.8), intensity: power * air * 1.5, diamonds: air, spacing: cluster.radius * (1.9 + thin) * Math.sqrt(power) }, time);
      sheath.set({ radius: cluster.radius * 1.12, endRadius: cluster.radius * 1.7, length: clip(long * 0.62), intensity: power * air * 1.2, diamonds: 0, spacing: 1 }, time);
      tail.set({ radius: cluster.radius * 1.1, endRadius: cluster.radius * (2.4 + thin), length: clip(long * 1.7), intensity: power * air * 0.75, diamonds: 0, spacing: 1 }, time);
      vacuum.set({ radius: cluster.radius * 0.7, endRadius: cluster.radius * 8, length: cluster.length * 1.5 * power * flicker, intensity: power * thin * 0.75, diamonds: 0, spacing: 1 }, time);
      glow.set(cluster.radius * (3 + 3 * air) * flicker, power * (0.2 + 0.4 * air));
    },
  };
}
