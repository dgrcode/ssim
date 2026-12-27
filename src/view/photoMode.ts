import { Vector3 } from 'three';
import type { ControlInput, GameContext } from '../core/types';
import type { Focus } from './focus';
import type { Press } from './input';
import type { MarkerLayer } from './markerLayer';
import { PhotoCamera } from './photoCamera';
import { changeLens, exposureOf, focusDistance, focusPlace, fovOf, lensRadius, neutralLens, type Lens } from './photoLens';
import { drawMarks } from './photoMarks';
import { PhotoRenderer, type Optics } from './photoRenderer';
import { PhotoScreen, type PictureKind } from './photoScreen';

/** The rotation in rad for one px of a drag, and in one second for a stick. */
const DRAG_TURN = 0.005;
const STICK_TURN = 1.5;
/** The grain at ISO 200. */
const GRAIN = 0.012;
/** The time in ms until the memory of an old picture is free. Before that, the browser can still save it. */
const KEEP_FILE = 60_000;
/** The focus follows its point up to this angle from the middle of the picture, as the cosine. Outside of it, the sharp distance stays the same. */
const FOLLOW_ANGLE = 0.5;

/** The look input of one frame, in px for a drag and from -1 to 1 for a stick. */
export interface PhotoLook {
  x: number;
  y: number;
  zoom: number;
  stickX: number;
  stickY: number;
}

/** True when the player can take photos. */
export function canTakePhotos({ state }: GameContext): boolean {
  return state.phase !== 'crew' && state.phase !== 'boarding';
}

/** Stops the time, and lets the player move the camera, change the lens, and save pictures. */
export class PhotoMode {
  readonly screen: PhotoScreen;
  private readonly camera = new PhotoCamera();
  private renderer: PhotoRenderer | null = null;
  private lens: Lens = neutralLens(55);
  private start: Lens = this.lens;
  /** The point in world coordinates that the player selected, and its distance in m along the view. With `null`, the slider sets the focus. */
  private sharp: { point: Vector3; distance: number } | null = null;
  /** The number of the last selected point. The result of an earlier one has no effect. */
  private selection = 0;
  /** The marks that differ from `allLabels`. */
  private readonly changed = new Set<string>();
  private allLabels = true;
  private busy = false;
  /** The number of the present photo. A picture of an earlier photo or an earlier visit is not shown. */
  private take = 0;
  private urls: string[] = [];

  constructor(private ctx: GameContext, private parent: HTMLElement, private markers: MarkerLayer, private focus: Focus) {
    this.screen = new PhotoScreen(parent, {
      change: (key, value) => {
        if (key === 'focus') this.releaseFocus();
        this.lens = changeLens(this.lens, key, value);
      },
      label: (id) => this.toggleLabel(id),
      take: () => this.shoot(),
      reset: () => {
        this.releaseFocus();
        this.lens = this.start;
      },
      exit: () => this.exit(),
    });
  }

  get active(): boolean {
    return this.ctx.state.photo;
  }

  enter(inside: boolean): void {
    const { ctx } = this;
    if (this.active || !canTakePhotos(ctx)) return;
    ctx.state.photo = true;
    this.camera.enter(ctx, inside);
    this.releaseFocus();
    this.lens = this.start = neutralLens(ctx.camera.fov);
    this.renderer = new PhotoRenderer(ctx.renderer);
    this.allLabels = true;
    this.changed.clear();
    this.markers.photo = { shows: (id) => this.allLabels !== this.changed.has(id) };
    this.screen.open(inside);
    this.parent.classList.add('in-photo');
    this.focus.set(null);
    let last = performance.now();
    ctx.draw = () => {
      const now = performance.now();
      this.renderer!.draw(ctx, this.optics, (now - last) / 1000);
      last = now;
    };
  }

  exit(): void {
    const { ctx } = this;
    if (!this.active) return;
    this.take++;
    this.releaseFocus();
    this.busy = false;
    ctx.state.photo = false;
    ctx.draw = null;
    this.renderer?.dispose();
    this.renderer = null;
    this.markers.photo = null;
    this.forgetPictures();
    this.screen.root.hidden = true;
    this.parent.classList.remove('in-photo');
    this.focus.set(null);
  }

  private forgetPictures(): void {
    this.screen.clearPictures();
    const old = this.urls;
    this.urls = [];
    setTimeout(() => old.forEach((url) => URL.revokeObjectURL(url)), KEEP_FILE);
  }

  private toggleLabel(id: string): void {
    if (id === 'all' || id === 'none') {
      this.allLabels = id === 'all';
      this.changed.clear();
    } else if (!this.changed.delete(id)) this.changed.add(id);
  }

  private releaseFocus(): void {
    this.selection++;
    this.sharp = null;
  }

  /** Makes the object at a point of the window sharp. `x` and `y` are in CSS px. Without an object there, the focus goes to infinity. */
  async focusAt(x: number, y: number): Promise<void> {
    if (this.busy || !this.renderer) return;
    const selection = ++this.selection;
    const point = await this.renderer.pointAt(this.ctx, x, y);
    if (this.busy || selection !== this.selection) return;
    this.sharp = point && { point, distance: this.depthOf(point) };
    if (!point) this.lens = changeLens(this.lens, 'focus', 1);
  }

