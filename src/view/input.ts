import type { ControlInput } from '../core/types';
import { gamepadAxes, keyboardAxes, mergeAxes, PAD, timeStepKey, type Axes } from './mapping';
import type { Direction } from './nav';

/** A single press. Held controls go to `ControlInput`. */
export type Press =
  | { type: 'action' | 'view' | 'menu' | 'back' | 'confirm' | 'target' | 'land' | 'fast' | 'quad' | 'jetpack' | 'photo' }
  | { type: 'timeScale'; index: number }
  | { type: 'timeStep'; step: 1 | -1 }
  | { type: 'nav'; direction: Direction };

export interface InputOptions {
  canvas: HTMLElement;
  /** True when a menu has the focus. Movement keys then move the focus. */
  menuActive(): boolean;
  press(press: Press): void;
}

const ARROWS: Record<string, Direction> = {
  ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right',
  KeyW: 'up', KeyS: 'down', KeyA: 'left', KeyD: 'right',
};

const PAD_DIRECTIONS: [number, Direction][] = [[PAD.up, 'up'], [PAD.down, 'down'], [PAD.left, 'left'], [PAD.right, 'right']];

export class InputController {
  /** Values from the on-screen touch controls. */
  readonly touch: Axes = { moveX: 0, moveForward: 0, roll: 0, thrust: 0, lookX: 0, lookY: 0 };
  touchJump = false;
  /** The look values of the right stick, without the pointer drag. */
  readonly stickLook = { x: 0, y: 0 };
  /** Pointer drag and wheel movement since the last `takeLook`. */
  private drag = { x: 0, y: 0, zoom: 0 };
  private keys = new Set<string>();
  private padButtons: boolean[] = [];
  private stick: Direction | null = null;
  private repeat = 0;
  private pointers = new Map<number, { x: number; y: number; moved: number }>();
  private pinch = 0;
  private abort = new AbortController();
  /** Called for a pointer press on the canvas that did not drag. */
  tap: (x: number, y: number) => void = () => {};

