/**
 * The globe and the sky of Titan. An orange haze hides the surface from space.
 * The colors of the haze agree with `SURROUNDINGS` and with the ground of the people.
 */
import { BackSide, CustomBlending, type Data3DTexture, type Matrix4, OneFactor, SrcAlphaFactor, ZeroFactor } from 'three';
import { asin, clamp, Discard, dot, exp, float, Fn, If, length, max, mix, normalize, positionLocal, smoothstep, texture3D, uniform, vec3, vec4 } from 'three/tsl';
import { NodeMaterial } from 'three/webgpu';
import { MOON_LOOKS } from '../core/moons';
import type { AirModel } from './air';
import { BODIES } from './bodies';
import type { PlanetDefinition, PlanetParts } from './planets';
import { createTitanRain } from './titan-rain';
import { sphereDistance, sphereUv, SUN_IRRADIANCE as E, transmittanceNode, type Float, type Vec3 } from './shading';

const RADIUS = BODIES.titan.radius;
/** The altitude in m of the top of the main haze layer. */
const HAZE_TOP = 200000;

/**
 * The atmosphere of Titan for the color of the sunlight. It does not draw the sky.
 * The `ozone` values stand for the haze, which absorbs mostly blue light.
 */
const TITAN_AIR: AirModel = {
  ground: RADIUS / 1000,
  top: RADIUS / 1000 + 300,
  rayleigh: [3e-3, 7e-3, 17e-3],
  rayleighHeight: 21,
  mieScatter: [0, 0, 0],
  mieExtinct: [0, 0, 0],
  mieHeight: 21,
  mieG: [0.7, 0.7, 0.7],
  ozone: [4e-3, 7e-3, 13e-3],
  ozoneCenter: 100,
  ozoneWidth: 100,
};

/** The radiance of the sky below the haze top, at the horizon and at the zenith. */
const HORIZON = vec3(0.46, 0.22, 0.045);
const ZENITH = vec3(0.3, 0.13, 0.025);
/** The radiance of the haze that the camera sees from above, at full sunlight. */
const HAZE_DECK = vec3(0.62, 0.36, 0.1);
/** The thin upper haze is more gray and blue than the main layer. */
const UPPER_HAZE = vec3(0.32, 0.29, 0.3);
/** The thin haze layer that is apart from the main haze. It is blue-violet, because its grains are very small. */
const DETACHED_HAZE = vec3(0.17, 0.19, 0.44);
/** The altitude in m of the detached layer, and its half thickness. */
const DETACHED = { altitude: 420000, width: 16000 };
/** The light that stays on the night side, relative to the day. */
const NIGHT = 0.02;
/** The distance in m at which the air near the ground hides about two thirds of the ground. */
const VISIBILITY = 45000;

const daylight = (muSun: Float): Float => smoothstep(-0.25, 0.5, muSun).mul(1 - NIGHT).add(NIGHT);

const altitudeOf = (parts: PlanetParts): Float => length(parts.frame.camera).sub(TITAN_AIR.ground).mul(1000);

/** The part of the camera view that is inside the haze. */
const insideHaze = (altitude: Float): Float => smoothstep(HAZE_TOP - 60000, HAZE_TOP + 60000, altitude).oneMinus();

/** The radiance of the sky from inside the haze, in a body-fixed direction. */
function lowSky({ frame }: PlanetParts, direction: Vec3): Vec3 {
  const up = clamp(dot(frame.nadir, direction), 0, 1).pow(0.5);
  return mix(HORIZON, ZENITH, up).mul(daylight(dot(frame.nadir, frame.sun)));
}

/** The ground: dark sand with long dunes, in the dim light of the sky. */
function createMaterial(parts: PlanetParts): NodeMaterial {
  const { map, tables, noise, craters, frame, pixelAngle } = parts;
  const material = new NodeMaterial();
  material.fragmentNode = Fn(() => {
    const view = positionLocal.sub(vec3(0, frame.height, 0));
    const distance = length(view).toVar();
    const direction = normalize(frame.meshToBody.mul(view)).toVar();
    const n = normalize(frame.meshToBody.mul(positionLocal.div(RADIUS).add(vec3(0, 1, 0)))).toVar();
    const footprint = distance.mul(pixelAngle).div(max(dot(n, direction.negate()), 0.02).sqrt());
    const q = frame.detailOffset.add(frame.meshToBody.mul(positionLocal));

    let tone: Float = float(1);
    const add = (source: Data3DTexture, period: number, shade: number) => {
      const fade = clamp(float(period / 20).div(footprint), 0, 1);
      tone = tone.add(texture3D(source, q.div(period).add(period * 0.00013)).level(float(0)).a.mul(2).sub(1).mul(fade).mul(shade));
    };
    add(noise, 16384, 0.25);
    add(noise, 2048, 0.18);
    add(noise, 256, 0.12);
    add(craters, 32, 0.08);
    add(noise, 4, 0.1);
    const uv = sphereUv(n);
    const albedo = map.sample(uv.uv).grad(uv.dx, uv.dy).rgb;

    const muSun = dot(n, frame.sun).toVar();
    const sunLight = transmittanceNode(tables!, float(TITAN_AIR.ground + 0.02), muSun);
    const sky = mix(HORIZON, ZENITH, 0.7).mul(daylight(muSun));
    const surface = albedo.mul(max(tone, 0.4)).mul(sunLight.mul(max(muSun, 0).mul(E / Math.PI)).add(sky.mul(2)));
    const altitude = altitudeOf(parts);
    const hidden = max(exp(distance.div(-VISIBILITY)).oneMinus(), smoothstep(25000, 50000, altitude));
    return vec4(mix(surface, lowSky(parts, direction), hidden), 1);
  })();
  return material;
}

