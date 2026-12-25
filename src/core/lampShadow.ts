import { DataTexture, DepthTexture, FloatType, Matrix4, NearestFilter, NoBlending, PerspectiveCamera, RenderTarget, RGFormat, Vector2, Vector3, Vector4, type Object3D } from 'three';
import { Node, NodeMaterial, NodeUpdateType, RendererUtils, type NodeFrame } from 'three/webgpu';
import { Fn, float, If, ivec2, max, mix, smoothstep, textureLoad, uniform, vec2, vec3, vec4 } from 'three/tsl';
import { SHADOW_LAYER } from './layers';

/** Set `userData[NO_LAMP_SHADOW]` of a mesh to `true` when it must not throw a shadow in the light of a lamp. */
export const NO_LAMP_SHADOW = 'noLampShadow';

/** The number of rays of the horizon, the angle in rad that they cover, and the number of samples on each ray. */
export const HORIZON = { rays: 128, span: 2.7, samples: 80, near: 1.5, far: 100 } as const;
const RAY_STEP = HORIZON.span / HORIZON.rays;
/** The ratio of the distances of two samples that follow each other. */
const SAMPLE_RATIO = (HORIZON.far / HORIZON.near) ** (1 / (HORIZON.samples - 1));
const DISTANCES = Array.from({ length: HORIZON.samples }, (_, i) => HORIZON.near * SAMPLE_RATIO ** i);

/** Half of the view of the shadow map, as tangents, to the side and up. */
const VIEW = { x: 2.2, y: 1 };
const NEAR = 0.15;
const FAR = 90;

type Height = (x: number, z: number) => number;

/** The type declaration of these functions does not have the parameter `scene`. */
const { resetRendererAndSceneState, restoreRendererAndSceneState } = RendererUtils as unknown as {
  resetRendererAndSceneState(renderer: NodeFrame['renderer'], scene: NodeFrame['scene'], state: unknown): unknown;
  restoreRendererAndSceneState(renderer: NodeFrame['renderer'], scene: NodeFrame['scene'], state: unknown): void;
};

/**
 * Writes the horizon of the ground, as seen from a lamp at `origin`. `first` is the angle of the first ray, as `atan2(x, z)`.
 * Each texel has two values. The first value is the largest slope of the ground between the lamp and a point that is
 * a small distance before the texel. The second value is the height of the ground at the texel, relative to the lamp.
 */
export function fillHorizon(data: Float32Array, origin: { x: number; y: number; z: number }, first: number, height: Height): void {
  const { rays, samples } = HORIZON;
  const slopes = new Float32Array(samples);
  for (let i = 0; i < rays; i++) {
    const angle = first + i * RAY_STEP;
    const sin = Math.sin(angle);
    const cos = Math.cos(angle);
    let highest = -100;
    let done = 0;
    for (let k = 0; k < samples; k++) {
      const d = DISTANCES[k]!;
      const up = height(origin.x + sin * d, origin.z + cos * d) - origin.y;
      slopes[k] = up / d;
      const limit = d - Math.max(0.6, d * 0.07);
      while (done < k && DISTANCES[done]! <= limit) highest = Math.max(highest, slopes[done++]!);
      data[(k * rays + i) * 2] = highest;
      data[(k * rays + i) * 2 + 1] = up;
    }
  }
}

/** The width in m of a cell of `HeightCache`, and the number of cells along one side. */
const CELL = 0.5;
const CELLS = 512;

/**
 * Keeps heights of the ground at the corners of square cells, so that the horizon needs fewer calls of a slow height function.
 * Call `clear` when the height function gives different values.
 */
export class HeightCache {
  private readonly heights = new Float32Array(CELLS * CELLS);
  private readonly cellX = new Int32Array(CELLS * CELLS);
  private readonly cellZ = new Int32Array(CELLS * CELLS);
  private source: Height = () => 0;

  constructor() {
    this.clear();
  }

  clear(): void {
    this.cellX.fill(0x7fffffff);
  }

  use(source: Height): void {
    this.source = source;
  }

  private corner(i: number, j: number): number {
    const slot = (i & (CELLS - 1)) + (j & (CELLS - 1)) * CELLS;
    if (this.cellX[slot] !== i || this.cellZ[slot] !== j) {
      this.cellX[slot] = i;
      this.cellZ[slot] = j;
      this.heights[slot] = this.source(i * CELL, j * CELL);
    }
    return this.heights[slot]!;
  }

  readonly height = (x: number, z: number): number => {
    const i = Math.floor(x / CELL);
    const j = Math.floor(z / CELL);
    const u = x / CELL - i;
    const v = z / CELL - j;
    const near = this.corner(i, j) * (1 - u) + this.corner(i + 1, j) * u;
    const far = this.corner(i, j + 1) * (1 - u) + this.corner(i + 1, j + 1) * u;
    return near * (1 - v) + far * v;
  };
}

