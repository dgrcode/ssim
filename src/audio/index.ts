import { Vector3 } from 'three';
import type { AlertLevel, GameContext, GameModule } from '../core/types';
import { computeMix, countdownBeat, raisedAlert, type Mix } from './mix';
import { Synth } from './synth';

const STRIDE = 0.75;

function typing(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));
}

export function createAudioModule(): GameModule {
  let synth: Synth | null = null;
  let muted = false;
  let mix: Mix | null = null;
  let lastClick = 0;

  const click = () => {
    const now = performance.now();
    if (now - lastClick < 60) return;
    lastClick = now;
    synth?.click();
  };

  /** Browsers permit audio only after a user gesture. */
  const unlock = () => {
    if (!synth) {
      synth = new Synth(new AudioContext());
      synth.setMuted(muted);
    }
    const context = synth.context as AudioContext;
    if (context.state === 'suspended' && !document.hidden) void context.resume();
  };

  const before = {
    throttle: 0, attached: true, landedOn: null as string | null, boosterLanded: false, phase: 'crew', clock: -10, crash: false,
    alerts: { pressure: 'normal', temperature: 'normal', aerodynamic: 'normal', atmosphere: 'normal' } as Record<string, AlertLevel>,
    relative: new Vector3(), grounded: true, walked: 0, boardingStep: 0, started: false,
  };

  const footsteps = (ctx: GameContext, real: number, level: number) => {
    const { state } = ctx;
    const relative = state.captain.position.clone().sub(state.ship.position);
    if (state.phase === 'surface' && before.phase === 'surface') {
      const move = relative.clone().sub(before.relative);
      const up = new Vector3(0, 1, 0).applyQuaternion(state.captain.orientation);
      move.addScaledVector(up, -move.dot(up));
      const distance = move.length();
      const surface = state.ship.landedOn === 'moon' ? 'regolith' : 'grass';
      if (state.captain.grounded && !before.grounded) synth?.step(surface, level * 1.6);
      if (state.captain.grounded && distance < 8 * real) {
        before.walked += distance;
        if (before.walked > STRIDE) {
          before.walked = 0;
          synth?.step(surface, level);
        }
      }
    }
    before.relative.copy(relative);
    before.grounded = state.captain.grounded;
    if (state.phase === 'boarding') {
      before.boardingStep -= real;
      if (before.boardingStep <= 0) {
        before.boardingStep = 0.34;
        synth?.step('metal', level);
      }
    }
  };

  return {
    init(ctx) {
      try {
        muted = localStorage.getItem('ssim-muted') === '1';
      } catch {
        muted = false;
      }
      for (const type of ['pointerdown', 'keydown', 'touchend']) addEventListener(type, unlock, { capture: true });
      addEventListener('keydown', (event) => {
        if (event.code !== 'KeyM' || event.repeat || event.metaKey || event.ctrlKey || typing(event.target)) return;
        muted = !muted;
        synth?.setMuted(muted);
        try {
          localStorage.setItem('ssim-muted', muted ? '1' : '0');
        } catch {
          return;
        }
      });
      document.addEventListener('visibilitychange', () => {
        const context = synth?.context as AudioContext | undefined;
        if (document.hidden) void context?.suspend();
        else void context?.resume();
      });
      ctx.ui.addEventListener('pointerdown', (event) => {
        if (event.target instanceof Element && event.target.closest('button, [role="button"], select')) click();
      }, { capture: true });
      for (const command of ['setTarget', 'toggleView', 'toggleFastTravel', 'setTimeScale', 'land', 'takeOff', 'exitShip', 'enterShip'] as const) {
        ctx.bus.on(command, click);
      }
      ctx.bus.on('crewReady', () => synth?.chime());
    },

    update(ctx, dt) {
      const { state } = ctx;
      const throttle = Math.max(state.ship.throttle, state.booster.attached ? state.booster.throttle : 0);
      const env = state.environment;
      mix = computeMix({
        phase: state.phase,
        view: state.view,
        density: env.density,
        speed: env.speed,
        throttle,
        distance: ctx.cameraPosition.distanceTo(state.ship.position),
        fastTravel: state.ship.fastTravel,
      });
      synth?.apply(mix);

      if (before.started) {
        if (throttle > 0.05 && before.throttle <= 0.05) synth?.ignition(mix.ear === 'cabin' ? 0.8 : mix.engine);
        if (before.attached && !state.booster.attached) synth?.separation(mix.world);
        if (before.landedOn === null && state.ship.landedOn !== null) synth?.thump(mix.world);
        if (!before.boosterLanded && state.booster.landed) synth?.thump(mix.world * 0.6);
        if (before.phase === 'ascent' && state.phase === 'space') synth?.chime();
        const beat = state.phase === 'launchpad' && state.launch.waitingFor === null ? countdownBeat(before.clock, state.launch.clock) : null;
        if (beat !== null) synth?.countdown(beat);
        const rank = raisedAlert(before.alerts, env.alerts);
        if (rank || (state.ship.crashIndicator && !before.crash)) synth?.alert(rank || 2);
      }
      footsteps(ctx, dt.real, mix.world);

      Object.assign(before, {
        throttle, attached: state.booster.attached, landedOn: state.ship.landedOn, boosterLanded: state.booster.landed,
        phase: state.phase, clock: state.launch.clock, crash: state.ship.crashIndicator, started: true,
      });
      Object.assign(before.alerts, env.alerts);
    },
  };
}
