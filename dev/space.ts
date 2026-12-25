/**
 * Development page of the space module.
 * `?view=` selects a preset. `&hud=0` hides the text. Drag to look, W/S to change the altitude, and T to run time faster. `&altitude=`, `&heading=`, and `&pitch=` replace the values of the preset.
 * `?body=<id>` shows the whole of a body with the Sun from the side. `&date=` sets the time, and `&latitude=` with `&longitude=` the point below the camera. With `&heading=` or `&pitch=`, the camera does not look at the body. `&look=<id>` turns the camera to a body.
 */
import { BoxGeometry, CapsuleGeometry, CylinderGeometry, Group, Matrix4, Mesh, MeshStandardMaterial, PlaneGeometry, Quaternion, Vector3 } from 'three';
import { startEngine } from '../src/core/engine';
import { directionFromLatLon, siteFrame, SITES } from '../src/core/sites';
import { dateToGameTime } from '../src/core/state';
import type { BodyId, GameContext, GameModule } from '../src/core/types';
import { createSpaceModule } from '../src/space';
import { BODIES } from '../src/space/bodies';
import { ephemeris } from '../src/space/ephemeris';

interface Preset {
  date: string;
  body: BodyId;
  latitude: number;
  longitude: number;
  /** Altitude of the camera in m. */
  altitude: number;
  /** Compass heading and elevation of the view in degrees. */
  heading: number;
  pitch: number;
  /** Turns the view to this body and ignores `heading` and `pitch`. */
  lookAt?: BodyId;
  fov?: number;
  model?: boolean;
}

