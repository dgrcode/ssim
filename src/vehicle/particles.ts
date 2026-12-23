/** Soft particles for smoke, dust, and vapor. */
import { CanvasTexture, Color, InstancedBufferAttribute, DynamicDrawUsage, Sprite, Vector3 } from 'three';
import { SpriteNodeMaterial } from 'three/webgpu';
import { instancedDynamicBufferAttribute, mix, texture, uniform, uv, vec2, vec3, vec4 } from 'three/tsl';

export interface ParticleSpawn {
  position: Vector3;
  velocity: Vector3;
  /** Real seconds. */
  life: number;
  size: number;
  endSize: number;
  opacity: number;
  /** From 0 (dark side color) to 1 (lit color). */
  shade: number;
  /** From 0 to 1. The light of a flame on the particle. */
  heat: number;
  /** The fraction of the velocity that the particle loses each second. */
  drag: number;
  /** Acceleration along +Y in m/s². */
  lift: number;
}

interface Particle extends ParticleSpawn {
  age: number;
  spin: number;
  rotation: number;
}

export function createParticles(puff: CanvasTexture, capacity: number, dark: number, lit: number) {
  const centers = new InstancedBufferAttribute(new Float32Array(capacity * 3), 3).setUsage(DynamicDrawUsage);
  const looks = new InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(DynamicDrawUsage);
  const heats = new InstancedBufferAttribute(new Float32Array(capacity * 2), 2).setUsage(DynamicDrawUsage);
  const center = vec3(instancedDynamicBufferAttribute(centers, 'vec3') as any);
  const look = vec4(instancedDynamicBufferAttribute(looks, 'vec4') as any);
  const heat = vec2(instancedDynamicBufferAttribute(heats, 'vec2') as any);

  const light = uniform(1);
  const material = new SpriteNodeMaterial({ transparent: true, depthWrite: false });
  material.positionNode = center;
  material.scaleNode = look.x;
  material.rotationNode = look.z;
  const sample = texture(puff, uv());
  const body = mix(uniform(new Color(dark)), uniform(new Color(lit)), look.w).mul(sample.r.mul(0.5).add(0.6)).mul(light);
  material.colorNode = body.add(vec3(1.1, 0.5, 0.14).mul(heat.x));
  material.opacityNode = sample.a.mul(look.y);

  const sprite = new Sprite(material);
  sprite.count = capacity;
  sprite.frustumCulled = false;
  sprite.visible = false;
  sprite.renderOrder = 5;

  const live: Particle[] = [];
  return {
    sprite,
    spawn(particle: ParticleSpawn): void {
      if (live.length >= capacity) live.shift();
      live.push({ ...particle, position: particle.position.clone(), velocity: particle.velocity.clone(), age: 0, spin: (Math.random() - 0.5) * 0.3, rotation: Math.random() * 6.28 });
    },
    clear(): void {
      live.length = 0;
      sprite.visible = false;
    },
    /** `daylight` is from 0 to 1. `dt` is real seconds. */
    update(dt: number, daylight: number): void {
      for (let i = live.length - 1; i >= 0; i--) {
        if ((live[i]!.age += dt) >= live[i]!.life) live.splice(i, 1);
      }
      light.value = 0.12 + 0.88 * daylight;
      sprite.visible = live.length > 0;
      looks.array.fill(0);
      live.forEach((p, i) => {
        p.velocity.multiplyScalar(Math.max(1 - p.drag * dt, 0));
        p.velocity.y += p.lift * dt;
        p.position.addScaledVector(p.velocity, dt);
        const size = p.size + (p.endSize - p.size) * Math.sqrt(p.age / p.life);
        if (p.position.y < size * 0.22 && p.lift <= 0.5 && p.lift >= 0) p.position.y = size * 0.22;
        const t = p.age / p.life;
        const alpha = p.opacity * Math.min(t * 12, 1) * (1 - t) * (1 - t * 0.3);
        p.rotation += p.spin * dt;
        centers.array.set([p.position.x, p.position.y, p.position.z], i * 3);
        looks.array.set([size, alpha, p.rotation, p.shade], i * 4);
        heats.array.set([p.heat * Math.max(1 - p.age / 1.6, 0), 0], i * 2);
      });
      centers.needsUpdate = looks.needsUpdate = heats.needsUpdate = true;
    },
  };
}

export type Particles = ReturnType<typeof createParticles>;
