/** The globes of the moons without air and of Pluto. They share one material design and one mesh. `MOON_LOOKS` gives the differences. */
import { Color, type Data3DTexture, type Mesh, SRGBColorSpace, Vector3 } from 'three';
import { clamp, dot, float, Fn, length, max, mix, normalize, positionLocal, smoothstep, texture3D, uniform, vec3, vec4 } from 'three/tsl';
import { NodeMaterial } from 'three/webgpu';
import { groundCenter } from '../core/groundCenter';
import { MOON_IDS, MOON_LOOKS, type MoonId } from '../core/moons';
import type { GameContext } from '../core/types';
import { SITES } from '../core/sites';
import { BODIES } from './bodies';
import { toBodyKm } from './globe';
import { createEnceladusJets } from './enceladus';
import { createIoPlumes, ioGlow } from './io';
import type { PlanetDefinition, PlanetParts } from './planets';
import { createPlutoHaze } from './pluto';
import { sphereUv, SUN_IRRADIANCE as E, sunVisibility, type Float, type Vec3 } from './shading';
import { SURROUNDINGS } from './surroundings';
import { createTritonGeysers, geyserShadow } from './triton';

/** A color in sRGB from 0 to 255, as linear RGB. */
const linear = ([r, g, b]: readonly [number, number, number]) => {
  const color = new Color().setRGB(r / 255, g / 255, b / 255, SRGBColorSpace);
  return new Vector3(color.r, color.g, color.b);
};

/** What moves above the ground of a body: plumes, jets, and haze. */
const ACTIVITY: Partial<Record<MoonId, (parts: PlanetParts) => { meshes: Mesh[]; update(ctx: GameContext): void }>> = {
  io: createIoPlumes,
  enceladus: createEnceladusJets,
  triton: createTritonGeysers,
  pluto: createPlutoHaze,
};

/** The light that the planet of a moon reflects to its night side is stronger than in reality, so that it is visible. */
const PLANETSHINE = 1.5;

