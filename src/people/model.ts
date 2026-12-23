import { Bone, CanvasTexture, Group, Mesh, PlaneGeometry, Skeleton, SkinnedMesh, Sphere, SRGBColorSpace, Vector3, LatheGeometry, Vector2 } from 'three';
import type { BufferGeometry, Material } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { CrewMember } from '../core/types';
import { dimsOf, type Dims } from './dims';
import { ball, box, capsule, dome, PartList, ring, tube } from './geometry';
import { buildHead, EYE_DEPTH, EYE_HEIGHT, HEAD_CENTER } from './head';
import { hashString, lookOf } from './look';
import { bodyMaterial, decalMaterial, shellMaterial, visorMaterial } from './materials';
import { BONE_NAMES, type BoneName, type Pose } from './pose';

const SUIT = 0xeceef1;
const SUIT_SHADE = 0xc3c8d0;
const METAL = 0x9aa3ad;
const DARK = 0x3b414b;
const SOLE = 0x2a2d33;

const INDEX = Object.fromEntries(BONE_NAMES.map((name, i) => [name, i])) as Record<BoneName, number>;

/** Makes the bones in their rest positions. */
function skeletonFor(d: Dims): Record<BoneName, Bone> {
  const bones = Object.fromEntries(BONE_NAMES.map((name) => [name, new Bone()])) as Record<BoneName, Bone>;
  const link = (name: BoneName, parent: BoneName, x: number, y: number, z = 0) => {
    bones[parent].add(bones[name]);
    bones[name].position.set(x, y, z);
  };
  bones.hips.position.set(0, d.hipY, 0);
  link('spine', 'hips', 0, d.spine * 0.3);
  link('chest', 'spine', 0, d.spine * 0.7);
  link('head', 'chest', 0, d.chest + d.neck);
  link('lids', 'head', 0, d.head * EYE_HEIGHT, -d.head * EYE_DEPTH);
  for (const [s, side] of [[-1, 'L'], [1, 'R']] as const) {
    link(`shoulder${side}`, 'chest', s * d.shoulder, d.chest - d.limb * 0.9);
    link(`elbow${side}`, `shoulder${side}`, 0, -d.upperArm);
    link(`hip${side}`, 'hips', s * d.hip, -d.limb * 0.3);
    link(`knee${side}`, `hip${side}`, 0, -d.thigh + d.limb * 0.3);
    link(`ankle${side}`, `knee${side}`, 0, -d.shin);
  }
  return bones;
}

