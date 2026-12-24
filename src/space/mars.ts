import { Vector3, type Data3DTexture } from 'three';
import { clamp, dot, float, Fn, length, max, mix, normalize, positionLocal, smoothstep, texture3D, vec3, vec4 } from 'three/tsl';
import { NodeMaterial } from 'three/webgpu';
import { directionFromLatLon, SITES } from '../core/sites';
import type { AirModel } from './air';
import type { PlanetDefinition, PlanetParts } from './planets';
import { marchAtmosphere, sphereUv, SUN_IRRADIANCE as E, transmittanceNode, type Float, type Vec3 } from './shading';

const RADIUS = 3389500;

/** The thin air of Mars. Almost all light comes from red dust. The dust scatters blue light mostly forward, so the sky is blue near a low Sun. */
const MARS_AIR: AirModel = {
  ground: RADIUS / 1000,
  top: RADIUS / 1000 + 90,
  rayleigh: [0.07e-3, 0.16e-3, 0.4e-3],
  rayleighHeight: 11,
  mieScatter: [30e-3, 23e-3, 15e-3],
  mieExtinct: [31e-3, 26.5e-3, 22e-3],
  mieHeight: 11,
  mieG: [0.62, 0.68, 0.78],
  ozone: [0, 0, 0],
  ozoneCenter: 25,
  ozoneWidth: 15,
};

/** The mean color of the ground at the site, in linear RGB. See `MARS_COLORS` in `src/people/mars-terrain.ts`. */
const SITE_COLOR = vec3(0.36, 0.18, 0.09);

function createMaterial({ map, tables, noise, craters, frame, pixelAngle, steps }: PlanetParts): NodeMaterial {
  const site = SITES.mars!;
  const siteDirection = vec3(directionFromLatLon(site.latitude, site.longitude, new Vector3()));
  const material = new NodeMaterial();
  material.fragmentNode = Fn(() => {
    const view = positionLocal.sub(vec3(0, frame.height, 0));
    const distance = length(view).toVar();
    const direction = normalize(frame.meshToBody.mul(view)).toVar();
    const n = normalize(frame.meshToBody.mul(positionLocal.div(RADIUS).add(vec3(0, 1, 0)))).toVar();
    const uv = sphereUv(n);
    const nv = max(dot(n, direction.negate()), 0.02);
    const footprint = distance.mul(pixelAngle).div(nv.sqrt());
    const q = frame.detailOffset.add(frame.meshToBody.mul(positionLocal));

    let tone: Float = float(0);
    let gradient: Vec3 = vec3(0);
    const add = (source: Data3DTexture, period: number, slope: number, shade: number) => {
      const fade = clamp(float(period / 20).div(footprint), 0, 1);
      const sample = texture3D(source, q.div(period).add(period * 0.00013)).level(float(0));
      tone = tone.add(sample.a.mul(2).sub(1).mul(fade).mul(shade));
      gradient = gradient.add(sample.rgb.mul(2).sub(1).mul(fade).mul(slope));
    };
    add(craters, 65536, 0.08, 0.03);
    add(noise, 16384, 0.12, 0.12);
    add(craters, 8192, 0.06, 0.03);
    add(noise, 2048, 0.14, 0.1);
    add(noise, 256, 0.12, 0.1);
    add(noise, 32, 0.1, 0.1);
    add(noise, 4, 0.08, 0.12);

    const siteDistance = length(n.sub(siteDirection)).mul(RADIUS);
    const region = texture3D(noise, q.div(65536)).level(float(0)).a.sub(0.5);
    const atSite = smoothstep(25000, 95000, siteDistance.mul(region.mul(1.2).add(1))).oneMinus();
    const flat = smoothstep(site.flatRadius, site.flatRadius * 8, siteDistance).mul(0.8).add(0.2);
    const picture = map.sample(uv.uv).grad(uv.dx, uv.dy).rgb;
    // The map has more color than real pictures of Mars.
    const gray = dot(picture, vec3(0.4, 0.45, 0.15));
    const albedo = max(mix(mix(vec3(gray), picture, 0.78).mul(0.85), SITE_COLOR, atSite).mul(tone.add(1)), vec3(0));

    const rough = gradient.sub(n.mul(dot(gradient, n))).mul(flat);
    const normal = normalize(n.sub(rough));
    const sun = frame.sun;
    const muSun = dot(n, sun).toVar();
    const sunLight = transmittanceNode(tables!, float(MARS_AIR.ground + 0.02), muSun);
    const sky = vec3(0.075, 0.05, 0.033).mul(smoothstep(-0.12, 0.6, muSun)).add(vec3(0.0025, 0.0021, 0.0019));
    const surface = albedo.mul(sunLight.mul(max(dot(normal, sun), 0).div(Math.PI)).add(sky)).mul(E);
    const air = marchAtmosphere({
      tables: tables!, origin: frame.camera, direction, limit: distance.mul(0.001), sun, steps: Math.round(steps * 0.6), eclipse: float(1),
    });
    return vec4(air.light.mul(E).add(air.through.mul(surface)), 1);
  })();
  return material;
}

export const MARS: PlanetDefinition = { id: 'mars', map: 'mars', tint: [190, 104, 70], air: MARS_AIR, createMaterial };
