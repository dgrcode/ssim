import { Color, CylinderGeometry, DirectionalLight, HemisphereLight, Matrix4, Mesh, MeshStandardMaterial, Quaternion, Vector3, ACESFilmicToneMapping } from 'three';
import { EYE_COLORS, FACIAL_HAIR, HAIR_COLORS, HAIR_STYLES, SKIN_TONES } from '../src/core/appearance';
import { startEngine } from '../src/core/engine';
import { BOOSTER_HEIGHT, SHIP_HEIGHT, siteFrame, SITES, VEHICLE_DIAMETER } from '../src/core/sites';
import type { BodyId, CrewMember, GameContext, GameModule, PersonType } from '../src/core/types';
import { createPeopleModule } from '../src/people';
import { BODIES } from '../src/space/bodies';
import { ephemeris } from '../src/space/ephemeris';
import { BRIDGE_DECK_HEIGHT, SHIP_LANDING_SPOT, TOWER_POSITION } from '../src/vehicle/layout';

const query = new URLSearchParams(location.search);
const scene = query.get('scene') ?? 'crew';
const body = (query.get('body') ?? 'earth') as BodyId;
const count = Number(query.get('n') ?? 5);
const view = query.get('view') ?? 'third';

const TYPES: PersonType[] = ['adult-female', 'kid-male', 'baby', 'adult-male', 'kid-female', 'teen-male', 'teen-female'];
const NAMES = ['Ana', 'Leo', 'Bebé', 'Daniel', 'Mia', 'Hugo', 'Sofia', 'Noah', 'Emma', 'Liam', 'Olivia', 'Mateo', 'Zoe', 'Kai', 'Nia', 'Ravi', 'Yuki', 'Omar', 'Ines', 'Max'];
const COUNTRIES = ['co', 'us', 'fr', 'jp', 'br', 'in', 'ke', 'mx'];

const types = query.get('types')?.split(',') as PersonType[] | undefined;
const crew: CrewMember[] = Array.from({ length: types?.length ?? count }, (_, i) => ({
  id: `dev-${i}-${query.get('seed') ?? ''}`,
  type: types?.[i] ?? TYPES[i % TYPES.length]!,
  name: NAMES[i % NAMES.length]!,
  country: COUNTRIES[i % COUNTRIES.length]!,
  appearance: { hairStyle: HAIR_STYLES[i % 4]!, hairColor: HAIR_COLORS[(i * 3) % 4]!, facialHair: FACIAL_HAIR[(i >> 1) % 4]!, skin: SKIN_TONES[(i * 5 + (i >> 2)) % 4]!, eyes: EYE_COLORS[i % 4]! },
}));

/** Returns a time at which the Sun is about 35 degrees above the site. */
function daytime(start: number, id: BodyId): number {
  const site = SITES[id]!;
  let best = start;
  let error = 9;
  for (let t = start; t < start + 31 * 86400; t += 1800) {
    const frame = siteFrame(site, BODIES[id], ephemeris, t);
    const sun = ephemeris.position('sun', t, new Vector3()).sub(frame.origin).normalize();
    const e = Math.abs(Math.asin(sun.dot(new Vector3(0, 1, 0).applyQuaternion(frame.orientation))) - 0.6);
    if (e < error) {
      error = e;
      best = t;
    }
  }
  return best;
}

/** Stands in for the flight module, so it must update before the people module. */
function shipModule(): GameModule {
  return {
    init() {},
    update({ state }) {
      const site = SITES[body]!;
      const frame = siteFrame(site, BODIES[body], ephemeris, state.time);
      const onPad = state.phase === 'boarding' || state.phase === 'launchpad';
      const local = onPad ? new Vector3(0, site.mountHeight + BOOSTER_HEIGHT, 0) : body === 'earth' ? SHIP_LANDING_SPOT.clone() : new Vector3();
      state.ship.position.copy(local).applyQuaternion(frame.orientation).add(frame.origin);
      state.ship.orientation.copy(frame.orientation);
    },
  };
}

