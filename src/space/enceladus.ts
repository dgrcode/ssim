/** The jets of water ice at the south pole of Enceladus. */
import { Vector3 } from 'three';
import { clamp, dot, exp, float, length, max, mix, smoothstep, texture3D, uniform, vec2, vec3 } from 'three/tsl';
import type { GameContext } from '../core/types';
import { cloudHorizon, TIGER_STRIPES } from './activity';
import { BODIES } from './bodies';
import type { PlanetParts } from './planets';
import { SUN_IRRADIANCE as E } from './shading';
import { sunBehindParent } from './parent-shine';
import { createVolume } from './volume';

const R = BODIES.enceladus.radius * 0.001;
const ICE_COLOR = vec3(0.82, 0.9, 1);
/** The longest step in game seconds for each frame of the motion in the jets, so that fast time makes no flicker. */
const FLOW_STEP = 0.5;

export function createEnceladusJets(parts: PlanetParts) {
  const { frame, noise, steps } = parts;
  const { heading, spacing, count, halfLength, top } = TIGER_STRIPES;
  const turn = (heading * Math.PI) / 180;
  const flow = uniform(0);
  /** The directions along and across the stripes in the body-fixed frame. */
  const run = vec2(Math.cos(turn), -Math.sin(turn));
  const side = vec2(Math.sin(turn), Math.cos(turn));
  const first = (-(count - 1) / 2) * spacing;
  const volume = createVolume({
    name: 'enceladus jets',
    frame,
    ground: R,
    center: new Vector3(0, -(R + top * 0.35), 0),
    axis: new Vector3(0, -1, 0),
    across: top * 0.75,
    along: top * 0.68,
    steps: Math.max(8, Math.round(steps * 0.6)),
    horizon: (cameraDistance) => cloudHorizon(R, cameraDistance, halfLength * 2, () => top * 0.8),
    density(point) {
      const distance = length(point);
      const h = max(distance.sub(R), 0).toVar();
      const south = smoothstep(0.2, 0.7, point.y.div(distance).negate());
      // The place on the ground straight below the point.
      const ground = point.xz.div(distance).mul(R);
      const u = dot(ground, run).toVar();
      const v = dot(ground, side).toVar();
      const stripe = clamp(v.sub(first).div(spacing).add(0.5).floor(), 0, count - 1);
      const width = h.mul(0.14).add(2.5);
      const curtain = exp(v.sub(stripe.mul(spacing).add(first)).div(width).pow(2).negate());
      const window = smoothstep(h.mul(0.3).add(halfLength + 12), halfLength * 0.6, u.abs());
      const grain = texture3D(noise, vec3(u.add(h.mul(u).mul(-0.002)).div(26), stripe.mul(0.29), h.div(320).sub(flow))).level(float(0)).a;
      // The single jets mix into one plume high above the ground.
      const jets = mix(smoothstep(0.45, 0.72, grain).mul(5).add(0.08), float(0.8), smoothstep(30, 220, h));
      const near = curtain.mul(window).mul(jets).mul(float(3).div(width)).mul(exp(h.div(-120))).mul(1.6);
      const radius = h.mul(0.45).add(55);
      const halo = exp(u.mul(u).add(v.mul(v)).div(radius.mul(radius)).negate()).mul(exp(h.div(-150))).mul(float(14).div(radius));
      return near.add(halo).mul(south).mul(smoothstep(top, top * 0.6, h)).div(40);
    },
    color(column, light, direction) {
      // Fine ice grains scatter much more light forward than back.
      const mu = dot(direction, frame.sun);
      const forward = float(0.36).div(float(1.64).sub(mu.mul(1.6)).pow(1.5)).mul(0.16);
      // A dense part of the cloud scatters no more light than a white surface.
      const lit = float(1).sub(exp(light.mul(-0.55))).mul(light.div(max(column, 1e-4)).mul(0.2).add(0.8));
      return { radiance: ICE_COLOR.mul(lit.mul(forward.add(0.12)).mul(E * 0.14)), cover: exp(column.mul(-0.05)).oneMinus() };
    },
  });
  let last = 0;
  return {
    meshes: volume.meshes,
    update(ctx: GameContext) {
      const { time } = ctx.state;
      flow.value = (flow.value + Math.min(Math.abs(time - last), FLOW_STEP) * 0.0015) % 64;
      last = time;
      volume.sunlight.value = sunBehindParent(ctx.ephemeris, 'enceladus', time);
      volume.update(ctx);
    },
  };
}
