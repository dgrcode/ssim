import { PerspectiveCamera, Scene, Vector3 } from 'three';
import { WebGPURenderer } from 'three/webgpu';
import { createBus } from './bus';
import { createInput, createState, dateToGameTime } from './state';
import type { BodyData, BodyId, Ephemeris, GameContext, GameModule, Quality } from './types';

export interface EngineOptions {
  bodies: Record<BodyId, BodyData>;
  ephemeris: Ephemeris;
  /** The modules update in this order. */
  modules: GameModule[];
  /** Runs after the context exists and before the modules start. Development pages use it to set a start state. */
  prepare?: (ctx: GameContext) => void;
  /** Runs after the modules start and before the first frame. */
  ready?: (ctx: GameContext) => void;
}

/** Creates the renderer and the context, starts the modules, and runs the frame loop. */
export async function startEngine(options: EngineOptions): Promise<GameContext> {
  const query = new URLSearchParams(location.search);
  const quality = (query.get('quality') as Quality | null) ?? (matchMedia('(pointer: coarse)').matches ? 'low' : 'high');
  const renderer = new WebGPURenderer({ antialias: true, logarithmicDepthBuffer: true, forceWebGL: query.has('webgl') });
  renderer.setPixelRatio(Math.min(devicePixelRatio, quality === 'low' ? 1 : 1.5));
  renderer.setSize(innerWidth, innerHeight);
  document.body.prepend(renderer.domElement);
  await renderer.init();

  const camera = new PerspectiveCamera(55, innerWidth / innerHeight, 0.05, 1e14);
  const cameraPosition = new Vector3();
  const ctx: GameContext = {
    groundClearance: null,
    state: createState(dateToGameTime(new Date())),
    input: createInput(),
    bus: createBus(),
    bodies: options.bodies,
    ephemeris: options.ephemeris,
    scene: new Scene(),
    camera,
    cameraPosition,
    renderer,
    ui: document.getElementById('ui') ?? document.body,
    quality,
    toRender: (world, out) => out.copy(world).sub(cameraPosition),
  };
  options.prepare?.(ctx);
  for (const module of options.modules) await module.init(ctx);
  options.ready?.(ctx);

  document.getElementById('loading')?.remove();

  addEventListener('resize', () => {
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(innerWidth, innerHeight);
  });

  let last = performance.now();
  renderer.setAnimationLoop(() => {
    const now = performance.now();
    const real = Math.min((now - last) / 1000, 0.1);
    last = now;
    const { state } = ctx;
    const game = real * state.timeScale;
    state.time += game;
    for (const module of options.modules) module.update(ctx, { real, game });
    for (const module of options.modules) module.lateUpdate?.(ctx);
    renderer.render(ctx.scene, camera);
  });
  Object.assign(window, { game: ctx });
  return ctx;
}
