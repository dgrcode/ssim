import { BoxGeometry, CircleGeometry, Color, Group, Matrix4, Mesh, Quaternion, SphereGeometry, Vector3 } from 'three';
import { MeshBasicNodeMaterial } from 'three/webgpu';
import { color, float, mix, positionLocal, smoothstep, uv, vec2 } from 'three/tsl';
import type { CrewMember, GameContext } from '../core/types';
import { Actor } from './cast';
import { dimsOf } from './dims';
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

/** The height of a raised hand, as a part of the body height. */
const WAVE_REACH = 1.2;

/** The well-lit stage of the crew selection. It surrounds the camera, so nothing else is visible. */
export class Studio {
  readonly group = new Anchored();
  private crowd = new Group();
  private risers: Mesh[] = [];
  private spots = new Map<Actor, StageSpot & { born: number }>();
  /** The smooth values of the camera: the point that it turns around, the distance, and the angles. */
  private center = new Vector3();
  private distance = 4;
  private yaw = 0;
  private pitch = 0;
  /** The middle of the free part of the window, from -1 to 1. */
  private free = { x: 0, y: 0 };
  private focus: string | null = null;
  /** The people on the stage. Some of them can have no actor yet. */
  private people: CrewMember[] = [];
  private actors: Actor[] = [];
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
    this.group.add(sky, floor, ...this.risers, this.crowd);
  }

  /** Shows the crew stage. `ready` has the actors that exist now. The people from before stay until the first new person is ready. */
  update(ctx: GameContext, ready: Actor[], dt: number, anchor: Vector3, orientation: Quaternion) {
    this.time += dt;
    this.group.visible = true;
    const stage = ctx.state.crewStage;
    let moved = false;
    if (!stage.people.length || (stage.focus ? ready.some((a) => a.person.member.id === stage.focus) : ready.length)) {
      moved = stage.focus !== this.focus;
      this.focus = stage.focus;
      this.people = stage.people;
      this.actors = ready;
    }
    const { focus, people, actors } = this;
    const spots = stageLayout(people.map((m) => m.type));
    people.forEach((m, i) => {
      if (m.id === focus) spots[i] = { x: 0, y: 0, z: 0 };
    });

    for (const actor of [...this.spots.keys()]) {
      if (actors.includes(actor)) continue;
      actor.group.visible = true;
      actor.group.removeFromParent();
      this.spots.delete(actor);
    }
    actors.forEach((actor) => {
      const i = people.findIndex((m) => m.id === actor.person.member.id);
      const spot = spots[i]!;
      let current = this.spots.get(actor);
      if (!current) {
        current = { ...spot, born: this.time };
        this.spots.set(actor, current);
        this.waveAt.set(actor, this.time + 0.2 + (this.spots.size > 1 && this.time < 0.1 ? i * 0.7 : 0));
      }
      const k = moved ? 1 : 1 - Math.exp(-dt * 8);
      const alone = actor.person.member.id === focus;
      actor.group.visible = focus === null || alone;
      current.x += (spot.x - current.x) * k;
      current.y += (spot.y - current.y) * k;
      current.z += (spot.z - current.z) * k;
      if (actor.group.parent !== this.crowd) this.crowd.add(actor.group);
      const age = Math.min(1, (this.time - current.born) / 0.45);
      actor.group.scale.setScalar(Math.max(0.01, 1 + 2.2 * (age - 1) ** 3 + 1.2 * (age - 1) ** 2));
      actor.person.setHelmet(false);
      actor.setBodyVisible(true);
      actor.setShadow(true);

      let waveStart = this.waveAt.get(actor) ?? 2 + ((i * 7.3) % 9);
      if (this.time > waveStart + 1.8) waveStart = this.time + 6 + Math.random() * (6 + actors.length * 2);
      this.waveAt.set(actor, waveStart);
      const w = this.time - waveStart;
      const wave = focus === null && w > 0 && w < 1.8 ? Math.min(1, w * 3.5, (1.8 - w) * 3.5) : 0;

      if (actor.isBaby) {
        const sway = alone ? 0 : Math.sin(this.time * 0.5 + i);
        actor.group.position.set(current.x + sway * 0.1, current.y, current.z);
        actor.group.rotation.set(0, alone ? 0 : (i % 2 ? -1 : 1) * 0.75 + sway * 0.2, 0);
        if (!alone) actor.phase += Math.abs(Math.cos(this.time * 0.5 + i)) * dt * 0.55;
        actor.animate({ motion: 'crawl', phase: actor.phase, time: this.time + i });
      } else {
        actor.group.position.set(current.x, current.y, current.z);
        actor.group.rotation.set(0, -current.x * 0.09, 0);
        actor.animate({ motion: 'idle', phase: 0, time: this.time + i * 1.37, wave });
      }
    });

    this.risers.forEach((riser, n) => {
      const xs = spots.filter((s) => Math.abs(s.y - (n + 1) * RISER) < 0.01).map((s) => Math.abs(s.x));
      riser.visible = focus === null && xs.length > 0;
      riser.scale.x = Math.max(0, ...xs) * 2 + 0.9;
    });

    this.anchor.copy(anchor);
    this.group.quaternion.copy(orientation);
    this.frame(ctx, spots, dt, moved);
    this.group.eye = ctx.cameraPosition;
    this.group.world.copy(anchor);
  }

  /** Moves the camera around the visible people, so that they fill the part of the window without panels. */
  private frame(ctx: GameContext, spots: StageSpot[], dt: number, moved: boolean) {
    const { orbit, free, closeUp } = ctx.state.crewStage;
    const person = this.actors.find((a) => a.person.member.id === this.focus)?.person;
    const center = new Vector3();
    let half = { width: 0, height: 0 };
    let near = 0;
    let tilt = 0.17;
    if (person) {
      const { head, height } = person.dims;
      const baby = person.member.type === 'baby';
      person.headPoint(center);
      if (closeUp) half = { width: head * 2.2, height: head * 2.4 };
      else if (baby) half = { width: 0.45, height: 0.42 };
      else half = { width: 0.5, height: height / 2 + 0.08 };
      if (!closeUp) center.set(0, baby ? center.y * 0.6 : height / 2, center.z / 2);
      tilt = closeUp ? 0.06 : 0.12;
    } else {
      const top = Math.max(1.3, ...spots.map((s, i) => s.y + (this.people[i]!.type === 'baby' ? 0.55 : dimsOf(this.people[i]!.type).height * (spots.length > 1 ? 1.05 : WAVE_REACH))));
      half = { width: Math.max(0.55, ...spots.map((s) => Math.abs(s.x) + 0.42)), height: top / 2 + 0.12 };
      near = -Math.min(0, ...spots.map((s) => s.z));
      center.set(0, top / 2, 0);
    }
    const tan = Math.tan((ctx.camera.fov * Math.PI) / 360);
    const { aspect } = ctx.camera;
    const distance = (Math.max(half.width / (tan * aspect * free.width * 0.92), half.height / (tan * free.height * 0.92)) + near) * orbit.zoom;

    const first = this.time < 0.3 || moved;
    const ease = (rate: number) => (first ? 1 : 1 - Math.exp(-dt * rate));
    this.center.lerp(center, ease(5));
    this.distance += (distance - this.distance) * ease(5);
    this.yaw += (orbit.yaw - this.yaw) * ease(14);
    this.pitch += (orbit.pitch + tilt - this.pitch) * ease(14);
    this.free.x += (free.x * 2 + free.width - 1 - this.free.x) * ease(5);
    this.free.y += (1 - free.y * 2 - free.height - this.free.y) * ease(5);

    const yaw = this.yaw + Math.sin(this.time * 0.21) * 0.035;
    const out = new Vector3(Math.sin(yaw) * Math.cos(this.pitch), Math.sin(this.pitch), -Math.cos(yaw) * Math.cos(this.pitch));
    const look = new Quaternion().setFromRotationMatrix(new Matrix4().lookAt(out, new Vector3(), new Vector3(0, 1, 0)));
    const reach = this.distance * tan;
    const shift = new Vector3(-this.free.x * reach * aspect, -this.free.y * reach, 0).applyQuaternion(look);
    const local = this.center.clone().addScaledVector(out, this.distance).add(shift);
    local.y = Math.max(0.05, local.y);
    ctx.cameraPosition.copy(local).applyQuaternion(this.group.quaternion).add(this.anchor);
    ctx.camera.quaternion.copy(this.group.quaternion).multiply(look);
  }

  hide() {
    for (const actor of this.spots.keys()) actor.group.visible = true;
    this.focus = null;
    this.people = [];
    this.actors = [];
    this.group.visible = false;
    this.spots.clear();
    this.waveAt.clear();
    this.time = 0;
  }
}