  constructor(private options: InputOptions) {
    const { signal } = this.abort;
    addEventListener('keydown', (e) => this.keyDown(e), { signal });
    addEventListener('keyup', (e) => this.keys.delete(e.code), { signal });
    addEventListener('blur', () => this.keys.clear(), { signal });
    const canvas = options.canvas;
    canvas.style.touchAction = 'none';
    canvas.addEventListener('pointerdown', (e) => {
      canvas.setPointerCapture(e.pointerId);
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, moved: 0 });
      this.pinch = 0;
    }, { signal });
    canvas.addEventListener('pointermove', (e) => {
      const p = this.pointers.get(e.pointerId);
      if (!p) return;
      const dx = e.clientX - p.x;
      const dy = e.clientY - p.y;
      Object.assign(p, { x: e.clientX, y: e.clientY, moved: p.moved + Math.abs(dx) + Math.abs(dy) });
      if (this.pointers.size === 1) {
        this.drag.x += dx;
        this.drag.y += dy;
      } else {
        const [a, b] = [...this.pointers.values()];
        const size = Math.hypot(a!.x - b!.x, a!.y - b!.y);
        if (this.pinch) this.drag.zoom += (this.pinch - size) * 3;
        this.pinch = size;
      }
    }, { signal });
    const release = (e: PointerEvent) => {
      const p = this.pointers.get(e.pointerId);
      if (p && p.moved < 6 && e.type === 'pointerup') this.tap(e.clientX, e.clientY);
      this.pointers.delete(e.pointerId);
      this.pinch = 0;
    };
    canvas.addEventListener('pointerup', release, { signal });
    canvas.addEventListener('pointercancel', release, { signal });
    canvas.addEventListener('wheel', (e) => {
      this.drag.zoom += e.deltaY;
      e.preventDefault();
    }, { signal, passive: false });
  }

  dispose(): void {
    this.abort.abort();
  }

  takeLook(): { x: number; y: number; zoom: number } {
    const out = this.drag;
    this.drag = { x: 0, y: 0, zoom: 0 };
    return out;
  }

  private keyDown(e: KeyboardEvent): void {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const target = e.target as HTMLElement | null;
    if (target?.tagName === 'INPUT') {
      if (e.code === 'Enter' || e.code === 'Escape') target.blur();
      return;
    }
    const menu = this.options.menuActive();
    const { press } = this.options;
    const digit = /^(?:Digit|Numpad)([1-7])$/.exec(e.code);
    const direction = ARROWS[e.code];
    const timeStep = timeStepKey(e);
    let handled = true;
    if (menu && direction) press({ type: 'nav', direction });
    else if (e.code === 'Space' || e.code === 'Enter' || e.code === 'NumpadEnter') {
      if (!e.repeat) press({ type: menu ? 'confirm' : 'action' });
      if (!menu) this.keys.add(e.code);
    } else if (e.code === 'Tab') press(menu ? { type: 'nav', direction: e.shiftKey ? 'left' : 'right' } : { type: 'menu' });
    else if (e.code === 'Escape' || e.code === 'Backspace') press({ type: 'back' });
    else if (e.code === 'KeyV' && !e.repeat) press({ type: 'view' });
    else if (e.code === 'KeyT' && !e.repeat) press({ type: 'target' });
    else if (e.code === 'KeyL' && !e.repeat) press({ type: 'land' });
    else if (e.code === 'KeyF' && !e.repeat) press({ type: 'fast' });
    else if (e.code === 'KeyR' && !e.repeat) press({ type: 'quad' });
    else if (e.code === 'KeyJ' && !e.repeat) press({ type: 'jetpack' });
    else if (e.code === 'KeyP' && !e.repeat) press({ type: 'photo' });
    else if (timeStep) {
      if (!e.repeat) press({ type: 'timeStep', step: timeStep });
    } else if (digit) press({ type: 'timeScale', index: Number(digit[1]) - 1 });
    else {
      this.keys.add(e.code);
      handled = !!direction;
    }
    if (handled) e.preventDefault();
  }

  private readPad(dt: number): Axes[] {
    const pads = navigator.getGamepads?.() ?? [];
    const pad = [...pads].find((p) => p?.connected && p.mapping === 'standard') ?? [...pads].find((p) => p?.connected);
    if (!pad) {
      this.padButtons = [];
      return [];
    }
    const { press, menuActive } = this.options;
    const was = this.padButtons;
    this.padButtons = pad.buttons.map((b) => b.pressed);
    const down = (i: number) => this.padButtons[i] && !was[i];
    const menu = menuActive();
    if (down(PAD.a)) press({ type: menu ? 'confirm' : 'action' });
    if (menu && down(PAD.b)) press({ type: 'back' });
    if (!menu && down(PAD.x)) press({ type: 'quad' });
    if (!menu && down(PAD.b)) press({ type: 'jetpack' });
    if (down(PAD.y)) press({ type: 'view' });
    if (down(PAD.start) || down(PAD.back)) press({ type: menu ? 'back' : 'menu' });
    if (down(PAD.lb)) press({ type: 'timeStep', step: -1 });
    if (down(PAD.rb)) press({ type: 'timeStep', step: 1 });
    for (const [button, direction] of PAD_DIRECTIONS) if (down(button)) press({ type: 'nav', direction });

    const axes = gamepadAxes(pad.axes, pad.buttons);
    if (!menu) return [axes];
    let stick: Direction | null = null;
    if (Math.abs(axes.moveX) > 0.6) stick = axes.moveX > 0 ? 'right' : 'left';
    else if (Math.abs(axes.moveForward) > 0.6) stick = axes.moveForward > 0 ? 'up' : 'down';
    this.repeat -= dt;
    if (stick && (stick !== this.stick || this.repeat <= 0)) {
      press({ type: 'nav', direction: stick });
      this.repeat = stick === this.stick ? 0.18 : 0.4;
    }
    this.stick = stick;
    return [{ ...axes, moveX: 0, moveForward: 0, roll: 0, thrust: 0 }];
  }

  /**
   * Writes the held controls to `input`.
   * `walk` makes Space and the A button a jump. It makes the roll keys and the side keys turn the captain.
   * `drive` makes Space and the A button the brake. The side keys steer.
   */
  update(input: ControlInput, dt: number, mode: 'fly' | 'walk' | 'drive'): void {
    const walking = mode === 'walk';
    const pad = this.readPad(dt);
    const menu = this.options.menuActive();
    const keys = keyboardAxes(this.keys);
    const keyboard = menu ? [] : [walking ? { ...keys, moveX: 0, lookX: keys.moveX } : keys];
    const axes = mergeAxes(...pad, ...keyboard, this.touch);
    Object.assign(this.stickLook, { x: axes.lookX, y: axes.lookY });
    const dragRate = (pixels: number) => Math.max(-1, Math.min(1, pixels / (Math.max(dt, 1 / 120) * 500)));
    Object.assign(input, {
      moveX: axes.moveX,
      moveForward: axes.moveForward,
      yaw: axes.moveX,
      pitch: axes.moveForward,
      roll: axes.roll,
      thrust: axes.thrust,
      lookX: Math.max(-1, Math.min(1, axes.lookX + (walking && !menu ? keys.roll : 0) + dragRate(this.drag.x))),
      lookY: Math.max(-1, Math.min(1, axes.lookY - dragRate(this.drag.y))),
      jump: mode !== 'fly' && !menu && (this.touchJump || this.keys.has('Space') || (this.padButtons[PAD.a] ?? false)),
    });
  }
}
