import { BackSide, CustomBlending, Matrix4, Mesh, OneFactor, SphereGeometry, SrcAlphaFactor, ZeroFactor } from 'three';
import { abs, clamp, cross, Discard, dot, exp, float, Fn, If, length, max, min, mix, normalize, positionLocal, select, smoothstep, texture3D, uniform, vec2, vec3, vec4 } from 'three/tsl';
import { NodeMaterial } from 'three/webgpu';
import { BODIES } from './bodies';
import { cloudBanks } from './cloud-banks';
import type { PlanetDefinition, PlanetParts } from './planets';
import { createRings, ringShadow } from './saturn-rings';
import { sphereUv, SUN_IRRADIANCE as E, type Float, type Vec3 } from './shading';

type Rgb = readonly [number, number, number];
type Giant = 'jupiter' | 'saturn' | 'uranus' | 'neptune';

/** How one cloud planet looks. All colors are in linear RGB. */
interface Look {
  /** The mean color of the map in sRGB, from 0 to 255. */
  tint: Rgb;
  /** Only the 2k map exists. */
  onlySmallMap?: boolean;
  /** How much of the color of the map stays, from 0 (gray) to 1. */
  saturation: number;
  /** A color that replaces a part of the map, because old pictures have too much color. */
  pale: readonly [...Rgb, number];
  /** The Minnaert exponent. A larger value makes the limb darker. */
  limb: number;
  /** The strength of the soft detail near the camera. */
  detail: number;
  /** The thin haze above the clouds, and its optical depth in a vertical direction. */
  haze: Rgb;
  hazeDepth: number;
  /** The fog below the reference level, near the top and deep down. */
  fog: Rgb;
  deep: Rgb;
}

const LOOKS: Record<Giant, Look> = {
  jupiter: {
    tint: [169, 162, 151], saturation: 0.92, pale: [0.45, 0.38, 0.29, 0.08], limb: 1, detail: 0.75,
    haze: [0.33, 0.36, 0.42], hazeDepth: 0.025, fog: [0.62, 0.47, 0.3], deep: [0.4, 0.2, 0.09],
  },
  saturn: {
    tint: [211, 195, 163], saturation: 0.95, pale: [0.62, 0.48, 0.26, 0.2], limb: 0.95, detail: 1.2,
    haze: [0.52, 0.47, 0.34], hazeDepth: 0.035, fog: [0.72, 0.56, 0.3], deep: [0.42, 0.27, 0.1],
  },
  uranus: {
    tint: [156, 203, 210], onlySmallMap: true, saturation: 0.9, pale: [0.3, 0.6, 0.68, 0.4], limb: 0.9, detail: 0.35,
    haze: [0.3, 0.57, 0.68], hazeDepth: 0.04, fog: [0.36, 0.64, 0.68], deep: [0.07, 0.25, 0.3],
  },
  neptune: {
    tint: [116, 160, 200], onlySmallMap: true, saturation: 0.85, pale: [0.16, 0.36, 0.66, 0.66], limb: 0.9, detail: 0.5,
    haze: [0.18, 0.4, 0.75], hazeDepth: 0.045, fog: [0.22, 0.44, 0.74], deep: [0.04, 0.11, 0.33],
  },
};

/** The altitudes in scale heights between which the fog of the clouds covers the view. */
const FOG_START = 2;
const FOG_FULL = 0.15;

/** The part of the view that the fog of the clouds covers, from 0 to 1. */
function cloudCover(altitude: number, scaleHeight: number): number {
  const t = Math.min(Math.max((FOG_START - altitude / scaleHeight) / (FOG_START - FOG_FULL), 0), 1);
  return t * t * (3 - 2 * t);
}

/** How fast the light decreases with the depth, for each scale height. */
const DIMMING = 0.32;
/** The same for the light of the fog that the camera sees. It is smaller, so that the clouds stay visible at the safety stop. */
const FOG_DIMMING = 0.2;

/** The part of the sunlight that reaches an altitude in the clouds. It is 1 above the reference level. */
export function cloudLight(altitude: number, scaleHeight: number): number {
  return Math.exp((DIMMING * Math.min(altitude, 0)) / scaleHeight);
}

/**
 * The optical depth of the haze is the depth in a vertical direction times these factors.
 * `toSpace` is for a ray from a point to space, at the cosine `up` to the vertical. `through` is for a ray that only touches that height.
 */
function hazePaths(radius: number, hazeHeight: number) {
  const toSpace = (up: Float) => float(1).div(up.add(Math.sqrt((2 * hazeHeight) / (Math.PI * radius))));
  return { toSpace, through: Math.sqrt((2 * Math.PI * radius) / hazeHeight) };
}