/** Builds the suit geometry in the rest pose of `bones`. */
function suitGeometry(d: Dims, bones: Record<BoneName, Bone>, member: CrewMember): BufferGeometry {
  const look = lookOf(member.id, member.type);
  const parts = new PartList();
  const origin = (name: BoneName) => bones[name].getWorldPosition(new Vector3());
  const on = (name: BoneName) => {
    const o = origin(name);
    return {
      add(geometry: BufferGeometry, tint: number, placement: Parameters<PartList['add']>[3] = {}) {
        const at = placement.at ?? [0, 0, 0];
        parts.add(INDEX[name], geometry, tint, { ...placement, at: [at[0] + o.x, at[1] + o.y, at[2] + o.z] });
      },
    };
  };
  const w = d.torsoWidth;
  const depth = d.torsoDepth / w;
  const r = d.limb;
  const lathe = (profile: [number, number][]) => new LatheGeometry(profile.map(([x, y]) => new Vector2(x, y)), 28);

  const hips = on('hips');
  hips.add(lathe([[0, -r * 1.1], [w * 0.55, -r], [w * 0.86, -r * 0.2], [w * 0.88, d.spine * 0.25], [w * 0.8, d.spine * 0.55]]), SUIT, { scale: [1, 1, depth] });
  hips.add(ring(w * 0.87, r * 0.17), METAL, { at: [0, d.spine * 0.22, 0], turn: [Math.PI / 2, 0, 0], scale: [1, depth, 1], rough: 0.35 });
  hips.add(box(w * 0.3, r * 0.6, r * 0.3, r * 0.1), look.accent, { at: [0, d.spine * 0.22, -d.torsoDepth * 0.9] });

  const spine = on('spine');
  spine.add(tube(w * 0.86, w * 0.82, d.spine * 0.85), SUIT, { at: [0, d.spine * 0.3, 0], scale: [1, 1, depth] });
  spine.add(ring(w * 0.83, r * 0.13), SUIT_SHADE, { at: [0, d.spine * 0.35, 0], turn: [Math.PI / 2, 0, 0], scale: [1, depth, 1] });

  const chest = on('chest');
  const c = d.chest;
  chest.add(lathe([[w * 0.84, -r * 0.2], [w * 0.95, c * 0.3], [w * 1.04, c * 0.62], [w * 0.98, c * 0.84], [w * 0.7, c * 0.98], [w * 0.32, c * 1.06], [0, c * 1.07]]), SUIT, { scale: [1, 1, depth] });
  chest.add(ring(d.head * 0.82, r * 0.26), METAL, { at: [0, c + d.neck * 0.7, 0], turn: [Math.PI / 2, 0, 0], rough: 0.3 });
  chest.add(ring(d.head * 0.98, r * 0.14), look.accent, { at: [0, c + d.neck * 0.3, 0], turn: [Math.PI / 2, 0, 0], scale: [1, 0.85, 1] });
  chest.add(box(w * 0.85, c * 0.3, r * 0.55, r * 0.2), SUIT_SHADE, { at: [0, c * 0.2, -d.torsoDepth * 0.93] });
  for (const [x, tint] of [[-0.24, 0x2fbf71], [0, 0xf2b33d], [0.24, 0x2f7de1]] as const) {
    chest.add(ball(r * 0.13, 10), tint, { at: [x * w, c * 0.22, -d.torsoDepth * 0.93 - r * 0.28], scale: [1, 1, 0.5], rough: 0.2 });
  }
  for (const s of [-1, 1]) {
    chest.add(tube(r * 0.1, r * 0.1, c * 0.5), DARK, { at: [s * w * 0.55, c * 0.38, -d.torsoDepth * 0.82], turn: [0.1, 0, s * 0.35] });
    chest.add(box(w * 0.18, c * 0.8, r * 0.3, r * 0.1), SUIT_SHADE, { at: [s * w * 0.6, c * 0.55, d.torsoDepth * 0.9] });
  }
  const packZ = d.torsoDepth + w * 0.26;
  chest.add(box(w * 1.6, c * 1.12, w * 0.68, w * 0.2), SUIT, { at: [0, c * 0.46, packZ] });
  chest.add(box(w * 1.63, c * 0.14, w * 0.71, c * 0.05), look.accent, { at: [0, c * 0.14, packZ] });
  for (const s of [-1, 1]) {
    chest.add(capsule(w * 0.15, c * 0.62), METAL, { at: [s * w * 0.45, c * 0.4, packZ + w * 0.32], rough: 0.3 });
    chest.add(tube(w * 0.07, w * 0.09, r * 0.5), DARK, { at: [s * w * 0.45, c * 1.04, packZ] });
  }

  parts.offset(INDEX.head, origin('head'));
  parts.offset(INDEX.lids, origin('lids'));
  buildHead(parts, INDEX.head, INDEX.lids, d.head, look, member.type === 'baby' || member.type.startsWith('kid'), hashString(member.id));

  for (const side of ['L', 'R'] as const) {
    const upper = on(`shoulder${side}`);
    upper.add(ball(r * 1.18, 16), SUIT);
    upper.add(tube(r * 1.14, r, d.upperArm), SUIT, { at: [0, -d.upperArm / 2, 0] });
    upper.add(tube(r * 1.14, r * 1.11, d.upperArm * 0.18), look.accent, { at: [0, -d.upperArm * 0.34, 0] });
    const fore = on(`elbow${side}`);
    fore.add(ball(r * 0.95, 14), SUIT_SHADE);
    fore.add(ring(r * 1.01, r * 0.13), SUIT_SHADE, { turn: [Math.PI / 2, 0, 0] });
    fore.add(tube(r * 0.98, r * 0.82, d.foreArm * 0.78), SUIT, { at: [0, -d.foreArm * 0.39, 0] });
    fore.add(ring(r * 0.82, r * 0.2), METAL, { at: [0, -d.foreArm * 0.76, 0], turn: [Math.PI / 2, 0, 0], rough: 0.3 });
    const s = side === 'L' ? -1 : 1;
    const hand = -d.foreArm - r * 0.1;
    fore.add(ball(r * 0.82, 14), DARK, { at: [0, hand, 0], scale: [0.8, 1.2, 1] });
    fore.add(capsule(r * 0.26, r * 0.55), DARK, { at: [-s * r * 0.45, hand + r * 0.1, -r * 0.55], turn: [0.6, 0, -s * 0.4] });
    fore.add(ball(r * 0.6, 12), look.accent, { at: [0, hand - r * 0.55, 0], scale: [0.82, 0.8, 1] });

    const thigh = on(`hip${side}`);
    thigh.add(ball(r * 1.33, 14), SUIT);
    thigh.add(tube(r * 1.36, r * 1.1, d.thigh), SUIT, { at: [0, -d.thigh / 2, 0] });
    thigh.add(box(r * 1.5, d.thigh * 0.3, r * 0.5, r * 0.2), SUIT_SHADE, { at: [0, -d.thigh * 0.55, -r * 1.02] });
    const shin = on(`knee${side}`);
    shin.add(ball(r * 1.05, 14), SUIT_SHADE);
    shin.add(ring(r * 1.12, r * 0.14), SUIT_SHADE, { turn: [Math.PI / 2, 0, 0] });
    shin.add(tube(r * 1.08, r * 0.96, d.shin), SUIT, { at: [0, -d.shin / 2, 0] });
    shin.add(ring(r * 0.99, r * 0.19), look.accent, { at: [0, -d.shin * 0.72, 0], turn: [Math.PI / 2, 0, 0] });
    const foot = on(`ankle${side}`);
    const boot = d.ankle;
    foot.add(ball(r * 1.05, 12), SUIT_SHADE);
    foot.add(box(r * 2.1, boot * 1.05, r * 3.3, boot * 0.42), SUIT_SHADE, { at: [0, -boot * 0.4, -r * 0.62] });
    foot.add(box(r * 2.25, boot * 0.36, r * 3.45, boot * 0.12), SOLE, { at: [0, -boot * 0.82, -r * 0.62], rough: 0.95 });
  }
  return parts.build();
}

