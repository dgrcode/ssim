import { BackSide, CustomBlending, OneFactor, SrcAlphaFactor, ZeroFactor, type Data3DTexture, type Matrix4 } from 'three';
import { asin, clamp, Discard, dot, exp, float, Fn, If, length, max, mix, normalize, positionLocal, smoothstep, texture3D, uniform, vec3, vec4 } from 'three/tsl';
import { NodeMaterial } from 'three/webgpu';
import type { AirModel } from './air';
import { cloudBanks } from './cloud-banks';
import type { PlanetDefinition, PlanetParts } from './planets';
import { sphereDistance, sphereUv, SUN_IRRADIANCE as E, transmittanceNode, type Float, type Vec3 } from './shading';

const RADIUS = 6051800;
/** The altitude in m of the cloud tops. */
const CLOUD_TOP = 68000;

/**
 * The atmosphere of Venus for the color of the sunlight. It does not draw the sky.
 * The `ozone` values stand for the clouds, which absorb mostly blue light between 43 and 71 km.
 */
const VENUS_AIR: AirModel = {
  ground: RADIUS / 1000,
  top: RADIUS / 1000 + 100,
  rayleigh: [1.6e-3, 3.4e-3, 8e-3],
  rayleighHeight: 15.9,
  mieScatter: [0, 0, 0],
  mieExtinct: [0, 0, 0],
  mieHeight: 15.9,
  mieG: [0.7, 0.7, 0.7],
  ozone: [0.072, 0.095, 0.14],
  ozoneCenter: 57,
  ozoneWidth: 14,
};

/** The mean color of the ground, in linear RGB. See `VENUS_COLORS` in `src/people/venus-terrain.ts`. */
const GROUND_COLOR = vec3(0.14, 0.118, 0.098);

/** The radiance of the sky below the clouds, at the horizon and at the zenith. See `VENUS_HAZE` in `src/people/venus-terrain.ts`. */
const HORIZON = vec3(0.62, 0.29, 0.075);
const ZENITH = vec3(1.0, 0.56, 0.2);
/** The radiance inside the clouds and in the shadow of a cloud, and of the thin haze above them. */
const CLOUD_LIGHT = vec3(0.95, 0.8, 0.48);
const CLOUD_SHADOW = vec3(0.42, 0.27, 0.11);
const HAZE_LIGHT = vec3(0.75, 0.63, 0.4);
/** The light that stays on the night side, relative to the day. */
const NIGHT = 0.035;

/** The distance in m at which the air below the clouds hides about two thirds of the ground. */
const VISIBILITY = 22000;

const daylight = (muSun: Float): Float => smoothstep(-0.2, 0.45, muSun).mul(1 - NIGHT).add(NIGHT);

/**
 * The radiance of the sky from inside or below the clouds, in a body-fixed direction. `shell` is as in `cloudBanks`.
 * The cloud shapes are visible from 42 km up.
 */
function lowSky({ noise, frame }: PlanetParts, altitude: Float, direction: Vec3, shell = 0): Vec3 {
  const rise = dot(frame.nadir, direction);
  const up = clamp(rise, 0, 1).pow(0.45);
  const clear = mix(HORIZON, ZENITH, up).mul(mix(float(1), float(1.25), smoothstep(15000, 45000, altitude)));
  const inCloud = smoothstep(42000, 52000, altitude);
  const result = clear.toVar();
  If(inCloud.greaterThan(0), () => {
    const shape = mix(float(0.55), float(1.12), smoothstep(-0.8, 0.9, rise));
    const cloud = cloudBanks(noise, frame, altitude, direction, CLOUD_LIGHT.mul(shape), CLOUD_LIGHT.mul(shape.mul(1.3)), CLOUD_SHADOW.mul(shape), shell);
    result.assign(mix(clear, cloud, inCloud));
  });
  return result.mul(daylight(dot(frame.nadir, frame.sun)));
}

/** The part of the camera view that is inside the top of the clouds. */
const insideClouds = (altitude: Float): Float => smoothstep(CLOUD_TOP, CLOUD_TOP + 7000, altitude).oneMinus();

const altitudeOf = (parts: PlanetParts): Float => length(parts.frame.camera).sub(VENUS_AIR.ground).mul(1000);

