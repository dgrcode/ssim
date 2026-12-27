import { mix, positionWorld, shadow, smoothstep, uniform } from 'three/tsl';
import { DataTexture, DataUtils, DirectionalLight, EquirectangularReflectionMapping, HalfFloatType, LinearFilter, RGBAFormat, Vector3 } from 'three';
import type { Node } from 'three/webgpu';
import { discVisibility } from '../core/discVisibility';
import { isMoon } from '../core/moons';
import { terrainSunlight } from '../core/terrainShade';
import { SHADOW_LAYER } from '../core/layers';
import type { BodyId, GameContext } from '../core/types';
import type { AirTables } from './air';
import { cloudLight, directLight, seenLight, type Rgb } from './cloud-light';
import { shineRatio, shownShine } from './parent-shine';
import { SUN_IRRADIANCE as E } from './shading';
import { SURROUNDINGS } from './surroundings';

const WIDTH = 64;
const HEIGHT = 32;

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
  return t * t * (3 - 2 * t);
};

/** Half of the width in m of the ground that the sharp shadow map covers. */
const CLOSE_SIZE = 7;

const shadowOf = (light: DirectionalLight) => shadow(light, light.shadow) as unknown as Node<'float'>;

function setExtent(light: DirectionalLight, size: number) {
  const { camera } = light.shadow;
  camera.left = camera.bottom = -size;
  camera.right = camera.top = size;
  camera.updateProjectionMatrix();
}

type Orbiter = Exclude<BodyId, 'sun'>;

