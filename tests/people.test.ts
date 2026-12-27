import { rockGeometry } from '../src/people/moon-rocks';
import { buildRockTile, ROCK_TILE } from '../src/people/rock-shape';
import { buildMoonMaps, MoonField } from '../src/people/moon-field';
import { castHorizon } from '../src/people/moon-horizon';
import { describe, expect, it } from 'vitest';
import { MeshBasicMaterial, Quaternion, Vector3, type BufferGeometry } from 'three';
import { dome, PartList } from '../src/people/geometry';
import { eyeEdges, eyeOpening, facePlan, faceTraits, headShape } from '../src/people/face-shape';
import { strand, surfacePoint } from '../src/people/sculpt';
import { bodyGeometry } from '../src/people/body';
import { countWithHelmet } from '../src/people/helmet-fit';
import { buildSuit } from '../src/people/suit';
import { SITES } from '../src/core/sites';
import type { BodyId, PersonType } from '../src/core/types';
import { BODIES } from '../src/space/bodies';
import { ShoulderCloth } from '../src/people/shoulder';
import { SOILS } from '../src/people/soils';
import { dimsOf, shoulderHeight } from '../src/people/dims';
import { stageLayout } from '../src/people/layout2d';
import { EYE_HEX, HAIR_HEX, SKIN_HEX } from '../src/core/appearance';
import { beardArea, moustacheArea } from '../src/people/facial-hair';
import { lookOf } from '../src/people/look';
import { avoidCircle, createWalker, JUMP_SPEED, stepWalker, traction, type WalkWorld } from '../src/people/physics';
import { BONE_NAMES, blink, computePose, createPose, cycleLength, footContact, footPath, gaitOf, type BoneName, type Motion } from '../src/people/pose';
import { marsRelief } from '../src/people/planet-relief';
import { mercuryRelief } from '../src/people/planet-relief';
import { venusRelief } from '../src/people/venus-terrain';
import { createTerrain } from '../src/people/terrain-height';
import { TerrainGrid } from '../src/people/terrain-grid';

const TYPES: PersonType[] = ['adult-male', 'adult-female', 'teen-male', 'teen-female', 'kid-male', 'kid-female', 'baby'];
const EARTH = 6.371e6;
const MOON = 1.7374e6;
const flat = (gravity: number): WalkWorld => ({ gravity, ground: () => 0 });

function jumpHeight(gravity: number) {
  const w = createWalker();
  let top = 0;
  stepWalker(w, { vx: 0, vz: 0, jump: true }, flat(gravity), 1 / 60);
  for (let i = 0; i < 600 && !w.grounded; i++) {
    stepWalker(w, { vx: 0, vz: 0, jump: false }, flat(gravity), 1 / 60);
    top = Math.max(top, w.y);
  }
  return top;
}

describe('walking physics', () => {
  it('jumps to the height that the gravity gives', () => {
    for (const g of [9.82, 1.62]) expect(jumpHeight(g)).toBeCloseTo(JUMP_SPEED ** 2 / (2 * g), 1);
  });

  it('keeps a person who stands still at one place', () => {
    const w = createWalker(3, 0, 4);
    for (let i = 0; i < 100; i++) stepWalker(w, { vx: 0, vz: 0, jump: false }, flat(1.62), 1 / 60);
    expect([w.x, w.y, w.z, w.grounded]).toEqual([3, 0, 4, true]);
  });

  it('has more momentum in low gravity', () => {
    const stopDistance = (g: number) => {
      const w = createWalker();
      w.vx = 2.5;
      for (let i = 0; i < 600; i++) stepWalker(w, { vx: 0, vz: 0, jump: false }, flat(g), 1 / 60);
      return w.x;
    };
    expect(traction(1.62)).toBeLessThan(traction(9.82));
    expect(stopDistance(1.62)).toBeGreaterThan(stopDistance(9.82) * 2);
    expect(stopDistance(1.62)).toBeLessThan(1);
  });

  it('keeps the horizontal speed in the air', () => {
    const w = createWalker();
    w.vx = 2;
    stepWalker(w, { vx: 2, vz: 0, jump: true }, flat(1.62), 1 / 60);
    for (let i = 0; i < 30; i++) stepWalker(w, { vx: 0, vz: 0, jump: false }, flat(1.62), 1 / 60);
    expect(w.vx).toBe(2);
  });

  it('follows ground that goes down', () => {
    const w = createWalker();
    const world: WalkWorld = { gravity: 1.62, ground: (x) => -0.2 * x };
    for (let i = 0; i < 200; i++) stepWalker(w, { vx: 2, vz: 0, jump: false }, world, 1 / 60);
    expect(w.grounded).toBe(true);
    expect(w.y).toBeCloseTo(-0.2 * w.x, 6);
  });

  it('pushes a walker out of an obstacle', () => {
    const w = createWalker(1, 0, 0);
    w.vx = -1;
    avoidCircle(w, 0, 0, 3);
    expect(w.x).toBe(3);
    expect(w.vx).toBeCloseTo(0);
  });
});

