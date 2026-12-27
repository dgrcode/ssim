import { DepthTexture, FloatType, HalfFloatType, NearestFilter, NoColorSpace, RenderTarget, SRGBColorSpace, UnsignedByteType, Vector2, Vector3, type Texture } from 'three';
import { clamp, dot, float, floor, fract, luminance, max, mix, renderOutput, sin, sqrt, texture, uniform, uv, vec2, vec4 } from 'three/tsl';
import { NodeMaterial, QuadMesh, type Node, type WebGPURenderer } from 'three/webgpu';
import type { GameContext } from '../core/types';
import { aimLens, discPoint, distanceOfDepth, resetLens, squarePoint } from './photoLens';

/** The optics of one picture, in m. */
export interface Optics {
  /** The distance that is sharp. */
  focus: number;
  /** The radius of the opening of the lens. */
  radius: number;
}

/** The number of samples of the view. After them, a new sample replaces a part of the old ones, so that a texture that loads late also appears. */
const VIEW_SAMPLES = 128;
/** A photo waits for this number of samples, so that it has no visible steps in the blur. */
const READY_SAMPLES = 48;
const MAX_PER_FRAME = 8;
/** The longest side of the second picture in px, and its number of samples. */
const FINE = { high: { size: 3840, scale: 2, samples: 256 }, low: { size: 1920, scale: 1, samples: 96 } };

/** The mean of many pictures of the scene. */
class Accumulator {
  count = 0;
  private readonly sample: RenderTarget;
  private front: RenderTarget;
  private back: RenderTarget;
  private readonly newest;
  private readonly before;
  private readonly weight = uniform(1);
  private readonly material = new NodeMaterial();
  private readonly quad = new QuadMesh(this.material);

  constructor(readonly width: number, readonly height: number, samples: number) {
    this.sample = new RenderTarget(width, height, { type: HalfFloatType, samples });
    const mean = () => new RenderTarget(width, height, { type: FloatType, minFilter: NearestFilter, magFilter: NearestFilter, depthBuffer: false });
    [this.front, this.back] = [mean(), mean()];
    this.newest = texture(this.sample.texture);
    this.before = texture(this.back.texture);
    this.material.fragmentNode = vec4(mix(this.before.rgb, this.newest.rgb.div(clamp(this.newest.a, 0.001, 1)), this.weight), 1);
  }

  get texture(): Texture {
    return this.front.texture;
  }

  /** Adds one picture from a point of the lens. `sun` also takes it from a point of the Sun, which gives soft shadows. */
  add({ renderer, scene, camera, bus }: GameContext, { focus, radius }: Optics, sun: boolean, most = Infinity): void {
    const i = this.count++;
    const [x, y] = discPoint(i, 'lens');
    const [px, py] = squarePoint(i, 'pixel');
    if (sun) {
      const [sx, sy] = discPoint(i, 'sun');
      bus.send('sampleSun', { x: sx, y: sy });
    }
    aimLens(camera, x * radius, y * radius, focus, (2 * px - 1) / this.width, (2 * py - 1) / this.height);
    renderer.setRenderTarget(this.sample);
    renderer.render(scene, camera);
    resetLens(camera);

    [this.front, this.back] = [this.back, this.front];
    this.before.value = this.back.texture;
    this.weight.value = 1 / Math.min(i + 1, most);
    renderer.setRenderTarget(this.front);
    this.quad.render(renderer);
    renderer.setRenderTarget(null);
  }

  dispose(): void {
    for (const target of [this.sample, this.front, this.back]) target.dispose();
    this.material.dispose();
  }
}

/** Finds the points of the scene behind the points of the window. */
class PointFinder {
  private readonly scene: RenderTarget;
  private readonly depth = new RenderTarget(1, 1, { type: FloatType, minFilter: NearestFilter, magFilter: NearestFilter, depthBuffer: false });
  private readonly material = new NodeMaterial();
  private readonly quad = new QuadMesh(this.material);

