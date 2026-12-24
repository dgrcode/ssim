/**
 * The mapping from keys and gamepad controls to `ControlInput` values.
 * Positive `pitch` and `moveForward` come from W, the up arrow, or a stick that points up.
 * Positive `yaw` and `moveX` point to the right. Positive `roll` is clockwise.
 */
export interface Axes {
  moveX: number;
  moveForward: number;
  roll: number;
  thrust: number;
  lookX: number;
  lookY: number;
}

export const TIME_SCALES = [1, 10, 30, 100, 300, 1000, 3000] as const;

/** Returns the next time speed in a direction, or the same value at an end of the list. */
export function stepTimeScale(current: number, step: 1 | -1): number {
  if (step > 0) return TIME_SCALES.find((s) => s > current) ?? TIME_SCALES[TIME_SCALES.length - 1]!;
  return [...TIME_SCALES].reverse().find((s) => s < current) ?? TIME_SCALES[0];
}

/** The time speed change of a key: `.` is faster and `,` is slower, also while Shift is down for the engines. */
export function timeStepKey({ key, code, shiftKey }: Pick<KeyboardEvent, 'key' | 'code' | 'shiftKey'>): 1 | -1 | null {
  if (key === '.' || (shiftKey && code === 'Period')) return 1;
  return key === ',' || (shiftKey && code === 'Comma') ? -1 : null;
}

const clamp = (v: number) => Math.max(-1, Math.min(1, v));

export function keyboardAxes(keys: ReadonlySet<string>): Axes {
  const any = (...codes: string[]) => (codes.some((c) => keys.has(c)) ? 1 : 0);
  return {
    moveX: any('KeyD', 'ArrowRight') - any('KeyA', 'ArrowLeft'),
    moveForward: any('KeyW', 'ArrowUp') - any('KeyS', 'ArrowDown'),
    roll: any('KeyE') - any('KeyQ'),
    thrust: any('ShiftLeft', 'ShiftRight'),
    lookX: 0,
    lookY: 0,
  };
}

/** Applies a radial dead zone to a stick and keeps the full range outside it. */
export function deadZone(x: number, y: number, zone = 0.15): [number, number] {
  const length = Math.hypot(x, y);
  if (length <= zone) return [0, 0];
  const scale = Math.min(1, (length - zone) / (1 - zone)) / length;
  return [x * scale, y * scale];
}

/** Button and axis numbers of the standard Gamepad API layout. */
export const PAD = { a: 0, b: 1, x: 2, y: 3, lb: 4, rb: 5, lt: 6, rt: 7, back: 8, start: 9, up: 12, down: 13, left: 14, right: 15 } as const;

export function gamepadAxes(axes: readonly number[], buttons: readonly { value: number; pressed: boolean }[]): Axes {
  const [lx, ly] = deadZone(axes[0] ?? 0, axes[1] ?? 0);
  const [rx, ry] = deadZone(axes[2] ?? 0, axes[3] ?? 0);
  return {
    moveX: lx,
    moveForward: -ly || 0,
    roll: (buttons[PAD.b]?.pressed ? 1 : 0) - (buttons[PAD.x]?.pressed ? 1 : 0),
    thrust: buttons[PAD.rt]?.value ?? 0,
    lookX: rx,
    lookY: -ry || 0,
  };
}

export function mergeAxes(...sources: readonly Axes[]): Axes {
  const out: Axes = { moveX: 0, moveForward: 0, roll: 0, thrust: 0, lookX: 0, lookY: 0 };
  for (const source of sources) {
    for (const key of Object.keys(out) as (keyof Axes)[]) out[key] = clamp(out[key] + source[key]);
  }
  return out;
}