const flagImages = new Map<string, Promise<HTMLImageElement | null>>();

function loadFlag(country: string): Promise<HTMLImageElement | null> {
  let flag = flagImages.get(country);
  if (!flag) {
    flag = new Promise((resolve) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => resolve(null);
      image.src = `${import.meta.env.BASE_URL}flags/${encodeURIComponent(country)}.svg`;
    });
    flagImages.set(country, flag);
  }
  return flag;
}

const ATLAS = { width: 384, height: 240, tag: [0, 0, 384, 112], flag: [0, 112, 192, 128] } as const;

/** One texture with the name tag and the flag of a person. `draw` changes them. */
function createPatchAtlas() {
  const canvas = document.createElement('canvas');
  canvas.width = ATLAS.width;
  canvas.height = ATLAS.height;
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  map.anisotropy = 8;
  const c = canvas.getContext('2d')!;
  let shownCountry = '';
  const draw = (name: string, country: string, captain: boolean) => {
    shownCountry = country;
    c.fillStyle = captain ? '#d99a12' : '#27466f';
    c.fillRect(0, 0, 384, 112);
    c.fillStyle = '#ffffff';
    c.fillRect(8, 8, 368, 96);
    c.fillStyle = '#16233a';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    const text = `${captain ? '★ ' : ''}${name.toUpperCase()}`;
    let size = 70;
    do c.font = `800 ${size}px system-ui, sans-serif`;
    while (c.measureText(text).width > 350 && (size -= 4) > 22);
    c.fillText(text, 192, 60);
    c.fillStyle = '#8e98a6';
    c.fillRect(...ATLAS.flag);
    c.fillStyle = '#c8ced7';
    c.fillRect(10, 122, 172, 108);
    map.needsUpdate = true;
    void loadFlag(country).then((image) => {
      if (!image || country !== shownCountry) return;
      c.drawImage(image, ...ATLAS.flag);
      map.needsUpdate = true;
    });
  };
  return { map, draw };
}

/** A flat patch that shows one region of the atlas. */
function patch(region: 'tag' | 'flag', width: number, height: number, at: [number, number, number], turn: number): BufferGeometry {
  const [x, y, w, h] = ATLAS[region];
  const plane = new PlaneGeometry(width, height);
  const uv = plane.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (x + uv.getX(i) * w) / ATLAS.width, 1 - (y + (1 - uv.getY(i)) * h) / ATLAS.height);
  return plane.rotateY(turn).translate(...at);
}