/** The sun light with shadows, and an environment map for the ambient light and the reflections. `airs` has the bodies with an atmosphere. */
export function createLighting(ctx: GameContext, airs: ReadonlyMap<BodyId, AirTables>) {
  const orbiters = (Object.keys(ctx.bodies) as BodyId[]).filter((id): id is Orbiter => id !== 'sun');
  const sun = new DirectionalLight(0xffffff, E);
  sun.castShadow = true;
  const mapSize = ctx.quality === 'low' ? 1024 : 4096;
  sun.shadow.bias = -0.0002;
  sun.shadow.normalBias = 0.05;
  ctx.scene.add(sun, sun.target);

  /** Gives only a second, sharp shadow map around the captain. It is not in the scene, so it adds no light. */
  const close = new DirectionalLight();
  close.castShadow = true;
  close.shadow.bias = -0.00002;
  close.shadow.normalBias = 0.006;
  close.shadow.radius = 2;
  for (const light of [sun, close]) {
    light.shadow.mapSize.set(mapSize, mapSize);
    light.shadow.camera.near = 1;
    light.shadow.camera.far = 1600;
    light.shadow.camera.layers.enable(SHADOW_LAYER);
  }
  const closeCenter = uniform(new Vector3());
  const closeWeight = uniform(0);
  const inClose = smoothstep(CLOSE_SIZE * 0.95, CLOSE_SIZE * 0.75, positionWorld.distance(closeCenter)).mul(closeWeight);
  (sun.shadow as { shadowNode?: unknown }).shadowNode = mix(shadowOf(sun), shadowOf(close), inClose).mul(terrainSunlight());
  setExtent(close, CLOSE_SIZE);

  const data = new Uint16Array(WIDTH * HEIGHT * 4);
  const environment = new DataTexture(data, WIDTH, HEIGHT, RGBAFormat, HalfFloatType);
  environment.mapping = EquirectangularReflectionMapping;
  environment.minFilter = environment.magFilter = LinearFilter;
  ctx.scene.environment = environment;
  const directions = Array.from({ length: WIDTH * HEIGHT }, (_, i) => {
    const phi = (((i % WIDTH) + 0.5) / WIDTH - 0.5) * 2 * Math.PI;
    const theta = ((Math.floor(i / WIDTH) + 0.5) / HEIGHT - 0.5) * Math.PI;
    return new Vector3(Math.cos(theta) * Math.cos(phi), Math.sin(theta), Math.cos(theta) * Math.sin(phi));
  });

  const focus = new Vector3();
  const toSun = new Vector3();
  const up = new Vector3();
  const body = new Vector3();
  const away = new Vector3();
  const away2 = new Vector3();
  const color = [0, 0, 0];
  const sunColor = [1, 1, 1];
  /** The planet of a moon as a source of light: its direction, the cosine of its size in the map, and its radiance. */
  const shine = { direction: new Vector3(), edge: 1, radiance: [0, 0, 0] };
  let last = '';
  let wait = 0;
  let shadowSize = 0;
  /** The radius of the disc of the Sun in rad. */
  let sunSize = 0;

  /** The visible fraction of the Sun from a world point behind one body. */
  function visibility(point: Vector3, id: BodyId, radius: number, sunRadius: number): number {
    ctx.ephemeris.position(id, ctx.state.time, body).sub(point);
    const distance = body.length();
    return discVisibility(body.angleTo(toSun), Math.asin(Math.min(radius / distance, 1)), sunRadius);
  }

  const right = new Vector3();
  const top = new Vector3();
  const offset = new Vector3();

  /** Points the light at its target from a point of the disc of the Sun. See `sampleSun` in `Commands`. */
  function shineFrom(light: DirectionalLight, x: number, y: number) {
    right.set(0, 1, 0).cross(toSun).normalize();
    top.crossVectors(toSun, right);
    light.position.copy(toSun).addScaledVector(right, x * sunSize).addScaledVector(top, y * sunSize).multiplyScalar(700).add(light.target.position);
  }

  /** Points a shadow map at a world point. It moves in steps of one texel relative to the ship, so that the edges of shadows do not flicker. */
  function aim(light: DirectionalLight, point: Vector3, size: number) {
    const texel = (size * 2) / mapSize;
    right.set(0, 1, 0).cross(toSun).normalize();
    top.crossVectors(toSun, right);
    offset.copy(point).sub(ctx.state.ship.position);
    const x = offset.dot(right);
    const y = offset.dot(top);
    offset.addScaledVector(right, Math.round(x / texel) * texel - x).addScaledVector(top, Math.round(y / texel) * texel - y).add(ctx.state.ship.position);
    ctx.toRender(offset, light.target.position);
    shineFrom(light, 0, 0);
  }

  function update(real: number) {
    const { state, cameraPosition, bodies, ephemeris } = ctx;
    if (state.phase === 'surface') focus.copy(state.captain.position);
    else focus.copy(state.ship.position);
    let size = state.phase === 'surface' ? 120 : 110;
    if (focus.distanceTo(cameraPosition) > 3000) {
      focus.copy(cameraPosition);
      size = 110;
    }

    toSun.copy(focus).negate();
    const sunDistance = toSun.length();
    toSun.divideScalar(sunDistance);
    const sunRadius = Math.asin(Math.min(bodies.sun.radius / sunDistance, 1));
    sunSize = sunRadius;

    let nearest: Orbiter = 'earth';
    let closest = Infinity;
    for (const id of orbiters) {
      const near = ephemeris.position(id, state.time, body).distanceTo(focus) / bodies[id].radius;
      if (near < closest) [nearest, closest] = [id, near];
    }

    let visible = 1;
    /** The part of the sunlight that the bodies other than the nearest one let through. */
    let others = 1;
    sunColor.fill(1);
    for (const id of orbiters) {
      const { radius } = bodies[id];
      const air = airs.get(id);
      ephemeris.position(id, state.time, body);
      const distance = away.copy(focus).sub(body).length();
      const mu = away.dot(toSun) / distance;
      if (air && distance * 0.001 < air.air.top + 50) {
        air.transmittance(Math.max(distance * 0.001, air.air.ground + 0.002), mu, color);
        for (let c = 0; c < 3; c++) sunColor[c]! *= color[c]!;
        continue;
      }
      const part = distance - radius < 2e4
        ? smooth(-sunRadius, sunRadius, mu + Math.acos(Math.min(radius / distance, 1)))
        : visibility(focus, id, radius + (air ? 20000 : 0), sunRadius);
      visible *= part;
      if (id !== nearest) others *= part;
    }
    const host = bodies[nearest];
    const thick = !host.hasSolidSurface && host.atmosphere !== null;
    const altitude = thick ? focus.distanceTo(ephemeris.position(nearest, state.time, body)) - host.radius : 0;
    const light: Rgb = thick ? seenLight(cloudLight(host, altitude)) : [1, 1, 1];
    const direct = thick ? directLight(altitude, host.atmosphere!.scaleHeight) : 1;
    visible *= direct;
    const peak = Math.max(sunColor[0]!, sunColor[1]!, sunColor[2]!, 1e-6);
    sun.color.setRGB(sunColor[0]! / peak, sunColor[1]! / peak, sunColor[2]! / peak);
    sun.intensity = E * peak * visible;

    up.copy(focus).sub(ephemeris.position(nearest, state.time, body));
    const distance = up.length();
    up.divideScalar(distance);
    const muSun = up.dot(toSun);
    const around = SURROUNDINGS[nearest];

    if (size !== shadowSize) {
      shadowSize = size;
      setExtent(sun, size);
    }
    aim(sun, focus, size);

    const near = state.phase === 'surface' || state.phase === 'boarding';
    closeWeight.value = near ? 1 : 0;
    close.shadow.autoUpdate = near;
    if (near) {
      aim(close, state.captain.position, CLOSE_SIZE);
      close.updateMatrixWorld();
      close.target.updateMatrixWorld();
      closeCenter.value.copy(close.target.position);
    }

    const air = airs.has(nearest) || thick ? 1 - smooth(around.fade[0], around.fade[1], distance - bodies[nearest].radius) : 0;
    const day = smooth(-0.12, 0.35, muSun) * others * (1 + (1 - direct) * 0.8);

    shine.radiance.fill(0);
    const parent = bodies[nearest].parent;
    if (isMoon(nearest) && parent && parent !== 'sun' && !airs.has(nearest)) {
      ephemeris.position(parent, state.time, shine.direction).sub(focus);
      const away = shine.direction.length();
      shine.direction.divideScalar(away);
      const albedo = SURROUNDINGS[parent].albedo;
      const mean = (albedo[0] + albedo[1] + albedo[2]) / 3;
      // The angle at the planet between the Sun and the moon.
      const toStar = ephemeris.position(parent, state.time, body).negate();
      const angle = toStar.angleTo(offset.copy(focus).sub(ephemeris.position(parent, state.time, away2)));
      const strength = shownShine(shineRatio(mean, bodies[parent].radius, away, angle));
      // A small disc would fall between the pixels of the map, so it has a least size and the same total light.
      shine.edge = Math.cos(Math.max(Math.asin(Math.min(bodies[parent].radius / away, 1)), 0.25));
      const solidAngle = 2 * Math.PI * (1 - shine.edge);
      for (let c = 0; c < 3; c++) shine.radiance[c] = (E * strength * albedo[c]!) / mean / solidAngle;
    }

    wait -= real;
    const radiusRatio = bodies[nearest].radius / distance;
    const key = [nearest, ...shine.radiance.map((v) => v.toFixed(3)), ...shine.direction.toArray().map((v) => v.toFixed(2)), ...[up.x, up.y, up.z, toSun.x, toSun.y, toSun.z, air, radiusRatio, visible, ...light].map((v) => v.toFixed(2))].join();
    if (key === last || (wait > 0 && last !== '')) return;
    last = key;
    wait = 0.25;

    const bodyDay = smooth(-0.3, 0.6, muSun);
    // The ground of a moon gives no light in an eclipse by its planet.
    const bounce = E * bodyDay * around.bounce * 0.45 * (isMoon(nearest) ? others : 1);
    const onGround = smooth(0.95, 0.995, radiusRatio) * smooth(0.05, -0.08, muSun);
    const night = around.night + (around.groundNight - around.night) * onGround;
    const cosDisc = Math.sqrt(Math.max(1 - radiusRatio * radiusRatio, 0));
    for (let i = 0; i < directions.length; i++) {
      const d = directions[i]!;
      const h = d.dot(up);
      const below = smooth(cosDisc - 0.1, cosDisc + 0.1, -h);
      const disc = smooth(shine.edge - 0.02, shine.edge + 0.02, d.dot(shine.direction));
      const rgb = [0, 1, 2].map((c) => {
        const space = below * (around.albedo[c]! * bounce) + [night, night, night * 1.4][c]! + shine.radiance[c]! * disc;
        const skyColor = around.sky[c]! * (1 - 0.35 * Math.max(h, 0)) + around.haze[c]! * (1 - Math.abs(h));
        const sky = h > 0 ? skyColor * day * 0.9 : around.ground[c]! * day * 0.6 * E * 0.2;
        return space * (1 - air) + (sky + around.nightSky[c]!) * air * light[c]!;
      });
      data[i * 4] = DataUtils.toHalfFloat(rgb[0]!);
      data[i * 4 + 1] = DataUtils.toHalfFloat(rgb[1]!);
      data[i * 4 + 2] = DataUtils.toHalfFloat(rgb[2]!);
      data[i * 4 + 3] = DataUtils.toHalfFloat(1);
    }
    environment.needsUpdate = true;
    environment.needsPMREMUpdate = true;
  }

  ctx.bus.on('sampleSun', ({ x, y }) => {
    shineFrom(sun, x, y);
    if (!close.shadow.autoUpdate) return;
    shineFrom(close, x, y);
    close.updateMatrixWorld();
  });

  return { sun, update };
}
