/**
 * Development page of the view module, with a fake state.
 * Parameters: `phase`, `view=first-person`, `target`, `altitude` in m, `alerts`, `crash`, and `autopilot`.
 */
import {
  BufferAttribute, BufferGeometry, CircleGeometry, ConeGeometry, CylinderGeometry, DirectionalLight, Group, HemisphereLight, Mesh,
  MeshStandardMaterial, Points, PointsMaterial, SphereGeometry, Vector3,
} from 'three';
import { startEngine } from '../src/core/engine';
import { BOOSTER_HEIGHT, SHIP_HEIGHT, siteFrame, SITES, VEHICLE_DIAMETER } from '../src/core/sites';
import type { AutopilotMode, BodyId, GameContext, GameModule, GamePhase } from '../src/core/types';
import { BODIES } from '../src/space/bodies';
import { ephemeris } from '../src/space/ephemeris';
import { createViewModule } from '../src/view';

const query = new URLSearchParams(location.search);
const startPhase = (query.get('phase') ?? 'crew') as GamePhase;
let altitude = Number(query.get('altitude') ?? NaN);

const UP = new Vector3(0, 1, 0);

function enter(ctx: GameContext, phase: GamePhase): void {
  const { state } = ctx;
  state.phase = phase;
  const body: BodyId = phase === 'landing' || (query.get('body') === 'moon' && (phase === 'landed' || phase === 'surface')) ? 'moon' : 'earth';
  state.ship.referenceBody = body;
  state.booster.attached = body === 'earth' && (phase === 'launchpad' || phase === 'ascent' || phase === 'crew');
  state.ship.landedOn = phase === 'space' || phase === 'ascent' || phase === 'landing' ? null : body;
  state.ship.autopilot = (query.get('autopilot') as AutopilotMode | null) ?? (phase === 'ascent' ? 'ascent' : phase === 'landing' ? 'landing' : phase === 'space' ? 'orbit' : 'hold');
  if (Number.isNaN(altitude)) altitude = phase === 'ascent' ? 900 : phase === 'landing' ? 500 : phase === 'space' ? 420000 : 0;
  state.launch.events = [
    { id: 'countdown', time: -10, needsPlayer: true, done: phase !== 'launchpad' },
    { id: 'ignition', time: 0, needsPlayer: true, done: phase !== 'launchpad' },
    { id: 'separation', time: 160, needsPlayer: true, done: false },
    { id: 'booster-landing', time: 420, needsPlayer: false, done: false },
    { id: 'orbit', time: 540, needsPlayer: false, done: false },
  ];
  state.launch.clock = phase === 'ascent' ? 40 : -10;
  state.launch.waitingFor = phase === 'launchpad' ? 'countdown' : null;
}

function environment(ctx: GameContext): void {
  const { state, bodies } = ctx;
  const body = bodies[state.ship.referenceBody];
  const env = state.environment;
  const h = state.phase === 'surface' || state.phase === 'landed' || state.phase === 'launchpad' ? 0 : altitude;
  const air = body.atmosphere && h < body.atmosphere.top ? body.atmosphere : null;
  const thin = air ? Math.exp(-h / air.scaleHeight) : 0;
  Object.assign(env, {
    altitude: h,
    speed: state.phase === 'space' ? 7660 : state.phase === 'ascent' ? 210 : state.phase === 'landing' ? 42 : 0,
    gravity: body.mu / (body.radius + h) ** 2,
    pressure: air ? air.surfacePressure * thin : 0,
    density: air ? air.surfaceDensity * thin : 0,
    temperature: body.id === 'moon' ? 250 : h > 1e5 ? 3 : 297,
    atmosphere: body.atmosphere,
    targetDistance: state.target ? ephemeris.position(state.target, state.time, new Vector3()).distanceTo(state.ship.position) - bodies[state.target].radius : null,
    arrivalTime: state.target ? 263000 : null,
    radioDelay: state.ship.position.distanceTo(ephemeris.position('earth', state.time, new Vector3())) / 299792458,
  });
  if (query.has('alerts')) env.alerts = { pressure: 'warning', temperature: 'critical', aerodynamic: 'failure', atmosphere: 'normal' };
  state.ship.crashIndicator = query.has('crash');
}