  /** The distance in m from the camera to the plane through `point` that is parallel to the picture. */
  private depthOf(point: Vector3): number {
    const { camera, cameraPosition } = this.ctx;
    return point.clone().sub(cameraPosition).dot(new Vector3(0, 0, -1).applyQuaternion(camera.quaternion));
  }

  /** Keeps the selected point sharp after a movement of the camera, and moves the slider to its distance. */
  private followPoint(): void {
    const { sharp } = this;
    if (!sharp) return;
    const depth = this.depthOf(sharp.point);
    if (depth > FOLLOW_ANGLE * sharp.point.distanceTo(this.ctx.cameraPosition)) sharp.distance = depth;
    this.lens = changeLens(this.lens, 'focus', focusPlace(sharp.distance, this.camera.distance));
  }

  private get optics(): Optics {
    const { distance } = this.camera;
    const focus = this.sharp?.distance ?? focusDistance(this.lens.focus, distance);
    return { focus, radius: Math.min(lensRadius(this.lens, distance, focus), this.heightAboveGround() * 0.6) };
  }

  private heightAboveGround(): number {
    const { groundClearance, cameraPosition, bodies, ephemeris, state } = this.ctx;
    if (groundClearance) return Math.max(0, groundClearance(cameraPosition));
    const body = bodies[state.ship.referenceBody];
    return Math.max(0, cameraPosition.distanceTo(ephemeris.position(body.id, state.time, new Vector3())) - body.radius);
  }

  /** Returns true when the photo mode uses the press. */
  press(event: Press): boolean {
    if (!this.active) return false;
    const { focus, screen } = this;
    if (event.type === 'photo') this.exit();
    else if (event.type === 'action') this.shoot();
    else if (event.type === 'confirm') focus.confirm();
    else if (event.type === 'menu') focus.move('right');
    else if (event.type === 'back') {
      if (focus.key === null) this.exit();
      else focus.set(null);
    } else if (event.type === 'nav') {
      const sideways = event.direction === 'left' || event.direction === 'right';
      if (!this.busy && sideways && screen.nudge(focus.key, event.direction === 'right' ? 1 : -1)) return true;
      focus.move(event.direction);
    }
    return true;
  }

  private shoot(): void {
    const { ctx, renderer, screen } = this;
    if (this.busy || !renderer) return;
    this.busy = true;
    const take = ++this.take;
    const stamp = new Date().toLocaleString('sv').replace(/\D/g, '-');
    const name = `ssim-${ctx.state.ship.referenceBody}-${stamp}`;
    this.forgetPictures();
    ctx.bus.send('takePhoto');
    screen.flash();
    renderer.capture((picture) => {
      this.save(picture, 'photo', `${name}.png`, take);
      renderer.captureFine(ctx, (fine) => {
        if (take !== this.take) return;
        this.save(fine, 'fine', `${name}-hq.png`, take);
        this.busy = false;
      });
    });
  }

  private save(picture: HTMLCanvasElement, kind: PictureKind, file: string, take: number): void {
    drawMarks(picture, this.markers.root);
    picture.toBlob((blob) => {
      if (!blob || take !== this.take) return;
      const url = URL.createObjectURL(blob);
      this.urls.push(url);
      this.screen.showPicture(kind, url, file);
    }, 'image/png');
  }

  /** Moves the camera. `input` has the held controls, and the other modules then get no input. */
  update(input: ControlInput, look: PhotoLook, seconds: number, keepClear: (ctx: GameContext) => void): void {
    const { ctx, renderer } = this;
    if (!this.busy) {
      this.camera.update(ctx, {
        turnX: look.x * DRAG_TURN + look.stickX * STICK_TURN * seconds,
        turnY: -look.y * DRAG_TURN + look.stickY * STICK_TURN * seconds,
        right: input.moveX, forward: input.moveForward, roll: input.roll, zoom: look.zoom, inPlace: input.thrust > 0.5,
      }, seconds, keepClear);
      this.followPoint();
      const fov = fovOf(this.lens.focal);
      if (Math.abs(ctx.camera.fov - fov) > 1e-6) {
        ctx.camera.fov = fov;
        ctx.camera.updateProjectionMatrix();
      }
    }
    Object.assign(input, { pitch: 0, yaw: 0, roll: 0, thrust: 0, moveX: 0, moveForward: 0, lookX: 0, lookY: 0, jump: false });
    if (!renderer) return;
    const { lens } = this;
    renderer.exposure.value = exposureOf(lens);
    renderer.grain.value = GRAIN * Math.sqrt(Math.max(0, lens.iso / 100 - 1));
    if (renderer.progress !== null) this.screen.showProgress('fine', renderer.progress);
    this.screen.update(lens, this.optics.focus, this.markers.available.map(({ id, name }) => ({ id, name, on: this.allLabels !== this.changed.has(id) })), this.busy);
  }
}
