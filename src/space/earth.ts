import { Matrix3, Vector3, type Data3DTexture } from 'three';
import {
  clamp, cross, Discard, dot, float, Fn, If, length, max, mix, normalize, positionLocal, pow, reflect, smoothstep, texture, texture3D, uniform, vec3, vec4,
} from 'three/tsl';
import { NodeMaterial, type Node } from 'three/webgpu';
import { directionFromLatLon, SITES } from '../core/sites';
import { AIR, type AirTables } from './air';
import type { Textures } from './assets';
import type { BodyFrame } from './globe';
import { marchAtmosphere, sphereDistance, sphereUv, SUN_IRRADIANCE as E, sunVisibility, transmittanceNode, type Float, type Vec3 } from './shading';

const CLOUD_RADIUS = AIR.ground + 6;

/** The uniforms of Earth that are not in its body frame. */
export function createEarthUniforms() {
  return {
    /** The Moon relative to Earth in the body-fixed frame in km. */
    moon: uniform(new Vector3(384400, 0, 0)),
    sunRadius: uniform(0.00465),
    /** The sunlight fraction near the camera during a solar eclipse. */
    eclipse: uniform(1),
    /** The angle of one screen pixel in rad. */
    pixelAngle: uniform(0.001),
    /** The rotation from the world frame to the body-fixed frame. The sky dome uses it. */
    domeToBody: uniform(new Matrix3()),
  };
}

export type EarthUniforms = ReturnType<typeof createEarthUniforms>;

interface EarthParts {
  textures: Textures;
  tables: AirTables;
  noise: Data3DTexture;
  frame: BodyFrame;
  uniforms: EarthUniforms;
  steps: number;
}

/**
 * Fractal detail at a point of the surface coordinates, with each period faded out below the pixel size.
 * The shader samples the periods only where `visible` is true. Call this inside `Fn`.
 */
function detail(noise: Data3DTexture, q: Vec3, footprint: Float, visible: Node<'bool'>, periods: [number, number][]) {
  const value = float(0).toVar();
  const gradient = vec3(0).toVar();
  If(visible, () => {
    for (const [period, weight] of periods) {
      const fade = clamp(float(period / 16).div(footprint), 0, 1).mul(weight);
      const sample = texture3D(noise, q.div(period)).level(float(0));
      value.addAssign(sample.a.mul(2).sub(1).mul(fade));
      gradient.addAssign(sample.rgb.mul(2).sub(1).mul(fade));
    }
  });
  return { value, gradient };
}

/** The cover and the radiance per unit irradiance of the cloud layer at distance `t` km on the camera ray. */
function cloudLayer({ textures, tables, noise, frame, uniforms }: EarthParts, direction: Vec3, t: Float) {
  const point = frame.camera.add(direction.mul(t));
  const n = normalize(point);
  const map = sphereUv(n);
  const base = texture(textures.earthClouds, map.uv).grad(map.dx, map.dy).r;
  const relative = frame.nadir.mul(frame.height).add(direction.mul(t.mul(1000)));
  const footprint = t.mul(1000).mul(uniforms.pixelAngle).mul(3);
  const wisps = detail(noise, frame.detailOffset.add(relative), footprint, t.lessThan(150), [[65536, 0.5], [8192, 0.35], [2048, 0.15]]).value;
  const near = smoothstep(150, 20, t);
  const cover = clamp(base.pow(1.6).add(wisps.mul(near).mul(base.mul(1.4).add(0.03))), 0, 1);
  const muSun = dot(n, frame.sun);
  const sunLight = transmittanceNode(tables, float(CLOUD_RADIUS), muSun.add(0.02));
  const viewSun = max(dot(direction, frame.sun), 0);
  const below = length(frame.camera).lessThan(CLOUD_RADIUS).select(float(1), float(0));
  const shade = mix(float(1), float(1).sub(cover.mul(0.6)), below);
  const lit = sunLight
    .mul(max(muSun, 0).mul(0.75).add(smoothstep(-0.1, 0.3, muSun).mul(0.08)))
    .mul(shade)
    .add(sunLight.mul(pow(viewSun, 8).mul(below).mul(cover.oneMinus()).mul(0.3)))
    .add(vec3(0.45, 0.6, 0.9).mul(smoothstep(-0.15, 0.4, muSun).mul(0.03)))
    .add(0.0002)
    .mul(sunVisibility(point, uniforms.moon, float(1737.4), frame.sun, uniforms.sunRadius));
  const thickness = clamp(float(1).sub(dot(direction, n).abs()), 0, 1);
  return { distance: t, color: lit.toVar(), alpha: clamp(cover.mul(thickness.mul(0.3).add(0.95)), 0, 0.97).toVar() };
}

