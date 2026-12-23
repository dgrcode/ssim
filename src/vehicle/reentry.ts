/** The glow of hot gas around the ship during a reentry. */
import { AdditiveBlending, Group, Mesh, Quaternion, Vector3 } from 'three';
import { MeshBasicNodeMaterial } from 'three/webgpu';
import { abs, dot, max, mix, mx_noise_float, normalLocal, normalView, positionLocal, positionViewDirection, pow, smoothstep, uniform, vec3 } from 'three/tsl';
import { SHIP_HEIGHT } from '../core/sites';
import { lathe } from './geometry';
import { HULL_RADIUS as R, NOSE_BASE, shipRadiusAt } from './logic';
import { createPlume } from './plumes';

export function createReentry() {
  const flow = uniform(new Vector3(0, 0, 1));
  const strength = uniform(0);
  const time = uniform(0);

  /** A shell at the distance `gap` in m from the hull. */
  const shell = (gap: number) => {
    const profile: [number, number][] = [[0.001, -0.3 - gap], [R * 0.8, -0.2 - gap], [R + gap, 0.3], [R + gap, 18], [R + gap, NOSE_BASE - 1]];
    for (let y = NOSE_BASE; y < SHIP_HEIGHT; y += 1) profile.push([shipRadiusAt(y) + gap, y]);
    profile.push([gap + 0.25, SHIP_HEIGHT + gap * 0.6], [0.001, SHIP_HEIGHT + gap]);
    return lathe(profile, SHIP_HEIGHT, 64);
  };

  const along = dot(positionLocal, flow);
  /** Noise that is long in the direction of the flow and moves against it. */
  const streak = (scale: number, speed: number) =>
    mx_noise_float(positionLocal.sub(flow.mul(along.mul(0.9))).mul(scale).add(flow.mul(time.mul(speed))).add(vec3(scale)));
  const turbulence = streak(1.1, 22).add(streak(2.9, 37).mul(0.55));
  const flicker = mx_noise_float(vec3(time.mul(9), positionLocal.y.mul(0.11), 0)).mul(0.25).add(1);
  const windward = max(dot(normalLocal, flow), 0);
  const rim = abs(dot(normalView, positionViewDirection)).oneMinus();

  const glowMaterial = (color: any, alpha: any) => {
    const material = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: AdditiveBlending });
    material.colorNode = color;
    material.opacityNode = alpha.mul(strength).mul(flicker);
    return material;
  };

  const lines = smoothstep(-0.25, 0.85, turbulence);
  const front = pow(windward, 5);
  const skin = new Mesh(shell(0.12), glowMaterial(
    mix(mix(vec3(0.9, 0.12, 0.02), vec3(1, 0.45, 0.1), smoothstep(0.15, 0.8, windward)), vec3(1, 0.85, 0.65), front.mul(lines)).mul(2.6),
    pow(windward, 1.5).mul(lines.mul(0.75).add(0.08)).add(pow(rim, 3).mul(windward.add(0.1)).mul(0.5)),
  ));
  const layer = new Mesh(shell(1.5), glowMaterial(
    mix(vec3(0.75, 0.12, 0.55), vec3(1, 0.5, 0.25), smoothstep(0.3, 1, windward)),
    pow(rim, 1.6).mul(smoothstep(0, 0.12, rim.oneMinus())).mul(windward.add(0.12)).mul(turbulence.mul(0.4).add(0.8)).mul(1.8),
  ));
  skin.renderOrder = layer.renderOrder = 12;

  const trail = createPlume(0xff8a4a, 0x8a2f8a);
  const pivot = new Group();
  pivot.add(trail.mesh);
  const group = new Group();
  group.add(skin, layer, pivot);
  group.visible = false;

  const down = new Vector3(0, -1, 0);
  const rotation = new Quaternion();
  return {
    group,
    /** `velocity` is the direction of motion through the air in ship local axes. `intensity` is from 0 to 1. */
    set(velocity: Vector3, intensity: number, seconds: number): void {
      group.visible = intensity > 0.005;
      flow.value.copy(velocity).normalize();
      strength.value = intensity;
      time.value = seconds % 100;
      pivot.position.set(0, SHIP_HEIGHT * 0.45, 0);
      pivot.quaternion.copy(rotation.setFromUnitVectors(down, flow.value.clone().negate()));
      trail.set({ radius: 5.5, endRadius: 9, length: 50 + 130 * intensity, intensity: intensity * 0.28, diamonds: 0, spacing: 1 }, seconds);
    },
  };
}
