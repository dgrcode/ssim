import { Bone, CanvasTexture, Group, Mesh, PlaneGeometry, Skeleton, SkinnedMesh, Sphere, SRGBColorSpace, Vector3 } from 'three';
import type { BufferGeometry, Material } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Appearance } from '../core/appearance';
import { EMBLEM_BLACK, EMBLEM_GOLD, EMBLEM_PATH } from '../core/emblem';
import type { CrewMember } from '../core/types';
import { dimsOf, type Dims } from './dims';
import { ball, box, capsule, dome, PartList, ring, tube } from './geometry';
import { buildHead, EYE_DEPTH, EYE_HEIGHT, HEAD_CENTER } from './head';
import { hashString, lookOf } from './look';
import { BONE_INDEX, buildSuit, SUIT, SUIT_SHADE } from './suit';
import { bodyMaterial, decalMaterial, shellMaterial, visorMaterial } from './materials';
import { BONE_NAMES, type BoneName, type Pose } from './pose';

const METAL = 0x9aa3ad;
const DARK = 0x3b414b;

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

/** Builds the geometry of the suit and the head in the rest pose. */
function suitGeometry(d: Dims, member: CrewMember): BufferGeometry {
  const bones = skeletonFor(d);
  bones.hips.updateMatrixWorld(true);
  const look = lookOf(member);
  const parts = new PartList();
  const origin = (name: BoneName) => bones[name].getWorldPosition(new Vector3());
  const on = (name: BoneName) => {
    const o = origin(name);
    return {
      add(geometry: BufferGeometry, tint: number, placement: Parameters<PartList['add']>[3] = {}) {
        const at = placement.at ?? [0, 0, 0];
        parts.add(BONE_INDEX[name], geometry, tint, { ...placement, at: [at[0] + o.x, at[1] + o.y, at[2] + o.z] });
      },
    };
  };
  const w = d.torsoWidth;
  const depth = d.torsoDepth / w;
  const r = d.limb;
  const hips = on('hips');
  hips.add(ring(w * 0.95, r * 0.2), METAL, { at: [0, d.spine * 0.22, 0], turn: [Math.PI / 2, 0, 0], scale: [1, depth, 1], rough: 0.35 });
  hips.add(box(w * 0.3, r * 0.6, r * 0.3, r * 0.1), look.accent, { at: [0, d.spine * 0.22, -d.torsoDepth * 0.98] });

  buildSuit(parts, d, origin, look.accent, member.type.endsWith('female'));

  const chest = on('chest');
  const c = d.chest;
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

  parts.offset(BONE_INDEX.head, origin('head'));
  parts.offset(BONE_INDEX.lids, origin('lids'));
  buildHead(parts, BONE_INDEX.head, BONE_INDEX.lids, d.head, look, { youth: member.type === 'baby' ? 1 : member.type.startsWith('kid') ? 0.8 : member.type.startsWith('teen') ? 0.4 : 0, female: member.type.endsWith('female') }, hashString(member.id));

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

const ATLAS = { width: 384, height: 240, tag: [0, 0, 384, 112], flag: [0, 112, 192, 128], emblem: [224, 112, 128, 128] } as const;

/** One texture with the name tag, the flag and the emblem of a person. `draw` changes them. */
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
    c.clearRect(0, 0, ATLAS.width, ATLAS.height);
    c.fillStyle = captain ? '#d99a12' : '#27466f';
    c.fillRect(0, 0, 384, 112);
    c.fillStyle = '#ffffff';
    c.fillRect(8, 8, 368, 96);
    c.fillStyle = '#16233a';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    const text = name.toUpperCase();
    let size = 70;
    do c.font = `800 ${size}px system-ui, sans-serif`;
    while (c.measureText(text).width > 350 && (size -= 4) > 22);
    c.fillText(text, 192, 60);
    const [x, y, side] = ATLAS.emblem;
    c.save();
    c.translate(x, y);
    c.scale(side / 100, side / 100);
    c.fillStyle = captain ? EMBLEM_GOLD : EMBLEM_BLACK;
    c.fill(new Path2D(EMBLEM_PATH), 'evenodd');
    c.restore();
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
function patch(region: 'tag' | 'flag' | 'emblem', width: number, height: number, at: [number, number, number], turn: number): BufferGeometry {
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
  /** Writes the position of the middle of the head to `out`, in the frame of `group`. */
  headPoint(out: Vector3): Vector3;
  /** Changes the name tag, the flag and the color of the emblem. */
  setLabel(name: string, country: string, captain: boolean): void;
  /** Changes the hair and the skin. The pose stays. */
  setAppearance(appearance: Appearance): void;
  applyPose(pose: Pose): void;
  dispose(): void;
}

export function createPerson(member: CrewMember, captain = false): Person {
  const dims = dimsOf(member.type);
  const bones = skeletonFor(dims);
  const group = new Group();
  bones.hips.updateMatrixWorld(true);
  const body = new SkinnedMesh(suitGeometry(dims, member), bodyMaterial);
  body.add(bones.hips);
  body.updateMatrixWorld(true);
  body.bind(new Skeleton(BONE_NAMES.map((name) => bones[name])));
  body.boundingSphere = new Sphere(new Vector3(0, dims.height / 2, 0), dims.height);
  body.castShadow = true;
  body.receiveShadow = true;
  group.add(body);

  const owned: { dispose(): void }[] = [body.skeleton];
  const { map, draw } = createPatchAtlas();
  draw(member.name || '?', member.country, captain);
  const material: Material = decalMaterial(map);
  owned.push(map, material);
  const patches = (bone: BoneName, list: BufferGeometry[]) => {
    const merged = mergeGeometries(list);
    for (const g of list) g.dispose();
    const mesh = new Mesh(merged, material);
    mesh.receiveShadow = true;
    bones[bone].add(mesh);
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
  patches('shoulderL', [
    patch('flag', dims.limb * 1.5, dims.limb, [-dims.limb * 1.2, -dims.upperArm * 0.36, 0], -Math.PI / 2),
    patch('emblem', dims.limb * 1.5, dims.limb * 1.5, [-dims.limb * 1.2, -dims.upperArm * 0.76, 0], -Math.PI / 2),
  ]);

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
  const hardParts = new Mesh(hard, shellMaterial);
  hardParts.castShadow = hardParts.receiveShadow = true;
  helmet.add(hardParts);
  const visor = new Mesh(glass, visorMaterial);
  visor.renderOrder = 2;
  visor.castShadow = true;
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
    headPoint(out) {
      bones.head.updateWorldMatrix(true, false);
      return group.worldToLocal(bones.head.localToWorld(out.set(0, r * HEAD_CENTER, 0)));
    },
    setLabel(name, country, isCaptain) {
      Object.assign(member, { name, country });
      draw(name || '?', country, isCaptain);
    },
    setAppearance(appearance) {
      member.appearance = appearance;
      body.geometry.dispose();
      body.geometry = suitGeometry(dims, member);
    },
    applyPose(pose) {
      for (const name of BONE_NAMES) {
        const a = pose.angles[name];
        bones[name].rotation.set(a[0], a[1], a[2]);
      }
      bones.hips.position.set(rest.x, rest.y + pose.lift, rest.z + pose.shift);
    },
    dispose() {
      body.geometry.dispose();
      for (const item of owned) item.dispose();
      group.removeFromParent();
    },
  };
}