export function createEarthMaterial(parts: EarthParts): NodeMaterial {
  const { textures, tables, noise, frame, uniforms, steps } = parts;
  const site = SITES.earth!;
  const siteDirection = directionFromLatLon(site.latitude, site.longitude, new Vector3());
  const siteEast = new Vector3(0, 1, 0).cross(siteDirection).normalize();

  const material = new NodeMaterial();
  material.fragmentNode = Fn(() => {
    const view = positionLocal.sub(vec3(0, frame.height, 0));
    const distance = length(view).toVar();
    const direction = normalize(frame.meshToBody.mul(view)).toVar();
    const n = normalize(frame.meshToBody.mul(positionLocal.div(AIR.ground * 1000).add(vec3(0, 1, 0)))).toVar();
    const map = sphereUv(n);
    const sample = (t: Textures[keyof Textures]) => texture(t, map.uv).grad(map.dx, map.dy);

    const east = normalize(cross(vec3(0, 1, 0), n).add(vec3(1e-6, 0, 0)));
    const north = cross(n, east);
    const nv = max(dot(n, direction.negate()), 0.02);
    const footprint = distance.mul(uniforms.pixelAngle).div(nv.sqrt());
    const q = frame.detailOffset.add(frame.meshToBody.mul(positionLocal));
    const broad = detail(noise, q, footprint, footprint.lessThan(4000), [[65536, 0.5], [8192, 0.4]]);
    const fine = detail(noise, q, footprint, footprint.lessThan(100), [[1024, 0.3], [128, 0.25], [16, 0.2], [4, 0.15]]);
    const ground = { value: broad.value.add(fine.value), gradient: broad.gradient.add(fine.gradient) };
    const close = smoothstep(20000, 300000, frame.height).mul(0.8).oneMinus();

    const fromSite = n.sub(vec3(siteDirection)).mul(AIR.ground * 1000).toVar();
    const siteDistance = length(fromSite);
    const region = texture3D(noise, q.div(65536)).level(float(0)).a.sub(0.5).toVar();
    const atSite = smoothstep(25000, 95000, siteDistance.mul(region.mul(1.2).add(1))).oneMinus().toVar();
    const bay = texture3D(noise, q.div(16384)).level(float(0)).a.sub(0.5).mul(5000).add(region.mul(16000)).mul(smoothstep(8000, 40000, siteDistance));
    // See `coastline` in src/people/terrain-height.ts for the same coast near the site.
    const shore = float(site.flatRadius + 140).sub(dot(fromSite, vec3(siteEast))).add(bay).toVar();
    const coastWidth = max(footprint, 30);
    const siteWater = smoothstep(coastWidth.negate(), coastWidth, shore.negate());
    const water = mix(sample(textures.earthWater).r, siteWater, atSite).toVar();
    const patches = texture3D(noise, q.div(8192)).level(float(0)).a.mul(0.6).add(texture3D(noise, q.div(1024)).level(float(0)).a.mul(0.4));
    const grass = mix(vec3(0.24, 0.24, 0.085), vec3(0.12, 0.165, 0.045), smoothstep(0.35, 0.65, patches));
    const beach = mix(vec3(0.6, 0.48, 0.28), grass, smoothstep(180, 330, shore));
    const sea = mix(vec3(0.03, 0.16, 0.19), vec3(0.008, 0.045, 0.1), smoothstep(0, 900, shore.negate()));
    const land = mix(sample(textures.earthDay).rgb, mix(beach, sea, siteWater), atSite).mul(ground.value.mul(close).mul(mix(float(0.55), float(0.08), water)).add(1));
    const albedo = max(land, vec3(0)).toVar();

    const bump = sample(textures.earthNormal).rgb.mul(2).sub(1);
    const tangent = east.mul(bump.x).add(north.mul(bump.y)).mul(atSite.oneMinus().mul(water.oneMinus()).mul(1.5));
    const flat = smoothstep(site.flatRadius, site.flatRadius * 2, siteDistance).mul(0.8).add(0.2);
    const rough = ground.gradient.sub(n.mul(dot(ground.gradient, n))).mul(mix(float(0.25).mul(flat), float(0.08), water)).mul(close);
    const normal = normalize(n.add(tangent).sub(rough)).toVar();

    const sun = frame.sun;
    const muSun = dot(n, sun).toVar();
    const eclipse = sunVisibility(n.mul(AIR.ground), uniforms.moon, float(1737.4), sun, uniforms.sunRadius);
    const sunLight = transmittanceNode(tables, float(AIR.ground + 0.02), muSun).mul(eclipse).toVar();

    const shadowPoint = normalize(n.mul(AIR.ground).add(sun.mul(float(6).div(max(muSun, 0.15)))));
    const shadowMap = sphereUv(shadowPoint);
    const shadow = texture(textures.earthClouds, shadowMap.uv).grad(shadowMap.dx, shadowMap.dy).r.mul(0.65).oneMinus();

    const daylight = smoothstep(-0.1, 0.2, muSun).mul(0.035).add(smoothstep(0.1, 0.7, muSun).mul(0.015)).add(smoothstep(-0.3, 0, muSun).mul(0.006));
    const sky = vec3(0.45, 0.65, 1).mul(daylight).mul(eclipse).add(vec3(0.012, 0.016, 0.026).mul(smoothstep(2000, 150000, frame.height).oneMinus().mul(0.9).add(0.1)));
    const direct = sunLight.mul(max(dot(normal, sun), 0).mul(shadow).div(Math.PI));
    const surface = albedo.mul(direct.add(sky)).mul(E).toVar();

    const half = normalize(sun.sub(direction));
    const nh = max(dot(normal, half), 0);
    const a2 = 0.022;
    const d = float(a2).div(pow(nh.mul(nh).mul(a2 - 1).add(1), 2).mul(Math.PI));
    const fresnel = (cosine: Float) => pow(cosine.oneMinus(), 5).mul(0.98).add(0.02);
    const glint = sunLight.mul(d.mul(fresnel(max(dot(half, direction.negate()), 0))).div(nv.add(0.1).mul(4))).mul(shadow);
    const reflected = max(dot(reflect(direction, normal), n), 0);
    const mirror = mix(vec3(0.16, 0.22, 0.3), vec3(0.04, 0.1, 0.25), reflected).mul(smoothstep(-0.1, 0.4, muSun)).mul(fresnel(max(dot(normal, direction.negate()), 0)));
    surface.addAssign(glint.add(mirror.mul(eclipse)).mul(water).mul(E));

    const lights = max(sample(textures.earthNight).rgb.sub(0.012), vec3(0));
    const high = smoothstep(2000, 100000, frame.height).mul(0.9).add(0.1);
    surface.addAssign(lights.mul(vec3(1.5, 1.2, 0.85)).mul(smoothstep(-0.12, 0.08, muSun).oneMinus()).mul(high).mul(atSite.oneMinus()));

    const cloudDistance = sphereDistance(frame.camera, direction, CLOUD_RADIUS);
    const layer = cloudLayer(parts, direction, cloudDistance.lessThan(1e8).select(cloudDistance, float(0)));
    const hit = cloudDistance.lessThan(distance.mul(0.001));
    const air = marchAtmosphere({
      tables, origin: frame.camera, direction, limit: distance.mul(0.001), sun, steps: Math.round(steps * 0.6),
      eclipse: uniforms.eclipse,
      layer: { distance: cloudDistance, color: layer.color, alpha: hit.select(layer.alpha, float(0)) },
    });
    return vec4(air.light.mul(E).add(air.through.mul(surface)), 1);
  })();
  return material;
}

