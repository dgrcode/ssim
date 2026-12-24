import { BoxGeometry, CircleGeometry, Color, Group, Mesh, Quaternion, SphereGeometry, Vector3 } from 'three';
import { MeshBasicNodeMaterial } from 'three/webgpu';
import { color, float, mix, positionLocal, smoothstep, uv, vec2 } from 'three/tsl';
import type { GameContext } from '../core/types';
import { Actor } from './cast';
import { backdropMaterial, lighting } from './materials';
import { Anchored } from './anchored';
import { RISER, stageLayout, type StageSpot } from './layout2d';

const studioColor = (hex: number) => color(new Color(hex)).mul(lighting.gain);

function floorMaterial(inner: number, outer: number) {
  const material = new MeshBasicNodeMaterial();
  const d = uv().sub(vec2(0.5, 0.5)).length().mul(2);
  material.colorNode = mix(studioColor(inner), studioColor(outer), smoothstep(float(0.05), float(0.85), d));
  return material;
}

/** The well-lit stage of the crew selection. It surrounds the camera, so nothing else is visible. */
export class Studio {
  readonly group = new Anchored();
  private people = new Group();
  private risers: Mesh[] = [];
  private spots = new Map<Actor, StageSpot & { born: number }>();
  private distance = 4;
  private focus = 0.9;
  private time = 0;
  private anchor = new Vector3();
  private waveAt = new Map<Actor, number>();

  constructor() {
    backdropMaterial.colorNode = mix(
      mix(studioColor(0x2b3558), studioColor(0x5f7fb4), smoothstep(float(-2), float(5), positionLocal.y)),
      studioColor(0x0d1230), smoothstep(float(5), float(24), positionLocal.y),
    );
    const sky = new Mesh(new SphereGeometry(40, 32, 24), backdropMaterial);
    const floor = new Mesh(new CircleGeometry(22, 64).rotateX(-Math.PI / 2), floorMaterial(0x8fa3c9, 0x2b3558));
    floor.position.y = -0.005;
    const riser = floorMaterial(0x7488b3, 0x4a5a86);
    for (let row = 1; row < 3; row++) {
      const step = new Mesh(new BoxGeometry(1, row * RISER, 0.72), riser);
      step.position.set(0, (row * RISER) / 2 - 0.004, row * 0.75);
      this.risers.push(step);
    }
    for (const mesh of [sky, floor, ...this.risers]) mesh.frustumCulled = false;
    this.group.add(sky, floor, ...this.risers, this.people);
  }

  update(ctx: GameContext, actors: Actor[], dt: number, anchor: Vector3, orientation: Quaternion) {
    this.time += dt;
    this.group.visible = true;
    const spots = stageLayout(actors.map((a) => a.person.member.type));

    for (const actor of [...this.spots.keys()]) if (!actors.includes(actor)) this.spots.delete(actor);
    actors.forEach((actor, i) => {
      const spot = spots[i]!;
      let current = this.spots.get(actor);
      if (!current) {
        current = { ...spot, born: this.time };
        this.spots.set(actor, current);
        this.waveAt.set(actor, this.time + 0.2 + (this.spots.size > 1 && this.time < 0.1 ? i * 0.7 : 0));
      }
      const k = 1 - Math.exp(-dt * 8);
      current.x += (spot.x - current.x) * k;
      current.y += (spot.y - current.y) * k;
      current.z += (spot.z - current.z) * k;
      if (actor.group.parent !== this.people) this.people.add(actor.group);
      const age = Math.min(1, (this.time - current.born) / 0.45);
      actor.group.scale.setScalar(Math.max(0.01, 1 + 2.2 * (age - 1) ** 3 + 1.2 * (age - 1) ** 2));
      actor.person.setHelmet(false);
      actor.setBodyVisible(true);
      actor.setShadow(true);

      let waveStart = this.waveAt.get(actor) ?? 2 + ((i * 7.3) % 9);
      if (this.time > waveStart + 1.8) waveStart = this.time + 6 + Math.random() * (6 + actors.length * 2);
      this.waveAt.set(actor, waveStart);
      const w = this.time - waveStart;
      const wave = w > 0 && w < 1.8 ? Math.min(1, w * 3.5, (1.8 - w) * 3.5) : 0;

      if (actor.isBaby) {
        const sway = Math.sin(this.time * 0.5 + i);
        actor.group.position.set(current.x + sway * 0.1, current.y, current.z);
        actor.group.rotation.set(0, (i % 2 ? -1 : 1) * 0.75 + sway * 0.2, 0);
        actor.phase += Math.abs(Math.cos(this.time * 0.5 + i)) * dt * 0.55;
        actor.animate({ motion: 'crawl', phase: actor.phase, time: this.time + i });
      } else {
        actor.group.position.set(current.x, current.y, current.z);
        actor.group.rotation.set(0, -current.x * 0.09, 0);
        actor.animate({ motion: 'idle', phase: 0, time: this.time + i * 1.37, wave });
      }
    });

    this.risers.forEach((riser, n) => {
      const xs = spots.filter((s) => Math.abs(s.y - (n + 1) * RISER) < 0.01).map((s) => Math.abs(s.x));
      riser.visible = xs.length > 0;
      riser.scale.x = Math.max(0, ...xs) * 2 + 0.9;
    });

    this.anchor.copy(anchor);
    this.group.quaternion.copy(orientation);
    this.frame(ctx, spots, actors, dt);
    this.group.eye = ctx.cameraPosition;
    this.group.world.copy(anchor);
  }

  /** Moves the camera so that the crew fills the center and the sides stay free for the interface. */
  private frame(ctx: GameContext, spots: StageSpot[], actors: Actor[], dt: number) {
    const halfWidth = Math.max(0.55, ...spots.map((s) => Math.abs(s.x) + 0.42));
    const top = Math.max(1.3, ...spots.map((s, i) => s.y + (actors[i]!.isBaby ? 0.55 : actors[i]!.person.dims.height + 0.08)));
    const front = Math.min(0, ...spots.map((s) => s.z));
    const tan = Math.tan((ctx.camera.fov * Math.PI) / 360);
    const aspect = ctx.camera.aspect;
    const widthShare = aspect > 1.2 ? 0.46 : 0.92;
    const distance = Math.max(2.7, halfWidth / (tan * aspect * widthShare), (top * 0.5 + 0.12) / (tan * 0.72)) - front * 0.7;
    const k = 1 - Math.exp(-dt * 3);
    this.distance += (distance - this.distance) * (this.time < 0.3 ? 1 : k);
    this.focus += (top * 0.5 - this.focus) * (this.time < 0.3 ? 1 : k);

    const drift = Math.sin(this.time * 0.21) * 0.035;
    const height = this.focus + this.distance * 0.17;
    const local = new Vector3(Math.sin(drift) * this.distance, height, -Math.cos(drift) * this.distance);
    const look = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI - drift);
    look.multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -Math.atan2(height - this.focus, this.distance)));
    ctx.cameraPosition.copy(local).applyQuaternion(this.group.quaternion).add(this.anchor);
    ctx.camera.quaternion.copy(this.group.quaternion).multiply(look);
  }

  hide() {
    this.group.visible = false;
    this.spots.clear();
    this.waveAt.clear();
    this.time = 0;
  }
}
