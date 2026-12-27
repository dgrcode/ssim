import { stepSurface } from '../core/ground';
import type { AlertLevel, GameModule } from '../core/types';
import { fetchSteps } from './footsteps';
import { computeMix, countdownBeat, raisedAlert, type Mix } from './mix';
import { Synth } from './synth';
import { COUNTDOWN_LENGTH, fetchVoice } from './voice';

function typing(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));
}

export function createAudioModule(): GameModule {
  let synth: Synth | null = null;
  const recordings = fetchSteps();
  const voice = fetchVoice();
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
      synth = new Synth(new AudioContext(), recordings, voice);
      synth.setMuted(muted);
    }
    const context = synth.context as AudioContext;
    if (context.state === 'suspended' && !document.hidden) void context.resume();
  };

  const before = {
    throttle: 0, attached: true, landedOn: null as string | null, boosterLanded: false, phase: 'crew', clock: -10, crash: false,
    alerts: { pressure: 'normal', temperature: 'normal', aerodynamic: 'normal', atmosphere: 'normal' } as Record<string, AlertLevel>,
    grounded: true, started: false,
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
      for (const command of ['setTarget', 'toggleView', 'toggleFastTravel', 'setTimeScale', 'land', 'takeOff', 'exitShip', 'enterShip', 'toggleQuad', 'toggleJetpack', 'takePhoto'] as const) {
        ctx.bus.on(command, click);
      }
      ctx.bus.on('crewReady', () => synth?.chime());
      ctx.bus.on('footstep', (step) => synth?.step(step, mix?.world ?? 0));
    },

    update(ctx) {
      const { state } = ctx;
      if (state.photo) {
        if (mix) synth?.apply({ ...mix, engine: 0, crackle: 0, wind: 0, hum: 0, breathing: 0, motor: 0, music: 0, world: 0 });
        synth?.hush();
        return;
      }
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
        quad: state.phase === 'surface' && state.captain.quad === 'driving' ? env.speed : null,
        jets: state.phase === 'surface' ? state.captain.jets : 0,
      });
      synth?.apply(mix);

      if (before.started) {
        if (throttle > 0.05 && before.throttle <= 0.05) synth?.ignition(mix.ear === 'cabin' ? 0.8 : mix.engine);
        if (before.attached && !state.booster.attached) synth?.separation(mix.world);
        if (before.landedOn === null && state.ship.landedOn !== null) synth?.thump(mix.world);
        if (!before.boosterLanded && state.booster.landed) synth?.thump(mix.world * 0.6);
        if (before.phase === 'ascent' && state.phase === 'space') synth?.chime();
        const counting = state.phase === 'launchpad' && state.launch.waitingFor === null;
        const beat = counting ? countdownBeat(before.clock, state.launch.clock) : null;
        if (counting && synth?.canSay('countdown')) synth.say('countdown', state.launch.clock + COUNTDOWN_LENGTH);
        else if (beat !== null) synth?.countdown(beat);
        if (before.phase === 'launchpad' && state.phase === 'ascent') synth?.say('liftoff');
        if (state.phase === 'crew' && before.phase !== 'crew') synth?.hush();
        const rank = raisedAlert(before.alerts, env.alerts);
        if (rank || (state.ship.crashIndicator && !before.crash)) synth?.alert(rank || 2);
      }
      if (state.phase === 'surface' && before.phase === 'surface' && state.captain.grounded && !before.grounded) {
        synth?.step({ surface: stepSurface(state.ship.landedOn), distance: 0, height: 1.8, pan: 0 }, mix.world * 1.5);
      }

      Object.assign(before, {
        throttle, attached: state.booster.attached, landedOn: state.ship.landedOn, boosterLanded: state.booster.landed,
        phase: state.phase, clock: state.launch.clock, crash: state.ship.crashIndicator, grounded: state.captain.grounded, started: true,
      });
      Object.assign(before.alerts, env.alerts);
    },
  };
}