describe('gait', () => {
  const motions: Motion[] = ['idle', 'walk', 'run', 'hop', 'air', 'crawl', 'held'];

  it('gives finite angles for each person type and motion', () => {
    for (const type of TYPES) {
      for (const motion of motions) {
        const pose = computePose(dimsOf(type), { motion, phase: 0.3, time: 2, climb: 1 }, createPose());
        for (const name of BONE_NAMES) expect(pose.angles[name].every(Number.isFinite)).toBe(true);
        expect(Number.isFinite(pose.lift)).toBe(true);
      }
    }
  });

  it('repeats after one cycle', () => {
    const dims = dimsOf('adult-male');
    const at = (phase: number) => computePose(dims, { motion: 'walk', phase, time: 1 }, createPose()).angles.hipL[0];
    expect(at(1.25)).toBeCloseTo(at(0.25));
  });

  it('moves opposite arm and leg when it walks', () => {
    const pose = computePose(dimsOf('adult-female'), { motion: 'walk', phase: 0.25, time: 0 }, createPose());
    expect(pose.angles.hipL[0]).toBeGreaterThan(0);
    expect(pose.angles.hipR[0]).toBeLessThan(0);
    expect(pose.angles.shoulderL[0]).toBeLessThan(0);
    expect(pose.angles.shoulderR[0]).toBeGreaterThan(0);
  });

  const strides = (['walk', 'run', 'hop'] as const).flatMap((motion) => (['adult-male', 'kid-male'] as const).map((type) => {
    const dims = dimsOf(type);
    return { dims, gait: gaitOf(motion, dims, motion === 'walk' ? 1.2 : 2.6) };
  }));

  it('keeps the foot on the same spot of the ground while it carries the body', () => {
    for (const { dims, gait } of strides) {
      const spot = (part: number) => footPath(dims, gait, part * gait.stance).forward + part * gait.stance * gait.cycle;
      for (let part = 0.2; part < 0.54; part += 0.05) expect(spot(part)).toBeCloseTo(spot(0.2), 6);
    }
  });

  it('reaches the ground with the heel at the moment of the foot contact', () => {
    for (const { dims, gait } of strides) {
      const clearance = (u: number) => {
        const { height, pitch } = footPath(dims, gait, u);
        return height - dims.ankle * Math.cos(pitch) - Math.max(dims.limb * Math.sin(pitch), -dims.limb * 2.3 * Math.sin(pitch));
      };
      expect(clearance(0)).toBeCloseTo(0, 6);
      expect(clearance(gait.stance)).toBeCloseTo(0, 6);
      expect(clearance((1 + gait.stance) / 2)).toBeGreaterThan(0.01);
    }
  });

  it('tells which foot touches the ground, forward and backward', () => {
    expect(footContact(0.249, 0.251)).toBe(-1);
    expect(footContact(0.749, 0.751)).toBe(1);
    expect(footContact(0.26, 0.74)).toBe(0);
    expect(footContact(0.86, 0.84, 0.6)).toBe(-1);
  });

  it('bends the uphill leg more on a slope', () => {
    const slope = (_forward: number, right: number) => right * 0.4;
    const pose = computePose(dimsOf('adult-male'), { motion: 'idle', phase: 0, time: 0, floor: slope }, createPose());
    expect(pose.angles.kneeR[0]).toBeLessThan(pose.angles.kneeL[0] - 0.2);
    expect(pose.lift).toBeLessThan(0);
  });

  it('puts the hips of a crawling baby low', () => {
    const dims = dimsOf('baby');
    const pose = computePose(dims, { motion: 'crawl', phase: 0, time: 0 }, createPose());
    expect(dims.hipY + pose.lift).toBeLessThan(dims.hipY);
    expect(pose.angles.hips[0]).toBeLessThan(-1);
  });

  it('has longer steps in a hop, and blinks only sometimes', () => {
    const dims = dimsOf('adult-male');
    expect(cycleLength('hop', dims, 2)).toBeGreaterThan(cycleLength('walk', dims, 2));
    expect(blink(1)).toBe(0);
    expect(blink(0.08)).toBeGreaterThan(0.9);
  });

  it('gives adults more height than children', () => {
    expect(dimsOf('adult-male').height).toBeGreaterThan(dimsOf('kid-male').height);
    expect(dimsOf('kid-male').height).toBeGreaterThan(dimsOf('baby').height);
  });
});

