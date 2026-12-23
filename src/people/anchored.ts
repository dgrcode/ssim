import { Group, Vector3 } from 'three';

/**
 * A group with a world position. It gets its render position when the renderer updates the scene,
 * so that it is correct also when a later module moves the camera.
 */
export class Anchored extends Group {
  readonly world = new Vector3();
  /** The camera position in the world frame. */
  eye: Vector3 | null = null;

  override updateMatrixWorld(force?: boolean) {
    if (this.eye) this.position.copy(this.world).sub(this.eye);
    super.updateMatrixWorld(force);
  }
}
