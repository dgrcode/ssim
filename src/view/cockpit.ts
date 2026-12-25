import {
  BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, Color, DoubleSide, Euler, Group, Matrix4, Mesh, MeshBasicMaterial,
  PlaneGeometry, Quaternion, Raycaster, SRGBColorSpace, Vector2, Vector3, type PerspectiveCamera,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { GameContext } from '../core/types';
import { formatClock } from './format';
import type { Rect } from './markers';
import { buildReadouts, outsideGases, type Readout } from './readouts';

export type ScreenId = 'environment' | 'navigation' | 'flight';

const SCREEN_W = 640;
const SCREEN_H = 400;
/** The width and the height of a screen in m. */
const SCREEN_SIZE = [0.47, 0.294] as const;
const LIGHT = new Vector3(0.25, 0.8, 0.45).normalize();
const LEVEL_COLOR = { normal: '#f2f3f5', warning: '#ffd23f', critical: '#ff9330', failure: '#ff5247' } as const;
const LABEL = '#9aa0a6';
const RULE = '#2b2f36';

/** Adds a box with shading in its vertex colors, so that the cockpit needs no scene lights. */
function box(parts: BufferGeometry[], size: [number, number, number], position: [number, number, number], color: number, rotation: [number, number, number] = [0, 0, 0], glow = false): void {
  const geometry = new BoxGeometry(...size);
  geometry.applyMatrix4(new Matrix4().makeRotationFromEuler(new Euler(...rotation)).setPosition(...position));
  const points = geometry.getAttribute('position');
  const normals = geometry.getAttribute('normal');
  const colors = new Float32Array(points.count * 3);
  const base = new Color(color);
  const normal = new Vector3();
  const point = new Vector3();
  for (let i = 0; i < points.count; i++) {
    normal.fromBufferAttribute(normals, i);
    point.fromBufferAttribute(points, i);
    const facing = Math.max(0, normal.dot(LIGHT));
    const falloff = Math.max(0.55, 1.15 - point.length() * 0.2);
    const shade = glow ? 1 : (0.45 + 0.55 * facing) * falloff;
    colors.set([base.r * shade, base.g * shade, base.b * shade], i * 3);
  }
  geometry.setAttribute('color', new BufferAttribute(colors, 3));
  geometry.deleteAttribute('uv');
  parts.push(geometry);
}

function buildShell(): BufferGeometry {
  const parts: BufferGeometry[] = [];
  const shell = 0xc9ccd0;
  const seam = 0x8c9096;
  const frame = 0x3c4046;
  const black = 0x0d0f12;
  const cap = 0x5a5f66;
  const lamp = 0xdfe3e8;

  box(parts, [3.8, 0.1, 4], [0, -1.3, -0.2], frame);
  box(parts, [3.8, 2.7, 0.1], [0, 0, 1.75], shell);

  box(parts, [3.8, 1.05, 0.12], [0, -0.79, -1.92], 0x2a2d32);
  box(parts, [3.8, 0.62, 0.12], [0, 1.08, -1.92], shell);
  box(parts, [3.1, 0.05, 0.16], [0, -0.25, -1.89], frame);
  box(parts, [3.1, 0.06, 0.16], [0, 0.77, -1.89], frame);
  box(parts, [3.3, 0.008, 0.01], [0, 0.9, -1.855], seam);
  for (const side of [-1, 1]) {
    box(parts, [0.045, 1.05, 0.1], [side * 0.93, 0.26, -1.9], frame);
    box(parts, [0.34, 1.12, 0.16], [side * 1.66, 0.26, -1.87], shell, [0, -side * 0.35, 0]);

    const x = side * 1.85;
    box(parts, [0.1, 1.05, 3.7], [x, -0.79, -0.1], shell);
    box(parts, [0.1, 0.62, 3.7], [x, 1.08, -0.1], shell);
    box(parts, [0.1, 1.05, 0.45], [x, 0.26, -1.73], shell);
    box(parts, [0.1, 1.05, 1.5], [x, 0.26, 1.0], shell);
    box(parts, [0.14, 0.04, 1.8], [x - side * 0.02, -0.25, -0.65], frame);
    box(parts, [0.14, 0.04, 1.8], [x - side * 0.02, 0.77, -0.65], frame);
    for (const z of [-1.1, -0.2, 0.7]) box(parts, [0.012, 2.6, 0.008], [x - side * 0.055, 0, z], seam);
    box(parts, [0.012, 0.008, 3.6], [x - side * 0.055, -0.62, -0.1], seam);

    box(parts, [0.42, 0.06, 1.1], [side * 1.55, -0.64, -0.95], black, [0, 0, side * 0.25]);
    for (let i = 0; i < 5; i++) box(parts, [0.028, 0.022, 0.028], [side * 1.45, -0.63, -1.3 + i * 0.1], cap, [0, 0, side * 0.25]);

    const seat = side * 1.22;
    box(parts, [0.48, 0.74, 0.12], [seat, -0.72, -0.35], 0x1c1e22, [0.12, 0, 0]);
    box(parts, [0.28, 0.2, 0.11], [seat, -0.23, -0.3], 0x25282d, [0.12, 0, 0]);
    box(parts, [0.04, 0.64, 0.02], [seat - 0.14, -0.72, -0.42], seam, [0.12, 0, 0]);
    box(parts, [0.04, 0.64, 0.02], [seat + 0.14, -0.72, -0.42], seam, [0.12, 0, 0]);
    box(parts, [0.55, 0.12, 0.55], [seat, -1.1, -0.6], 0x1c1e22);
  }

  box(parts, [1.25, 0.08, 3.7], [-1.24, 1.38, -0.1], shell);
  box(parts, [1.25, 0.08, 3.7], [1.24, 1.38, -0.1], shell);
  box(parts, [1.25, 0.08, 2.1], [0, 1.38, 0.7], shell);
  box(parts, [1.25, 0.08, 0.35], [0, 1.38, -1.75], shell);
  box(parts, [1.3, 0.05, 0.05], [0, 1.33, -0.36], frame);
  box(parts, [1.3, 0.05, 0.05], [0, 1.33, -1.57], frame);

  box(parts, [0.9, 0.13, 0.06], [0, 0.91, -1.84], black);
  box(parts, [0.62, 0.006, 0.01], [-0.05, 0.9, -1.805], seam);
  box(parts, [0.008, 0.008, 0.006], [0.39, 0.93, -1.805], lamp, [0, 0, 0], true);

  box(parts, [1.72, 0.44, 0.03], [0, -0.42, -1.34], black, [-0.26, 0, 0]);
  box(parts, [1.9, 0.05, 0.42], [0, -0.68, -1.32], 0x1a1c20, [0.35, 0, 0]);
  box(parts, [1.9, 0.6, 0.1], [0, -0.98, -1.5], frame);
  box(parts, [1.2, 0.004, 0.008], [0, -0.652, -1.16], cap, [0.35, 0, 0]);
  return mergeGeometries(parts);
}

export class Cockpit {
  readonly group = new Group();
  private screens: { id: ScreenId; mesh: Mesh; canvas: HTMLCanvasElement; texture: CanvasTexture }[] = [];
  private raycaster = new Raycaster();
  private timer = 0;

  constructor() {
    this.group.add(new Mesh(buildShell(), new MeshBasicMaterial({ vertexColors: true, side: DoubleSide })));
    const layout: [ScreenId, number, number, number][] = [['environment', -0.53, -1.22, 0.38], ['navigation', 0, -1.28, 0], ['flight', 0.53, -1.22, -0.38]];
    const bezel = new MeshBasicMaterial({ color: 0x0b0e14 });
    for (const [id, x, z, turn] of layout) {
      const canvas = document.createElement('canvas');
      canvas.width = SCREEN_W;
      canvas.height = SCREEN_H;
      const texture = new CanvasTexture(canvas);
      texture.colorSpace = SRGBColorSpace;
      texture.anisotropy = 4;
      const mount = new Group();
      mount.position.set(x, -0.4, z);
      mount.rotation.set(-0.26, turn, 0, 'YXZ');
      const frame = new Mesh(new BoxGeometry(0.482, 0.306, 0.02), bezel);
      frame.position.z = -0.014;
      const mesh = new Mesh(new PlaneGeometry(...SCREEN_SIZE), new MeshBasicMaterial({ map: texture, toneMapped: false }));
      mount.add(frame, mesh);
      this.group.add(mount);
      this.screens.push({ id, mesh, canvas, texture });
    }
    this.group.traverse((o) => {
      o.frustumCulled = false;
    });
    this.group.visible = false;
  }

  private ray(camera: PerspectiveCamera, x: number, y: number): Raycaster {
    camera.updateMatrixWorld();
    this.group.updateMatrixWorld(true);
    this.raycaster.setFromCamera(new Vector2((x / innerWidth) * 2 - 1, 1 - (y / innerHeight) * 2), camera);
    return this.raycaster;
  }

  /** The screen at a point of the window, in CSS pixels. */
  screenAt(camera: PerspectiveCamera, x: number, y: number): ScreenId | null {
    if (!this.group.visible) return null;
    const hit = this.ray(camera, x, y).intersectObjects(this.screens.map((s) => s.mesh))[0];
    return this.screens.find((s) => s.mesh === hit?.object)?.id ?? null;
  }

  /** The rectangles in CSS pixels around the screens that are in front of the camera. */
  screenAreas(camera: PerspectiveCamera): Rect[] {
    if (!this.group.visible) return [];
    camera.updateMatrixWorld();
    this.group.updateMatrixWorld(true);
    const [width, height] = SCREEN_SIZE;
    return this.screens.flatMap(({ mesh }) => {
      const corners = [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([sx, sy]) => new Vector3((sx! * width) / 2, (sy! * height) / 2, 0).applyMatrix4(mesh.matrixWorld).applyMatrix4(camera.matrixWorldInverse));
      if (corners.some((c) => c.z >= 0)) return [];
      for (const c of corners) c.applyMatrix4(camera.projectionMatrix);
      const xs = corners.map((c) => ((c.x + 1) / 2) * innerWidth);
      const ys = corners.map((c) => ((1 - c.y) / 2) * innerHeight);
      const [x, y] = [Math.min(...xs), Math.min(...ys)];
      return [{ x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y }];
    });
  }

  /** True when a wall or a panel of the cockpit is at the point. */
  blocks(camera: PerspectiveCamera, x: number, y: number): boolean {
    return this.group.visible && this.ray(camera, x, y).intersectObject(this.group, true).length > 0;
  }

  /** Places the cockpit around the eye and draws the screens a few times each second. */
  update(ctx: GameContext, visible: boolean, eye: Vector3, orientation: Quaternion, dt: number): void {
    this.group.visible = visible;
    if (!visible) {
      this.timer = 0;
      return;
    }
    ctx.toRender(eye, this.group.position);
    this.group.quaternion.copy(orientation);
    this.timer -= dt;
    if (this.timer > 0) return;
    this.timer = 0.2;
    for (const screen of this.screens) {
      draw(screen.canvas.getContext('2d')!, screen.id, ctx);
      screen.texture.needsUpdate = true;
    }
  }
}

const TITLES: Record<ScreenId, string> = { environment: 'EXTERNAL', navigation: 'NAVIGATION', flight: 'FLIGHT' };

function draw(g: CanvasRenderingContext2D, id: ScreenId, ctx: GameContext): void {
  const { state, bodies } = ctx;
  const r = buildReadouts(state, bodies);
  const text = (value: string, x: number, y: number, size: number, color: string, weight = 400, align: CanvasTextAlign = 'left') => {
    g.font = `${weight} ${size}px system-ui, sans-serif`;
    g.fillStyle = color;
    g.textAlign = align;
    g.fillText(value, x, y);
  };
  const rule = (x: number, y: number, width: number) => {
    g.fillStyle = RULE;
    g.fillRect(x, y, width, 2);
  };
  const row = (item: Readout, x: number, y: number) => {
    rule(x, y - 26, 280);
    text(item.label.toUpperCase(), x, y, 23, LABEL);
    text(`${item.value} ${item.unit}`, x, y + 42, 42, LEVEL_COLOR[item.level], 500);
  };

  g.fillStyle = '#07080a';
  g.fillRect(0, 0, SCREEN_W, SCREEN_H);
  text(TITLES[id], 24, 40, 22, '#f2f3f5', 600);
  rule(0, 54, SCREEN_W);

  if (id === 'environment') {
    row(r.temperature, 24, 96);
    row(r.pressure, 336, 96);
    row(r.gravity, 24, 196);
    row(r.air, 24, 296);
    outsideGases(state).forEach((gas, i) => text(`${gas.name}  ${gas.percent}`, 336, 196 + i * 30, 24, '#f2f3f5'));
  } else if (id === 'navigation') {
    const target = state.target ? bodies[state.target] : null;
    text(target ? target.name.toUpperCase() : 'TARGET: NONE', 24, 106, 40, '#f2f3f5', 600);
    row(r.distance, 24, 162);
    row(r.arrival, 24, 262);
    row(r.radio, 336, 326);
    g.strokeStyle = '#5b9cf6';
    g.lineWidth = 2;
    g.beginPath();
    g.arc(500, 180, 72, 0, Math.PI * 2);
    g.moveTo(500, 92);
    g.lineTo(500, 160);
    g.moveTo(500, 200);
    g.lineTo(500, 268);
    g.moveTo(412, 180);
    g.lineTo(480, 180);
    g.moveTo(520, 180);
    g.lineTo(588, 180);
    g.stroke();
  } else {
    row(r.speed, 24, 96);
    row(r.altitude, 24, 196);
    text(`TIME ×${Math.round(state.timeScale)}`, 24, 312, 30, '#f2f3f5', 500);
    if (state.launch.events.length && (state.phase === 'launchpad' || state.phase === 'ascent')) text(formatClock(state.launch.clock), 24, 366, 30, '#f2f3f5', 500);
    if (state.booster.attached) {
      text('PROP', 588, 96, 20, LABEL, 400, 'center');
      g.strokeStyle = LABEL;
      g.lineWidth = 2;
      g.strokeRect(570, 108, 36, 240);
      g.fillStyle = '#f2f3f5';
      const height = 232 * state.booster.fuel;
      g.fillRect(574, 344 - height, 28, height);
    }
    attitude(g, ctx, 440, 228, 92);
  }
}

/** Draws a round instrument that shows the horizon relative to the nose of the ship. */
function attitude(g: CanvasRenderingContext2D, ctx: GameContext, x: number, y: number, radius: number): void {
  const { ship, time } = ctx.state;
  const up = ship.position.clone().sub(ctx.ephemeris.position(ship.referenceBody, time, new Vector3())).normalize()
    .applyQuaternion(ship.orientation.clone().invert());
  const pitch = Math.asin(Math.max(-1, Math.min(1, up.y)));
  const roll = Math.atan2(up.x, -up.z);
  g.save();
  g.beginPath();
  g.arc(x, y, radius, 0, Math.PI * 2);
  g.clip();
  g.translate(x, y);
  g.rotate(Math.abs(up.y) > 0.995 ? 0 : -roll);
  const horizon = (pitch / (Math.PI / 2)) * radius;
  g.fillStyle = '#2c3440';
  g.fillRect(-radius * 2, -radius * 2, radius * 4, radius * 2 + horizon);
  g.fillStyle = '#121418';
  g.fillRect(-radius * 2, horizon, radius * 4, radius * 2);
  g.restore();
  g.strokeStyle = '#f2f3f5';
  g.lineWidth = 2;
  g.beginPath();
  g.arc(x, y, radius, 0, Math.PI * 2);
  g.moveTo(x - 44, y);
  g.lineTo(x - 14, y);
  g.lineTo(x, y + 14);
  g.lineTo(x + 14, y);
  g.lineTo(x + 44, y);
  g.stroke();
}