/** The light of the haze above a point with the vertical `up`, without its optical depth. */
function hazeLight(look: Look, up: Vec3, direction: Vec3, sun: Vec3): Vec3 {
  const lit = smoothstep(-0.1, 0.55, dot(up, sun));
  const glow = max(dot(direction, sun), 0).pow(8).mul(1.5).add(1);
  return vec3(...look.haze).mul(lit.mul(glow).mul(E / Math.PI));
}

const coverNode = (parts: PlanetParts, H: number) => smoothstep(H * FOG_START, H * FOG_FULL, parts.altitude);

/** The radiance of the fog in a body-fixed direction. The cloud shapes become clear as the fog covers more of the view. */
function fogNode(look: Look, H: number, parts: PlanetParts, direction: Vec3): Vec3 {
  const { frame, noise, altitude } = parts;
  const depth = max(altitude.div(-H), 0);
  const light = exp(depth.mul(-FOG_DIMMING));
  const base = mix(vec3(...look.fog), vec3(...look.deep), smoothstep(0, 4, depth));
  const up = dot(direction, frame.nadir);
  const shape = mix(float(0.35), float(1.3), smoothstep(-0.8, 0.9, up));
  const day = smoothstep(-0.15, 0.45, dot(frame.nadir, frame.sun));
  const bright = mix(base, vec3(1, 0.97, 0.92), 0.12).mul(shape.mul(1.5));
  const dark = mix(base, vec3(...look.deep), 0.7).mul(shape.mul(0.55));
  const banks = mix(base.mul(shape), cloudBanks(noise, frame, altitude, direction, base.mul(shape), bright, dark), coverNode(parts, H));
  const glow = max(dot(direction, frame.sun), 0).pow(12).mul(exp(depth.mul(-1.5))).mul(0.5);
  return banks.mul(light.mul(glow.add(1)).mul(day).mul(0.95).add(light.mul(0.008).add(0.006)));
}

function createMaterial(id: Giant, look: Look, parts: PlanetParts): NodeMaterial {
  const { map, noise, frame, pixelAngle } = parts;
  const { radius, atmosphere } = BODIES[id];
  const H = atmosphere!.scaleHeight;
  const material = new NodeMaterial();
  material.fragmentNode = Fn(() => {
    const view = positionLocal.sub(vec3(0, frame.height, 0));
    const distance = length(view).toVar();
    const direction = normalize(frame.meshToBody.mul(view)).toVar();
    const n = normalize(frame.meshToBody.mul(positionLocal.div(radius).add(vec3(0, 1, 0)))).toVar();
    const nv = max(dot(n, direction.negate()), 0).toVar();
    const footprint = distance.mul(pixelAngle).div(max(nv, 0.05).sqrt()).toVar();
    const near = smoothstep(radius * 0.05, radius * 0.8, distance).oneMinus().mul(look.detail);
    // The clouds make long streaks along the circles of latitude, so the noise is shorter from north to south.
    const place = n.mul(radius).mul(vec3(1, 6, 1)).toVar();

    let tone: Float = float(0);
    let warp: Vec3 = vec3(0);
    for (const [period, bend, shade] of [[9000e3, 0.008, 0.025], [2200e3, 0.0025, 0.03], [550e3, 0.0008, 0.035], [140e3, 0.0002, 0.035], [35e3, 0, 0.03]] as const) {
      const fade = clamp(float(period / 24).div(footprint), 0, 1).mul(near);
      const sample = texture3D(noise, place.add(tone.mul(period * 0.6)).div(period)).level(float(0));
      tone = tone.add(sample.a.mul(2).sub(1).mul(fade).mul(shade));
      warp = warp.add(sample.rgb.mul(2).sub(1).mul(fade).mul(bend));
    }
    const uv = sphereUv(n);
    const picture = map.sample(uv.uv.add(vec2(warp.x, warp.y.mul(0.35)))).grad(uv.dx, uv.dy).rgb;
    const gray = dot(picture, vec3(0.3, 0.6, 0.1));
    const [r, g, b, amount] = look.pale;
    const albedo = max(mix(mix(vec3(gray), picture, look.saturation), vec3(r, g, b), amount).mul(tone.add(1)), vec3(0));

    const sun = frame.sun;
    const muSun = dot(n, sun).toVar();
    const day = max(muSun, 0);
    const lambert = day.mul(day.mul(max(nv, 0.04)).add(0.003).pow(look.limb - 1));
    const shadow = id === 'saturn' ? ringShadow(n.mul(radius * 0.001), sun) : float(1);
    const surface = albedo.mul(lambert.mul(shadow).mul(E * 0.3).add(0.0015));
    // The part of the haze above the camera is not between the camera and the clouds.
    const paths = hazePaths(radius, 2 * H);
    const above = exp(max(parts.altitude, 0).div(-2 * H)).mul(paths.toSpace(abs(dot(frame.nadir, direction))));
    const path = max(float(1).div(nv.add(1 / paths.through)).sub(above), 0);
    const haze = exp(path.mul(-look.hazeDepth)).oneMinus();
    const clear = mix(surface, hazeLight(look, n, direction, sun).mul(shadow), haze);
    const cover = coverNode(parts, H).toVar();
    const result = clear.toVar();
    If(cover.greaterThan(0), () => {
      result.assign(mix(clear, fogNode(look, H, parts, direction), cover));
    });
    return vec4(result, 1);
  })();
  return material;
}