  /** `samples` must be the value of the view. A different value compiles all materials again, which stops the picture for about 1 s. */
  constructor(samples: number) {
    this.scene = new RenderTarget(1, 1, { type: HalfFloatType, samples, depthTexture: new DepthTexture(1, 1) });
    this.material.fragmentNode = vec4(texture(this.scene.depthTexture!).r, 0, 0, 1);
  }

  /** Returns the point in world coordinates, or `null` where the picture has no object. `x` and `y` are in CSS px. */
  async find({ renderer, scene, camera, cameraPosition }: GameContext, x: number, y: number): Promise<Vector3 | null> {
    const { near, far } = camera;
    const [width, height] = [innerWidth, innerHeight];
    const [scaleX, scaleY] = [camera.projectionMatrix.elements[0]!, camera.projectionMatrix.elements[5]!];
    const point = new Vector3((2 * x / width - 1) / scaleX, (1 - 2 * y / height) / scaleY, -1).applyQuaternion(camera.quaternion);
    const eye = cameraPosition.clone();

    camera.setViewOffset(width, height, x - 0.5, y - 0.5, 1, 1);
    renderer.setRenderTarget(this.scene);
    renderer.render(scene, camera);
    camera.clearViewOffset();
    renderer.setRenderTarget(this.depth);
    this.quad.render(renderer);
    renderer.setRenderTarget(null);

    const [depth] = await renderer.readRenderTargetPixelsAsync(this.depth, 0, 0, 1, 1);
    const distance = distanceOfDepth(depth!, near, far);
    return distance === Infinity ? null : point.multiplyScalar(distance).add(eye);
  }

  dispose(): void {
    this.scene.dispose();
    this.depth.dispose();
    this.material.dispose();
  }
}

/** The number of samples for each frame, so that the picture stays smooth on slow and fast computers. */
class Pace {
  samples = 4;

  adapt(seconds: number): void {
    if (seconds < 1 / 45) this.samples = Math.min(MAX_PER_FRAME, this.samples + 1);
    else if (seconds > 1 / 25) this.samples = Math.max(1, this.samples - 1);
  }
}

interface FineJob {
  mean: Accumulator;
  samples: number;
  done: (picture: HTMLCanvasElement) => void;
}

/**
 * Draws the frozen scene many times, from different points of the lens, and shows the mean. The blur is then
 * the blur of a real lens, and not a filter. The second picture has more pixels, and also takes samples of the Sun.
 */
export class PhotoRenderer {
  /** The brightness relative to the game. */
  readonly exposure = uniform(1);
  /** The strength of the grain. */
  readonly grain = uniform(0);
  private view: Accumulator | null = null;
  private fine: FineJob | null = null;
  private key = '';
  private readonly finder: PointFinder;
  private readonly pace = new Pace();
  private readonly shown = texture(new RenderTarget(1, 1).texture);
  private readonly cells = uniform(new Vector2(1, 1));
  private readonly screen: QuadMesh;
  private readonly file: QuadMesh;
  private snapshot: ((picture: HTMLCanvasElement) => void) | null = null;

  constructor(renderer: WebGPURenderer) {
    this.finder = new PointFinder(renderer.samples);
    const color = this.shown.rgb.mul(this.exposure).toVar();
    const cell = floor(uv().mul(this.cells));
    const noise = (x: number, y: number) => fract(sin(dot(cell, vec2(x, y))).mul(43758.5453));
    const random = noise(12.9898, 78.233).add(noise(39.346, 11.135)).sub(1);
    const light = luminance(color) as unknown as Node<'float'>;
    const picture = vec4(max(color.add(sqrt(max(light, 0)).mul(random).mul(this.grain)), 0), 1);
    const quad = (node: Node<'vec4'>) => {
      const material = new NodeMaterial();
      material.fragmentNode = node;
      return new QuadMesh(material);
    };
    this.screen = quad(picture);
    this.file = quad(clamp(renderOutput(picture, renderer.toneMapping, SRGBColorSpace) as unknown as Node<'vec4'>, float(0), float(1)));
  }

