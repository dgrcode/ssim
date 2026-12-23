/** Development page of the vehicle module. `?scene=<name>` selects a scene. `?bare` hides the links. */
import {
  ACESFilmicToneMapping, CircleGeometry, Color, DirectionalLight, HemisphereLight, Matrix4, Mesh, MeshStandardMaterial, Quaternion, SphereGeometry, Vector3,
} from 'three';
import { startEngine } from '../src/core/engine';
import { BOOSTER_HEIGHT, SITES, siteFrame } from '../src/core/sites';
import type { BodyId, GameContext, GameModule, GamePhase } from '../src/core/types';
import { BODIES } from '../src/space/bodies';
import { ephemeris } from '../src/space/ephemeris';
import { createVehicleModule } from '../src/vehicle';
import { smooth } from '../src/vehicle/logic';

type V = [number, number, number];

interface Frame {
  phase: GamePhase;
  /** Ship origin in the site frame. */
  ship: V;
  /** Booster origin in the site frame after separation. */
  booster?: V;
  throttle?: number;
  boosterThrottle?: number;
  speed?: number;
  velocity?: V;
  /** Rotation of the ship in the site frame. */
  attitude?: Quaternion;
  landed?: boolean;
  clock?: number;
}

interface Scene3 {
  body?: BodyId;
  /** Camera and look point in the site frame. With `follow`, they are relative to the ship origin. */
  camera: V;
  target: V;
  follow?: boolean;
  fov?: number;
  frame(t: number): Frame;
}

const pad: V = [0, SITES.earth!.mountHeight + BOOSTER_HEIGHT, 0];
const onPad = (phase: GamePhase) => (): Frame => ({ phase, ship: pad });
const axis = (x: number, y: number, z: number, angle: number) => new Quaternion().setFromAxisAngle(new Vector3(x, y, z).normalize(), angle);
const ascentAt = (height: number, extra: Partial<Frame> = {}): Frame => ({ phase: 'ascent', ship: [0, pad[1] + height, 0], throttle: 0, boosterThrottle: 1, ...extra });

/** An attitude with the tile side toward the velocity. */
function belly(velocity: V): Quaternion {
  const z = new Vector3(...velocity).normalize();
  const y = new Vector3(-z.y, z.x, 0).normalize();
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(y.clone().cross(z), y, z));
}

const scenes: Record<string, Scene3> = {
  stack: { camera: [150, 85, 190], target: [-5, 78, -10], fov: 40, frame: onPad('launchpad') },
  crew: { camera: [125, 130, 60], target: [0, 100, -10], fov: 38, frame: onPad('boarding') },
  steel: { camera: [-105, 115, -105], target: [0, 100, -10], fov: 36, frame: onPad('crew') },
  tiles: { camera: [22, 122, 62], target: [0, 118, 0], fov: 45, frame: onPad('launchpad') },
  ship: { camera: [-48, 130, 40], target: [0, 117, 0], fov: 45, frame: onPad('launchpad') },
  door: { camera: [20, 127, -7], target: [0, 123, -8], fov: 50, frame: onPad('boarding') },
  nose: { camera: [-20, 138, -30], target: [0, 126, 0], fov: 40, frame: onPad('space') },
  wide: { camera: [330, 120, 250], target: [20, 50, -20], fov: 45, frame: onPad('launchpad') },
  engines: { camera: [13, -13, 17], target: [0, 4, 0], follow: true, fov: 45, frame: () => ({ phase: 'space', ship: [0, 3000, 0], booster: [900, 0, 0] }) },
  booster: { camera: [-48, 50, -16], target: [-78, 38, -48], fov: 75, frame: onPad('launchpad') },
  ignition: { camera: [120, 25, 150], target: [0, 55, 0], fov: 55, frame: (t) => ascentAt(t < 3 ? 0 : 1.6 * (t - 3) ** 2) },
  ascent: { camera: [150, -40, 170], target: [0, -40, 0], follow: true, fov: 55, frame: (t) => ascentAt(900 + 90 * t, { speed: 90, velocity: [0, 90, 0] }) },
  high: { camera: [160, -30, 180], target: [0, -55, 0], follow: true, fov: 55, frame: () => ascentAt(32_000, { speed: 1100, velocity: [0, 1100, 0] }) },
  separation: {
    camera: [105, -5, 120], target: [0, -5, 0], follow: true, fov: 50,
    frame: (t) => {
      const h = 68_000;
      if (t < 2) return ascentAt(h, { speed: 1500, velocity: [0, 1500, 0] });
      const gap = 3 * (t - 2) ** 1.6;
      return { phase: 'ascent', ship: [0, pad[1] + h + gap * 0.4, 0], booster: [0, pad[1] + h - BOOSTER_HEIGHT - gap * 0.6, 0], throttle: 1, boosterThrottle: 0, speed: 1500, velocity: [0, 1500, 0] };
    },
  },
  vacuum: {
    camera: [130, 10, 150], target: [-35, -5, 0], follow: true, fov: 50,
    frame: () => ({ phase: 'space', ship: [0, 220_000, 0], booster: [0, 0, 0], throttle: 1, speed: 7600, velocity: [7600, 0, 0], attitude: axis(0, 0, 1, -1.35).multiply(axis(0, 1, 0, 2.6)) }),
  },
  reentry: {
    camera: [45, -35, 120], target: [-5, 15, 0], follow: true, fov: 50,
    frame: () => ({ phase: 'landing', ship: [0, 68_000, 0], booster: [0, 0, 0], speed: 6800, velocity: [3000, -6100, 0], attitude: belly([3000, -6100, 0]) }),
  },
  legs: { camera: [-86, 8, 50], target: [-110, 8, 20], fov: 45, frame: () => ({ phase: 'landed', ship: [-110, 0, 20], booster: [110, 0, 20], landed: true }) },
  moonland: {
    body: 'moon', camera: [70, 18, 65], target: [0, 22, 0], fov: 55,
    frame: (t) => {
      const height = Math.max(45 - 6 * t, 0);
      return { phase: height ? 'landing' : 'landed', ship: [0, height, 0], booster: [0, -5000, 0], throttle: height ? 0.7 : 0, landed: !height, speed: height ? 6 : 0 };
    },
  },
  moon: { body: 'moon', camera: [95, 55, 115], target: [8, 10, -15], fov: 50, frame: () => ({ phase: 'landed', ship: [0, 0, 0], booster: [0, -5000, 0], landed: true }) },
};

