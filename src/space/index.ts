import { ACESFilmicToneMapping, CustomBlending, Matrix4, Mesh, OneFactor, PCFShadowMap, SphereGeometry, SrcAlphaFactor, Vector3, BackSide, ZeroFactor } from 'three';
import type { BodyId, GameContext, GameModule } from '../core/types';
import { AIR, createAirTables } from './air';
import { loadTextures } from './assets';
import { createEarthMaterial, createEarthUniforms, createSkyMaterial } from './earth';
import { createBodyFrame, createGlobe, toBodyKm } from './globe';
import { discVisibility } from '../core/discVisibility';
import { createLighting } from './lighting';
import { createMoonMaterial, createMoonUniforms } from './moon';
import { createCraterTexture, createNoiseTexture } from './noise';
import { createPlanets } from './planets';
import { createStars } from './sky';
import { createSun } from './sun';

const BASE_EXPOSURE = 0.65;

async function createScene(ctx: GameContext, report?: (part: number) => void) {
  const { renderer, scene, bodies, quality } = ctx;
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;

  const textures = await loadTextures(quality, Math.min(4, renderer.getMaxAnisotropy()), report && ((part) => report(part * 0.6)));
  const tables = createAirTables(AIR);
  const noise = createNoiseTexture();
  const craters = createCraterTexture();
  const steps = quality === 'low' ? 10 : quality === 'medium' ? 14 : 18;

  const earthFrame = createBodyFrame();
  const earthUniforms = createEarthUniforms();
  const parts = { textures, tables, noise, frame: earthFrame, uniforms: earthUniforms, steps };
  const earth = createGlobe('earth', quality, earthFrame, createEarthMaterial(parts), bodies.earth.radius);

  const skyMaterial = createSkyMaterial(parts);
  skyMaterial.side = BackSide;
  skyMaterial.transparent = true;
  skyMaterial.depthWrite = false;
  skyMaterial.blending = CustomBlending;
  skyMaterial.blendSrc = OneFactor;
  skyMaterial.blendDst = SrcAlphaFactor;
  // The renderer divides by the frame buffer alpha before tone mapping, so the sky must keep that alpha.
  skyMaterial.blendSrcAlpha = ZeroFactor;
  skyMaterial.blendDstAlpha = OneFactor;
  const dome = new Mesh(new SphereGeometry(1, 96, 48), skyMaterial);
  dome.frustumCulled = false;
  dome.renderOrder = -10;
  dome.name = 'atmosphere';

  const moonFrame = createBodyFrame();
  const moonUniforms = createMoonUniforms();
  const moon = createGlobe('moon', quality, moonFrame, createMoonMaterial({ textures, craters, noise, frame: moonFrame, uniforms: moonUniforms }), bodies.moon.radius);

  const stars = createStars(textures.stars);
  const sun = createSun(textures.sun, bodies.sun.radius);
  const planets = createPlanets(ctx, noise, craters, steps);
  const airs = new Map([['earth' as BodyId, tables], ...planets.flatMap(({ id, tables: air }) => (air ? [[id, air] as const] : []))]);
  const lighting = createLighting(ctx, airs);
  scene.add(stars.mesh, sun.disc, sun.glare, earth.mesh, moon.mesh, dome, ...planets.flatMap(({ meshes }) => meshes));

  const toSun = new Vector3();
  const offset = new Vector3();
  const color = [0, 0, 0];
  const through = [1, 1, 1];
  const rotation = new Matrix4();
  let exposure = BASE_EXPOSURE;

  return (real: number) => {
    const { state, camera, cameraPosition } = ctx;
    earth.update(ctx);
    moon.update(ctx);

    const pixelAngle = (2 * Math.tan((camera.fov * Math.PI) / 360)) / (camera.zoom * renderer.domElement.height);
    earthUniforms.pixelAngle.value = moonUniforms.pixelAngle.value = pixelAngle;
    toSun.copy(cameraPosition).negate();
    const sunDistance = toSun.length();
    toSun.divideScalar(sunDistance);
    const sunRadius = Math.asin(Math.min(bodies.sun.radius / sunDistance, 1));
    earthUniforms.sunRadius.value = moonUniforms.sunRadius.value = sunRadius;
    for (const planet of planets) planet.update(pixelAngle, sunRadius);
    toBodyKm(earthFrame, moonFrame.center, earthUniforms.moon.value);
    toBodyKm(moonFrame, earthFrame.center, moonUniforms.earth.value);

    /** The visible fraction of the Sun from the camera behind a body. */
    const behind = (center: Vector3, radius: number) => {
      offset.copy(center).sub(cameraPosition);
      const distance = offset.length();
      if (distance < radius * 1.002) return offset.angleTo(toSun) > Math.PI / 2 + Math.acos(Math.min(radius / distance, 1)) - sunRadius ? 1 : 0;
      return discVisibility(offset.angleTo(toSun), Math.asin(radius / distance), sunRadius);
    };
    const moonCover = behind(moonFrame.center, bodies.moon.radius);
    earthUniforms.eclipse.value = earthFrame.altitude < AIR.top * 1000 - bodies.earth.radius ? moonCover : 1;

    const distance = earthFrame.fromCenter.length();
    const atmosphereRadius = AIR.top * 1000;
    dome.visible = atmosphereRadius / distance > 0.001;
    dome.scale.setScalar((distance + atmosphereRadius) * 1.02);
    earthUniforms.domeToBody.value.setFromMatrix4(rotation.makeRotationFromQuaternion(earthFrame.toBody));

    ctx.toRender(offset.set(0, 0, 0), sun.disc.position);
    ctx.ephemeris.orientation('sun', state.time, sun.disc.quaternion);
    lighting.update(real);

    const r = distance * 0.001;
    const mu = earthFrame.fromCenter.dot(toSun) / distance;
    let earthCover = 1;
    if (r < AIR.top + 50) tables.transmittance(Math.max(r, AIR.ground + 0.002), mu, color);
    else {
      earthCover = behind(earthFrame.center, bodies.earth.radius);
      color.fill(1);
    }
    let glare = moonCover * earthCover;
    /** How much of the day sky of a planet, other than Earth, hides the stars. */
    let planetDay = 0;
    for (const { frame, tables: air, radius, overcast, cover } of planets) {
      glare *= 1 - cover;
      planetDay = Math.max(planetDay, cover);
      const away = frame.fromCenter.length();
      if (air && away * 0.001 < air.air.top + 50) {
        const height = frame.fromCenter.dot(toSun) / away;
        air.transmittance(Math.max(away * 0.001, air.air.ground + 0.002), height, through);
        for (let c = 0; c < 3; c++) color[c]! *= through[c]!;
        planetDay = Math.max(planetDay, (1 - Math.min(Math.max((frame.altitude - 5000) / 60000, 0), 1)) * Math.min(Math.max((height + 0.12) / 0.17, 0), 1));
        if (overcast !== undefined) {
          const covered = 1 - Math.min(Math.max((frame.altitude - overcast) / 6000, 0), 1);
          glare *= 1 - covered;
          planetDay = Math.max(planetDay, covered);
        }
      } else glare *= behind(frame.center, radius);
    }
    sun.color.value.set(color[0]!, color[1]! * 0.97, color[2]! * 0.92).multiplyScalar(glare);
    sun.size.value = sunRadius;
    sun.intensity.value = Math.min(Math.max(30 * (sunRadius / 0.02) ** -1, 2.2), 30);
    sun.glare.position.copy(toSun).multiplyScalar(sun.distance);
    sun.glare.quaternion.copy(camera.quaternion);
    sun.glare.visible = sunRadius < 0.1;

    const air = 1 - Math.min(Math.max((earthFrame.altitude - 3000) / 60000, 0), 1);
    const dayHere = Math.min(Math.max((mu + 0.12) / 0.17, 0), 1) * moonCover;
    stars.brightness.value = (1 - air * dayHere) * (1 - planetDay);
    const nightOnGround = Math.max(air * (1 - dayHere), 0);
    const sunHeight = earthFrame.fromCenter.dot(toSun) / distance;
    const twilight = air * Math.max(1 - Math.abs(sunHeight + 0.03) / 0.2, 0);
    const target = BASE_EXPOSURE * (1 + 0.8 * nightOnGround + 1.6 * twilight + (moonFrame.altitude < 1e4 && mu < 0 ? 0.6 : 0));
    exposure += (target - exposure) * Math.min(real * 2, 1);
    renderer.toneMappingExposure = exposure;
  };
}

export function createSpaceModule(): GameModule {
  let update: ((real: number) => void) | undefined;
  return {
    loading: { label: 'Earth, Moon and stars', share: 0.5 },
    async init(ctx, report) {
      update = await createScene(ctx, report);
    },
    update(_ctx, dt) {
      update?.(dt.real);
    },
  };
}
