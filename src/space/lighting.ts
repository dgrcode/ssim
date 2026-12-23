import { DataTexture, DataUtils, DirectionalLight, EquirectangularReflectionMapping, HalfFloatType, LinearFilter, RGBAFormat, Vector3 } from 'three';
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

/** The sun light with shadows, and an environment map for the ambient light and the reflections. */
export function createLighting(ctx: GameContext, tables: AirTables) {
  const sun = new DirectionalLight(0xffffff, E);
  sun.castShadow = true;
  const mapSize = ctx.quality === 'low' ? 1024 : 2048;
  sun.shadow.mapSize.set(mapSize, mapSize);
  sun.shadow.bias = -0.0002;
  sun.shadow.normalBias = 0.05;
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 1600;
  ctx.scene.add(sun, sun.target);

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

  function update(real: number) {
    const { state, cameraPosition, bodies, ephemeris } = ctx;
    if (state.phase === 'surface') focus.copy(state.captain.position);
    else focus.copy(state.ship.position);
    let size = state.phase === 'surface' ? 40 : 110;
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

    ctx.toRender(focus, sun.target.position);
    sun.position.copy(toSun).multiplyScalar(700).add(sun.target.position);
    if (size !== shadowSize) {
      shadowSize = size;
      const camera = sun.shadow.camera;
      camera.left = camera.bottom = -size;
      camera.right = camera.top = size;
      camera.updateProjectionMatrix();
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
    const cosDisc = Math.sqrt(Math.max(1 - radiusRatio * radiusRatio, 0));
    for (let i = 0; i < directions.length; i++) {
      const d = directions[i]!;
      const h = d.dot(nadirUp);
      const below = smooth(cosDisc - 0.1, cosDisc + 0.1, -h);
      const bounce = E * bodyDay * (nearMoon ? 0.6 : 0.8) * 0.45;
      const night = nearMoon ? 0.12 : 0.1;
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