/** The dark ground below the clouds. */
function createMaterial(parts: PlanetParts): NodeMaterial {
  const { tables, noise, craters, frame, pixelAngle } = parts;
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
    add(craters, 65536, 0.08);
    add(noise, 16384, 0.25);
    add(noise, 2048, 0.18);
    add(noise, 256, 0.14);
    add(noise, 32, 0.12);
    add(noise, 4, 0.12);

    const muSun = dot(n, frame.sun).toVar();
    const sunLight = transmittanceNode(tables!, float(VENUS_AIR.ground + 0.02), muSun);
    const sky = mix(HORIZON, ZENITH, 0.7).mul(daylight(muSun));
    const surface = GROUND_COLOR.mul(max(tone, 0.3)).mul(sunLight.mul(max(muSun, 0).mul(E / Math.PI)).add(sky));
    const altitude = altitudeOf(parts);
    const hidden = max(exp(distance.div(-VISIBILITY)).oneMinus(), smoothstep(40000, 50000, altitude));
    return vec4(mix(surface, lowSky(parts, altitude, direction), hidden), 1);
  })();
  return material;
}

/** The bright cloud tops with faint patterns. The map gives the patterns. */
function createClouds(parts: PlanetParts): NodeMaterial {
  const { map, frame } = parts;
  const deck = RADIUS + CLOUD_TOP;
  const material = new NodeMaterial();
  material.fragmentNode = Fn(() => {
    const view = positionLocal.sub(vec3(0, frame.height, 0));
    const direction = normalize(frame.meshToBody.mul(view)).toVar();
    const n = normalize(frame.meshToBody.mul(positionLocal.div(deck).add(vec3(0, 1, 0)))).toVar();
    const uv = sphereUv(n);
    const nv = clamp(dot(n, direction.negate()), 0, 1).toVar();
    const muSun = dot(n, frame.sun).toVar();
    const picture = map.sample(uv.uv).grad(uv.dx, uv.dy).rgb;
    const albedo = mix(picture.pow(1.6).mul(1.35), vec3(0.78, 0.7, 0.47), 0.15);
    const light = smoothstep(-0.18, 0.25, muSun).mul(max(muSun, 0).mul(0.6).add(0.4)).add(0.004);
    const top = albedo.mul(light).mul(nv.mul(0.25).add(0.75)).mul(1.35);
    const haze = HAZE_LIGHT.mul(smoothstep(-0.2, 0.3, muSun));
    const color = mix(haze, top, nv.pow(0.35));
    const altitude = altitudeOf(parts);
    const fog = lowSky(parts, altitude, direction, CLOUD_TOP);
    return vec4(mix(color, fog, insideClouds(altitude)), 1);
  })();
  return material;
}

/** The thin haze above the clouds, the fog inside them, and the orange sky below them. It has no Sun and no stars below the clouds. */
function createSky(parts: PlanetParts, toBody: ReturnType<typeof uniform<'mat4', Matrix4>>): NodeMaterial {
  const { frame } = parts;
  const deck = (RADIUS + CLOUD_TOP) / 1000;
  const material = new NodeMaterial();
  material.fragmentNode = Fn(() => {
    const direction = normalize(toBody.mul(vec4(positionLocal, 0)).xyz).toVar();
    const altitude = altitudeOf(parts).toVar();
    // The logarithmic depth buffer writes the depth in the fragment shader, so the GPU has no early depth test.
    If(altitude.greaterThan(CLOUD_TOP).and(sphereDistance(frame.camera, direction, deck - 0.5).lessThan(1e8)), () => {
      Discard();
    });
    const rise = dot(frame.nadir, direction).toVar();
    const inside = insideClouds(altitude).toVar();

    const along = max(dot(frame.camera, direction).negate(), 0);
    const nearest = normalize(frame.camera.add(direction.mul(along)));
    const closest = asin(clamp(rise, -1, 0)).cos().mul(length(frame.camera));
    const above = max(closest.sub(deck), 0);
    const thin = clamp(exp(above.div(-4.5)).mul(exp(max(rise, 0).mul(-14))), 0, 1).mul(0.92);
    const haze = HAZE_LIGHT.mul(smoothstep(-0.2, 0.3, dot(nearest, frame.sun)));

    const low = lowSky(parts, altitude, direction);
    const alpha = mix(thin, float(1), inside);
    return vec4(mix(haze.mul(thin), low, inside), alpha.oneMinus());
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

export const VENUS: PlanetDefinition = {
  id: 'venus', map: 'venus', tint: [228, 189, 127], air: VENUS_AIR, createMaterial,
  clouds: { altitude: CLOUD_TOP, createMaterial: createClouds },
  createSky,
  overcast: CLOUD_TOP,
};