describe('terrain', () => {
  const earth = createTerrain(SITES.earth!, EARTH);
  const maps = buildMoonMaps(SITES.moon!.flatRadius, true);
  const moon = new MoonField(maps, MOON);

  it('is at the mean radius around the pads', () => {
    for (let a = 0; a < 6.28; a += 0.3) {
      for (const r of [0, 50, SITES.earth!.flatRadius * 0.99]) expect(earth.relief(Math.cos(a) * r, Math.sin(a) * r)).toBeCloseTo(0, 9);
      for (const r of [0, 50, 100]) expect(moon.relief(Math.cos(a) * r, Math.sin(a) * r)).toBe(0);
    }
  });

  it('is flat around the pad of Mars, and never below the planet sphere', () => {
    const { flatRadius } = SITES.mars!;
    for (let x = -80; x <= 80; x += 20) expect(marsRelief(x, 30, flatRadius)).toBe(0);
    let max = 0;
    for (let x = -8000; x <= 8000; x += 133) {
      for (let z = -8000; z <= 8000; z += 409) {
        const height = marsRelief(x, z, flatRadius);
        expect(height).toBeGreaterThanOrEqual(0);
        max = Math.max(max, height);
      }
    }
    expect(max).toBeGreaterThan(100);
  });

  it('has craters and a cliff on Mercury, is flat at the pad, and is never below the planet sphere', () => {
    const { flatRadius } = SITES.mercury!;
    for (let x = -30; x <= 30; x += 10) expect(mercuryRelief(x, 20, flatRadius)).toBe(0);
    let lowest = Infinity;
    for (let x = -8000; x <= 8000; x += 133) {
      for (let z = -8000; z <= 8000; z += 409) lowest = Math.min(lowest, mercuryRelief(x, z, flatRadius));
    }
    expect(lowest).toBeGreaterThanOrEqual(0);
    expect(mercuryRelief(-1700, 0, flatRadius) - mercuryRelief(-600, 0, flatRadius)).toBeGreaterThan(80);
  });

  it('is flat around the pad of Venus, and never below the planet sphere', () => {
    const { flatRadius } = SITES.venus!;
    for (let x = -40; x <= 40; x += 10) expect(venusRelief(x, 20, flatRadius)).toBe(0);
    for (let x = -8000; x <= 8000; x += 133) {
      for (let z = -8000; z <= 8000; z += 409) expect(venusRelief(x, z, flatRadius)).toBeGreaterThanOrEqual(0);
    }
  });

  it('follows the curve of the body', () => {
    expect(earth.curve(1000, 0)).toBeCloseTo(1000 ** 2 / (2 * EARTH), 4);
  });

  it('has the sea to the east of the Earth site and land to the west', () => {
    expect(earth.relief(2500, 0)).toBeLessThan(-1);
    expect(earth.relief(-2500, 0)).toBeGreaterThanOrEqual(0);
  });

  it('does not go below the planet sphere on the Moon', () => {
    for (let x = -8000; x <= 8000; x += 133) for (let z = -8000; z <= 8000; z += 409) expect(moon.relief(x, z)).toBeGreaterThanOrEqual(0);
  });

  it('has craters and hills on the Moon, at least 15 km across', () => {
    expect(maps.far.size * maps.far.cell).toBeGreaterThanOrEqual(15000);
    let min = 0;
    let max = 0;
    for (let x = -5000; x <= 5000; x += 97) {
      min = Math.min(min, moon.relief(x, 2000));
      max = Math.max(max, moon.relief(x, 2000));
    }
    expect(max - min).toBeGreaterThan(20);
  });

  it('gives the walking height of the mesh triangles', () => {
    const grid = new TerrainGrid(earth);
    const [x, z] = grid.point(150, 7);
    const at = (px: number, pz: number) => earth.relief(px, pz) - earth.curve(px, pz);
    expect(grid.height(x, z)).toBeCloseTo(at(x, z), 2);
    for (let i = 0; i < 200; i++) {
      const px = Math.cos(i) * (i * 6);
      const pz = Math.sin(i * 1.3) * (i * 4);
      expect(Math.abs(grid.height(px, pz) - at(px, pz))).toBeLessThan(6);
    }
    const a = grid.height(700, 300);
    expect(Math.abs(grid.height(700.01, 300) - a)).toBeLessThan(0.05);
  });
});

