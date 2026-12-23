import { Vector3, type Data3DTexture } from 'three';
import { clamp, cross, dot, float, Fn, length, max, mix, normalize, positionLocal, texture, texture3D, uniform, vec3, vec4 } from 'three/tsl';
import { NodeMaterial } from 'three/webgpu';
import type { Textures } from './assets';
import type { BodyFrame } from './globe';
import { sphereUv, SUN_IRRADIANCE as E, sunVisibility, type Float, type Vec3 } from './shading';

export function createMoonUniforms() {
  return {
    /** Earth relative to the Moon in the body-fixed frame in km. */
    earth: uniform(new Vector3(384400, 0, 0)),
    sunRadius: uniform(0.00465),
    pixelAngle: uniform(0.001),
  };
}

interface MoonParts {
  textures: Textures;
  craters: Data3DTexture;
  noise: Data3DTexture;
  frame: BodyFrame;
  uniforms: ReturnType<typeof createMoonUniforms>;
}

const RADIUS = 1737400;

export function createMoonMaterial({ textures, craters, noise, frame, uniforms }: MoonParts): NodeMaterial {
  const material = new NodeMaterial();
  material.fragmentNode = Fn(() => {
    const view = positionLocal.sub(vec3(0, frame.height, 0));
    const distance = length(view).toVar();
    const direction = normalize(frame.meshToBody.mul(view)).toVar();
    const n = normalize(frame.meshToBody.mul(positionLocal.div(RADIUS).add(vec3(0, 1, 0)))).toVar();
    const map = sphereUv(n);
    const east = normalize(cross(vec3(0, 1, 0), n).add(vec3(1e-6, 0, 0)));
    const north = cross(n, east);
    const nv = max(dot(n, direction.negate()), 0.02);
    const footprint = distance.mul(uniforms.pixelAngle).div(nv.sqrt());
    const q = frame.detailOffset.add(frame.meshToBody.mul(positionLocal));

    let tone: Float = float(0);
    let gradient: Vec3 = vec3(0);
    const add = (source: Data3DTexture, period: number, slope: number, shade: number) => {
      const fade = clamp(float(period / 20).div(footprint), 0, 1);
      const sample = texture3D(source, q.div(period).add(period * 0.00013)).level(float(0));
      tone = tone.add(sample.a.mul(2).sub(1).mul(fade).mul(shade));
      gradient = gradient.add(sample.rgb.mul(2).sub(1).mul(fade).mul(slope));
    };
    add(craters, 65536, 0.12, 0.04);
    add(craters, 16384, 0.14, 0.05);
    add(craters, 2048, 0.16, 0.07);
    add(craters, 256, 0.18, 0.08);
    add(craters, 32, 0.22, 0.12);
    add(craters, 8, 0.18, 0.14);
    add(noise, 2, 0.08, 0.16);

    const bump = texture(textures.moonNormal, map.uv).grad(map.dx, map.dy).rgb.mul(2).sub(1);
    const tangent = east.mul(bump.x).add(north.mul(bump.y)).div(max(bump.z, 0.2));
    const rough = gradient.sub(n.mul(dot(gradient, n)));
    const normal = normalize(n.add(tangent).sub(rough)).toVar();

    const albedo = max(texture(textures.moon, map.uv).grad(map.dx, map.dy).rgb.mul(tone.add(1)).mul(0.9), vec3(0));
    const sun = frame.sun;
    const nl = max(dot(normal, sun), 0);
    const view0 = max(dot(normal, direction.negate()), 0.05);
    const horizon = clamp(dot(n, sun).mul(12).add(0.6), 0, 1);
    const reflectance = mix(nl, nl.mul(2).div(nl.add(view0)), 0.6).mul(horizon);
    const point = n.mul(RADIUS / 1000);
    const lit = sunVisibility(point, uniforms.earth, float(6371), sun, uniforms.sunRadius);
    const eclipseRed = vec3(0.012, 0.0025, 0.0008).mul(lit.oneMinus()).mul(max(dot(n, sun), 0));
    const toEarth = normalize(uniforms.earth.sub(point));
    const phase = dot(toEarth, sun).mul(-0.5).add(0.5);
    const earthshine = vec3(0.45, 0.6, 1).mul(phase.mul(max(dot(normal, toEarth), 0)).mul(0.025));
    const light = vec3(reflectance.mul(lit).div(Math.PI)).add(eclipseRed).add(earthshine).add(0.0015);
    return vec4(albedo.mul(light).mul(E * 0.95), 1);
  })();
  return material;
}
