import type { AutopilotMode } from '../core/types';

/** The time in s without input after which the camera returns, when the ship is in a new orbit. */
const RETURN_DELAY = 2;

/** Decides when the player has full control of the camera direction in manual flight. */
export class FreeView {
  /** True when the camera must not turn automatically. */
  active = false;
  /** True when the ship was not in a stable orbit at some time since the start of the manual flight. */
  private away = false;
  private idle = 0;

  /** `stable` is true in a stable orbit near a body. `looking` is true when the player turns the camera. */
  update(dt: number, autopilot: AutopilotMode, stable: boolean, looking: boolean): void {
    if (autopilot === 'manual') {
      if (!this.active) this.away = false;
      this.active = true;
    } else if (autopilot !== 'coast') this.active = false;
    if (!this.active) return;
    if (!stable) this.away = true;
    this.idle = autopilot === 'manual' || looking ? 0 : this.idle + dt;
    if (stable && this.away && this.idle > RETURN_DELAY) this.active = false;
  }
}
