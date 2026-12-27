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
  /** Shows the current step and the completed part, from 0 to 1. */
  progress?: (label: string, part: number) => void;
  /** Runs one time, when the first complete picture is on the canvas. */
  started?: () => void;
}

/** The number of frames until all modules show their start state. */
const START_FRAMES = 3;

/** Waits until the browser can draw the page. A page in the background does not draw, so there is also a time limit. */
const painted = () => new Promise<void>((resolve) => {
  setTimeout(resolve, 100);
  requestAnimationFrame(() => setTimeout(resolve));
});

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
    draw: null,
    ui: document.getElementById('ui') ?? document.body,
    quality,
    toRender: (world, out) => out.copy(world).sub(cameraPosition),
  };
  options.prepare?.(ctx);
  let complete = 0;
  for (const module of options.modules) {
    const { label, share } = module.loading ?? { label: '', share: 0 };
    if (label) {
      options.progress?.(label, complete);
      await painted();
    }
    await module.init(ctx, (part) => options.progress?.(label, complete + part * share));
    complete += share;
  }
  options.ready?.(ctx);
  options.progress?.('Crew quarters', complete);
  await painted();

  addEventListener('resize', () => {
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(innerWidth, innerHeight);
  });

  let last = performance.now();
  let frames = 0;
  renderer.setAnimationLoop(() => {
    const now = performance.now();
    const real = Math.min((now - last) / 1000, 0.1);
    last = now;
    const { state } = ctx;
    const { photo } = state;
    const game = photo ? 0 : real * state.timeScale;
    state.time += game;
    const active = photo ? options.modules.filter((module) => module.inPhoto !== 'skip') : options.modules;
    for (const module of active) module.update(ctx, { real: photo && module.inPhoto !== 'live' ? 0 : real, game });
    for (const module of active) module.lateUpdate?.(ctx);
    if (ctx.draw) ctx.draw();
    else renderer.render(ctx.scene, camera);
    if (++frames === START_FRAMES) options.started?.();
  });
  Object.assign(window, { game: ctx });
  return ctx;
}
