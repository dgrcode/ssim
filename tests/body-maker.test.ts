import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bodyGeometry } from '../src/people/body';
import { BodyMaker } from '../src/people/body-maker';
import type { CrewMember } from '../src/core/types';

const person = (id: string, hairColor: 'black' | 'red' = 'black'): CrewMember => ({
  id, type: 'kid-male', name: id, country: 'es', appearance: { hairStyle: 'bald', hairColor, facialHair: 'none', skin: 'light', eyes: 'brown' },
});

class FakeWorker {
  static last: FakeWorker;
  sent: CrewMember[] = [];
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror: (() => void) | null = null;
  constructor() {
    FakeWorker.last = this;
  }
  postMessage(member: CrewMember) {
    this.sent.push(member);
  }
  answer() {
    this.onmessage!({ data: [{ name: 'position', array: new Float32Array(9), itemSize: 3 }] });
  }
}

describe('body maker', () => {
  beforeEach(() => void vi.stubGlobal('Worker', FakeWorker));
  afterEach(() => void vi.unstubAllGlobals());

  it('makes one body at a time and gives each body one time', () => {
    const maker = new BodyMaker();
    const [a, b] = [person('a'), person('b')];
    expect([maker.take(a), maker.take(b), maker.take(a)]).toEqual([null, null, null]);
    expect(FakeWorker.last.sent).toEqual([a]);
    FakeWorker.last.answer();
    expect(maker.take(a)!.getAttribute('position').count).toBe(3);
    expect(maker.take(b)).toBeNull();
    expect(FakeWorker.last.sent).toEqual([a, b]);
  });

  it('skips the looks that are not necessary now', () => {
    const maker = new BodyMaker();
    maker.take(person('a'));
    maker.take(person('a', 'red'));
    FakeWorker.last.answer();
    expect(maker.take(person('a', 'red'))).toBeNull();
    FakeWorker.last.answer();
    expect(maker.take(person('a', 'red'))).not.toBeNull();
    expect(FakeWorker.last.sent).toHaveLength(2);
  });

  it('makes the body itself when the worker does not start', () => {
    const maker = new BodyMaker();
    maker.take(person('a'));
    FakeWorker.last.onerror!();
    expect(maker.take(person('a'))!.getAttribute('position').count).toBe(bodyGeometry(person('a')).getAttribute('position').count);
  });
});