describe('shadows of the ground', () => {
  const size = 256;
  const layer = { size, cell: 1 };
  const wall = new Float32Array(size * size);
  for (let j = 0; j < size; j++) wall[j * size + 160] = 10;
  const at = (map: Float32Array, x: number, z: number) => map[(z + size / 2) * size + x + size / 2]!;

  it('puts the shadow on the side away from the Sun, with the correct length', () => {
    for (const [x, z] of [[1, 0], [0.9, 0.3], [0.8, -0.5]] as const) {
      const flat = Math.hypot(x, z);
      const horizon = castHorizon(layer, wall, { x: x / flat, y: 0.5, z: z / flat });
      const length = (10 / 0.5) * (x / flat);
      expect(at(horizon.height, 32 - Math.floor(length * 0.8), 0)).toBeGreaterThan(0);
      expect(at(horizon.height, 32 - Math.ceil(length * 1.2), 0)).toBeLessThan(0);
      expect(at(horizon.height, 40, 0)).toBeLessThan(0);
    }
  });

  it('is the same after a turn of the ground and the Sun', () => {
    const turned = new Float32Array(size * size);
    for (let i = 0; i < size; i++) turned[96 * size + i] = 10;
    const horizon = castHorizon(layer, turned, { x: 0, y: 0.5, z: -1 });
    expect(at(horizon.height, 0, -32 + 15)).toBeCloseTo(2.5, 1);
    expect(at(horizon.height, 0, -40)).toBeLessThan(0);
  });
});

describe('Moon rocks', () => {
  it('have a closed shape with normals that point out', () => {
    for (const seed of [101, 202, 303]) {
      const geometry = rockGeometry(seed, 5);
      const position = geometry.getAttribute('position');
      const normal = geometry.getAttribute('normal');
      for (let i = 0; i < position.count; i++) {
        const p = new Vector3().fromBufferAttribute(position, i);
        const n = new Vector3().fromBufferAttribute(normal, i);
        expect(p.length()).toBeGreaterThan(0.4);
        expect(p.length()).toBeLessThan(1.3);
        expect(n.length()).toBeCloseTo(1, 4);
        expect(n.dot(p.normalize())).toBeGreaterThan(0);
      }
    }
  });

  it('have a texture that uses most of its range and repeats without a step', () => {
    const tile = buildRockTile();
    const height = (i: number, j: number, k: number) => tile[((k * ROCK_TILE + j) * ROCK_TILE + i) * 4 + 3]!;
    let low = 255;
    let high = 0;
    let inside = 0;
    let border = 0;
    for (let k = 0; k < ROCK_TILE; k++) {
      for (let j = 0; j < ROCK_TILE; j++) {
        low = Math.min(low, height(5, j, k));
        high = Math.max(high, height(5, j, k));
        inside += Math.abs(height(31, j, k) - height(32, j, k));
        border += Math.abs(height(ROCK_TILE - 1, j, k) - height(0, j, k));
      }
    }
    expect(high - low).toBeGreaterThan(60);
    expect(border).toBeLessThan(inside * 2);
  });
});