function devModule(): GameModule {
  const sun = new DirectionalLight(0xfff4e6, 2.6);
  const ambient = new HemisphereLight(0xbdd8ff, 0x8a7a66, 0.9);
  const hull = new MeshStandardMaterial({ color: 0xaab4bf, roughness: 0.4, metalness: 0.3 });
  const ship = new Mesh(new CylinderGeometry(VEHICLE_DIAMETER / 2, VEHICLE_DIAMETER / 2, SHIP_HEIGHT, 32).translate(0, SHIP_HEIGHT / 2, 0), hull);
  const bridge = new Mesh(new CylinderGeometry(1.25, 1.25, 0.1, 4).rotateY(Math.PI / 4).scale(1.4, 1, 8), new MeshStandardMaterial({ color: 0x555b66 }));
  const keys = new Set<string>();
  addEventListener('keydown', (e) => keys.add(e.code));
  addEventListener('keyup', (e) => keys.delete(e.code));
  return {
    init(ctx) {
      ctx.renderer.toneMapping = ACESFilmicToneMapping;
      ctx.scene.add(sun, sun.target, ambient, ship, bridge);
      ctx.camera.fov = Number(query.get('fov') ?? 55);
      ctx.camera.updateProjectionMatrix();
      addEventListener('keydown', (e) => {
        if (e.code === 'KeyE') ctx.bus.send('exitShip');
        if (e.code === 'KeyR') ctx.bus.send('enterShip');
        if (e.code === 'Enter') ctx.bus.send(ctx.state.phase === 'crew' ? 'crewReady' : 'action', ...((ctx.state.phase === 'crew' ? [{ crew }] : []) as []));
      });
    },
    update(ctx: GameContext) {
      const { state, input } = ctx;
      const k = (c: string) => (keys.has(c) ? 1 : 0);
      if (keys.size || !query.has('auto')) {
        input.moveForward = k('KeyW') - k('KeyS');
        input.moveX = k('KeyD') - k('KeyA');
        input.lookX = k('ArrowRight') - k('ArrowLeft');
        input.lookY = k('ArrowUp') - k('ArrowDown');
        input.jump = keys.has('Space');
      }
      const site = SITES[body]!;
      const frame = siteFrame(site, BODIES[body], ephemeris, state.time);
      const local = body === 'earth' ? SHIP_LANDING_SPOT.clone() : new Vector3();
      const up = new Vector3(0, 1, 0).applyQuaternion(frame.orientation);
      const lookAt = (eye: Vector3, target: Vector3) => {
        ctx.cameraPosition.copy(eye);
        ctx.camera.quaternion.setFromRotationMatrix(new Matrix4().lookAt(eye, target, up));
      };
      const world = (x: number, y: number, z: number) => new Vector3(x, y, z).applyQuaternion(frame.orientation).add(frame.origin);

      if (scene === 'face') {
        const earth = siteFrame(SITES.earth!, BODIES.earth, ephemeris, state.time);
        const at = (v: string) => Number(query.get(v));
        const local = new Vector3(at('x'), Number(query.get('y') ?? 1.5), -Number(query.get('dist') ?? 1.2));
        const eye = local.applyQuaternion(earth.orientation).add(new Vector3(0, 3000, 0).applyQuaternion(earth.orientation)).add(earth.origin);
        const target = new Vector3(at('x'), Number(query.get('ty') ?? query.get('y') ?? 1.5), 0).applyQuaternion(earth.orientation)
          .add(new Vector3(0, 3000, 0).applyQuaternion(earth.orientation)).add(earth.origin);
        ctx.cameraPosition.copy(eye);
        ctx.camera.quaternion.setFromRotationMatrix(new Matrix4().lookAt(eye, target, new Vector3(0, 1, 0).applyQuaternion(earth.orientation)));
        ctx.scene.children.forEach((c) => {
          if (c.type === 'Group' && c.visible) c.position.copy(new Vector3(0, 3000, 0).applyQuaternion(earth.orientation).add(earth.origin)).sub(ctx.cameraPosition);
        });
        return;
      } else if (state.phase === 'surface') {
        const captain = state.captain;
        const eye = view === 'first' ? 1.55 : 1.3;
        const head = new Vector3(0, eye, 0).applyQuaternion(captain.orientation).add(captain.position);
        const turn = captain.orientation.clone().multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), captain.lookPitch));
        const forward = new Vector3(0, 0, -1).applyQuaternion(turn);
        if (view === 'first') lookAt(head, head.clone().add(forward));
        else {
          const back = Number(query.get('dist') ?? 5);
          const around = new Vector3(0, 0, -1).applyAxisAngle(new Vector3(0, 1, 0), Number(query.get('orbit') ?? 0));
          const direction = around.applyQuaternion(turn);
          const eyeAt = head.clone().addScaledVector(direction, -back).addScaledVector(up, back * Number(query.get('rise') ?? 0.18));
          lookAt(eyeAt, head.clone().addScaledVector(up, -0.3));
        }
      } else if (state.phase === 'landed') {
        lookAt(world(local.x + 20, 12, local.z - 30), world(local.x, 8, local.z));
      } else if (state.phase === 'launchpad') {
        lookAt(world(90, 90, -90), world(0, 80, 0));
      }

      const rel = (p: Vector3, out: Vector3) => ctx.toRender(p, out);
      ship.visible = state.phase !== 'crew';
      rel(state.ship.position, ship.position);
      ship.quaternion.copy(frame.orientation);
      bridge.visible = state.phase === 'boarding';
      rel(world(0, BRIDGE_DECK_HEIGHT - 0.06, (TOWER_POSITION.z - 4.5) / 2), bridge.position);
      bridge.quaternion.copy(frame.orientation);
      const toSun = ephemeris.position('sun', state.time, new Vector3()).sub(frame.origin).normalize();
      sun.position.copy(toSun).multiplyScalar(100);
      ambient.position.copy(up);
      ambient.intensity = body === 'moon' ? 0.35 : 0.9;
      ctx.scene.background = body === 'moon' ? new Color(0x000000) : new Color(0x8fb8ea);
    },
  };
}