/** Draws the depth map before the first object of each frame that reads it. It has the value 1. All materials must use the same instance. */
class ShadowPassNode extends Node {
  constructor(private source: LampShadow) {
    super('float');
    this.updateBeforeType = NodeUpdateType.RENDER;
  }

  override setup() {
    return float(1);
  }

  override updateBefore(frame: NodeFrame) {
    this.source.render(frame);
    return undefined;
  }
}

/**
 * The shadows in the light of one lamp. A depth map from the lamp has the shadows of the objects that cast shadows.
 * A horizon along rays from the lamp has the shadows of the hills and the craters of the ground.
 */
export class LampShadow {
  /** From 0 (no shadows, and no depth map) to 1. */
  readonly weight = uniform(0);
  /** The group of the ground. Its frame is the frame of the positions that `factor` gets. */
  ground: Object3D | null = null;
  private readonly toView = uniform(new Matrix4());
  private readonly origin = uniform(new Vector3());
  private readonly first = uniform(0);
  private readonly size = uniform(new Vector2(1536, 768));
  private readonly target = new RenderTarget(1536, 768, { count: 0, depthTexture: new DepthTexture(1536, 768) });
  private readonly horizon = new DataTexture(new Float32Array(HORIZON.rays * HORIZON.samples * 2), HORIZON.rays, HORIZON.samples, RGFormat, FloatType);
  private readonly camera = new PerspectiveCamera((Math.atan(VIEW.y) * 360) / Math.PI, VIEW.x / VIEW.y, NEAR, FAR);
  private readonly inGround = new Matrix4();
  /** The lamp and the first ray of the present horizon. The position is on the map of the site. */
  private readonly from = new Vector3();
  private readonly seen = new Vector4(Infinity, 0, 0, 0);
  private center = { x: NaN, z: NaN };
  private material: NodeMaterial | null = null;
  private warm = false;
  private state: unknown;
  private readonly pass = new ShadowPassNode(this);
  private readonly cache = new HeightCache();

  constructor() {
    this.horizon.minFilter = this.horizon.magFilter = NearestFilter;
    this.camera.layers.enable(SHADOW_LAYER);
    this.camera.matrixAutoUpdate = this.camera.matrixWorldAutoUpdate = false;
  }

  /** Forgets the heights of the ground, for a different ground. */
  reset(): void {
    this.cache.clear();
    this.seen.x = Infinity;
  }

  setQuality(low: boolean): void {
    const width = low ? 1024 : 1536;
    this.target.setSize(width, width / 2);
    this.size.value.set(width, width / 2);
  }

  /** Makes the depth map one time, also with the lamp off. Then its shaders are ready before the lamp goes on. */
  prepare(): void {
    this.warm = true;
  }

  /** `position` and `direction` are in the frame of the ground, relative to its center. */
  place(position: Vector3, direction: Vector3): void {
    const { inGround } = this;
    inGround.lookAt(position, position.clone().add(direction), new Vector3(0, 1, 0)).setPosition(position);
    this.toView.value.copy(inGround).invert();
  }

  /** `position` is on the map of the site, and `height` gives the ground there. `center` is the center of the ground. */
  setHorizon(position: Vector3, direction: Vector3, height: Height, center: { x: number; z: number }): void {
    const first = Math.round((Math.atan2(direction.x, direction.z) - HORIZON.span / 2) / RAY_STEP) * RAY_STEP;
    const { from, seen } = this;
    const moved = Math.hypot(position.x - seen.x, position.y - seen.y, position.z - seen.z) > 0.03;
    if (!moved && seen.w === first && this.center.x === center.x && this.center.z === center.z) return;
    seen.set(position.x, position.y, position.z, first);
    if (this.center.x !== center.x || this.center.z !== center.z) this.cache.clear();
    this.center = { x: center.x, z: center.z };
    this.cache.use(height);
    from.copy(position);
    fillHorizon(this.horizon.image.data as Float32Array, from, first, this.cache.height);
    this.horizon.needsUpdate = true;
    this.first.value = first;
    this.origin.value.set(from.x - center.x, from.y, from.z - center.z);
  }

  /** The part of the light of the lamp that gets to a point, from 0 to 1. The position and the unit normal are in the frame of the ground. */
  factor(point: Node<'vec3'>, normal: Node<'vec3'>): Node<'float'> {
    const factor = Fn(() => {
      const lit = float(1).toVar();
      If(this.weight.greaterThan(0), () => {
        const p = point.add(normal.mul(0.02)).toVar();
        lit.assign(mix(float(1), this.objects(p).mul(this.relief(p)), this.weight));
      });
      return lit;
    })();
    return factor.mul(this.pass as unknown as Node<'float'>);
  }