export interface Person {
  /** Put this group on the ground. It faces its local -Z. */
  group: Group;
  dims: Dims;
  member: CrewMember;
  setHelmet(on: boolean): void;
  /** Changes the name tag and the flag. */
  setLabel(name: string, country: string, captain: boolean): void;
  applyPose(pose: Pose): void;
  dispose(): void;
}

export function createPerson(member: CrewMember, captain = false): Person {
  const dims = dimsOf(member.type);
  const bones = skeletonFor(dims);
  const group = new Group();
  bones.hips.updateMatrixWorld(true);
  const geometry = suitGeometry(dims, bones, member);
  const body = new SkinnedMesh(geometry, bodyMaterial);
  body.add(bones.hips);
  body.updateMatrixWorld(true);
  body.bind(new Skeleton(BONE_NAMES.map((name) => bones[name])));
  body.boundingSphere = new Sphere(new Vector3(0, dims.height / 2, 0), dims.height);
  body.castShadow = true;
  body.receiveShadow = false;
  group.add(body);

  const owned: { dispose(): void }[] = [geometry, body.skeleton];
  const { map, draw } = createPatchAtlas();
  draw(member.name || '?', member.country, captain);
  const material: Material = decalMaterial(map);
  owned.push(map, material);
  const patches = (bone: BoneName, list: BufferGeometry[]) => {
    const merged = mergeGeometries(list);
    for (const g of list) g.dispose();
    bones[bone].add(new Mesh(merged, material));
    owned.push(merged);
  };
  const w = dims.torsoWidth;
  const c = dims.chest;
  const front = -dims.torsoDepth * 1.085;
  const back = dims.torsoDepth + w * 0.605;
  patches('chest', [
    patch('tag', w * 1.05, w * 0.306, [0, c * 0.52, front], Math.PI),
    patch('flag', w * 0.42, w * 0.28, [-w * 0.34, c * 0.74, front + w * 0.02], Math.PI),
    patch('tag', w * 1.25, w * 0.365, [0, c * 0.34, back], 0),
    patch('flag', w * 0.8, w * 0.53, [0, c * 0.7, back], 0),
  ]);
  patches('shoulderL', [patch('flag', dims.limb * 1.7, dims.limb * 1.13, [-dims.limb * 1.2, -dims.upperArm * 0.57, 0], -Math.PI / 2)]);

  const r = dims.head;
  const radius = r * (member.type === 'baby' ? 1.55 : 1.6);
  const helmet = new Group();
  helmet.position.set(0, r * HEAD_CENTER, 0);
  const shell = dome(radius * 1.015, (a) => (Math.abs(a) > 1.85 ? 2.35 : Math.abs(a) > 1.5 ? 1.2 + (Math.abs(a) - 1.5) * 3.3 : 0.62));
  const rim = ring(radius * 0.93, r * 0.07);
  rim.rotateX(Math.PI / 2);
  rim.translate(0, -radius * 0.34, 0);
  const glass = ball(radius, 28);
  const lamps = [-1, 1].map((s) => box(r * 0.22, r * 0.34, r * 0.4, r * 0.08).translate(s * radius * 1.02, r * 0.35, r * 0.1));
  const hard = mergeGeometries([shell, rim, ...lamps].map((g) => {
    const flat = g.index ? g.toNonIndexed() : g;
    flat.deleteAttribute('uv');
    return flat;
  }));
  owned.push(hard, glass);
  helmet.add(new Mesh(hard, shellMaterial));
  const visor = new Mesh(glass, visorMaterial);
  visor.renderOrder = 2;
  helmet.add(visor);
  bones.head.add(helmet);

  const rest = new Vector3().copy(bones.hips.position);
  return {
    group,
    dims,
    member,
    setHelmet(on) {
      helmet.visible = on;
    },
    setLabel(name, country, isCaptain) {
      Object.assign(member, { name, country });
      draw(name || '?', country, isCaptain);
    },
    applyPose(pose) {
      for (const name of BONE_NAMES) {
        const a = pose.angles[name];
        bones[name].rotation.set(a[0], a[1], a[2]);
      }
      bones.hips.position.set(rest.x, rest.y + pose.lift, rest.z + pose.shift);
    },
    dispose() {
      for (const item of owned) item.dispose();
      group.removeFromParent();
    },
  };
}
