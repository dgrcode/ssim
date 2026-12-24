import { Vector3, type Data3DTexture } from 'three';
import { clamp, dot, float, Fn, length, max, mix, normalize, positionLocal, smoothstep, texture3D, vec3, vec4 } from 'three/tsl';
import { NodeMaterial } from 'three/webgpu';
import { directionFromLatLon, SITES } from '../core/sites';
import type { PlanetDefinition, PlanetParts } from './planets';
import { sphereUv, SUN_IRRADIANCE as E, type Float, type Vec3 } from './shading';

const RADIUS = 2439700;

/** The mean color of the ground at the site, in linear RGB. See `MERCURY_COLORS` in `src/people/mercury-terrain.ts`. */
const SITE_COLOR = vec3(0.15, 0.126, 0.103);

function createMaterial({ map, noise, craters, frame, pixelAngle }: PlanetParts): NodeMaterial {
  const site = SITES.mercury!;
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
    add(craters, 65536, 0.12, 0.04);
    add(craters, 16384, 0.13, 0.05);
    add(craters, 2048, 0.13, 0.06);
    add(craters, 256, 0.12, 0.07);
    add(noise, 32, 0.08, 0.08);
    add(craters, 8, 0.1, 0.1);
    add(noise, 2, 0.06, 0.12);

    const siteDistance = length(n.sub(siteDirection)).mul(RADIUS);
    const region = texture3D(noise, q.div(65536)).level(float(0)).a.sub(0.5);
    const atSite = smoothstep(15000, 70000, siteDistance.mul(region.mul(1.2).add(1))).oneMinus();
    const flat = smoothstep(site.flatRadius, site.flatRadius * 8, siteDistance).mul(0.8).add(0.2);
    // The map is a neutral gray. Real Mercury is darker and has a brown tone.
    const picture = map.sample(uv.uv).grad(uv.dx, uv.dy).rgb.mul(vec3(0.7, 0.62, 0.53));
    const albedo = max(mix(picture, SITE_COLOR, atSite).mul(tone.add(1)), vec3(0));

    const rough = gradient.sub(n.mul(dot(gradient, n))).mul(flat);
    const normal = normalize(n.sub(rough));
    const sun = frame.sun;
    const nl = max(dot(normal, sun), 0);
    const view0 = max(dot(normal, direction.negate()), 0.05);
    const horizon = clamp(dot(n, sun).mul(12).add(0.6), 0, 1);
    // Near the site, the light is the same as on the ground that a person walks on.
    const reflectance = mix(nl, nl.mul(2).div(nl.add(view0)), atSite.oneMinus().mul(0.5)).mul(horizon);
    return vec4(albedo.mul(reflectance.div(Math.PI).add(0.0015)).mul(E), 1);
  })();
  return material;
}

export const MERCURY: PlanetDefinition = { id: 'mercury', map: 'mercury', tint: [132, 131, 131], air: null, createMaterial };
