/** The volcanoes of Io: the plumes above the vents, and the glow of the hot lava. */
import type { Data3DTexture } from 'three';
import { clamp, exp, float, length, max, mix, normalize, smoothstep, texture3D, uniform, vec3 } from 'three/tsl';
import type { GameContext } from '../core/types';
import { cloudHorizon, directionOf, IO_HOT_SPOTS, IO_PLUMES, plumeReach, plumeTop, type Plume } from './activity';
import { BODIES } from './bodies';
import type { PlanetParts } from './planets';
import { SUN_IRRADIANCE as E, type Float, type Vec3 } from './shading';
import { sunBehindParent } from './parent-shine';
import { createVolume } from './volume';

const R = BODIES.io.radius * 0.001;
/** The color of the sunlight that the fine grains scatter. */
const PLUME_COLOR = vec3(0.5, 0.67, 1);
const LAVA = vec3(1, 0.26, 0.04);
/** The longest step in game seconds for each frame of the motion in the plumes, so that fast time makes no flicker. */
const FLOW_STEP = 0.5;

/** The glow of the lava at the surface direction `n`. `footprint` is the size of a pixel on the ground in m. */
export function ioGlow(noise: Data3DTexture, n: Vec3, footprint: Float): Vec3 {
  const km = footprint.mul(0.001);
  const crust = texture3D(noise, n.mul(95)).level(float(0)).a.mul(1.8).add(0.1);
  let glow: Float = float(0);
  for (const spot of IO_HOT_SPOTS) {
    const away = length(n.sub(vec3(directionOf(spot)))).mul(R);
    // A spot that is smaller than a pixel becomes one pixel wide and weaker.
    const width = max(km.mul(1.2), spot.radius);
    const weaker = float(spot.radius).div(width).pow(2);
    const disc = exp(away.div(width).pow(2).mul(-2));
    const edge = exp(away.div(width).sub(0.8).div(0.22).pow(2).negate()).add(disc.mul(0.12));
    const shape = spot.lake ? mix(disc.mul(0.5), edge, clamp(float(spot.radius / 2).div(km), 0, 1)) : disc;
    glow = glow.add(shape.mul(weaker).mul(spot.glow));
  }
  return LAVA.mul(glow.mul(crust));
}

function createPlume(plume: Plume, parts: PlanetParts, flow: ReturnType<typeof uniform<'float', number>>) {
  const { frame, noise, steps } = parts;
  const H = plume.height;
  const vent = directionOf(plume);
  const axis = uniform(vent);
  const reach = plumeReach(H);
  const phase = uniform(plume.latitude * 0.013);
  const volume = createVolume({
    name: `io ${plume.name} plume`,
    frame,
    ground: R,
    center: vent.clone().multiplyScalar(R),
    axis: vent,
    across: reach * 1.15,
    along: H * 1.3,
    steps: Math.max(8, Math.round(steps * 0.65)),
    horizon: (cameraDistance) => cloudHorizon(R, cameraDistance, reach, (away) => plumeTop(H, away)),
    density(point) {
      const distance = length(point);
      const z = max(distance.sub(R), 0);
      const out = point.div(distance).sub(axis);
      const r = length(out).mul(R);
      // The top of all ballistic paths.
      const top = float(H).sub(r.mul(r).div(4 * H));
      const width = r.mul(0.05).add(H * 0.09);
      const shell = exp(z.sub(top).div(width).pow(2).negate());
      const spread = float(H).div(r.add(0.3 * H));
      const inside = smoothstep(top.add(width), top.sub(width), z).mul(0.13);
      const core = exp(r.div(z.mul(0.14).add(0.04 * H)).pow(2).negate()).mul(smoothstep(H, 0.3 * H, z)).mul(1.4);
      const around = normalize(out.add(vec3(1e-6, 0, 0)));
      const grain = texture3D(noise, around.mul(2.2).add(r.div(H).mul(0.22).add(z.div(H).mul(0.2)).sub(flow).add(phase))).level(float(0)).a;
      // Near the axis, the direction around the vent changes too fast for the noise.
      const streaks = mix(float(1), grain.mul(1.5).add(0.25), smoothstep(0, H * 0.35, r));
      const edge = smoothstep(reach * 1.05, reach * 0.75, r).mul(smoothstep(0, H * 0.03, z.add(H * 0.01)));
      return shell.add(inside).mul(spread).add(core).mul(streaks).mul(edge).div(H);
    },
    color(column, light, direction) {
      // The grains scatter more light forward.
      const mu = direction.dot(frame.sun);
      const forward = float(0.51).div(float(1.49).sub(mu.mul(1.4)).pow(1.5)).mul(0.12);
      const radiance = PLUME_COLOR.mul(light.mul(forward.add(0.8)).mul(E * 0.055));
      return { radiance, cover: exp(column.mul(-0.12)).oneMinus() };
    },
  });
  return volume;
}

export function createIoPlumes(parts: PlanetParts) {
  const flow = uniform(0);
  const plumes = IO_PLUMES.map((plume) => createPlume(plume, parts, flow));
  let last = 0;
  return {
    meshes: plumes.flatMap(({ meshes }) => meshes),
    update(ctx: GameContext) {
      const { time } = ctx.state;
      flow.value = (flow.value + Math.min(Math.abs(time - last), FLOW_STEP) * 0.004) % 64;
      last = time;
      const sunlight = sunBehindParent(ctx.ephemeris, 'io', time);
      for (const plume of plumes) {
        plume.sunlight.value = sunlight;
        plume.update(ctx);
      }
    },
  };
}