/** The sky around the planet: a thin haze above the limb from space, and the fog inside the clouds. */
function createSky(id: Giant, look: Look, parts: PlanetParts) {
  const { frame } = parts;
  const { radius, atmosphere } = BODIES[id];
  const H = atmosphere!.scaleHeight;
  const R = radius * 0.001;
  const hazeHeight = 0.002 * H;
  const toBody = uniform(new Matrix4().identity());
  const material = new NodeMaterial();
  material.fragmentNode = Fn(() => {
    const direction = normalize(toBody.mul(vec4(positionLocal, 0)).xyz).toVar();
    const origin = frame.camera;
    const along = dot(origin, direction).toVar();
    const closest = length(cross(origin, direction)).toVar();
    const cover = coverNode(parts, H).toVar();
    // The globe draws these rays.
    If(cover.lessThan(1).and(along.lessThan(0)).and(closest.lessThan(R - 1)), () => {
      Discard();
    });
    const away = along.greaterThanEqual(0);
    const distance = length(origin);
    const paths = hazePaths(R, hazeHeight);
    const behind = exp(max(distance.sub(R), 0).div(-hazeHeight)).mul(paths.toSpace(abs(along.div(distance))));
    const full = exp(max(closest.sub(R), 0).div(-hazeHeight)).mul(paths.through);
    const alpha = exp(select(away, behind, max(full.sub(behind), 0)).mul(-look.hazeDepth)).oneMinus().toVar();
    const point = normalize(origin.sub(direction.mul(min(along, 0))));
    const light = hazeLight(look, point, direction, frame.sun).mul(alpha);
    const result = light.toVar();
    If(cover.greaterThan(0), () => {
      result.assign(mix(light, fogNode(look, H, parts, direction), cover));
    });
    return vec4(result, alpha.oneMinus().mul(cover.oneMinus()));
  })();
  material.side = BackSide;
  material.transparent = true;
  material.depthWrite = false;
  material.blending = CustomBlending;
  material.blendSrc = OneFactor;
  material.blendDst = SrcAlphaFactor;
  // The renderer divides by the frame buffer alpha before tone mapping, so the sky must keep that alpha.
  material.blendSrcAlpha = ZeroFactor;
  material.blendDstAlpha = OneFactor;
  const mesh = new Mesh(new SphereGeometry(1, 96, 48), material);
  mesh.frustumCulled = false;
  mesh.renderOrder = -10;
  mesh.name = `${id} sky`;
  const top = radius + hazeHeight * 10000;
  return {
    mesh,
    update() {
      const distance = frame.fromCenter.length();
      mesh.visible = top / distance > 0.001;
      mesh.scale.setScalar((distance + top) * 1.02);
      toBody.value.makeRotationFromQuaternion(frame.toBody);
    },
  };
}

function define(id: Giant): PlanetDefinition {
  const look = LOOKS[id];
  const H = BODIES[id].atmosphere!.scaleHeight;
  return {
    id,
    map: id,
    tint: look.tint,
    air: null,
    onlySmallMap: look.onlySmallMap,
    cover: (altitude) => cloudCover(altitude, H),
    createMaterial: (parts) => createMaterial(id, look, parts),
    createExtras(parts, ctx) {
      const sky = createSky(id, look, parts);
      const rings = id === 'saturn' ? createRings(ctx, parts, coverNode(parts, H).oneMinus()) : null;
      return {
        meshes: rings ? [sky.mesh, rings.mesh] : [sky.mesh],
        update() {
          sky.update();
          rings?.update();
        },
      };
    },
  };
}

export const GIANTS: readonly PlanetDefinition[] = (['jupiter', 'saturn', 'uranus', 'neptune'] as const).map(define);