function smallBody(id: MoonId): PlanetDefinition {
  const look = MOON_LOOKS[id];
  const { radius, parent } = BODIES[id];
  const planet = BODIES[parent!];
  const lightsNight = BODIES[id].kind === 'moon';
  /** The parent body relative to this body, in the body-fixed frame in km. */
  const toParent = uniform(new Vector3(1e9, 0, 0));
  const sunRadius = uniform(0.00465);
  const hasMap = uniform(0);

  function createMaterial({ map, noise, craters, frame, pixelAngle }: PlanetParts): NodeMaterial {
    const siteDirection = groundCenter(id);
    const color = uniform(linear(look.color));
    const second = uniform(linear(look.second));
    const cratered = uniform(look.craters);
    // A map shows the real craters and regions.
    const invented = hasMap.oneMinus();
    const patches = uniform(look.patches);
    // Iapetus has a dark leading side.
    const leading = uniform(id === 'iapetus' ? 1 : 0);
    const size = uniform(radius);
    const material = new NodeMaterial();
    material.fragmentNode = Fn(() => {
      const local = positionLocal.mul(size);
      const view = local.sub(vec3(0, frame.height, 0));
      const distance = length(view).toVar();
      const direction = normalize(frame.meshToBody.mul(view)).toVar();
      const n = normalize(frame.meshToBody.mul(positionLocal.add(vec3(0, 1, 0)))).toVar();
      const uv = sphereUv(n);
      const nv = max(dot(n, direction.negate()), 0.02);
      const footprint = distance.mul(pixelAngle).div(nv.sqrt()).toVar();
      const q = frame.detailOffset.add(frame.meshToBody.mul(local));

      let tone: Float = float(0);
      let gradient: Vec3 = vec3(0);
      const add = (source: Data3DTexture, period: number, slope: number, shade: number) => {
        const fade = clamp(float(period / 20).div(footprint), 0, 1);
        const sample = texture3D(source, q.div(period).add(period * 0.00013)).level(float(0));
        tone = tone.add(sample.a.mul(2).sub(1).mul(fade).mul(shade));
        gradient = gradient.add(sample.rgb.mul(2).sub(1).mul(fade).mul(slope));
      };
      add(craters, 16384, 0.13, 0.04);
      add(craters, 2048, 0.13, 0.05);
      add(craters, 256, 0.12, 0.07);
      add(noise, 32, 0.08, 0.08);
      add(craters, 8, 0.1, 0.1);
      add(noise, 2, 0.06, 0.12);

      // Craters and regions with the size of the body. They are fixed to the sphere.
      const large = texture3D(craters, n.mul(1.3).add(0.21)).level(float(0));
      const middle = texture3D(craters, n.mul(4.3).add(0.57)).level(float(0));
      const small = texture3D(craters, n.mul(15).add(0.83)).level(float(0));
      const region = texture3D(noise, n.mul(0.9).add(0.37)).level(float(0)).a.add(texture3D(noise, n.mul(3.1)).level(float(0)).a.mul(0.5));
      const spot = smoothstep(0.55, -0.15, region.add(0.6).sub(patches)).mul(smoothstep(0, 0.2, patches));
      const dark = smoothstep(-0.25, 0.25, n.z.add(region.mul(0.25))).mul(leading);
      const pattern = mix(color, second, max(spot.mul(leading.oneMinus()), dark));
      const relief = large.a.mul(0.12).add(middle.a.mul(0.08)).add(small.a.mul(0.05)).mul(cratered).mul(invented);
      const painted = pattern.mul(relief.add(1));
      const picture = mix(painted, map.sample(uv.uv).grad(uv.dx, uv.dy).rgb, hasMap);
      gradient = gradient.add(large.rgb.mul(2).sub(1).mul(0.3).add(middle.rgb.mul(2).sub(1).mul(0.22)).add(small.rgb.mul(2).sub(1).mul(0.12)).mul(cratered).mul(invented));

      const siteDistance = length(n.sub(siteDirection)).mul(size);
      // Near the site, the globe has the mean color of the ground that a person walks on.
      const atSite = smoothstep(size.mul(0.006).min(15000), size.mul(0.03).min(70000), siteDistance).oneMinus();
      const site = SITES[id]!;
      const flat = smoothstep(site.flatRadius, site.flatRadius * 8, siteDistance).mul(0.8).add(0.2);
      const albedo = max(mix(picture, color, atSite).mul(tone.add(1)), vec3(0));

      const rough = gradient.sub(n.mul(dot(gradient, n))).mul(flat);
      const normal = normalize(n.sub(rough));
      const sun = frame.sun;
      const nl = max(dot(normal, sun), 0);
      const view0 = max(dot(normal, direction.negate()), 0.05);
      const horizon = clamp(dot(n, sun).mul(12).add(0.6), 0, 1);
      const reflectance = mix(nl, nl.mul(2).div(nl.add(view0)), atSite.oneMinus().mul(0.5)).mul(horizon);
      const point = n.mul(size.div(1000));
      let lit: Float = lightsNight ? sunVisibility(point, toParent, float(planet.radius / 1000), sun, sunRadius) : float(1);
      if (id === 'triton') lit = lit.mul(geyserShadow(noise, n, sun).oneMinus());
      let light: Vec3 = vec3(reflectance.mul(lit).div(Math.PI).add(0.0015));
      if (lightsNight) {
        const up = normalize(toParent.sub(point));
        const away = length(toParent);
        const phase = dot(up, sun).mul(-0.5).add(0.5);
        const shine = float(planet.radius / 1000).div(away).pow(2).mul(PLANETSHINE);
        light = light.add(vec3(...SURROUNDINGS[parent as keyof typeof SURROUNDINGS].albedo).mul(phase.mul(max(dot(normal, up), 0)).mul(shine)));
      }
      const shaded = albedo.mul(light).mul(E);
      return vec4(id === 'io' ? shaded.add(ioGlow(noise, n, footprint)) : shaded, 1);
    })();
    return material;
  }

  const offset = new Vector3();
  return {
    id,
    map: id,
    tint: look.color,
    maps: look.mapped ? ['1k', '4k'] : null,
    air: null,
    sharedMesh: true,
    createMaterial,
    createExtras(parts, ctx) {
      const activity = ACTIVITY[id]?.(parts);
      return {
        meshes: activity?.meshes ?? [],
        update() {
          sunRadius.value = parts.sunRadius.value;
          hasMap.value = (parts.map.value.image as { width: number }).width > 1 ? 1 : 0;
          if (lightsNight) toBodyKm(parts.frame, ctx.ephemeris.position(parent!, ctx.state.time, offset), toParent.value);
          activity?.update(ctx);
        },
      };
    },
  };
}

/** The bodies of `MOON_LOOKS` that have no atmosphere definition of their own. */
export const SMALL_BODIES: readonly PlanetDefinition[] = MOON_IDS.filter((id) => id !== 'titan').map(smallBody);
