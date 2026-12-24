import { BackSide, Color, DoubleSide, Vector3, type Texture } from 'three';
import { MeshBasicNodeMaterial, MeshStandardNodeMaterial, type Node } from 'three/webgpu';
import {
  attribute, color, float, mix, normalView, normalWorld, positionViewDirection, reflect, smoothstep, texture, uniform, vec3, vertexColor,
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

export const bodyMaterial = litMaterial(vec3(vertexColor()), attribute<'float'>('aRough', 'float'));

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
visorMaterial.colorNode = mix(sky, vec3(1, 1, 1), glint.add(glint2).min(1)).mul(lighting.gain.mul(lighting.studio).add(float(1).sub(lighting.studio).mul(lighting.fill.add(0.75))));
visorMaterial.opacityNode = fresnel.mul(0.7).add(0.035).add(glint.add(glint2)).min(0.95);

export const backdropMaterial = new MeshBasicNodeMaterial({ side: BackSide, depthWrite: true, fog: false });

export const shadowMaterial = (map: Texture) => new MeshBasicNodeMaterial({ map, transparent: true, depthWrite: false, color: 0x000000, polygonOffset: true, polygonOffsetFactor: -2 });