const ship = new Group();
const booster = new Group();
const captain = new Mesh(new CylinderGeometry(0.28, 0.28, 1.7, 12).translate(0, 0.85, 0), new MeshStandardMaterial({ color: 0xf2f4f7 }));
const spheres = new Map<BodyId, Mesh>();
const ground = new Mesh(new CircleGeometry(20000, 96).rotateX(-Math.PI / 2), new MeshStandardMaterial({ color: 0x8a7a5c, roughness: 1 }));
const pad = new Mesh(new CylinderGeometry(25, 30, 20, 8).translate(0, 10, 0), new MeshStandardMaterial({ color: 0x555a63 }));
const tower = new Mesh(new CylinderGeometry(6, 6, 145, 4).translate(0, 72, -26), new MeshStandardMaterial({ color: 0x6b7280 }));
const stars = new Points(new BufferGeometry(), new PointsMaterial({ color: 0xffffff }));
const sky = new HemisphereLight(0xcfe4ff, 0x403830, 1.1);
const sun = new DirectionalLight(0xfff2e0, 2.6);
/** Sets the fake state. It runs before the view module. */
function createFakeState(): GameModule {
  let groundTime = 0;

  return {
    init(ctx) {
      const { state, bus, scene } = ctx;
      const steel = new MeshStandardMaterial({ color: 0xc4ccd6, metalness: 0.5, roughness: 0.4 });
      const radius = VEHICLE_DIAMETER / 2;
      ship.add(
        new Mesh(new CylinderGeometry(radius, radius, SHIP_HEIGHT - 14, 32).translate(0, (SHIP_HEIGHT - 14) / 2, 0), steel),
        new Mesh(new ConeGeometry(radius, 14, 32).translate(0, SHIP_HEIGHT - 7, 0), steel),
      );
      booster.add(new Mesh(new CylinderGeometry(radius, radius, BOOSTER_HEIGHT, 32).translate(0, BOOSTER_HEIGHT / 2, 0), steel));
      for (const body of Object.values(ctx.bodies)) {
        const color = body.id === 'earth' ? 0x2d6cb8 : body.id === 'moon' ? 0x9a9a98 : 0xffd257;
        const mesh = new Mesh(new SphereGeometry(body.radius - 6000, 256, 128), new MeshStandardMaterial({ color, roughness: 1, emissive: body.id === 'sun' ? 0xffcc55 : 0 }));
        spheres.set(body.id, mesh);
        scene.add(mesh);
      }
      const points = new Float32Array(3000);
      for (let i = 0; i < 1000; i++) {
        const z = ((Math.sin(i * 91.7) * 4375.85) % 1);
        const a = i * 2.39996 + Math.sin(i * 12.9) * 3;
        points.set([Math.cos(a) * Math.sqrt(1 - z * z) * 1e13, z * 1e13, Math.sin(a) * Math.sqrt(1 - z * z) * 1e13], i * 3);
      }
      stars.geometry.setAttribute('position', new BufferAttribute(points, 3));
      for (const object of [ship, booster, captain, ground, pad, tower, stars]) {
        object.traverse((o) => (o.frustumCulled = false));
        scene.add(object);
      }
      scene.add(sky, sun);
      state.target = query.get('target') as BodyId | null;
      if (query.get('view') === 'first-person') state.view = 'first-person';
      enter(ctx, startPhase);
      groundTime = state.time;

      bus.on('setTimeScale', ({ scale }) => (state.timeScaleTarget = scale));
      bus.on('setTarget', ({ body }) => (state.target = body));
      bus.on('toggleFastTravel', () => (state.ship.fastTravel = state.ship.fastTravel ? 0 : 1));
      bus.on('crewReady', ({ crew }) => {
        state.crew = crew;
        altitude = 0;
        enter(ctx, 'launchpad');
      });
      bus.on('action', () => {
        const { launch } = state;
        if (state.phase !== 'launchpad' && state.phase !== 'ascent') return;
        if (launch.waitingFor === 'countdown') launch.waitingFor = null;
        else if (launch.waitingFor === 'ignition') {
          launch.waitingFor = null;
          state.phase = 'ascent';
          state.ship.landedOn = null;
          state.ship.autopilot = 'ascent';
        } else if (launch.waitingFor === 'separation') {
          launch.waitingFor = null;
          state.booster.attached = false;
        } else return;
        const done = launch.events.find((e) => !e.done);
        if (done) done.done = true;
      });
      bus.on('exitShip', () => enter(ctx, 'surface'));
      bus.on('enterShip', () => enter(ctx, 'landed'));
      bus.on('takeOff', () => {
        state.phase = 'space';
        state.ship.landedOn = null;
        state.ship.autopilot = 'orbit';
        altitude = 100000;
      });
      bus.on('land', () => {
        altitude = 500;
        enter(ctx, 'landing');
      });
    },

    update(ctx, dt) {
      const { state } = ctx;
      const body = ctx.bodies[state.ship.referenceBody];
      const center = ephemeris.position(body.id, state.time, new Vector3());
      const site = siteFrame(SITES[body.id]!, body, ephemeris, state.time);
      const siteUp = UP.clone().applyQuaternion(site.orientation);
      const { launch } = state;
      const onSite = state.phase !== 'space';

      if (launch.waitingFor === null && (state.phase === 'launchpad' || state.phase === 'ascent')) {
        launch.clock += dt.game;
        if (state.phase === 'launchpad' && launch.clock >= 0) {
          launch.clock = 0;
          launch.waitingFor = 'ignition';
        }
        const separation = launch.events.find((e) => e.id === 'separation')!;
        if (state.phase === 'ascent' && !separation.done && launch.clock >= separation.time) {
          launch.clock = separation.time;
          launch.waitingFor = 'separation';
        }
        if (state.phase === 'ascent') {
          altitude += dt.game * launch.clock * 1.5;
          state.booster.fuel = Math.max(0.12, 1 - (launch.clock / 160) * 0.85);
        }
      }
      if (state.phase === 'landing') altitude = Math.max(0, altitude - dt.game * Math.min(40, altitude / 3 + 1));

      if (onSite) {
        const standing = state.ship.landedOn !== null;
        const mount = state.booster.attached ? SITES[body.id]!.mountHeight + BOOSTER_HEIGHT : 0;
        state.ship.position.copy(site.origin).addScaledVector(siteUp, standing ? mount : mount + altitude);
        state.ship.orientation.copy(site.orientation);
      } else {
        const angle = ((state.time - groundTime) * 7660) / (body.radius + altitude);
        const up = siteUp.clone();
        const side = new Vector3(0, 1, 0).cross(up).normalize();
        const radial = up.multiplyScalar(Math.cos(angle)).addScaledVector(side, Math.sin(angle));
        const forward = side.multiplyScalar(Math.cos(angle)).addScaledVector(siteUp, -Math.sin(angle));
        state.ship.position.copy(center).addScaledVector(radial, body.radius + altitude);
        state.ship.orientation.setFromUnitVectors(UP, forward);
      }
      if (!state.booster.attached && state.phase === 'ascent') {
        const down = UP.clone().applyQuaternion(state.ship.orientation).negate();
        const gap = Math.min(300, (launch.clock - 160) * 25);
        state.booster.position.copy(state.ship.position).addScaledVector(down, BOOSTER_HEIGHT + Math.max(0, gap));
        state.booster.orientation.copy(state.ship.orientation);
      }
      if (state.booster.attached) {
        state.booster.position.copy(state.ship.position).addScaledVector(UP.clone().applyQuaternion(state.ship.orientation), -BOOSTER_HEIGHT);
        state.booster.orientation.copy(state.ship.orientation);
      }
      const walking = state.captain;
      walking.orientation.copy(site.orientation);
      walking.position.copy(site.origin).add(new Vector3(8, 0, 16).applyQuaternion(site.orientation));
      environment(ctx);
      sun.position.copy(new Vector3(0.6, 0.7, 0.5).applyQuaternion(site.orientation));
      sky.position.copy(siteUp);
    },
  };
}

