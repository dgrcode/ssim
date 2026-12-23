import { BackSide, Matrix3, Mesh, SphereGeometry, type Texture } from 'three';
import { asin, atan, clamp, Fn, min, normalize, positionLocal, texture, uniform, vec3, vec4 } from 'three/tsl';
import { NodeMaterial } from 'three/webgpu';
import { seamless } from './shading';

const OBLIQUITY = (23.4392911 * Math.PI) / 180;

/** The rotation from the world frame (J2000 ecliptic) to galactic coordinates. */
export function worldToGalactic(): Matrix3 {
  const c = Math.cos(OBLIQUITY);
  const s = Math.sin(OBLIQUITY);
  const equatorialToGalactic = new Matrix3().set(
    -0.0548755604, -0.8734370902, -0.4838350155,
    0.4941094279, -0.44482963, 0.7469822445,
    -0.867666149, -0.1980763734, 0.4559837762,
  );
  const worldToEquatorial = new Matrix3().set(1, 0, 0, 0, -s, -c, 0, c, -s);
  return equatorialToGalactic.multiply(worldToEquatorial);
}

export function createStars(map: Texture) {
  const brightness = uniform(1);
  const toGalactic = uniform(worldToGalactic());
  const material = new NodeMaterial();
  material.side = BackSide;
  material.depthWrite = false;
  material.fragmentNode = Fn(() => {
    const g = toGalactic.mul(normalize(positionLocal));
    const u = atan(g.y, g.x).div(-2 * Math.PI).add(0.5);
    const v = asin(clamp(g.z, -1, 1)).div(-Math.PI).add(0.5);
    const uv = seamless(u, v);
    const color = texture(map, uv.uv).grad(uv.dx, uv.dy).rgb;
    return vec4(color.mul(2.2).add(min(color, vec3(0.05)).mul(5)).mul(brightness), 1);
  })();
  const mesh = new Mesh(new SphereGeometry(1e13, 64, 32), material);
  mesh.frustumCulled = false;
  mesh.renderOrder = -100;
  mesh.name = 'stars';
  return { mesh, brightness };
}
