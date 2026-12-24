/** Positions and velocities in a local frame of the ground. +Y is up. */
export interface Walker {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  grounded: boolean;
}

export interface WalkWorld {
  /** Gravity in m/s². */
  gravity: number;
  ground(x: number, z: number): number;
}

export interface WalkCommand {
  /** The wanted horizontal velocity in m/s. */
  vx: number;
  vz: number;
  jump: boolean;
}

/** The speed in m/s that a jump starts with. It is the same on all bodies, so low gravity gives high jumps. */
export const JUMP_SPEED = 2.4;

/** The largest horizontal acceleration on the ground. The weight gives one part, and boots that dig into the ground give a constant part. */
export function traction(gravity: number): number {
  return Math.min(9, 2.4 + gravity);
}

export function topSpeed(gravity: number): number {
  return gravity > 4 ? 3.2 : 2.6;
}

export function createWalker(x = 0, y = 0, z = 0): Walker {
  return { x, y, z, vx: 0, vy: 0, vz: 0, grounded: true };
}

function substep(w: Walker, command: WalkCommand, world: WalkWorld, dt: number) {
  if (w.grounded) {
    const dx = command.vx - w.vx;
    const dz = command.vz - w.vz;
    const change = Math.hypot(dx, dz);
    const limit = traction(world.gravity) * dt;
    const k = change > limit ? limit / change : 1;
    w.vx += dx * k;
    w.vz += dz * k;
    if (command.jump) {
      w.vy = JUMP_SPEED;
      w.grounded = false;
    }
  }
  if (!w.grounded) {
    w.vy -= world.gravity * dt;
    w.y += w.vy * dt + 0.5 * world.gravity * dt * dt;
  }
  w.x += w.vx * dt;
  w.z += w.vz * dt;
  const floor = world.ground(w.x, w.z);
  const stick = 0.02 + Math.hypot(w.vx, w.vz) * dt;
  if (w.y <= floor || (w.grounded && w.y - floor <= stick)) {
    w.y = floor;
    w.vy = 0;
    w.grounded = true;
  } else {
    w.grounded = false;
  }
}

export function stepWalker(w: Walker, command: WalkCommand, world: WalkWorld, dt: number): void {
  const count = Math.max(1, Math.ceil(dt / (1 / 120)));
  for (let i = 0; i < count; i++) substep(w, command, world, dt / count);
}

/** Pushes the walker out of a vertical cylinder and removes the velocity toward its axis. */
export function avoidCircle(w: Pick<Walker, 'x' | 'z' | 'vx' | 'vz'>, x: number, z: number, radius: number): void {
  const dx = w.x - x;
  const dz = w.z - z;
  const d = Math.hypot(dx, dz);
  if (d >= radius) return;
  const nx = d > 1e-6 ? dx / d : 1;
  const nz = d > 1e-6 ? dz / d : 0;
  w.x = x + nx * radius;
  w.z = z + nz * radius;
  const inward = w.vx * nx + w.vz * nz;
  if (inward < 0) {
    w.vx -= inward * nx;
    w.vz -= inward * nz;
  }
}

/** Gently turns a walker back that is farther than `limit` from a point. It returns true while it does that. */
export function guideBack(w: Pick<Walker, 'x' | 'z' | 'vx' | 'vz'>, x: number, z: number, limit: number, dt: number): boolean {
  const dx = x - w.x;
  const dz = z - w.z;
  const d = Math.hypot(dx, dz);
  if (d <= limit) return false;
  const excess = d - limit;
  const pull = Math.min(1, excess / 15);
  const along = (w.vx * dx + w.vz * dz) / d;
  const wanted = pull * 2.5;
  if (along < wanted) {
    const gain = Math.min(wanted - along, (2 + excess * 0.5) * dt);
    w.vx += (dx / d) * gain;
    w.vz += (dz / d) * gain;
  }
  return true;
}
