/** The emitters of the launch and landing clouds. All times are game seconds. */
import { BoxGeometry, DynamicDrawUsage, Euler, InstancedMesh, Matrix4, Quaternion, Vector3, type Material } from 'three';
import { SITES } from '../core/sites';
import type { Clouds, Puff } from './clouds';
import { HULL_RADIUS, smooth } from './logic';

export interface LaunchSituation {
  /** Game seconds since the last frame. */
  dt: number;
  /** `launch.clock` while the ship is on the pad before ignition, otherwise `null`. */
  countdown: number | null;
  /** The engine end of the stage with the running engines, in the site frame. */
  engine: Vector3;
  /** The direction of the exhaust in the site frame. */
  down: Vector3;
  throttle: number;
  /** True for the climb of the full vehicle from the launch mount. */
  liftoff: boolean;
}

const random = (a: number, b: number) => a + Math.random() * (b - a);
const MOUNT = SITES.earth!.mountHeight;
const FLAKES = 260;

/** Ice that falls from the cold booster. */
function createIce(material: Material) {
  const mesh = new InstancedMesh(new BoxGeometry(0.6, 1.4, 0.08), material, FLAKES);
  mesh.instanceMatrix.setUsage(DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.visible = false;
  const flakes: { position: Vector3; velocity: Vector3; turn: Euler; spin: number; size: number; age: number }[] = [];
  const matrix = new Matrix4();
  const rotation = new Quaternion();
  const scale = new Vector3();
  return {
    mesh,
    spawn(base: number): void {
      const a = random(0, Math.PI * 2);
      const flake = {
        position: new Vector3(Math.sin(a) * (HULL_RADIUS + 0.3), base + random(4, 62), Math.cos(a) * (HULL_RADIUS + 0.3)),
        velocity: new Vector3(Math.sin(a) * random(0.5, 4), random(-3, 0), Math.cos(a) * random(0.5, 4)),
        turn: new Euler(random(0, 6), random(0, 6), random(0, 6)),
        spin: random(-6, 6),
        size: Math.random() < 0.05 ? random(0.8, 1.5) : random(0.15, 0.55),
        age: 0,
      };
      if (flakes.length >= FLAKES) flakes.shift();
      flakes.push(flake);
    },
    clear(): void {
      flakes.length = 0;
      mesh.visible = false;
    },
    update(dt: number): void {
      for (let i = flakes.length - 1; i >= 0; i--) {
        const f = flakes[i]!;
        f.age += dt;
        f.velocity.y -= 9.8 * dt;
        f.velocity.multiplyScalar(Math.exp(-0.25 * dt));
        f.position.addScaledVector(f.velocity, dt);
        f.turn.x += f.spin * dt;
        f.turn.z += f.spin * 0.7 * dt;
        if (f.age > 8 || f.position.y < 0) flakes.splice(i, 1);
      }
      mesh.visible = flakes.length > 0;
      mesh.count = flakes.length;
      flakes.forEach((f, i) => mesh.setMatrixAt(i, matrix.compose(f.position, rotation.setFromEuler(f.turn), scale.setScalar(f.size))));
      mesh.instanceMatrix.needsUpdate = true;
    },
  };
}

export function createLaunchEffects(clouds: Clouds, ice: Material) {
  /** The number of puffs relative to high quality. */
  const share = Math.min(clouds.capacity / 1500, 1);
  /** Fewer puffs are larger, so that they cover the same volume. */
  const bulk = Math.pow(share, -0.33);
  const flakes = createIce(ice);
  const owed = { deluge: 0, ground: 0, column: 0, ice: 0 };
  const lastTrail = new Vector3();
  const source = new Vector3();
  let trail = false;
  let ignited = false;
  let sides = 0;

  const each = (key: keyof typeof owed, rate: number, dt: number, emit: (age: number) => void) => {
    owed[key] += rate * dt;
    for (let i = 0; owed[key] >= 1 && i < 60; i++, owed[key]--) emit(Math.random() * dt);
    owed[key] = Math.min(owed[key], 1);
  };

  const puff: Puff = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, radius: 1, endRadius: 2, growth: 1, life: 1, opacity: 1, drag: 0, lift: 0, dust: 0, heat: 0 };
  const add = (values: Partial<Puff>) => {
    Object.assign(puff, { lift: 0, dust: 0, heat: 0, opacity: 0.88 }, values);
    puff.radius *= bulk;
    puff.endRadius *= bulk;
    clouds.add(puff);
  };

  /** Water that the flame turns to steam, in two lobes beside the mount. */
  function deluge(strength: number, dt: number): void {
    each('deluge', (20 + 70 * strength) * share, dt, () => {
      const side = Math.random() < 0.5 ? -1 : 1;
      const speed = random(14, 46) * (0.45 + 0.55 * strength);
      add({
        x: side * random(4, 9), y: random(6, MOUNT), z: random(-6, 6), vx: side * speed, vy: random(-4, 17), vz: random(-9, 9),
        radius: 3, endRadius: random(8, 15), growth: 1.1, life: random(2.8, 5), drag: 1.0, lift: -1.2,
      });
    });
  }

  /** The exhaust leaves the flame trench to the east and the west. The west plume also rises as a tall column. */
  function ground(engine: Vector3, strength: number, size: number, dt: number): void {
    each('ground', 120 * strength * share, dt, () => {
      const trench = Math.random() < 0.94;
      const side = (sides = 1 - sides) ? -1 : 1;
      const a = trench ? random(-0.2, 0.2) + (side > 0 ? 0 : Math.PI) : random(0, Math.PI * 2);
      const speed = (trench ? random(30, 140) : random(40, 70)) * size;
      const start = random(16, 46) * size;
      add({
        x: engine.x + Math.cos(a) * start, y: random(4, 16), z: engine.z + Math.sin(a) * start,
        vx: Math.cos(a) * speed, vy: random(0, 17) * size, vz: Math.sin(a) * speed,
        radius: 8 * size, endRadius: random(23, 39) * size, growth: 2, life: random(17, 30) * (0.5 + 0.5 * size), drag: 0.55,
        lift: random(0.3, 2.4) * size, dust: Math.random() < 0.15 ? random(0.2, 0.55) : random(0, 0.06), heat: random(0.2, 1),
      });
    });
    each('column', 60 * strength * share * (size > 0.8 ? 1 : 0), dt, () => {
      const rise = Math.random();
      add({
        x: engine.x - 45 - rise * 45 - random(0, 30), y: random(8, 26), z: engine.z + random(-14, 14),
        vx: -random(10, 24), vy: 12 + rise * 105, vz: random(-5, 5),
        radius: 12, endRadius: random(26, 40), growth: 2.2, life: random(22, 32), drag: 0.34, lift: 2.6, dust: random(0, 0.08), heat: random(0, 0.5),
      });
    });
  }

  /** The fast ring of dust that the start of the engines pushes along the ground. */
  function pressureWave(engine: Vector3): void {
    const count = Math.round(130 * share);
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2;
      const speed = random(110, 165);
      add({
        x: engine.x + Math.cos(a) * 14, y: 2, z: engine.z + Math.sin(a) * 14, vx: Math.cos(a) * speed, vy: random(0, 3), vz: Math.sin(a) * speed,
        radius: 3, endRadius: random(7, 12), growth: 1, life: random(3, 5.5), drag: 0.6, dust: random(0.7, 1), opacity: 0.55,
      });
    }
  }

  /** The smoke that stays in the air behind the vehicle. It starts inside the end of the exhaust flame. */
  function smokeTrail(engine: Vector3, down: Vector3): void {
    source.copy(engine).addScaledVector(down, 55);
    source.y = Math.max(source.y, 8);
    if (!trail) {
      lastTrail.copy(source);
      trail = true;
    }
    const spacing = (6.5 + Math.max(engine.y, 0) * 0.0024) * Math.max(bulk, 1);
    for (let i = 0; i < 80; i++) {
      const gap = source.distanceTo(lastTrail);
      if (gap < spacing) return;
      lastTrail.lerp(source, spacing / gap);
      clouds.addTrail(lastTrail.x, lastTrail.y, lastTrail.z, spacing);
    }
    lastTrail.copy(source);
  }

  return {
    ice: flakes.mesh,
    clear(): void {
      clouds.clear();
      flakes.clear();
      trail = ignited = false;
    },
    update(s: LaunchSituation): void {
      const { engine, throttle, dt } = s;
      flakes.update(dt);
      const near = Math.hypot(engine.x, engine.z) < 450;
      if (s.countdown !== null && s.countdown >= -6 && throttle === 0) deluge(smooth(-6, -1, s.countdown), dt);
      if (throttle <= 0) {
        trail = false;
        return;
      }
      const height = engine.y - MOUNT;
      const onPad = throttle * (1 - smooth(70, 330, height));
      if (s.liftoff) {
        if (!ignited && height < 5) pressureWave(engine);
        ignited = true;
        if (near) {
          if (height < 40) deluge(1 - smooth(10, 40, height), dt);
          ground(engine, onPad, 1, dt);
        }
        if (height > 45 && engine.y < 14_000) smokeTrail(engine, s.down);
        each('ice', 60 * (1 - smooth(20, 260, height)), dt, () => flakes.spawn(engine.y));
      } else if (near) {
        ground(engine, throttle * (1 - smooth(15, 120, engine.y)) * 0.45, 0.45, dt);
      }
    },
  };
}
