import { CanvasTexture, Group, Mesh, PlaneGeometry, Skeleton, SkinnedMesh, Sphere, SRGBColorSpace, Vector3 } from 'three';
import type { BufferGeometry, Material, Object3D } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Appearance } from '../core/appearance';
import { EMBLEM_BLACK, EMBLEM_GOLD, EMBLEM_PATH } from '../core/emblem';
import type { CrewMember } from '../core/types';
import { dimsOf, type Dims } from './dims';
import { bodyGeometry, skeletonFor } from './body';
import { HEAD_CENTER } from './head';
import { helmetShape } from './helmet';
import { countWithHelmet } from './helmet-fit';
import { bodyMaterial, decalMaterial, helmetMaterial, lampMaterial, visorMaterial } from './materials';
import { BONE_NAMES, type BoneName, type Pose } from './pose';
import { ShoulderCloth, sleeveTop } from './shoulder';
import { torsoOf } from './torso';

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

/** A patch that shows one region of the atlas and lies on a curved surface. `at` gives the point for the offsets to the right and up from the middle. */
function patch(region: 'tag' | 'flag' | 'emblem', width: number, height: number, at: (right: number, up: number) => Vector3): BufferGeometry {
  const [x, y, w, h] = ATLAS[region];
  const plane = new PlaneGeometry(width, height, 10, 4);
  const uv = plane.getAttribute('uv');
  const position = plane.getAttribute('position');
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, (x + uv.getX(i) * w) / ATLAS.width, 1 - (y + (1 - uv.getY(i)) * h) / ATLAS.height);
    position.setXYZ(i, ...at(position.getX(i), position.getY(i)).toArray());
  }
  plane.computeVertexNormals();
  return plane;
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
  const shoulders = [new ShoulderCloth(dims, -1, bodyMaterial), new ShoulderCloth(dims, 1, bodyMaterial)] as const;
  for (const { mesh } of shoulders) {
    bones.chest.add(mesh);
    owned.push(mesh.geometry);
  }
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
  const torso = torsoOf(dims, member.type.endsWith('female'));
  const onChest = (x: number, y: number) => (right: number, up: number) => torso.face(-1, x - right, y + up, w * 0.075);
  const onBack = (y: number) => (right: number, up: number) => torso.face(1, right, y + up, w * 0.075);
  patches('chest', [
    patch('flag', w * 0.33, w * 0.22, onChest(w * 0.42, c * 0.47)),
    patch('tag', w * 0.78, w * 0.2275, onChest(-w * 0.17, c * 0.47)),
    patch('flag', w * 0.72, w * 0.48, onBack(c * 0.59)),
    patch('tag', w * 1.05, w * 0.306, onBack(c * 0.32)),
  ]);
  const sleeve = dims.limb * 1.1;
  const onArm = (y: number) => (right: number, up: number) => new Vector3(-Math.cos(right / sleeve) * sleeve, y + up, Math.sin(right / sleeve) * sleeve);
  patches('shoulderL', [
    patch('flag', dims.limb * 1.08, dims.limb * 0.72, onArm(-sleeveTop(dims).drop - dims.limb * 0.42)),
    patch('emblem', dims.limb * 0.56, dims.limb * 0.56, onArm(-sleeveTop(dims).drop - dims.limb * 1.1)),
  ]);

  const r = dims.head;
  const helmet = new Group();
  helmet.position.set(0, r * HEAD_CENTER, 0);
  const { hard, glass, lenses: lensList } = helmetShape(r);
  const lenses = mergeGeometries(lensList);
  for (const lens of lensList) lens.dispose();
  owned.push(hard, glass, lenses);
  const hardParts = new Mesh(hard, helmetMaterial);
  hardParts.castShadow = hardParts.receiveShadow = true;
  helmet.add(hardParts, new Mesh(lenses, lampMaterial));
  const visor = new Mesh(glass, visorMaterial);
  visor.renderOrder = 2;
  visor.castShadow = true;
  helmet.add(visor);
  bones.head.add(helmet);

  let hiddenFrom = countWithHelmet(geometry, dims);
  /** Hides the hair that has no space in the helmet. */
  const fitBody = () => body.geometry.setDrawRange(0, helmet.visible ? hiddenFrom : Infinity);
  fitBody();

  const rest = new Vector3().copy(bones.hips.position);
  return {
    group,
    dims,
    member,
    setHelmet(on) {
      helmet.visible = on;
      fitBody();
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
      hiddenFrom = countWithHelmet(body.geometry, dims);
      fitBody();
    },
    wear(object) {
      bones.chest.add(object);
    },
    applyPose(pose) {
      for (const name of BONE_NAMES) {
        const a = pose.angles[name];
        bones[name].rotation.set(a[0], a[1], a[2]);
      }
      shoulders[0].update(bones.shoulderL.quaternion);
      shoulders[1].update(bones.shoulderR.quaternion);
      bones.hips.position.set(rest.x, rest.y + pose.lift, rest.z + pose.shift);
    },
    dispose() {
      body.geometry.dispose();
      for (const item of owned) item.dispose();
      group.removeFromParent();
    },
  };
}