const pad = { body: 'earth', latitude: 25.997, longitude: -97.157 } as const;
const PRESETS: Record<string, Preset> = {
  orbit: { date: '2026-04-15T17:00:00Z', body: 'earth', latitude: 15, longitude: -70, altitude: 1.4e7, heading: 0, pitch: -89.9 },
  limb: { date: '2026-04-15T16:00:00Z', body: 'earth', latitude: 30, longitude: -10, altitude: 400000, heading: 80, pitch: -18 },
  terminator: { date: '2026-04-15T16:20:00Z', body: 'earth', latitude: 30, longitude: 20, altitude: 400000, heading: 270, pitch: -15 },
  night: { date: '2026-04-15T22:00:00Z', body: 'earth', latitude: 30, longitude: 10, altitude: 3.0e6, heading: 0, pitch: -75 },
  glint: { date: '2026-04-15T12:00:00Z', body: 'earth', latitude: -5, longitude: -25, altitude: 1.0e7, heading: 0, pitch: -89.9 },
  noon: { ...pad, date: '2026-04-15T18:30:00Z', altitude: 20, heading: 0, pitch: 8, model: true },
  sunset: { ...pad, date: '2026-04-16T00:40:00Z', altitude: 20, heading: 280, pitch: 6, model: true },
  dusk: { ...pad, date: '2026-04-16T01:05:00Z', altitude: 20, heading: 280, pitch: 8, model: true },
  groundnight: { ...pad, date: '2026-04-16T06:00:00Z', altitude: 20, heading: 180, pitch: 30, model: true },
  climb: { ...pad, date: '2026-04-15T23:30:00Z', altitude: 12000, heading: 270, pitch: -4 },
  low: { ...pad, date: '2026-04-15T15:00:00Z', altitude: 600, heading: 270, pitch: -12 },
  mountains: { body: 'earth', date: '2026-04-15T08:30:00Z', latitude: 46, longitude: 8, altitude: 4000, heading: 90, pitch: -15 },
  moonground: { body: 'moon', date: '2026-04-25T12:00:00Z', latitude: 0.9, longitude: 23, altitude: 1.8, heading: 120, pitch: -12, fov: 70 },
  moonhop: { body: 'moon', date: '2026-04-25T00:00:00Z', latitude: 0.9, longitude: 8, altitude: 2000, heading: 250, pitch: -20 },
  high: { ...pad, date: '2026-04-15T18:30:00Z', altitude: 80000, heading: 30, pitch: -10 },
  sun: { date: '2026-04-15T18:00:00Z', body: 'earth', latitude: 0, longitude: -90, altitude: 2e7, heading: 0, pitch: 0, lookAt: 'sun', fov: 8 },
  earthfrommoon: { date: '2026-04-23T12:00:00Z', body: 'moon', latitude: 0.9, longitude: 23, altitude: 30, heading: 0, pitch: 0, lookAt: 'earth', fov: 8 },
  moonsky: { date: '2026-04-25T12:00:00Z', body: 'moon', latitude: 0.9, longitude: 23, altitude: 12, heading: 270, pitch: 8, fov: 75, model: true },
  moon: { date: '2026-04-24T02:00:00Z', body: 'moon', latitude: 5, longitude: 10, altitude: 3.6e6, heading: 0, pitch: -89.9 },
  moonlow: { date: '2026-04-27T12:00:00Z', body: 'moon', latitude: 15, longitude: -8, altitude: 60000, heading: 280, pitch: -15 },
  moonfromearth: { ...pad, date: '2026-04-26T01:30:00Z', altitude: 20, heading: 0, pitch: 0, lookAt: 'moon', fov: 2 },
  mars: { date: '2026-04-24T02:00:00Z', body: 'mars', latitude: 5, longitude: 60, altitude: 7e6, heading: 0, pitch: -89.9 },
  marslimb: { date: '2026-04-24T02:00:00Z', body: 'mars', latitude: 10, longitude: 40, altitude: 300000, heading: 80, pitch: -20 },
  marsground: { date: '2026-04-24T10:00:00Z', body: 'mars', latitude: 18.4, longitude: 77.5, altitude: 12, heading: 60, pitch: 4, fov: 75, model: true },
  marssunset: { date: '2026-04-24T10:00:00Z', body: 'mars', latitude: 18.4, longitude: 77.5, altitude: 12, heading: 270, pitch: 4, fov: 75, model: true },
  marsclimb: { date: '2026-04-24T10:00:00Z', body: 'mars', latitude: 18.4, longitude: 77.5, altitude: 15000, heading: 270, pitch: -10 },
  mercury: { date: '2026-04-24T02:00:00Z', body: 'mercury', latitude: 10, longitude: 150, altitude: 5e6, heading: 0, pitch: -89.9, lookAt: 'mercury' },
  mercuryground: { date: '2026-04-24T00:00:00Z', body: 'mercury', latitude: 19, longitude: 167, altitude: 12, heading: 250, pitch: 4, fov: 75, model: true },
  mercurylow: { date: '2026-04-24T00:00:00Z', body: 'mercury', latitude: 19, longitude: 167, altitude: 40000, heading: 270, pitch: -20 },
  venus: { date: '2026-11-21T23:40:00Z', body: 'venus', latitude: 0, longitude: -57, altitude: 9e6, heading: 0, pitch: -89.9 },
  venuslimb: { date: '2026-11-21T23:40:00Z', body: 'venus', latitude: 10, longitude: -57, altitude: 250000, heading: 80, pitch: -16 },
  venusclouds: { date: '2026-11-21T23:40:00Z', body: 'venus', latitude: -7.5, longitude: -57, altitude: 56000, heading: 270, pitch: 0 },
  venusground: { date: '2026-11-21T23:40:00Z', body: 'venus', latitude: -7.5, longitude: -57, altitude: 12, heading: 60, pitch: 4, fov: 75, model: true },
  jupiter: { date: '2026-12-23T18:00:00Z', body: 'jupiter', latitude: -12, longitude: 110, altitude: 1.5e8, heading: 0, pitch: -89.9 },
  jupiterlimb: { date: '2026-12-23T18:00:00Z', body: 'jupiter', latitude: 5, longitude: 130, altitude: 5e6, heading: 80, pitch: -34 },
  jupiterclouds: { date: '2026-12-23T18:00:00Z', body: 'jupiter', latitude: 10, longitude: 120, altitude: -40000, heading: 80, pitch: 5 },
  saturn: { date: '2026-12-23T18:00:00Z', body: 'saturn', latitude: -28, longitude: 150, altitude: 4.2e8, heading: 0, pitch: -89.9 },
  saturnrings: { date: '2026-12-23T18:00:00Z', body: 'saturn', latitude: -12, longitude: 150, altitude: 2e8, heading: 0, pitch: -89.9 },
  uranus: { date: '2026-12-23T18:00:00Z', body: 'uranus', latitude: 40, longitude: -20, altitude: 6e7, heading: 0, pitch: -89.9 },
  neptune: { date: '2026-12-23T18:00:00Z', body: 'neptune', latitude: -10, longitude: -80, altitude: 6e7, heading: 0, pitch: -89.9 },
  stars: { date: '2026-04-15T06:00:00Z', body: 'earth', latitude: 0, longitude: 0, altitude: 2e7, heading: 0, pitch: 0, fov: 80 },
};

const query = new URLSearchParams(location.search);
const name = query.get('view') ?? 'orbit';
const preset = { ...(PRESETS[name] ?? PRESETS.orbit!) };
const only = query.get('body') as BodyId | null;
if (only) {
  const date = query.get('date') ?? '2026-12-23T18:00:00Z';
  const time = dateToGameTime(new Date(date));
  const sun = ephemeris.position(only, time, new Vector3()).negate().normalize();
  const view = sun.applyAxisAngle(new Vector3(0, 1, 0), 0.7).applyQuaternion(ephemeris.orientation(only, time, new Quaternion()).invert());
  Object.assign(preset, {
    date, body: only, altitude: BODIES[only].radius * 2.6, pitch: -89.9, heading: 0, lookAt: only,
    latitude: Number(query.get('latitude') ?? (Math.asin(view.y) * 180) / Math.PI), longitude: Number(query.get('longitude') ?? (Math.atan2(-view.z, view.x) * 180) / Math.PI),
  });
}
if (query.has('look')) Object.assign(preset, { lookAt: query.get('look'), pitch: 0 });
let { heading, pitch, altitude } = preset;
if (query.has('heading') || query.has('pitch')) {
  preset.lookAt = undefined;
  preset.pitch = Number(query.get('pitch') ?? 0);
}
for (const [name, set] of [['heading', (v: number) => (heading = v)], ['pitch', (v: number) => (pitch = v)], ['altitude', (v: number) => (altitude = v)]] as const) if (query.has(name)) set(Number(query.get(name)));