/** The first 40 s of a launch. The clock starts at T-7. */
const launchFrame = (t: number): Frame => {
  const clock = t - 7;
  if (clock < 0) return { phase: 'launchpad', ship: pad, clock };
  const rise = 3.3 * Math.max(clock - 2.2, 0) ** 2;
  return ascentAt(rise, { boosterThrottle: Math.min(0.15 + clock / 3.5, 1), speed: 6.6 * Math.max(clock - 2.2, 0), clock });
};
Object.assign(scenes, {
  liftoff: { camera: [0, 8, 385], target: [0, 74, 0], fov: 25, frame: launchFrame },
  aerial: { camera: [110, 560, 360], target: [-25, 50, 0], fov: 38, frame: launchFrame },
  plasma: { camera: [25, -38, 68], target: [-8, 18, 0], follow: true, fov: 50, frame: scenes.reentry!.frame },
  land: {
    camera: [20, 25, 200], target: [-110, 35, 20], fov: 45,
    frame: (t) => {
      const height = Math.max(90 - 9 * t, 0);
      return { phase: height ? 'landing' : 'landed', ship: [-110, height, 20], booster: [110, 0, 20], throttle: height ? 0.6 : 0, landed: !height };
    },
  },
  close: { camera: [20, 45, 170], target: [0, 45, 0], fov: 40, frame: launchFrame },
} satisfies Record<string, Scene3>);

const query = new URLSearchParams(location.search);
const scene = scenes[query.get('scene') ?? 'stack'] ?? scenes.stack!;
const bodyId = scene.body ?? 'earth';
const site = SITES[bodyId]!;
if (!query.has('bare')) {
  document.getElementById('ui')!.innerHTML = Object.keys(scenes).map((n) => `<a href="?scene=${n}${query.has('webgl') ? '&webgl' : ''}">${n}</a>`).join('');
}

/** A time at which the Sun is about 35° above the site and lights its south-east side. */
function dayTime(): number {
  let best = 0;
  let score = -Infinity;
  for (let t = 0; t < 29 * 86400; t += 1800) {
    const frame = siteFrame(site, BODIES[bodyId], ephemeris, t);
    const sun = frame.origin.clone().negate().normalize().applyQuaternion(frame.orientation.clone().invert());
    const value = sun.dot(new Vector3(0.68, 0.5, 0.54).normalize());
    if (value > score) [best, score] = [t, value];
  }
  return best;
}