/** `&full` runs the other game modules in place of the stand-ins of this page. */
async function fullModules(): Promise<GameModule[]> {
  const [flight, view, space, vehicle] = await Promise.all([
    import('../src/flight'), import('../src/view'), import('../src/space'), import('../src/vehicle'),
  ]);
  const modules = [flight.createFlightModule(), createPeopleModule(), view.createViewModule(), space.createSpaceModule(), vehicle.createVehicleModule()];
  if (query.has('alt')) modules.splice(3, 0, highCamera(Number(query.get('alt'))));
  return modules;
}

/** `&alt=20000` looks down at the site from that height, to check the edge of the terrain patch. */
function highCamera(altitude: number): GameModule {
  return {
    init() {},
    update(ctx) {
      const frame = siteFrame(SITES[body]!, BODIES[body], ephemeris, ctx.state.time);
      const eye = new Vector3(0, altitude, altitude * 0.8).applyQuaternion(frame.orientation).add(frame.origin);
      ctx.cameraPosition.copy(eye);
      ctx.camera.quaternion.setFromRotationMatrix(new Matrix4().lookAt(eye, frame.origin, new Vector3(0, 1, 0).applyQuaternion(frame.orientation)));
    },
  };
}

const ctx = await startEngine({
  bodies: BODIES,
  ephemeris,
  modules: query.has('full') ? await fullModules() : [shipModule(), createPeopleModule(), devModule()],
  prepare(c) {
    c.state.time = daytime(c.state.time, body);
    c.state.crew = crew;
    if (scene === 'surface') {
      c.state.phase = 'landed';
      c.state.ship.landedOn = body;
      c.state.ship.referenceBody = body;
      if (view === 'first') c.state.view = 'first-person';
    }
  },
});

if (scene === 'board') ctx.bus.send('crewReady', { crew });
if (scene === 'surface') setTimeout(() => ctx.bus.send('exitShip'), 300);
