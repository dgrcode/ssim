import { CanvasTexture, Mesh, PlaneGeometry, type BufferGeometry } from 'three';
import type { CrewMember } from '../core/types';
import { SHADOW_LAYER } from '../core/layers';
import { bodyGeometry } from './body';
import { bodyKey, BodyMaker } from './body-maker';
import { shadowMaterial } from './materials';
import { createPerson, type Person } from './model';
import { BONE_NAMES, computePose, createPose, type PoseInput } from './pose';

let shadow: { geometry: PlaneGeometry; material: ReturnType<typeof shadowMaterial> } | null = null;

function shadowParts() {
  if (shadow) return shadow;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const c = canvas.getContext('2d')!;
  const gradient = c.createRadialGradient(32, 32, 0, 32, 32, 32);
  gradient.addColorStop(0, 'rgba(0,0,0,0.6)');
  gradient.addColorStop(0.55, 'rgba(0,0,0,0.3)');
  gradient.addColorStop(1, 'rgba(0,0,0,0)');
  c.fillStyle = gradient;
  c.fillRect(0, 0, 64, 64);
  shadow = { geometry: new PlaneGeometry(1, 1).rotateX(-Math.PI / 2), material: shadowMaterial(new CanvasTexture(canvas)) };
  return shadow;
}

const labelOf = (member: CrewMember, captain: boolean) => `${member.name}|${member.country}|${captain}`;

const BLEND_SECONDS = 0.16;

/** A person with a pose and a gait phase. The soft contact shadow is only for the crew selection, which has no sun. */
export class Actor {
  readonly person: Person;
  readonly shadow: Mesh;
  private pose = createPose();
  private shown = createPose();
  private motion: PoseInput['motion'] | null = null;
  private lastTime = 0;
  private blend = 0;
  private bodyVisible = true;
  phase = Math.random();

  private label: string;

  constructor(member: CrewMember, captain: boolean, body?: BufferGeometry) {
    this.person = createPerson({ ...member }, captain, body);
    this.label = labelOf(member, captain);
    const { geometry, material } = shadowParts();
    this.shadow = new Mesh(geometry, material);
    this.shadow.renderOrder = 1;
    this.person.group.add(this.shadow);
    this.setShadow(false);
  }

  get group() {
    return this.person.group;
  }

  setLabel(member: CrewMember, captain: boolean) {
    const label = labelOf(member, captain);
    if (label === this.label) return;
    this.label = label;
    this.person.setLabel(member.name, member.country, captain);
  }

  setAppearance(member: CrewMember, geometry?: BufferGeometry) {
    this.person.setAppearance({ ...member.appearance }, geometry);
  }

  get isBaby() {
    return this.person.member.type === 'baby';
  }

  setShadow(visible: boolean) {
    this.shadow.visible = visible;
    const size = this.person.dims.shoulder * 3.6;
    this.shadow.position.y = 0.015;
    this.shadow.scale.set(size, 1, this.isBaby ? size * 1.5 : size);
  }

  /** Shows a pose. A change of the motion is a short blend, not a jump. */
  animate(input: PoseInput) {
    const { pose, shown } = this;
    const dt = Math.min(0.1, Math.max(0, input.time - this.lastTime));
    this.lastTime = input.time;
    if (this.motion !== null && this.motion !== input.motion) this.blend = BLEND_SECONDS;
    this.motion = input.motion;
    computePose(this.person.dims, input, pose);
    const k = this.blend > dt ? dt / this.blend : 1;
    this.blend = Math.max(0, this.blend - dt);
    for (const name of BONE_NAMES) for (const axis of [0, 1, 2] as const) shown.angles[name][axis] += (pose.angles[name][axis] - shown.angles[name][axis]) * k;
    shown.lift += (pose.lift - shown.lift) * k;
    shown.shift += (pose.shift - shown.shift) * k;
    this.person.applyPose(shown);
  }

  /** Hides the body from the camera. The body keeps its shadow. */
  setBodyVisible(visible: boolean) {
    if (visible === this.bodyVisible) return;
    this.bodyVisible = visible;
    this.person.group.children[0]?.traverse((part) => part.layers.set(visible ? 0 : SHADOW_LAYER));
  }
}