describe('looks and stage', () => {
  it('takes the look from the appearance, and shows a beard only on a teenager or an adult', () => {
    const appearance = { hairStyle: 'curly', hairColor: 'red', facialHair: 'beard', skin: 'dark', eyes: 'green' } as const;
    const man = { id: 'a', type: 'adult-male', name: 'A', country: 'es', appearance } as const;
    expect(lookOf(man)).toEqual(lookOf({ ...man, name: 'B' }));
    expect(lookOf(man)).toMatchObject({ style: 'curly', facialHair: 'beard', hair: HAIR_HEX.red, skin: SKIN_HEX.dark, iris: EYE_HEX.green });
    expect(lookOf({ ...man, type: 'kid-male' }).facialHair).toBe('none');
    expect(lookOf({ ...man, type: 'baby' }).style).toBe('tuft');
  });

  it('limits a beard to the lower part of the face', () => {
    expect(beardArea(0, -0.8, -0.75)).toBeGreaterThan(0.9);
    expect(beardArea(0, -0.03, -0.8)).toBe(0);
    expect(beardArea(0, -0.6, 0.6)).toBe(0);
    expect(moustacheArea(0, -0.41, -0.9)).toBe(1);
    expect(moustacheArea(0, -0.53, -0.8)).toBe(0);
  });

  it('gives each of 20 people a free place with the captain at the front', () => {
    const types = Array.from({ length: 20 }, (_, i) => TYPES[i % TYPES.length]!);
    const spots = stageLayout(types);
    expect(spots).toHaveLength(20);
    for (let i = 0; i < 20; i++) {
      for (let j = i + 1; j < 20; j++) {
        expect(Math.hypot(spots[i]!.x - spots[j]!.x, spots[i]!.z - spots[j]!.z)).toBeGreaterThan(0.5);
      }
    }
    expect(spots[0]!.z).toBe(0);
    expect(Math.max(...spots.map((s) => Math.abs(s.x)))).toBeLessThan(3);
  });
});

it('the faces of a dome point outward', () => {
  const position = dome(1, () => 1.2).getAttribute('position');
  const [a, b, c] = [new Vector3(), new Vector3(), new Vector3()];
  for (let i = 0; i < position.count; i += 3) {
    a.fromBufferAttribute(position, i);
    b.fromBufferAttribute(position, i + 1).sub(a);
    c.fromBufferAttribute(position, i + 2).sub(a);
    expect(b.cross(c).dot(a)).toBeGreaterThanOrEqual(-1e-9);
  }
});

/** The volume that a mesh contains, measured from its center. It is negative when the triangles point inward. */
function volume(geometry: BufferGeometry) {
  const g = (geometry.index ? geometry.toNonIndexed() : geometry.clone()).center();
  const p = g.getAttribute('position');
  const [a, b, c] = [new Vector3(), new Vector3(), new Vector3()];
  let sum = 0;
  for (let i = 0; i < p.count; i += 3) sum += a.fromBufferAttribute(p, i).dot(b.fromBufferAttribute(p, i + 1).cross(c.fromBufferAttribute(p, i + 2))) / 6;
  return sum;
}

