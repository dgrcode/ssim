/** Shader node helpers that the sky and the planet materials share. Lengths are in km in the body-fixed frame. */
import { abs, asin, atan, clamp, cross, dFdx, dFdy, dot, exp, float, fract, If, length, Loop, max, min, select, smoothstep, sqrt, texture, vec2, vec3 } from 'three/tsl';
import type { Node } from 'three/webgpu';
import { SCATTER_SIZE, TRANSMITTANCE_SIZE, type AirTables } from './air';

export type Float = Node<'float'>;
export type Vec3 = Node<'vec3'>;

/** The irradiance of sunlight at 1 au, in the units of the scene lights. */
export const SUN_IRRADIANCE = 5;

/** The equirectangular UV of a unit direction in the body-fixed frame, with derivatives that have no seam. */
export function sphereUv(n: Vec3) {
  const turn = atan(n.z.negate(), n.x).div(2 * Math.PI);
  const u = turn.add(0.5);
  const v = asin(clamp(n.y, -1, 1)).div(Math.PI).add(0.5);
  return seamless(u, v);
}

export function seamless(u: Float, v: Float) {
  const a = fract(u);
  const b = fract(u.add(0.5)).sub(0.5);
  const useA = abs(dFdx(a)).add(abs(dFdy(a))).lessThanEqual(abs(dFdx(b)).add(abs(dFdy(b))).add(1e-6));
  const best = select(useA, a, b);
  return { uv: vec2(u, v), dx: vec2(dFdx(best), dFdx(v)), dy: vec2(dFdy(best), dFdy(v)) };
}

export function transmittanceNode(tables: AirTables, r: Float, mu: Float): Vec3 {
  const { air } = tables;
  const H = Math.sqrt(air.top ** 2 - air.ground ** 2);
  const rr = max(r, air.ground + 0.001);
  const rho = sqrt(rr.sub(air.ground).mul(rr.add(air.ground)));
  const horizon = rho.div(rr).negate();
  const m = max(mu, horizon);
  const d = rr.mul(m).negate().add(sqrt(max(rr.mul(rr).mul(m.mul(m).sub(1)).add(air.top ** 2), 0)));
  const dmin = float(air.top).sub(rr);
  const [w, h] = TRANSMITTANCE_SIZE;
  const u = clamp(d.sub(dmin).div(rho.add(H).sub(dmin)), 0, 1);
  const uv = vec2(u.mul((w - 1) / w).add(0.5 / w), rho.div(H).mul((h - 1) / h).add(0.5 / h));
  return texture(tables.transmittanceTexture, uv).level(float(0)).rgb.mul(smoothstep(-0.006, 0.006, mu.sub(horizon)));
}

/** The visible fraction of the Sun at point `p` behind a sphere. */
export function sunVisibility(p: Vec3, center: Vec3, radius: Float, sun: Vec3, sunRadius: Float): Float {
  const rel = center.sub(p);
  const distance = length(rel);
  const dir = rel.div(distance);
  const separation = atan(length(cross(dir, sun)), dot(dir, sun));
  const disc = radius.div(distance);
  const covered = smoothstep(abs(disc.sub(sunRadius)), disc.add(sunRadius), separation).oneMinus();
  return covered.mul(min(disc.mul(disc).div(sunRadius.mul(sunRadius)), 1)).oneMinus();
}

export interface March {
  tables: AirTables;
  /** Ray origin relative to the planet center. */
  origin: Vec3;
  direction: Vec3;
  /** The distance to the solid surface, or a very large value. */
  limit: Float;
  sun: Vec3;
  steps: number;
  /** The fraction of sunlight that reaches the atmosphere near the camera during an eclipse. */
  eclipse: Float;
  /** A thin layer inside the atmosphere: its distance on the ray, its radiance per unit irradiance, and its cover. */
  layer?: { distance: Float; color: Vec3; alpha: Float };
}

/**
 * Integrates the light that the atmosphere scatters into a ray. Call this inside `Fn`.
 * `light` is per unit sun irradiance. `through` is the fraction of the light behind the ray segment that stays.
 */