  /** The finished part of the second picture from 0 to 1, or `null` without one. */
  get progress(): number | null {
    return this.fine && this.fine.mean.count / this.fine.samples;
  }

  /** Returns the point of the scene at a point of the window in CSS px, or `null` where the picture has no object. */
  pointAt(ctx: GameContext, x: number, y: number): Promise<Vector3 | null> {
    return this.finder.find(ctx, x, y);
  }

  /** Gives the picture on the screen, as soon as it has enough samples. */
  capture(done: (picture: HTMLCanvasElement) => void): void {
    this.snapshot = done;
  }

  /** Starts the second picture. The camera and the lens must not change until `done`. */
  captureFine(ctx: GameContext, done: (picture: HTMLCanvasElement) => void): void {
    const { size, scale, samples } = FINE[ctx.quality === 'low' ? 'low' : 'high'];
    const { width, height } = ctx.renderer.domElement;
    const factor = Math.min(scale, size / Math.max(width, height));
    this.fine = { mean: new Accumulator(Math.round(width * factor), Math.round(height * factor), ctx.renderer.samples), samples, done };
  }

  draw(ctx: GameContext, optics: Optics, seconds: number): void {
    const { renderer, camera, cameraPosition } = ctx;
    const { width, height } = renderer.domElement;
    if (!this.view || this.view.width !== width || this.view.height !== height) {
      this.view?.dispose();
      this.view = new Accumulator(width, height, renderer.samples);
      this.cells.value.set(width, height);
    }
    const view = this.view;
    const key = [...cameraPosition.toArray(), ...camera.quaternion.toArray(), camera.fov, optics.focus, optics.radius].join();
    if (key !== this.key) {
      this.key = key;
      view.count = 0;
    }

    if (view.count > 0 || this.fine) this.pace.adapt(seconds);
    if (this.fine) this.advance(ctx, this.fine, optics);
    else {
      const samples = view.count < VIEW_SAMPLES ? this.pace.samples : 1;
      for (let i = 0; i < samples; i++) view.add(ctx, optics, false, VIEW_SAMPLES);
    }

    this.shown.value = view.texture;
    this.screen.render(renderer);
    if (this.snapshot && view.count >= READY_SAMPLES) {
      const done = this.snapshot;
      this.snapshot = null;
      const picture = document.createElement('canvas');
      Object.assign(picture, { width, height });
      picture.getContext('2d')!.drawImage(renderer.domElement, 0, 0);
      done(picture);
    }
  }

  private advance(ctx: GameContext, job: FineJob, optics: Optics): void {
    for (let i = 0; i < this.pace.samples && job.mean.count < job.samples; i++) job.mean.add(ctx, optics, true);
    if (job.mean.count < job.samples) return;
    this.fine = null;
    void this.develop(ctx.renderer, job.mean).then(job.done);
  }

  private async develop(renderer: WebGPURenderer, mean: Accumulator): Promise<HTMLCanvasElement> {
    const { width, height } = mean;
    const target = new RenderTarget(width, height, { type: UnsignedByteType, colorSpace: NoColorSpace, depthBuffer: false });
    this.shown.value = mean.texture;
    renderer.setRenderTarget(target);
    this.file.render(renderer);
    renderer.setRenderTarget(null);
    const pixels = await renderer.readRenderTargetPixelsAsync(target, 0, 0, width, height);
    target.dispose();
    mean.dispose();

    const picture = document.createElement('canvas');
    Object.assign(picture, { width, height });
    const image = new ImageData(width, height);
    const row = width * 4;
    // WebGL gives the bottom row first.
    const upsideDown = 'isWebGLBackend' in renderer.backend;
    for (let y = 0; y < height; y++) image.data.set(pixels.subarray(y * row, (y + 1) * row) as Uint8Array, (upsideDown ? height - 1 - y : y) * row);
    picture.getContext('2d')!.putImageData(image, 0, 0);
    return picture;
  }

  dispose(): void {
    this.finder.dispose();
    this.view?.dispose();
    this.fine?.mean.dispose();
    this.view = this.fine = this.snapshot = null;
    this.key = '';
  }
}