/** Places the meshes after the view module moves the camera. */
function createPlacer(): GameModule {
  return {
    init() {},
    update(ctx) {
      const { state } = ctx;
      const body = ctx.bodies[state.ship.referenceBody];
      const site = siteFrame(SITES[body.id]!, body, ephemeris, state.time);
      const outside = state.view !== 'first-person';
      ctx.toRender(state.ship.position, ship.position);
      ship.quaternion.copy(state.ship.orientation);
      ship.visible = outside;
      ctx.toRender(state.booster.position, booster.position);
      booster.quaternion.copy(state.booster.orientation);
      booster.visible = outside && (state.booster.attached || state.phase === 'ascent');
      ctx.toRender(state.captain.position, captain.position);
      captain.quaternion.copy(state.captain.orientation);
      captain.visible = state.phase === 'surface' && outside;
      for (const object of [ground, pad, tower]) {
        ctx.toRender(site.origin, object.position);
        object.quaternion.copy(site.orientation);
        object.visible = state.phase !== 'space';
      }
      pad.visible = tower.visible = state.phase !== 'space' && body.id === 'earth';
      for (const [id, mesh] of spheres) ctx.toRender(ephemeris.position(id, state.time, new Vector3()), mesh.position);
    },
  };
}

await startEngine({ bodies: BODIES, ephemeris, modules: [createFakeState(), createViewModule(), createPlacer()] });