export function marchAtmosphere({ tables, origin, direction, limit, sun, steps, eclipse, layer }: March) {
  const { air } = tables;
  const light = vec3(0).toVar();
  const through = vec3(1).toVar();
  const layerDone = float(0).toVar();
  const b = dot(origin, direction).toVar();
  const closest = length(cross(origin, direction));
  const disc = float(air.top).sub(closest).mul(float(air.top).add(closest)).toVar();
  const root = sqrt(max(disc, 0));
  const start = max(b.negate().sub(root), 0).toVar();
  const end = min(b.negate().add(root), limit).toVar();
  const power = select(length(origin).lessThan(air.top), float(2), float(1)).toVar();
  const mu = dot(direction, sun);
  const phaseRayleigh = mu.mul(mu).add(1).mul(3 / (16 * Math.PI)).toVar();
  const mie = (g: number) => mu.mul(mu).add(1).mul((3 * (1 - g * g)) / (8 * Math.PI * (2 + g * g))).div(float(1 + g * g).sub(mu.mul(2 * g)).pow(1.5));
  const phaseMie = vec3(mie(air.mieG[0]), mie(air.mieG[1]), mie(air.mieG[2])).toVar();

  const addLayer = () => {
    if (!layer) return;
    light.addAssign(through.mul(layer.color).mul(layer.alpha));
    through.mulAssign(layer.alpha.oneMinus());
    layerDone.assign(1);
  };

  If(disc.greaterThan(0).and(end.greaterThan(start)), () => {
    const span = end.sub(start);
    const previous = start.add(0).toVar();
    Loop(steps, ({ i }) => {
      const next = start.add(span.mul(float(i).add(1).div(steps).pow(power))).toVar();
      const dt = next.sub(previous);
      const t = previous.add(dt.mul(0.5));
      if (layer) If(layerDone.lessThan(0.5).and(t.greaterThan(layer.distance)), addLayer);
      const p = origin.add(direction.mul(t));
      const r = length(p).toVar();
      const h = max(r.sub(air.ground), 0).toVar();
      const rayleigh = exp(h.div(-air.rayleighHeight)).toVar();
      const dust = exp(h.div(-air.mieHeight)).toVar();
      const ozone = max(abs(h.sub(air.ozoneCenter)).div(air.ozoneWidth).oneMinus(), 0);
      const scatterRayleigh = vec3(...air.rayleigh).mul(rayleigh).toVar();
      const scatterMie = vec3(...air.mieScatter).mul(dust).toVar();
      const extinct = scatterRayleigh.add(vec3(...air.mieExtinct).mul(dust)).add(vec3(...air.ozone).mul(ozone)).toVar();
      const muSun = dot(p, sun).div(r).toVar();
      const sunLight = transmittanceNode(tables, r, muSun).mul(eclipse);
      const uv = vec2(muSun.mul(0.5).add(0.5), h.div(air.top - air.ground))
        .mul((SCATTER_SIZE - 1) / SCATTER_SIZE)
        .add(0.5 / SCATTER_SIZE);
      const many = texture(tables.scatterTexture, uv).level(float(0)).rgb.mul(eclipse);
      const source = scatterRayleigh.mul(phaseRayleigh).add(scatterMie.mul(phaseMie)).mul(sunLight).add(scatterRayleigh.add(scatterMie).mul(many));
      const step = exp(extinct.mul(dt).negate()).toVar();
      light.addAssign(through.mul(source.sub(source.mul(step)).div(max(extinct, vec3(1e-7)))));
      through.mulAssign(step);
      previous.assign(next);
    });
  });
  if (layer) If(layerDone.lessThan(0.5).and(layer.distance.lessThan(limit)), addLayer);
  return { light, through };
}

/** Distance on a ray to the first crossing of a sphere in front of the origin, or a very large value. */
export function sphereDistance(origin: Vec3, direction: Vec3, radius: number): Float {
  const b = dot(origin, direction);
  const closest = length(cross(origin, direction));
  const disc = float(radius).sub(closest).mul(float(radius).add(closest));
  const root = sqrt(max(disc, 0));
  const near = b.negate().sub(root);
  const t = select(near.greaterThan(0), near, b.negate().add(root));
  return select(disc.greaterThan(0).and(t.greaterThan(0)), t, float(1e9));
}