  /** The shadows from the depth map. The edge is softer where the point is farther from the lamp. */
  private objects(point: Node<'vec3'>): Node<'float'> {
    return Fn(() => {
      const lit = float(1).toVar();
      const view = (this.toView.mul(vec4(point, 1)) as unknown as Node<'vec4'>).xyz.toVar();
      const depth = view.z.negate().toVar();
      const ndc = view.xy.div(max(depth, NEAR)).div(vec2(VIEW.x, VIEW.y)).toVar();
      const edge = max(ndc.x.abs(), ndc.y.abs()).toVar();
      If(depth.greaterThan(NEAR).and(depth.lessThan(FAR)).and(edge.lessThan(1)), () => {
        const at = vec2(ndc.x.mul(0.5).add(0.5), ndc.y.mul(-0.5).add(0.5)).mul(this.size).sub(0.5).toVar();
        const base = at.floor().toVar();
        const part = at.sub(base).toVar();
        const reference = depth.mul(0.988).sub(0.02).max(NEAR).div(NEAR).log2().div(Math.log2(FAR / NEAR)).toVar();
        const map = textureLoad(this.target.depthTexture!);
        const sum = float(0).toVar();
        const weights = (part: Node<'float'>) => [part.oneMinus(), float(1), float(1), part];
        const across = weights(part.x);
        const down = weights(part.y);
        for (let j = 0; j < 4; j++) {
          for (let i = 0; i < 4; i++) {
            const texel = ivec2(base.add(vec2(i - 1, j - 1)).clamp(vec2(0), this.size.sub(1)));
            sum.addAssign(across[i]!.mul(down[j]!).mul(reference.lessThanEqual(map.load(texel).r).select(float(1), float(0))));
          }
        }
        lit.assign(mix(sum.div(9), float(1), smoothstep(0.85, 1, edge)));
      });
      return lit;
    })();
  }

  /** The shadows from the horizon. See `fillHorizon`. */
  private relief(point: Node<'vec3'>): Node<'float'> {
    return Fn(() => {
      const lit = float(1).toVar();
      const ray = point.sub(this.origin).toVar();
      const distance = ray.xz.length().toVar();
      const column = ray.x.atan(ray.z).sub(this.first).div(Math.PI * 2).fract().mul((Math.PI * 2) / RAY_STEP).toVar();
      const row = distance.div(HORIZON.near).log2().div(Math.log2(SAMPLE_RATIO)).toVar();
      If(column.lessThan(HORIZON.rays - 1).and(row.greaterThan(0)).and(row.lessThan(HORIZON.samples - 1)), () => {
        const map = textureLoad(this.horizon);
        const base = vec2(column, row).floor().toVar();
        const part = vec2(column, row).sub(base).toVar();
        const load = (x: number, y: number) => map.load(ivec2(base.add(vec2(x, y)))).rg;
        const texel = mix(mix(load(0, 0), load(1, 0), part.x), mix(load(0, 1), load(1, 1), part.x), part.y).toVar();
        const slope = max(ray.y, texel.y).div(distance);
        const soft = float(0.004).add(float(0.04).div(distance));
        const shaded = smoothstep(soft.negate(), 0, slope.sub(texel.x).add(float(0.03).div(distance)));
        const inside = smoothstep(0, 3, column).mul(smoothstep(HORIZON.rays - 1, HORIZON.rays - 4, column));
        lit.assign(mix(float(1), shaded, inside));
      });
      return lit;
    })();
  }

  /** Draws the depth map from the lamp, when the shadows apply. */
  render({ renderer, scene }: NodeFrame): void {
    const ground = this.ground;
    if (!renderer || !scene || !ground || !(this.weight.value > 0 || this.warm)) return;
    const { camera } = this;
    camera.matrixWorld.multiplyMatrices(ground.matrixWorld, this.inGround);
    camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
    if (!this.material) {
      this.material = new NodeMaterial();
      this.material.colorNode = vec4(vec3(0), 1);
      this.material.blending = NoBlending;
      this.material.fog = false;
      (this.material as NodeMaterial & { isShadowPassMaterial: boolean }).isShadowPassMaterial = true;
    }
    camera.coordinateSystem = renderer.coordinateSystem;
    camera.updateProjectionMatrix();

    const culled: Object3D[] = [];
    if (this.warm) {
      scene.traverse((object) => {
        if (!object.castShadow || !object.frustumCulled) return;
        object.frustumCulled = false;
        culled.push(object);
      });
    }

    this.state = resetRendererAndSceneState(renderer, scene, this.state);
    const worldUpdate = scene.matrixWorldAutoUpdate;
    scene.matrixWorldAutoUpdate = false;
    scene.overrideMaterial = this.material;
    renderer.setRenderObjectFunction((object, scene, camera, geometry, material, group, lightsNode, clippingContext, passId) => {
      if (!object.castShadow || object.userData[NO_LAMP_SHADOW]) return;
      renderer.renderObject(object, scene, camera, geometry, material, group, lightsNode, clippingContext, passId);
    });
    renderer.setRenderTarget(this.target);
    renderer.render(scene, camera);
    restoreRendererAndSceneState(renderer, scene, this.state);
    scene.matrixWorldAutoUpdate = worldUpdate;

    for (const object of culled) object.frustumCulled = true;
    this.warm = false;
  }
}

/** The shadows of the headlights. A second lamp with shadows needs a second `LampShadow`. */
export const headlightShadow = new LampShadow();