describe('sculpted people', () => {
  it('has strands with triangles that point outward', () => {
    const path = Array.from({ length: 9 }, (_, i) => new Vector3(i * 0.1, 0, 0));
    for (const line of [path, [...path].reverse()]) {
      expect(volume(strand(line, { width: () => 0.05, thickness: () => 0.02, out: () => new Vector3(0, 0, -1) }))).toBeGreaterThan(0);
    }
  });

  it('has a finite body with outward triangles for each person type', () => {
    for (const type of TYPES) {
      const d = dimsOf(type);
      const parts = new PartList();
      const at: Partial<Record<BoneName, Vector3>> = {
        hips: new Vector3(0, d.hipY, 0), spine: new Vector3(0, d.hipY + d.spine * 0.3, 0), chest: new Vector3(0, d.hipY + d.spine, 0),
      };
      for (const [side, s] of [['L', -1], ['R', 1]] as const) {
        const shoulder = d.hipY + d.spine + shoulderHeight(d);
        at[`shoulder${side}`] = new Vector3(s * d.shoulder, shoulder, 0);
        at[`elbow${side}`] = new Vector3(s * d.shoulder, shoulder - d.upperArm, 0);
        at[`hip${side}`] = new Vector3(s * d.hip, d.hipY, 0);
        at[`knee${side}`] = new Vector3(s * d.hip, d.hipY - d.thigh, 0);
        at[`ankle${side}`] = new Vector3(s * d.hip, d.ankle, 0);
      }
      buildSuit(parts, d, (name) => at[name]!, 0xff0000, type.endsWith('female'));
      const each = (parts as unknown as { parts: BufferGeometry[] }).parts.map(volume);
      expect(Math.min(...each)).toBeGreaterThan(0);
      const body = parts.build();
      expect(Array.from(body.getAttribute('position').array).every(Number.isFinite)).toBe(true);
    }
  });

  it('has shoulder cloth that points outward, stretches at the armpit, and contracts on top when the arm goes up', () => {
    for (const type of TYPES) {
      for (const side of [-1, 1] as const) {
        const d = dimsOf(type);
        const cloth = new ShoulderCloth(d, side, new MeshBasicMaterial());
        const position = cloth.mesh.geometry.getAttribute('position');
        const around = 32;
        const rows = 26;
        const span = (line: number) => new Vector3().fromBufferAttribute(position, line).distanceTo(new Vector3().fromBufferAttribute(position, (rows - 1) * around + line));
        expect(volume(cloth.mesh.geometry)).toBeGreaterThan(0);
        const [top, armpit] = [span(0), span(around / 2)];
        cloth.update(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), side * 2.4));
        expect(Array.from(position.array).every(Number.isFinite)).toBe(true);
        expect(span(0)).toBeLessThan(top);
        expect(span(around / 2)).toBeGreaterThan(armpit * 1.5);
      }
    }
  });

  it('gives each person their own face, always the same one, with open eyes and a nose in front of the lips', () => {
    expect(faceTraits(7)).toEqual(faceTraits(7));
    expect(faceTraits(7)).not.toEqual(faceTraits(8));
    for (const youth of [0, 0.4, 0.8, 1]) {
      for (const female of [false, true]) {
        for (let seed = 0; seed < 25; seed++) {
          const face = { youth, female, traits: faceTraits(seed) };
          const plan = facePlan(face);
          const shape = headShape(face);
          const front = (y: number) => surfacePoint(shape, new Vector3(0, y, 0), new Vector3(0, 0, -1), new Vector3()).z;
          const [upper, lower] = eyeEdges(plan, 0);
          expect(upper - lower).toBeGreaterThan(0.08);
          expect(eyeOpening(plan, plan.eye.x, plan.eye.y)).toBeGreaterThan(0);
          expect(eyeOpening(plan, 0, plan.eye.y)).toBeLessThan(0);
          expect(plan.brow).toBeGreaterThan(upper + 0.03);
          expect(front(plan.nostril.y + 0.07)).toBeLessThan(front(plan.mouth.y - 0.04));
        }
      }
    }
  });

  it('hides only parts of the head below the helmet, and hides long hair there', () => {
    const appearance = { hairColor: 'brown', facialHair: 'none', skin: 'tan', eyes: 'brown' } as const;
    const d = dimsOf('adult-female');
    const hidden = (hairStyle: 'long' | 'bald') => {
      const body = bodyGeometry({ id: 'a', type: 'adult-female', name: 'A', country: 'es', appearance: { ...appearance, hairStyle } });
      const count = body.getAttribute('position').count;
      const drawn = countWithHelmet(body, d);
      const bone = body.getAttribute('skinIndex');
      for (let i = drawn; i < count; i += 3) expect([0, 1, 2].some((k) => bone.getX(i + k) === BONE_NAMES.indexOf('head'))).toBe(true);
      return count - drawn;
    };
    expect(hidden('long')).toBeGreaterThan(hidden('bald'));
  });

  it('has a face that is wider at the cheeks than at the chin', () => {
    const head = headShape({ youth: 0, female: false });
    const halfWidth = (y: number) => surfacePoint(head, new Vector3(0, y, -0.3), new Vector3(1, 0, 0), new Vector3()).x;
    expect(halfWidth(-0.2)).toBeGreaterThan(halfWidth(-0.8));
    expect(halfWidth(-0.8)).toBeGreaterThan(0.1);
  });
});

describe('loose ground', () => {
  it('has dust that falls freely only where there is no air', () => {
    for (const [body, soil] of Object.entries(SOILS)) expect(soil.drag > 0, body).toBe(BODIES[body as BodyId].atmosphere !== null);
  });

  it('has fine dust on each body, finer grains in a vacuum, and weak prints only on the rock of Venus', () => {
    for (const soil of Object.values(SOILS)) expect(soil.coarse < 1).toBe(soil.drag === 0);
    for (const body of ['moon', 'mercury', 'mars'] as const) expect(SOILS.venus!.printStrength).toBeLessThan(SOILS[body]!.printStrength);
    for (const body of ['moon', 'mercury', 'mars'] as const) expect(SOILS.venus!.printDepth).toBeLessThan(SOILS[body]!.printDepth);
  });
});
