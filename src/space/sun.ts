import { AdditiveBlending, Mesh, PlaneGeometry, SphereGeometry, Vector3, type Texture } from 'three';
import { dot, exp, float, Fn, length, max, normalize, normalView, positionView, texture, uniform, uv, vec3, vec4 } from 'three/tsl';
import { NodeMaterial } from 'three/webgpu';

/** The distance in m of the glare sprite. It is behind the ship and in front of each planet. */
const GLARE_DISTANCE = 2e5;
/** The half width of the glare sprite as a tangent. */
const GLARE_EXTENT = 0.35;

export function createSun(map: Texture, radius: number) {
  const intensity = uniform(30);
  const material = new NodeMaterial();
  material.fragmentNode = Fn(() => {
    const facing = max(dot(normalView, normalize(positionView).negate()), 0);
    const limb = facing.mul(0.6).add(0.4);
    const color = texture(map, uv()).rgb.mul(vec3(1.25, 1.05, 0.85)).add(0.08);
    return vec4(color.mul(limb).mul(intensity), 1);
  })();
  const disc = new Mesh(new SphereGeometry(radius, 96, 48), material);
  disc.frustumCulled = false;
  disc.name = 'sun';

  const color = uniform(new Vector3(1, 1, 1));
  const size = uniform(0.00465);
  const glareMaterial = new NodeMaterial();
  glareMaterial.transparent = true;
  glareMaterial.depthWrite = false;
  glareMaterial.blending = AdditiveBlending;
  glareMaterial.fragmentNode = Fn(() => {
    const p = uv().sub(0.5).mul(2);
    const angle = length(p).mul(GLARE_EXTENT);
    const core = exp(angle.div(size.mul(1.3)).pow(2).negate()).mul(0.7);
    const halo = float(0.3).div(angle.div(size.mul(1.5)).pow(2).add(1));
    const wide = exp(angle.div(-0.07)).mul(0.06);
    const edge = max(length(p).oneMinus(), 0);
    return vec4(color.mul(core.add(halo).add(wide)).mul(edge.mul(edge)), 1);
  })();
  const glare = new Mesh(new PlaneGeometry(1, 1), glareMaterial);
  glare.scale.setScalar(2 * GLARE_DISTANCE * GLARE_EXTENT);
  glare.frustumCulled = false;
  glare.renderOrder = 10;
  glare.name = 'sun-glare';

  return { disc, glare, color, size, intensity, distance: GLARE_DISTANCE };
}
