import { BackSide, Color, DoubleSide, Vector3, type Texture } from 'three';
import { MeshBasicNodeMaterial, MeshStandardNodeMaterial, type Node } from 'three/webgpu';
import {
  attribute, color, Fn, If, float, mix, mx_cell_noise_float, mx_noise_vec3, normalView, normalViewGeometry, normalWorld, positionView, positionViewDirection, reflect, smoothstep, step, texture, uniform, vec3, vertexColor,
} from 'three/tsl';
import { lampLightHere } from '../core/lamps';

/**
 * Light that the people and terrain materials add without scene lights.
 * `studio` is 1 on the crew selection stage, where scene lights must have no effect.
 * `fill` is a weak light for sites on the night side.
 * `fillFrom` is the unit direction to the source of that light in the render frame.
 * `lamps` is 1 when the lamps on the helmets are on.
 * `air` is 1 where the sky is blue and 0 where it is black. The visors reflect it.
 */
export const lighting = { studio: uniform(0), gain: uniform(1), fill: uniform(0), fillFrom: uniform(new Vector3(0, 1, 0)), air: uniform(1), lamps: uniform(0) };

const viewNormal = normalView.normalize();
const key = viewNormal.dot(vec3(0.45, 0.55, 0.7).normalize()).max(0);
const side = viewNormal.dot(vec3(-0.75, 0.15, 0.45).normalize()).max(0);
const rim = float(1).sub(viewNormal.dot(positionViewDirection).abs()).pow(3).mul(0.35);
const studioLight = viewNormal.y.mul(0.1).add(0.3).add(key.mul(0.68)).add(side.mul(0.22)).add(rim).mul(lighting.gain);

/** The weak light on a surface. The sides that point away from its source are darker. */
const fillLight = lighting.fill.mul(normalWorld.normalize().dot(lighting.fillFrom).mul(0.5).add(0.5).pow(1.5).mul(0.85).add(0.15));

/** Makes a lit material whose base color also obeys `lighting`. */
export function litMaterial(base: Node<'vec3'>, roughness: Node<'float'>) {
  const material = new MeshStandardNodeMaterial();
  material.colorNode = base.mul(float(1).sub(lighting.studio));
  material.emissiveNode = base.mul(studioLight.mul(lighting.studio).add(fillLight).add(lampLightHere));
  material.roughnessNode = roughness;
  material.metalness = 0;
  return material;
}

/** `paint.ts` has the values that a part adds to its roughness. */
const packedRough = attribute<'float'>('aRough', 'float');
const kind = packedRough.floor();
const painted = step(0.5, kind);
const isSkin = painted.mul(float(1).sub(step(1.5, kind)));
const place = attribute<'vec3'>('position', 'vec3');

const nearCamera = smoothstep(9, 2.5, positionView.z.negate()).mul(painted);

/** Each brush stroke is a cell with bent edges. It has one random value for each axis, from -0.5 to 0.5. The strokes fade out far from the camera. */
const strokes = (size: number, bend: number) => Fn(() => {
  const value = vec3(0).toVar();
  If(nearCamera.greaterThan(0.001), () => {
    const slanted = vec3(place.x.add(place.y.mul(0.45)), place.y.sub(place.x.mul(0.35)).mul(0.5), place.z);
    const cell = slanted.mul(size).add(mx_noise_vec3(place.mul(size * 0.55)).mul(bend));
    value.assign(vec3(mx_cell_noise_float(cell), mx_cell_noise_float(cell.add(17.3)), mx_cell_noise_float(cell.add(41.7))).sub(0.5).mul(nearCamera));
  });
  return value;
})();
const wide = strokes(75, 1.1);
const fine = strokes(190, 1.2);
const bodyBase = vec3(vertexColor()).mul(wide.mul(vec3(0.12, 0.16, 0.18)).add(fine.x.mul(0.1)).add(1));

