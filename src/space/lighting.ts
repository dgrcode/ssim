import { mix, positionWorld, shadow, smoothstep, uniform } from 'three/tsl';
import { DataTexture, DataUtils, DirectionalLight, EquirectangularReflectionMapping, HalfFloatType, LinearFilter, RGBAFormat, Vector3 } from 'three';
import type { Node } from 'three/webgpu';
import { terrainSunlight } from '../core/terrainShade';
import { SHADOW_LAYER } from '../core/layers';
import type { GameContext } from '../core/types';
import { AIR, type AirTables } from './air';
import { SUN_IRRADIANCE as E } from './shading';

/** The visible fraction of a disc with angular radius `sun` behind a disc with angular radius `body`. */
export function discVisibility(separation: number, body: number, sun: number): number {
  const low = Math.abs(body - sun);
  const t = Math.min(Math.max((separation - low) / (body + sun - low), 0), 1);
  return 1 - (1 - t * t * (3 - 2 * t)) * Math.min((body * body) / (sun * sun), 1);
}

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

/** The sun light with shadows, and an environment map for the ambient light and the reflections. */
export function createLighting(ctx: GameContext, tables: AirTables) {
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
  const local = new Vector3();
  const color = [0, 0, 0];
  let last = '';
  let wait = 0;
  let shadowSize = 0;

  /** The visible fraction of the Sun from a world point behind one body. */
  function visibility(point: Vector3, id: 'earth' | 'moon', radius: number, sunRadius: number): number {
    ctx.ephemeris.position(id, ctx.state.time, body).sub(point);
    const distance = body.length();
    return discVisibility(body.angleTo(toSun), Math.asin(Math.min(radius / distance, 1)), sunRadius);
  }

  const right = new Vector3();
  const top = new Vector3();
  const offset = new Vector3();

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
    light.position.copy(toSun).multiplyScalar(700).add(light.target.position);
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

    ephemeris.position('earth', state.time, body);
    up.copy(focus).sub(body);
    const earthDistance = up.length();
    up.divideScalar(earthDistance);
    const earthHeight = earthDistance - bodies.earth.radius;
    const muSun = up.dot(toSun);

    let moonVisible = visibility(focus, 'moon', bodies.moon.radius, sunRadius);
    ephemeris.position('moon', state.time, body);
    const fromMoon = local.copy(focus).sub(body);
    const moonDistance = fromMoon.length();
    const moonHeight = moonDistance - bodies.moon.radius;
    if (moonHeight < 2e4) moonVisible = smooth(-sunRadius, sunRadius, fromMoon.dot(toSun) / moonDistance + Math.acos(Math.min(bodies.moon.radius / moonDistance, 1)));

    let earthVisible = 1;
    if (earthDistance * 0.001 < AIR.top + 50) {
      tables.transmittance(Math.max(earthDistance * 0.001, AIR.ground + 0.002), muSun, color);
    } else {
      earthVisible = visibility(focus, 'earth', bodies.earth.radius + 20000, sunRadius);
      color.fill(1);
    }
    const visible = moonVisible * earthVisible;
    const peak = Math.max(color[0]!, color[1]!, color[2]!, 1e-6);
    sun.color.setRGB(color[0]! / peak, color[1]! / peak, color[2]! / peak);
    sun.intensity = E * peak * visible;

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

    const air = 1 - smooth(5000, 90000, earthHeight);
    const day = smooth(-0.12, 0.35, muSun) * moonVisible;
    const nearMoon = moonDistance < earthDistance;

    wait -= real;
    const nadirUp = nearMoon ? local.divideScalar(moonDistance) : up;
    const radiusRatio = nearMoon ? bodies.moon.radius / moonDistance : bodies.earth.radius / earthDistance;
    const key = [nadirUp.x, nadirUp.y, nadirUp.z, toSun.x, toSun.y, toSun.z, air, radiusRatio, visible].map((v) => v.toFixed(2)).join();
    if (key === last || (wait > 0 && last !== '')) return { earthHeight, moonHeight, muSun, air, sunRadius };
    last = key;
    wait = 0.25;

    const bodyMu = nadirUp.dot(toSun);
    const bodyDay = smooth(-0.3, 0.6, bodyMu);
    const albedo = nearMoon ? [0.11, 0.105, 0.1] : [0.12, 0.17, 0.28];
    const onMoon = nearMoon ? smooth(0.95, 0.995, radiusRatio) : 0;
    const cosDisc = Math.sqrt(Math.max(1 - radiusRatio * radiusRatio, 0));
    for (let i = 0; i < directions.length; i++) {
      const d = directions[i]!;
      const h = d.dot(nadirUp);
      const below = smooth(cosDisc - 0.1, cosDisc + 0.1, -h);
      const bounce = E * bodyDay * (nearMoon ? 0.6 : 0.8) * 0.45;
      const night = nearMoon ? 0.12 - 0.095 * onMoon * smooth(0.05, -0.08, bodyMu) : 0.1;
      const rgb = [0, 1, 2].map((c) => {
        const space = below * (albedo[c]! * bounce) + [night, night, night * 1.4][c]!;
        const skyColor = [0.3, 0.5, 0.95][c]! * (1 - 0.35 * Math.max(h, 0)) + 0.35 * (1 - Math.abs(h));
        const groundColor = [0.2, 0.16, 0.12][c]!;
        const sky = h > 0 ? skyColor * day * 0.9 : groundColor * day * 0.6 * E * 0.2;
        return space * (1 - air) + (sky + [0.06, 0.08, 0.13][c]!) * air;
      });
      data[i * 4] = DataUtils.toHalfFloat(rgb[0]!);
      data[i * 4 + 1] = DataUtils.toHalfFloat(rgb[1]!);
      data[i * 4 + 2] = DataUtils.toHalfFloat(rgb[2]!);
      data[i * 4 + 3] = DataUtils.toHalfFloat(1);
    }
    environment.needsUpdate = true;
    environment.needsPMREMUpdate = true;
    return { earthHeight, moonHeight, muSun, air, sunRadius };
  }

  return { sun, update };
}
