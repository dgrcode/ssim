import { Vector3, Vector4 } from 'three';
import { diffuseColor, float, Fn, Loop, materialEmissive, max, normalize, normalWorld, positionWorld, smoothstep, uniform, uniformArray, vec4 } from 'three/tsl';
import type { MeshStandardNodeMaterial, Node } from 'three/webgpu';
import { headlightShadow } from './lampShadow';
import { terrainShade } from './terrainShade';

/** A lamp at a site. The position is on the map of the site. */
export interface Lamp {
  position: Vector3;
  /** Unit vector. */
  direction: Vector3;
  /** 0 when the lamp is off. */
  power: number;
  /** The distance in m at which the light has half of its power. */
  reach: number;
  /**
   * The strength of the shadows of this lamp, from 0 to 1. `undefined` or 0 means no shadows. Only the first lamp
   * with a value above 0 has shadows. See `headlightShadow`.
   */
  shadow?: number;
}

/** The largest number of moving lamps, and of fixed lamps of a site, that give light at the same time. */
export const MAX_LAMPS = 8;

const spots = Array.from({ length: MAX_LAMPS * 2 }, () => new Vector4());
const beams = Array.from({ length: MAX_LAMPS * 2 }, () => new Vector4());
const spotNodes = uniformArray(spots, 'vec4');
const beamNodes = uniformArray(beams, 'vec4');
const count = uniform(0, 'int');
/** The index of the lamp with shadows, or -1. */
const shaded = uniform(-1, 'int');

let moving: readonly Lamp[] = [];
let fixed: readonly Lamp[] = [];
/** The center of the ground around the player, on the map of the site. */
let center = { x: 0, z: 0 };

function apply(): void {
  const lit = [moving, fixed].flatMap((lamps) => lamps.filter((lamp) => lamp.power > 0.001).slice(0, MAX_LAMPS));
  lit.forEach(({ position, direction, power, reach }, i) => {
    spots[i]!.set(position.x - center.x, position.y, position.z - center.z, power);
    beams[i]!.set(direction.x, direction.y, direction.z, reach);
  });
  count.value = lit.length;
  const slot = lit.findIndex((lamp) => (lamp.shadow ?? 0) > 0);
  shaded.value = slot;
  const lamp = lit[slot];
  headlightShadow.weight.value = lamp?.shadow ?? 0;
  if (lamp) headlightShadow.place(new Vector3(lamp.position.x - center.x, lamp.position.y, lamp.position.z - center.z), lamp.direction);
}

/** Sets the moving lamps, of the quad and of the helmets. The first `MAX_LAMPS` lamps with power apply. */
export function setLamps(lamps: readonly Lamp[]): void {
  moving = lamps;
  apply();
}

/** Sets the fixed lamps of a site. The first `MAX_LAMPS` lamps with power apply. */
export function setSiteLamps(lamps: readonly Lamp[]): void {
  fixed = lamps;
  apply();
}

/** Tells the lamps where the ground has its center. See `terrainShade.toSite`. */
export function setLampCenter(place: { x: number; z: number }): void {
  center = place;
  apply();
}

/** The light of all lamps at a surface point, for a position and a unit normal in the frame of the ground. */
export function lampLight(point: Node<'vec3'>, normal: Node<'vec3'>): Node<'float'> {
  return Fn(() => {
    const sum = float(0).toVar();
    const at = point.toVar();
    const facing = normal.toVar();
    const reached = headlightShadow.factor(at, facing).toVar();
    Loop({ start: 0, end: count, type: 'int' }, ({ i }) => {
      const spot = spotNodes.element(i) as unknown as Node<'vec4'>;
      const beam = beamNodes.element(i) as unknown as Node<'vec4'>;
      const ray = at.sub(spot.xyz).toVar();
      const distance = max(ray.length(), 0.4).toVar();
      const away = normalize(ray).toVar();
      const inside = away.dot(beam.xyz);
      const cone = smoothstep(0.8, 0.97, inside).mul(0.8).add(smoothstep(0.35, 0.9, inside).mul(0.2));
      const slant = max(facing.dot(away).negate(), 0).mul(0.8).add(0.2);
      sum.addAssign(spot.w.mul(cone).mul(slant).div(distance.div(beam.w).pow(2).add(1)).mul(i.equal(shaded).select(reached, float(1))));
    });
    return sum;
  })();
}

/** The light of all lamps at the current point of any mesh. */
export const lampLightHere = lampLight(
  (terrainShade.toSite.mul(vec4(positionWorld, 1)) as unknown as Node<'vec4'>).xyz,
  (terrainShade.toSite.mul(vec4(normalWorld, 0)) as unknown as Node<'vec4'>).xyz.normalize(),
);

/** Adds the light of the lamps to a material that has no `emissiveNode`. */
export function lightWithLamps<T extends MeshStandardNodeMaterial>(material: T): T {
  material.emissiveNode = materialEmissive.add(diffuseColor.rgb.mul(lampLightHere));
  return material;
}
