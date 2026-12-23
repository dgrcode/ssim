import { CanvasTexture, Mesh, PlaneGeometry } from 'three';
import type { CrewMember } from '../core/types';
import { shadowMaterial } from './materials';
import { createPerson, type Person } from './model';
import { computePose, createPose, type PoseInput } from './pose';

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

/** A person with a soft contact shadow, a pose, and a gait phase. */
export class Actor {
  readonly person: Person;
  readonly shadow: Mesh;
  private pose = createPose();
  phase = Math.random();

  private label: string;

  constructor(member: CrewMember, captain: boolean) {
    this.person = createPerson({ ...member }, captain);
    this.label = labelOf(member, captain);
    const { geometry, material } = shadowParts();
    this.shadow = new Mesh(geometry, material);
    this.shadow.renderOrder = 1;
    this.person.group.add(this.shadow);
    this.setShadow(0);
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

  get isBaby() {
    return this.person.member.type === 'baby';
  }

  /** `height` is the distance of the feet above the ground. A negative value hides the shadow. */
  setShadow(height: number) {
    this.shadow.visible = height >= 0;
    const size = this.person.dims.shoulder * 3.6 * Math.max(0.5, 1 - height * 0.25);
    this.shadow.position.y = 0.015 - Math.max(0, height);
    this.shadow.scale.set(size, 1, this.isBaby ? size * 1.5 : size);
  }

  animate(input: PoseInput) {
    this.person.applyPose(computePose(this.person.dims, input, this.pose));
  }

  setBodyVisible(visible: boolean) {
    const body = this.person.group.children[0];
    if (body) body.visible = visible;
    if (!visible) this.shadow.visible = false;
  }
}

/** Keeps one actor for each crew member. A new type replaces the actor. A new name or country changes only its label. */
export class Cast {
  private actors = new Map<string, Actor>();

  sync(crew: CrewMember[]): Actor[] {
    const ids = new Set(crew.map((m) => m.id));
    for (const [id, actor] of this.actors) {
      if (ids.has(id)) continue;
      actor.person.dispose();
      this.actors.delete(id);
    }
    return crew.map((member, index) => {
      let actor = this.actors.get(member.id);
      if (actor?.person.member.type !== member.type) {
        actor?.person.dispose();
        actor = new Actor(member, index === 0);
        this.actors.set(member.id, actor);
      }
      actor.setLabel(member, index === 0);
      return actor;
    });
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
  baby.setShadow(-1);
}
