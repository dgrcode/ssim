import { Bone, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { dimsOf, shoulderHeight, type Dims } from '../src/people/dims';
import { mountFrame, PLANTS, STAND_X, type Stand } from '../src/people/mount';
import { computePose, createPose, type Reach } from '../src/people/pose';
import { fitRider } from '../src/people/quad-model';

const TYPES = ['adult-male', 'adult-female', 'teen-male', 'teen-female', 'kid-male', 'kid-female'] as const;
const flat = () => 0;
const standAt = (side: -1 | 1): Stand => ({ side, x: side * STAND_X, z: 0, yaw: side * 1.2 });

/** The ends of the limbs for the angles of a pose, with the joints of `skeletonFor` in model.ts. */
function limbEnds(dims: Dims, reach: Reach) {
  const { angles } = computePose(dims, { motion: 'ride', phase: 0, time: 1, reach }, createPose());
  const link = (parent: Bone | null, name: keyof typeof angles | null, x: number, y: number) => {
    const bone = new Bone();
    bone.position.set(x, y, 0);
    if (name) bone.rotation.set(...angles[name]);
    parent?.add(bone);
    return bone;
  };
  const hips = link(null, 'hips', 0, dims.hipY);
  const spine = link(hips, 'spine', 0, dims.spine * 0.3);
  const chest = link(spine, 'chest', 0, dims.spine * 0.7);
  const ends = ([['L', -1], ['R', 1]] as const).map(([side, sign]) => {
    const shoulder = link(chest, `shoulder${side}`, sign * dims.shoulder, shoulderHeight(dims));
    const hand = link(link(shoulder, `elbow${side}`, 0, -dims.upperArm), null, 0, -dims.foreArm);
    const hip = link(hips, `hip${side}`, sign * dims.hip, -dims.limb * 0.3);
    const foot = link(link(hip, `knee${side}`, 0, -dims.thigh + dims.limb * 0.3), null, 0, -dims.shin);
    return { hand, foot };
  });
  hips.updateMatrixWorld(true);
  return ends.map(({ hand, foot }) => ({ hand: hand.getWorldPosition(new Vector3()), foot: foot.getWorldPosition(new Vector3()) }));
}

const worldFoot = (frame: ReturnType<typeof mountFrame>, i: 0 | 1) => frame.reach.feet[i].clone().applyAxisAngle(new Vector3(0, 1, 0), frame.yaw).add(frame.origin);

describe('mount movement', () => {
  it('has no jumps, for each body size and from both sides', () => {
    for (const type of TYPES) for (const side of [-1, 1] as const) {
      const dims = dimsOf(type);
      const fit = fitRider(dims);
      let last = mountFrame(dims, fit, standAt(side), 0, flat, 0);
      for (let i = 1; i <= 240; i++) {
        const next = mountFrame(dims, fit, standAt(side), i / 240, flat, 0);
        expect(next.origin.distanceTo(last.origin)).toBeLessThan(0.025);
        for (const n of [0, 1] as const) {
          expect(worldFoot(next, n).distanceTo(worldFoot(last, n))).toBeLessThan(0.07);
          expect(next.reach.hands[n].distanceTo(last.reach.hands[n])).toBeLessThan(0.05);
        }
        last = next;
      }
    }
  });

  it('starts on both feet at the place of the person and ends on the seat', () => {
    const dims = dimsOf('kid-male');
    const fit = fitRider(dims);
    const start = mountFrame(dims, fit, standAt(-1), 0, flat, 0);
    expect(start.origin.toArray()).toEqual([-STAND_X, 0, 0].map((v) => expect.closeTo(v, 5)));
    for (const n of [0, 1] as const) expect(worldFoot(start, n).y).toBeCloseTo(dims.ankle);
    const end = mountFrame(dims, fit, standAt(-1), 1, flat, 0);
    expect(end.origin.distanceTo(fit.origin)).toBeLessThan(1e-6);
    expect(end.yaw).toBeCloseTo(0);
  });

  it('keeps a foot still while it carries the body', () => {
    const dims = dimsOf('adult-male');
    const fit = fitRider(dims);
    const at = (t: number, n: 0 | 1) => worldFoot(mountFrame(dims, fit, standAt(-1), t, flat, 0), n);
    expect(at(PLANTS.step, 1).distanceTo(at(PLANTS.board, 1))).toBeLessThan(1e-6);
    expect(at(PLANTS.board, 0).distanceTo(at(1, 0))).toBeLessThan(1e-6);
  });

  it('puts the hands on the handlebar and the feet on the boards, also in a turn', () => {
    for (const type of TYPES) for (const turn of [-0.3, 0, 0.3]) {
      const dims = dimsOf(type);
      const { reach } = mountFrame(dims, fitRider(dims), standAt(-1), 1, flat, turn);
      limbEnds(dims, reach).forEach(({ hand, foot }, i) => {
        expect(hand.distanceTo(reach.hands[i]!)).toBeLessThan(0.02);
        expect(foot.distanceTo(reach.feet[i]!)).toBeLessThan(0.02);
      });
    }
  });

  it('keeps the feet in reach of the legs on the way', () => {
    for (const type of TYPES) for (const side of [-1, 1] as const) {
      const dims = dimsOf(type);
      const fit = fitRider(dims);
      for (let t = 0; t <= 1; t += 0.02) {
        const { reach } = mountFrame(dims, fit, standAt(side), t, flat, 0);
        limbEnds(dims, reach).forEach(({ foot }, i) => expect(foot.distanceTo(reach.feet[i]!), `${type} ${side} ${t.toFixed(2)} foot ${i}`).toBeLessThan(0.09));
      }
    }
  });
});