export const bodyMaterial = litMaterial(bodyBase, packedRough.sub(kind));
bodyMaterial.normalNode = normalViewGeometry.add(wide.mul(0.13)).add(fine.mul(0.05)).normalize();

/** The light of the stage on painted parts goes in steps: a cold shadow, a middle tone, a light tone, and a warm highlight. */
const towardKey = viewNormal.dot(vec3(0.5, 0.45, 0.74).normalize());
const lit = smoothstep(-0.02, 0.2, towardKey).mul(0.55).add(smoothstep(0.26, 0.44, towardKey).mul(0.45));
const highlight = smoothstep(0.8, 0.9, towardKey);
const shadowTone = mix(vec3(0.4, 0.4, 0.56), vec3(0.55, 0.37, 0.4), isSkin);
const edgeLight = smoothstep(0.55, 0.78, float(1).sub(viewNormal.dot(positionViewDirection).abs())).mul(smoothstep(0.1, -0.35, viewNormal.x));
const paintLight = mix(shadowTone, vec3(0.98, 0.92, 0.86), lit).add(highlight.mul(vec3(0.2, 0.17, 0.12)));
const paintedStage = bodyBase.mul(paintLight).add(vec3(0.16, 0.25, 0.42).mul(edgeLight).mul(bodyBase.add(0.15))).mul(lighting.gain);
bodyMaterial.emissiveNode = mix(bodyBase.mul(studioLight), paintedStage, painted).mul(lighting.studio).add(bodyBase.mul(fillLight.add(lampLightHere)));

/** The hard parts of the helmet. The inner side is visible through the glass. */
export const helmetMaterial = litMaterial(vec3(vertexColor()), attribute<'float'>('aRough', 'float'));
helmetMaterial.side = DoubleSide;

export const shellMaterial = litMaterial(vec3(0.815, 0.838, 0.871), float(0.45));
shellMaterial.side = DoubleSide;

/** The glass of the lamps on a helmet. */
export const lampMaterial = litMaterial(vec3(0.7, 0.72, 0.76), float(0.2));
lampMaterial.emissiveNode = vec3(5, 5.2, 5.6).mul(lighting.lamps);

export function decalMaterial(map: Texture) {
  const material = litMaterial(vec3(texture(map)), float(0.7));
  material.opacityNode = texture(map).a;
  material.transparent = true;
  material.alphaTest = 0.02;
  return material;
}

const facing = normalView.normalize().dot(positionViewDirection).abs();
const fresnel = float(1).sub(facing).pow(2.5);
const bounce = reflect(positionViewDirection.negate(), normalView.normalize());
const blueSky = mix(color(new Color(0x39414f)), color(new Color(0xbfe0ff)), smoothstep(-0.15, 0.5, bounce.y));
const blackSky = mix(vec3(0.2, 0.195, 0.19), vec3(0.004, 0.004, 0.005), smoothstep(-0.12, 0.06, bounce.y));
const sky = mix(blackSky, blueSky, lighting.air);
const glint = bounce.dot(vec3(0.5, 0.6, 0.62).normalize()).max(0).pow(70);
const glint2 = bounce.dot(vec3(-0.7, 0.25, 0.66).normalize()).max(0).pow(160).mul(0.6);

export const visorMaterial = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
const glassShine = fresnel.mul(0.6).add(0.04).add(glint).add(glint2).min(1);
visorMaterial.colorNode = mix(vec3(0.008, 0.014, 0.24), mix(sky, vec3(1, 1, 1), glint.add(glint2).min(1)), glassShine).mul(lighting.gain.mul(lighting.studio).add(float(1).sub(lighting.studio).mul(lighting.fill.add(0.75))));
visorMaterial.opacityNode = glassShine.add(0.84).min(0.98);

export const backdropMaterial = new MeshBasicNodeMaterial({ side: BackSide, depthWrite: true, fog: false });

export const shadowMaterial = (map: Texture) => new MeshBasicNodeMaterial({ map, transparent: true, depthWrite: false, color: 0x000000, polygonOffset: true, polygonOffsetFactor: -2 });
