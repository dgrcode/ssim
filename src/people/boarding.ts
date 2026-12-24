import { Matrix4, Quaternion, Vector3 } from 'three';
import { BRIDGE_DECK_HEIGHT, BRIDGE_END, BRIDGE_START, BRIDGE_WIDTH } from '../vehicle/layout';
import type { GameContext } from '../core/types';
import type { SiteFrame } from '../core/sites';
import { Anchored } from './anchored';
import { assignCarriers, holdBaby, type Actor } from './cast';
import { cycleLength, footContact } from './pose';

export const BOARDING_SECONDS = 12;
const SPEED = 1.2;
const INSIDE = BRIDGE_END.z + 1.6;

/** The cinematic of the crew on the bridge to the ship. */
export class Boarding {
  readonly group = new Anchored();
  private time = 0;
  private steps: { actor: Actor; position: Vector3 }[] = [];
  private walkers: { actor: Actor; x: number; z: number; babies: Actor[] }[] = [];

  start(actors: Actor[]) {
    this.time = 0;
    const carriers = assignCarriers(actors);
    const walking = actors.filter((a) => !a.isBaby);
    const pairs = walking.length > 6;
    const spacing = pairs ? 1.05 : 1.2;
    const rows = pairs ? Math.ceil(walking.length / 2) : walking.length;
    const lead = INSIDE - SPEED * 11.8 + (rows - 1) * spacing;
    this.walkers = walking.map((actor, i) => {
      const row = pairs ? Math.floor(i / 2) : i;
      const x = pairs ? (i % 2 ? 1 : -1) * BRIDGE_WIDTH * 0.2 : (i % 2 ? 0.42 : -0.42) * Math.min(1, i);
      const babies = carriers.get(actor) ?? [];
      this.group.add(actor.group);
      actor.group.scale.setScalar(1);
      actor.person.setHelmet(true);
      actor.setBodyVisible(true);
      babies.forEach((baby, n) => {
        baby.person.setHelmet(true);
        baby.setBodyVisible(true);
        holdBaby(actor, baby, n);
      });
      return { actor, x, z: Math.min(lead, BRIDGE_END.z - 2) - row * spacing, babies };
    });
    this.group.visible = true;
  }

  /** Returns true when the cinematic is complete. */
  update(ctx: GameContext, frame: SiteFrame, dt: number): boolean {
    this.time += dt;
    const t = this.time;
    this.group.quaternion.copy(frame.orientation);

    let leadZ = -Infinity;
    for (const walker of this.walkers) {
      const { actor, x, babies } = walker;
      walker.z += SPEED * dt;
      const inside = walker.z > (t >= 3.6 && t < 8.2 ? BRIDGE_END.z - 1.2 : INSIDE);
      actor.group.visible = !inside;
      if (!inside) leadZ = Math.max(leadZ, walker.z);
      actor.group.position.set(x, BRIDGE_DECK_HEIGHT, walker.z);
      actor.group.rotation.set(0, Math.PI, 0);
      actor.setShadow(false);
      const previous = actor.phase;
      actor.phase += (SPEED * dt) / cycleLength('walk', actor.person.dims, SPEED);
      if (!inside && footContact(previous, actor.phase)) this.steps.push({ actor, position: actor.group.position });
      const wave = actor.isBaby ? 0 : Math.max(0, 1 - Math.abs(t - 6 - (walker.z % 3) * 0.4) * 1.3);
      actor.animate({ motion: 'walk', phase: actor.phase, speed: SPEED, time: t + x, carrying: babies.length > 0, wave: babies.length ? 0 : wave });
      babies.forEach((baby) => baby.animate({ motion: 'held', phase: 0, time: t }));
    }

    const eye = new Vector3();
    const target = new Vector3();
    const D = BRIDGE_DECK_HEIGHT;
    const focusZ = Math.min(BRIDGE_END.z - 2.5, Math.max(BRIDGE_START.z + 1, Number.isFinite(leadZ) ? leadZ : BRIDGE_END.z));
    if (t < 3.6) {
      eye.set(17 - t * 0.7, D + 4.5 - t * 0.3, -20 + t * 0.4);
      target.set(0, D + 0.5, -10);
    } else if (t < 8.2) {
      const p = (t - 3.6) / 4.6;
      eye.set(0.8 - p * 0.3, D + 2.25 + p * 0.1, BRIDGE_END.z - 0.1);
      target.set(-0.05, D + 0.85, focusZ - 2.5);
    } else {
      const p = Math.min(1, (t - 8.2) / 3.8);
      const e = p * p * (3 - 2 * p);
      eye.set(-11 - e * 17, D + 3.5 + e * 9, -11 + e * 8);
      target.set(0, D + 1 + e * 3, -8 + e * 4);
    }
    eye.applyQuaternion(frame.orientation).add(frame.origin);
    target.applyQuaternion(frame.orientation).add(frame.origin);
    const up = new Vector3(0, 1, 0).applyQuaternion(frame.orientation);
    ctx.cameraPosition.copy(eye);
    ctx.camera.quaternion.setFromRotationMatrix(new Matrix4().lookAt(eye, target, up));
    ctx.state.captain.position.set(0, D, focusZ).applyQuaternion(frame.orientation).add(frame.origin);
    for (const { actor, position } of this.steps) {
      const offset = position.clone().applyQuaternion(frame.orientation).add(frame.origin).sub(eye);
      const distance = offset.length();
      const pan = offset.applyQuaternion(ctx.camera.quaternion.clone().invert()).x / Math.max(1, distance);
      ctx.bus.send('footstep', { surface: 'metal', distance, height: actor.person.dims.height, pan });
    }
    this.steps.length = 0;
    this.group.eye = ctx.cameraPosition;
    this.group.world.copy(frame.origin);
    return t >= BOARDING_SECONDS;
  }

  stop() {
    this.group.visible = false;
    for (const { actor, babies } of this.walkers) {
      actor.group.removeFromParent();
      actor.group.visible = true;
      for (const baby of babies) baby.group.removeFromParent();
    }
    this.walkers = [];
    this.group.quaternion.copy(new Quaternion());
  }
}
