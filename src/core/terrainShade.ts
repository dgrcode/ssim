import { DataTexture, FloatType, HalfFloatType, LinearFilter, LinearMipmapLinearFilter, Matrix4, NearestFilter, RedFormat, RGFormat, Vector2, Vector3 } from 'three';
import type { Node } from 'three/webgpu';
import { cameraPosition, clamp, float, Fn, If, ivec2, max, mix, positionWorld, smoothstep, texture, textureLoad, uniform, vec2, vec4 } from 'three/tsl';

const emptyLight = new DataTexture(new Uint16Array(2), 1, 1, RGFormat, HalfFloatType);
const emptyHeight = new DataTexture(new Float32Array(1), 1, 1, RedFormat, FloatType);
emptyHeight.minFilter = emptyHeight.magFilter = NearestFilter;
// three.js selects filtered or unfiltered shader code from the texture of the first build.
emptyLight.magFilter = LinearFilter;
emptyLight.minFilter = LinearMipmapLinearFilter;
emptyLight.needsUpdate = emptyHeight.needsUpdate = true;

/**
 * The shadows that hills make. The people module gives the maps, and the light of the Sun reads them for all objects.
 * A light map has two values for each texel: the depth in m of the ground below the edge of the shadow, and the width in m of the soft edge.
 */
export const terrainShade = {
  /** 0 when there are no maps, and 1 when they apply. */
  weight: uniform(0),
  /** From the render frame to the frame of the ground around the player. Its zero point is the center of the ground, and its axes are the site axes. */
  toSite: uniform(new Matrix4()) as unknown as Node<'mat4'> & { value: Matrix4; onRenderUpdate(update: () => void): unknown },
  /** Unit direction to the Sun in the render frame. */
  sun: uniform(new Vector3(0, 1, 0)),
  /** Unit direction to the Earth in the frame of the ground. */
  earth: uniform(new Vector3(0, 1, 0)),
  nearLight: texture(emptyLight),
  farLight: texture(emptyLight),
  nearHeight: textureLoad(emptyHeight),
  /** Width in m of the ground that each map covers. */
  nearWidth: uniform(2048),
  farWidth: uniform(18432),
  nearSize: uniform(2048),
  /** The position of the ground center relative to the center of the near map, in m. */
  nearShift: uniform(new Vector2()),
  /** The position of the ground center relative to the center of the far map, in m. */
  farShift: uniform(new Vector2()),
  /** The radius of the body in m. */
  radius: uniform(1737400),
};

/** The texture coordinates of a position relative to the center of a square map. Texel (0, 0) is at the corner. */
export function mapUv(position: Node<'vec2'>, width: Node<'float'>, size: Node<'float'>): Node<'vec2'> {
  return position.div(width).add(0.5).add(float(0.5).div(size));
}

/** How much a position relative to the center of the near map uses the far map. */
export function farWeight(position: Node<'vec2'>): Node<'float'> {
  const half = terrainShade.nearWidth.mul(0.5);
  return smoothstep(half.mul(0.9), half.mul(0.97), max(position.x.abs(), position.y.abs()));
}

/** The height of the near map between four texels. The position is relative to the center of the map. */
export function nearHeightAt(position: Node<'vec2'>): Node<'float'> {
  const { nearHeight, nearSize, nearWidth } = terrainShade;
  const at = clamp(position.div(nearWidth).add(0.5).mul(nearSize), 0, nearSize.sub(1.001)).toVar();
  const base = at.floor().toVar();
  const part = at.sub(base);
  const load = (x: number, y: number) => nearHeight.load(ivec2(base.add(vec2(x, y)))).r;
  return mix(mix(load(0, 0), load(1, 0), part.x), mix(load(0, 1), load(1, 1), part.x), part.y);
}

/** Set `userData[ON_TERRAIN]` of a material to `true` when its surface is the ground of the maps. */
export const ON_TERRAIN = 'onTerrain';

const offTerrain = uniform(1).onObjectUpdate(({ material }) => (material?.userData[ON_TERRAIN] === true ? 0 : 1));

/** The visible part of the Sun, from 0 to 1, at the current surface point. */
export const terrainSunlight = Fn(() => {
  const { weight, toSite, nearLight, farLight, nearWidth, farWidth, nearSize, nearShift, farShift, radius } = terrainShade;
  const lit = float(1).toVar();
  If(weight.greaterThan(0), () => {
    const point = (toSite.mul(vec4(positionWorld, 1)) as unknown as Node<'vec4'>).xyz.toVar();
    const distance = positionWorld.distance(cameraPosition).toVar();
    const inNear = point.xz.add(nearShift).toVar();
    const far = farWeight(inNear).toVar();
    const level = distance.mul(0.0015).max(0.01).log2();
    const near = nearLight.sample(mapUv(inNear, nearWidth, nearSize)).level(max(level.sub(nearWidth.div(nearSize).log2()), 0)).rg;
    const wide = farLight.sample(mapUv(point.xz.add(farShift), farWidth, nearSize)).level(max(level.sub(farWidth.div(nearSize).log2()), 0)).rg;
    const light = mix(near, wide, far).toVar();
    const above = offTerrain.mul(max(point.y.add(point.xz.dot(point.xz).div(radius.mul(2))).sub(nearHeightAt(inNear)).sub(distance.mul(0.006)).sub(0.12), 0)).mul(far.oneMinus());
    lit.assign(smoothstep(-0.5, 0.5, above.sub(light.x).div(max(light.y, 0.01))));
  });
  return mix(1, lit, weight);
});