/** The largest number of actors that `Cast.prepare` keeps. */
const KEPT_ACTORS = 24;

/** Keeps one actor for each crew member. A new type replaces the actor. A new name, country or appearance changes the same actor. */
export class Cast {
  /** The actors that were necessary last are at the end. */
  private actors = new Map<string, Actor>();
  private maker = new BodyMaker();

  /** Returns the actors in the order of `crew`, and removes all others. `captain` is the id of the person with the captain's marks. */
  sync(crew: CrewMember[], captain = crew[0]?.id ?? null): Actor[] {
    const ids = new Set(crew.map((m) => m.id));
    for (const id of [...this.actors.keys()]) if (!ids.has(id)) this.remove(id);
    return crew.map((member) => this.fit(member, member.id === captain, () => bodyGeometry(member))!);
  }

  /**
   * Returns the actors that are ready, in the order of `crew`. Call it each frame: the other people come later, and an actor shows its old type or appearance until the new body is ready.
   * When there are no actors at all, the first person is ready at once.
   */
  prepare(crew: CrewMember[], captain: string | null): Actor[] {
    const ready = crew.flatMap((member) => this.fit(member, member.id === captain, () => (this.actors.size ? this.maker.take(member) : bodyGeometry(member))) ?? []);
    const ids = new Set(crew.map((m) => m.id));
    for (const id of [...this.actors.keys()]) if (this.actors.size > KEPT_ACTORS && !ids.has(id)) this.remove(id);
    return ready;
  }

  private remove(id: string) {
    this.actors.get(id)?.person.dispose();
    this.actors.delete(id);
  }

  /** Makes the actor equal to `member` if `body` returns a geometry. */
  private fit(member: CrewMember, captain: boolean, body: () => BufferGeometry | null): Actor | undefined {
    const { id } = member;
    let actor = this.actors.get(id);
    const geometry = actor && bodyKey(actor.person.member) === bodyKey(member) ? null : body();
    if (geometry && actor?.person.member.type === member.type) actor.setAppearance(member, geometry);
    else if (geometry) {
      this.remove(id);
      actor = new Actor(member, captain, geometry);
    }
    if (!actor) return undefined;
    this.actors.delete(id);
    this.actors.set(id, actor);
    actor.setLabel(member, captain);
    return actor;
  }
}

/** Gives each baby to a crew member: adults first, then teenagers, then other members. */
export function assignCarriers(actors: Actor[]): Map<Actor, Actor[]> {
  const rank = (a: Actor) => (a.person.member.type.startsWith('adult') ? 0 : a.person.member.type.startsWith('teen') ? 1 : 2);
  const grown = actors.filter((a) => !a.isBaby && rank(a) < 2);
  const carriers = grown.length ? grown : actors.filter((a) => !a.isBaby).slice(0, 1);
  carriers.sort((a, b) => rank(a) - rank(b));
  const result = new Map<Actor, Actor[]>();
  if (!carriers.length) return result;
  actors.filter((a) => a.isBaby).forEach((baby, i) => {
    const carrier = carriers[i % carriers.length]!;
    result.set(carrier, [...(result.get(carrier) ?? []), baby]);
  });
  return result;
}

/** Puts `baby` in the arms of `carrier`. `index` counts the babies of one carrier. */
export function holdBaby(carrier: Actor, baby: Actor, index: number) {
  const c = carrier.person.dims;
  const b = baby.person.dims;
  carrier.group.add(baby.group);
  const side = index % 2 ? -1 : 1;
  const hipHeight = c.hipY + c.spine * 0.2 - Math.floor(index / 2) * 0.1;
  baby.group.position.set(side * c.torsoWidth * 0.85, hipHeight - b.hipY, -c.torsoDepth - b.torsoDepth * 0.6);
  baby.group.rotation.set(0, -side * 0.45, 0);
  baby.group.scale.setScalar(1);
  baby.setShadow(false);
}
