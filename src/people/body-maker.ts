import { BufferAttribute, BufferGeometry } from 'three';
import type { CrewMember } from '../core/types';
import { bodyGeometry } from './body';
import type { BodyData } from './body.worker';

export const bodyKey = ({ id, type, appearance }: CrewMember) => JSON.stringify([id, type, appearance]);

/** Makes the bodies of people in a worker, one at a time. */
export class BodyMaker {
  private worker: Worker | null = null;
  private failed = false;
  private busy: string | null = null;
  private done: { key: string; geometry: BufferGeometry } | null = null;

  /** Returns the body of `member`, one time, or `null` while it is not ready. Call it again in the next frame. The people who ask first in a frame come first. */
  take(member: CrewMember): BufferGeometry | null {
    if (this.failed) return bodyGeometry(member);
    const key = bodyKey(member);
    if (this.done?.key === key) {
      const { geometry } = this.done;
      this.done = null;
      return geometry;
    }
    if (this.busy === null) {
      this.busy = key;
      this.start().postMessage(member);
    }
    return null;
  }

  private start(): Worker {
    if (this.worker) return this.worker;
    const worker = new Worker(new URL('./body.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }: MessageEvent<BodyData>) => {
      const geometry = new BufferGeometry();
      for (const { name, array, itemSize } of data) geometry.setAttribute(name, new BufferAttribute(array, itemSize));
      this.done = { key: this.busy!, geometry };
      this.busy = null;
    };
    worker.onerror = () => {
      this.failed = true;
    };
    this.worker = worker;
    return worker;
  }
}