/** A stand-in for the ship, to see the lights, the reflections, and the shadows. */
function testModel(): Group {
  const metal = new MeshStandardMaterial({ color: 0xbbbbc0, metalness: 1, roughness: 0.35 });
  const white = new MeshStandardMaterial({ color: 0xcccccc, roughness: 0.8 });
  const group = new Group();
  const body = new Mesh(new CylinderGeometry(4.5, 4.5, 40, 48), metal);
  body.position.y = 20;
  const nose = new Mesh(new CapsuleGeometry(4.5, 4, 8, 48), white);
  nose.position.y = 41;
  const ground = new Mesh(new PlaneGeometry(70, 70), new MeshStandardMaterial({ color: 0x8a7a62, roughness: 1 }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = 0.02;
  const crate = new Mesh(new BoxGeometry(4, 4, 4), white);
  crate.position.set(10, 2, 6);
  group.add(body, nose, ground, crate);
  group.traverse((o) => (o.castShadow = o.receiveShadow = true));
  ground.castShadow = false;
  return group;
}

const model = preset.model ? testModel() : null;
const modelPosition = new Vector3();
let dragging = false;
let climb = 0;
addEventListener('pointerdown', () => (dragging = true));
addEventListener('pointerup', () => (dragging = false));
addEventListener('pointermove', (e) => {
  if (!dragging) return;
  heading += e.movementX * 0.15;
  pitch = Math.max(-89.9, Math.min(89.9, pitch - e.movementY * 0.15));
  preset.lookAt = undefined;
});
addEventListener('keydown', (e) => {
  if (e.code === 'KeyW') climb = 1;
  if (e.code === 'KeyS') climb = -1;
});
addEventListener('keyup', () => (climb = 0));

/** Places the camera at a latitude, a longitude, and an altitude above a body. */
function createViewModule(): GameModule {
  const orientation = new Quaternion();
  const up = new Vector3();
  const east = new Vector3();
  const north = new Vector3();
  const forward = new Vector3();
  const matrix = new Matrix4();
  function update(ctx: GameContext) {
    const { time } = ctx.state;
    const radius = ctx.bodies[preset.body].radius;
    ephemeris.orientation(preset.body, time, orientation);
    directionFromLatLon(preset.latitude, preset.longitude, up).applyQuaternion(orientation);
    east.set(0, 1, 0).applyQuaternion(orientation).cross(up).normalize();
    north.crossVectors(up, east);
    ephemeris.position(preset.body, time, ctx.cameraPosition).addScaledVector(up, radius + altitude);
    const h = (heading * Math.PI) / 180;
    const p = (pitch * Math.PI) / 180;
    if (preset.lookAt) ephemeris.position(preset.lookAt, time, forward).sub(ctx.cameraPosition).normalize();
    else forward.copy(north).multiplyScalar(Math.cos(h) * Math.cos(p)).addScaledVector(east, Math.sin(h) * Math.cos(p)).addScaledVector(up, Math.sin(p));
    const hint = preset.pitch < -80 ? north : up;
    ctx.camera.quaternion.setFromRotationMatrix(matrix.lookAt(new Vector3(), forward, hint));

    const ship = ctx.state.ship;
    if (model) {
      const site = SITES[preset.body]!;
      const frame = siteFrame(site, ctx.bodies[preset.body], ephemeris, time);
      modelPosition.set(Math.sin(h) * 130 + 25 * Math.cos(h), 0, -Math.cos(h) * 130 + 25 * Math.sin(h)).applyQuaternion(frame.orientation).add(frame.origin);
      ship.position.copy(modelPosition);
      ctx.toRender(modelPosition, model.position);
      model.quaternion.copy(frame.orientation);
    } else ship.position.copy(ctx.cameraPosition);
  }
  return {
    init(ctx) {
      ctx.camera.fov = preset.fov ?? 55;
      ctx.camera.updateProjectionMatrix();
      if (model) ctx.scene.add(model);
      update(ctx);
    },
    update(ctx, { real }) {
      altitude *= Math.exp(climb * real);
      update(ctx);
    },
  };
}

const ctx = await startEngine({
  bodies: BODIES,
  ephemeris,
  modules: [createViewModule(), createSpaceModule()],
  prepare: (ctx) => {
    ctx.state.time = dateToGameTime(new Date(query.get('date') ?? preset.date));
    ctx.state.phase = 'space';
  },
});
addEventListener('keydown', (e) => {
  if (e.code === 'KeyT') ctx.state.timeScale = ctx.state.timeScale === 1 ? 1000 : 1;
});
if (query.get('hud') !== '0') {
  const links = Object.keys(PRESETS).map((key) => `<a href="?view=${key}${query.has('webgl') ? '&webgl' : ''}">${key}</a>`);
  ctx.ui.innerHTML = links.join('');
}
