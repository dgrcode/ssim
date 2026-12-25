import { CanvasTexture, CircleGeometry, Group, Mesh, PlaneGeometry, Skeleton, SkinnedMesh, Sphere, SRGBColorSpace, Vector3 } from 'three';
import type { BufferGeometry, Material, Object3D } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Appearance } from '../core/appearance';
import { EMBLEM_BLACK, EMBLEM_GOLD, EMBLEM_PATH } from '../core/emblem';
import type { CrewMember } from '../core/types';
import { dimsOf, type Dims } from './dims';
import { bodyGeometry, skeletonFor } from './body';
import { ball, box, dome, ring } from './geometry';
import { HEAD_CENTER } from './head';
import { bodyMaterial, decalMaterial, lampMaterial, shellMaterial, visorMaterial } from './materials';
import { BONE_NAMES, type BoneName, type Pose } from './pose';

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
  /** Changes the hair and the skin. The pose stays. `geometry` is the `bodyGeometry` of the person with this appearance. */
  setAppearance(appearance: Appearance, geometry?: BufferGeometry): void;
  applyPose(pose: Pose): void;
  /** Fixes an object to the back of the chest. */
  wear(object: Object3D): void;
  dispose(): void;
}

/** Makes a person. `geometry` is the `bodyGeometry` of `member`. */
export function createPerson(member: CrewMember, captain = false, geometry = bodyGeometry(member)): Person {
  const dims = dimsOf(member.type);
  const bones = skeletonFor(dims);
  const group = new Group();
  bones.hips.updateMatrixWorld(true);
  const body = new SkinnedMesh(geometry, bodyMaterial);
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
  const lenses = mergeGeometries([-1, 1].map((s) => new CircleGeometry(r * 0.085, 16).rotateY(Math.PI).translate(s * radius * 1.02, r * 0.35, r * -0.103)));
  owned.push(hard, glass, lenses);
  const hardParts = new Mesh(hard, shellMaterial);
  hardParts.castShadow = hardParts.receiveShadow = true;
  helmet.add(hardParts, new Mesh(lenses, lampMaterial));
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
    setAppearance(appearance, geometry) {
      member.appearance = appearance;
      body.geometry.dispose();
      body.geometry = geometry ?? bodyGeometry(member);
    },
    wear(object) {
      bones.chest.add(object);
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