/** The top of the main haze layer: an orange globe with a soft edge and faint bands. */
function createHaze(parts: PlanetParts): NodeMaterial {
  const { frame, noise } = parts;
  const deck = RADIUS + HAZE_TOP;
  const material = new NodeMaterial();
  material.fragmentNode = Fn(() => {
    const view = positionLocal.sub(vec3(0, frame.height, 0));
    const direction = normalize(frame.meshToBody.mul(view)).toVar();
    const n = normalize(frame.meshToBody.mul(positionLocal.div(deck).add(vec3(0, 1, 0)))).toVar();
    const nv = clamp(dot(n, direction.negate()), 0, 1).toVar();
    const muSun = dot(n, frame.sun).toVar();
    const band = texture3D(noise, vec3(n.x.mul(0.2), n.y.mul(2.4), n.z.mul(0.2))).level(float(0)).a.mul(0.07);
    // The winter hemisphere and the poles are a little darker.
    const tone = float(1).add(band).sub(smoothstep(0.6, 0.95, n.y).mul(0.18));
    const light = smoothstep(-0.2, 0.35, muSun).mul(max(muSun, 0).mul(0.55).add(0.45)).add(0.003);
    const top = HAZE_DECK.mul(tone).mul(light).mul(nv.pow(0.3).mul(0.45).add(0.55)).mul(1.3);
    const fog = lowSky(parts, direction);
    return vec4(mix(top, fog, insideHaze(altitudeOf(parts))), 1);
  })();
  return material;
}

/** The thin haze above the main layer, the fog inside it, and the orange sky near the ground. It has no Sun and no stars inside the haze. */
function createSky(parts: PlanetParts, toBody: ReturnType<typeof uniform<'mat4', Matrix4>>): NodeMaterial {
  const { frame } = parts;
  const deck = (RADIUS + HAZE_TOP) / 1000;
  const material = new NodeMaterial();
  material.fragmentNode = Fn(() => {
    const direction = normalize(toBody.mul(vec4(positionLocal, 0)).xyz).toVar();
    const altitude = altitudeOf(parts).toVar();
    // The logarithmic depth buffer writes the depth in the fragment shader, so the GPU has no early depth test.
    If(altitude.greaterThan(HAZE_TOP + 60000).and(sphereDistance(frame.camera, direction, deck - 1).lessThan(1e8)), () => {
      Discard();
    });
    const rise = dot(frame.nadir, direction).toVar();
    const inside = insideHaze(altitude).toVar();

    const along = max(dot(frame.camera, direction).negate(), 0);
    const nearest = normalize(frame.camera.add(direction.mul(along)));
    const closest = asin(clamp(rise, -1, 0)).cos().mul(length(frame.camera));
    const above = max(closest.sub(deck), 0);
    const thin = clamp(exp(above.div(-32)).mul(exp(max(rise, 0).mul(-14))), 0, 1).mul(0.9);
    const lit = smoothstep(-0.25, 0.3, dot(nearest, frame.sun));
    const haze = mix(HAZE_DECK, UPPER_HAZE, smoothstep(10, 90, above)).mul(lit);

    // The detached layer. A ray that looks up from below goes through it only once, so it is weaker there.
    const level = (RADIUS + DETACHED.altitude) / 1000;
    const off = closest.sub(level).div(DETACHED.width / 1000);
    const under = smoothstep(level, level - DETACHED.width / 500, length(frame.camera));
    const grazing = Math.sqrt((2 * DETACHED.width) / (RADIUS + DETACHED.altitude));
    const layer = mix(exp(off.mul(off).negate()), float(grazing / 2).div(max(rise, 0).add(grazing)), under).mul(0.42);

    const alpha = mix(thin.add(layer.mul(thin.oneMinus())), float(1), inside);
    const upper = haze.mul(thin).add(DETACHED_HAZE.mul(lit).mul(layer).mul(thin.oneMinus()));
    return vec4(mix(upper, lowSky(parts, direction), inside), alpha.oneMinus());
  })();
  material.side = BackSide;
  material.transparent = true;
  material.depthWrite = false;
  material.blending = CustomBlending;
  material.blendSrc = OneFactor;
  material.blendDst = SrcAlphaFactor;
  // The renderer divides by the frame buffer alpha before tone mapping, so the sky must keep that alpha.
  material.blendSrcAlpha = ZeroFactor;
  material.blendDstAlpha = OneFactor;
  return material;
}

export const TITAN: PlanetDefinition = {
  id: 'titan', map: 'titan', tint: MOON_LOOKS.titan.color, maps: MOON_LOOKS.titan.mapped ? ['1k', '4k'] : null, air: TITAN_AIR, createMaterial,
  clouds: { altitude: HAZE_TOP, createMaterial: createHaze },
  createSky,
  overcast: HAZE_TOP,
  createExtras(parts, ctx) {
    const rain = createTitanRain(ctx, parts, lowSky(parts, parts.frame.nadir.negate()));
    return { meshes: [rain.mesh], update: rain.update };
  },
};