function createDirector(): GameModule {
  const sun = new DirectionalLight(0xfff2e2, 3.2);
  const fill = new HemisphereLight(0x9dbbe8, 0x4a4035, 0.5);
  const ground = new Mesh(new CircleGeometry(4000, 96).rotateX(-Math.PI / 2), new MeshStandardMaterial({ color: bodyId === 'moon' ? 0x57544f : 0x6d6049, roughness: 1 }));
  const planet = new Mesh(new SphereGeometry(BODIES[bodyId].radius - 900, 512, 256), new MeshStandardMaterial({ color: bodyId === 'moon' ? 0x55534f : 0x1d4a80, roughness: 1 }));
  const sky = new Color();
  let t = 0;
  let yaw = 0;
  let pitch = 0;
  let zoom = 1;
  addEventListener('pointermove', (e) => {
    if (!e.buttons) return;
    yaw -= e.movementX * 0.005;
    pitch += e.movementY * 0.004;
  });
  addEventListener('wheel', (e) => (zoom *= Math.exp(e.deltaY * 0.001)));

  return {
    init(ctx: GameContext) {
      ctx.scene.add(sun, sun.target, fill, ground, planet);
      ctx.camera.fov = scene.fov ?? 50;
      ctx.camera.updateProjectionMatrix();
      ctx.renderer.toneMapping = ACESFilmicToneMapping;
      ctx.renderer.toneMappingExposure = 0.7;
    },
    update(ctx, dt) {
      t = Number(window.sceneTime ?? t + dt.real);
      const frame = scene.frame(t);
      const { state } = ctx;
      const place = siteFrame(site, ctx.bodies[bodyId], ctx.ephemeris, state.time);
      const world = (v: V) => new Vector3(...v).applyQuaternion(place.orientation).add(place.origin);
      const up = new Vector3(0, 1, 0).applyQuaternion(place.orientation);

      state.phase = frame.phase;
      state.launch.clock = frame.clock ?? 0;
      window.launchClock = frame.clock;
      state.ship.referenceBody = bodyId;
      state.ship.position.copy(world(frame.ship));
      state.ship.orientation.copy(place.orientation);
      if (frame.attitude) state.ship.orientation.multiply(frame.attitude);
      state.ship.velocity.copy(place.velocity);
      if (frame.velocity) state.ship.velocity.add(new Vector3(...frame.velocity).applyQuaternion(place.orientation));
      state.ship.throttle = frame.throttle ?? 0;
      state.ship.landedOn = frame.landed ? bodyId : null;
      state.booster.attached = !frame.booster;
      state.booster.throttle = frame.boosterThrottle ?? 0;
      state.booster.position.copy(world(frame.booster ?? [frame.ship[0], frame.ship[1] - BOOSTER_HEIGHT, frame.ship[2]]));
      state.booster.orientation.copy(place.orientation);

      const altitude = Math.max(frame.ship[1], 0);
      const air = bodyId === 'earth' ? Math.exp(-altitude / 8500) : 0;
      state.environment.altitude = altitude;
      state.environment.density = 1.225 * air;
      state.environment.speed = frame.speed ?? 0;

      const origin = scene.follow ? frame.ship : [0, 0, 0];
      const add = (v: V): V => [v[0] + origin[0]!, v[1] + origin[1]!, v[2] + origin[2]!];
      const offset = new Vector3(...scene.camera).sub(new Vector3(...scene.target)).multiplyScalar(zoom);
      offset.applyAxisAngle(new Vector3(0, 1, 0), yaw);
      offset.applyAxisAngle(new Vector3(0, 1, 0).cross(offset).normalize(), -pitch);
      const target = world(add(scene.target));
      ctx.cameraPosition.copy(target).add(offset.applyQuaternion(place.orientation));
      ctx.camera.up.copy(up);
      ctx.camera.position.set(0, 0, 0);
      ctx.camera.lookAt(target.sub(ctx.cameraPosition));

      const direction = place.origin.clone().negate().normalize();
      sun.position.copy(direction).multiplyScalar(1000);
      fill.position.copy(up);
      fill.intensity = bodyId === 'moon' ? 0.15 : 0.6;
      ctx.toRender(place.origin, ground.position);
      ground.position.addScaledVector(up, -0.05);
      ground.quaternion.copy(place.orientation);
      ground.visible = altitude < 3000;
      planet.visible = !ground.visible;
      ctx.toRender(ctx.ephemeris.position(bodyId, state.time, new Vector3()), planet.position);
      const space = bodyId === 'earth' ? smooth(10_000, 70_000, altitude) : 1;
      ctx.scene.background = sky.set(0x5b8fc4).lerp(new Color(0x010104), space);
    },
  };
}

declare global {
  interface Window {
    sceneTime?: number;
    launchClock?: number;
  }
}

await startEngine({
  bodies: BODIES,
  ephemeris,
  modules: [createDirector(), createVehicleModule()],
  prepare: (ctx) => {
    ctx.state.time = dayTime();
  },
});