/** The atmosphere and clouds for the rays that do not hit the ground. The result is radiance and the fraction that the background keeps. */
export function createSkyMaterial(parts: EarthParts): NodeMaterial {
  const { tables, frame, uniforms, steps } = parts;
  const material = new NodeMaterial();
  material.fragmentNode = Fn(() => {
    const direction = normalize(uniforms.domeToBody.mul(positionLocal)).toVar();
    // The logarithmic depth buffer writes the depth in the fragment shader, so the GPU has no early depth test.
    If(sphereDistance(frame.camera, direction, AIR.ground - 1).lessThan(1e8), () => {
      Discard();
    });
    const cloudDistance = sphereDistance(frame.camera, direction, CLOUD_RADIUS);
    const ground = sphereDistance(frame.camera, direction, AIR.ground - 0.01);
    const layer = cloudLayer(parts, direction, cloudDistance.lessThan(1e8).select(cloudDistance, float(0)));
    const hit = cloudDistance.lessThan(1e8);
    const air = marchAtmosphere({
      tables, origin: frame.camera, direction, limit: ground, sun: frame.sun, steps,
      eclipse: uniforms.eclipse,
      layer: { distance: cloudDistance, color: layer.color, alpha: hit.select(layer.alpha, float(0)) },
    });
    return vec4(air.light.mul(E), dot(air.through, vec3(1 / 3)));
  })();
  return material;
}
