import { RGFormat, Vector3, type DataTexture } from 'three';
import { terrainShade } from '../core/terrainShade';
import { FAR_SHADE_STEP, shadeSize, type ShadedBody, type ShadeSize } from './hill-shade';
import type { ShadeAnswer, ShadeTask } from './hill-shade.worker';
import { halfTexture, heightTexture } from './map-texture';
import { nextCenter, type Place } from './terrain-height';

/** The Sun moves this far in rad before the shadows change. */
const SUN_STEP = 0.0015;
/** The shortest time in s between two tasks for the worker. */
const PAUSE = 0.2;
/** The time in s in which the shadows appear. */
const APPEAR = 1.2;
/** When the player is farther than this from the center of the near map in m, the maps are not for the ground around the player. */
const LOST = 1500;

const samePlace = (a: Place, b: Place) => a.x === b.x && a.z === b.z;

interface Maps {
  near: Place;
  far: Place;
  nearLight: DataTexture;
  farLight: DataTexture;
  height: DataTexture;
}

/**
 * The shadows of the hills on a body without its own light worker. The maps follow the player.
 * A new map replaces the present one only after all of its textures are on the GPU.
 */
export class GroundShade {
  private readonly size: ShadeSize;
  private maps: Maps | null = null;
  private wanted: { near: Place; far: Place } | null = null;
  private arrival: { maps: Maps; uploads: DataTexture[] } | null = null;
  private readonly asked = new Vector3();
  private readonly sun = new Vector3();
  private pause = 0;
  /** From 0 (no shadows) to 1. */
  private strength = 0;

  /** `upload` sends a texture to the GPU. */
  constructor(private readonly body: ShadedBody, private readonly radius: number, private readonly flatRadius: number, private readonly low: boolean, private readonly worker: Worker, private readonly upload: (map: DataTexture) => void) {
    this.size = shadeSize(body, radius, low);
    worker.addEventListener('message', ({ data }: MessageEvent<ShadeAnswer>) => {
      if (data.body === body) this.receive(data);
    });
  }

  private receive({ light, heights }: ShadeAnswer): void {
    const { wanted, maps, size: { size } } = this;
    if (!wanted) return;
    const height = heights ? heightTexture(heights, size) : maps!.height;
    const next: Maps = { ...wanted, nearLight: halfTexture(light.near, size, RGFormat), farLight: halfTexture(light.far, size, RGFormat), height };
    this.arrival = { maps: next, uploads: [next.nearLight, next.farLight, ...(heights ? [height] : [])] };
  }

  /** Sends one texture to the GPU in each frame, and then uses the new maps. */
  private arrive(): void {
    const { arrival, maps: old } = this;
    if (!arrival) return;
    const map = arrival.uploads.shift();
    if (map) return this.upload(map);
    this.maps = arrival.maps;
    this.arrival = this.wanted = null;
    this.pause = PAUSE;
    if (!old) return;
    // The light must not use a texture after its end.
    this.apply(old.near);
    old.nearLight.dispose();
    old.farLight.dispose();
    if (old.height !== this.maps.height) old.height.dispose();
  }

  /** Gives the maps to the light of the Sun. `center` is the center of the ground. */
  private apply(center: Place): void {
    const { maps, size: { size, nearCell, farCell } } = this;
    if (!maps) return;
    terrainShade.nearLight.value = maps.nearLight;
    terrainShade.farLight.value = maps.farLight;
    terrainShade.nearHeight.value = maps.height;
    terrainShade.nearSize.value = size;
    terrainShade.nearWidth.value = size * nearCell;
    terrainShade.farWidth.value = size * farCell;
    terrainShade.nearShift.value.set(center.x - maps.near.x, center.z - maps.near.z);
    terrainShade.farShift.value.set(center.x - maps.far.x, center.z - maps.far.z);
    terrainShade.radius.value = this.radius;
  }

  /**
   * Call it in each frame in which the ground is near. `sun` is the direction to the Sun in the frame of the ground at `center`,
   * `sunWidth` is the angular width of the Sun in rad, and `presence` is from 0 (no ground) to 1.
   */
  update(player: Place, center: Place, sun: Vector3, sunWidth: number, presence: number, dt: number): void {
    this.arrive();
    this.pause -= dt;
    const { maps } = this;
    const near = maps ? nextCenter(maps.near, player.x, player.z) : center;
    const far = maps ? nextCenter(maps.far, player.x, player.z, FAR_SHADE_STEP) : nextCenter({ x: 0, z: 0 }, player.x, player.z, FAR_SHADE_STEP);
    // On a small body, the ground at the center of the near map has a different level than at the center of the ground.
    const [east, south] = [(near.x - center.x) / this.radius, (near.z - center.z) / this.radius];
    this.sun.set(sun.x - sun.y * east, sun.y + sun.x * east + sun.z * south, sun.z - sun.y * south).normalize();
    const moved = !maps || !samePlace(near, maps.near) || !samePlace(far, maps.far);
    if (!this.wanted && (moved || (this.pause <= 0 && this.asked.distanceTo(this.sun) >= SUN_STEP))) {
      this.wanted = { near, far };
      this.asked.copy(this.sun);
      const { x, y, z } = this.sun;
      const { body, radius, flatRadius, low } = this;
      this.worker.postMessage({ body, radius, flatRadius, low, sun: { x, y, z }, sunWidth, near, far, sendHeights: !maps || !samePlace(near, maps.near) } satisfies ShadeTask);
    }
    const lost = !maps || Math.hypot(player.x - maps.near.x, player.z - maps.near.z) > LOST;
    this.strength = lost ? 0 : Math.min(1, this.strength + dt / APPEAR);
    this.apply(center);
    terrainShade.weight.value = this.strength * presence;
  }
}
