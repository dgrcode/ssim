import { Color, DirectionalLight, Group, PointLight, Quaternion, Vector3 } from 'three';
import { isMoon, MOON_IDS } from '../core/moons';
import { BOOSTER_HEIGHT, SITES, siteFrame, type SiteFrame } from '../core/sites';
import type { BodyId, FrameTime, GameContext, GameModule } from '../core/types';
import { BOOSTER_NOZZLES, SHIP_NOZZLES } from '../core/nozzles';
import { createBooster } from './booster';
import { createEarthSite, QUICK_DISCONNECT_VENTS } from './earthSite';
import { airFactor, approach, clamp01, doorWanted, HULL_RADIUS, legsWanted, reentryIntensity, smooth } from './logic';
import { createEnvironment, createMaterials, paint } from './materials';
import { createClouds, type CloudLight } from './clouds';
import { createLaunchEffects } from './launchEffects';
import { GROUND_LOOKS } from './grounds';
import { createMoonSite } from './moonSite';
import { createFloodlights } from './floodlights';
import { SHIP_LANDING_OFFSET } from './layout';
import { setSiteLamps, type Lamp } from '../core/lamps';
import { CRANE_END, createVenusSite } from './venusSite';
import { createParticles, type ParticleSpawn } from './particles';
import { createExhaust, createGlow } from './plumes';
import { createReentry } from './reentry';
import { createDustSheet } from './dustSheet';
import { createShip, ENGINE_EXIT_Y } from './ship';
import { createThrusters } from './thrusters';
import { glowTexture, puffTexture } from './textures';

/** The distance in m from the camera beyond which a site is hidden. */
const SITE_VIEW_DISTANCE = 60_000;
/** The real seconds that the crane needs to put the ship on the booster. */
const CRANE_SECONDS = 10;
/** The places of the boosters that wait near the pad of the Venus site. */
const WAITING_BOOSTERS: readonly (readonly [number, number])[] = [[40, -105], [62, -105]];
/** The distance in m from the camera beyond which the vehicle is hidden. */
const VEHICLE_VIEW_DISTANCE = 400_000;

interface Vehicle {
  ship: ReturnType<typeof createShip>;
  booster: ReturnType<typeof createBooster>;
  shipExhaust: ReturnType<typeof createExhaust>;
  boosterExhaust: ReturnType<typeof createExhaust>;
  reentry: ReturnType<typeof createReentry>;
}

export function createVehicleModule(): GameModule {
  const environment = createEnvironment();
  let parts: ReturnType<typeof build> | null = null;

  const animation = { time: 0, legs: 0, door: 1, bridge: 1, arms: 0, disconnect: 0, separation: 0, wasAttached: true, emit: 0, phase: '', crane: null as number | null };

  function build(ctx: GameContext) {
    const materials = createMaterials(environment);
    const detail = ctx.quality === 'low' ? 0.5 : 1;
    const puff = puffTexture();
    const halo = glowTexture();
    const vehicle: Vehicle = {
      ship: createShip(environment, materials, detail),
      booster: createBooster(environment, materials, detail),
      shipExhaust: createExhaust(halo, { nozzles: SHIP_NOZZLES, exitY: ENGINE_EXIT_Y, radius: 3.4, length: 46 }, 6),
      boosterExhaust: createExhaust(halo, { nozzles: BOOSTER_NOZZLES, exitY: ENGINE_EXIT_Y, radius: 4.3, length: 110 }, 13),
      reentry: createReentry(),
    };
    vehicle.ship.group.add(vehicle.shipExhaust.group, vehicle.reentry.group);
    vehicle.booster.group.add(vehicle.boosterExhaust.group);

    const earth = createEarthSite(environment, materials);
    const spareBooster = (parent: Group, position: Vector3) => {
      const spare = vehicle.booster.group.clone();
      spare.remove(spare.children[spare.children.length - 1]!);
      vehicle.booster.removeFrost(spare);
      spare.position.copy(position);
      parent.add(spare);
      return spare;
    };
    for (const place of earth.spares) spareBooster(earth.group, place);
    const venus = createVenusSite(environment, materials);
    for (const [x, z] of WAITING_BOOSTERS) spareBooster(venus.group, new Vector3(x, 0, z));
    /** The booster on the mount while the real booster is not at this site. */
    const waiting = spareBooster(venus.group, new Vector3(0, SITES.venus!.mountHeight, 0));
    const boosterJets = createThrusters(halo, { top: BOOSTER_HEIGHT - 10, base: 3, topRadius: HULL_RADIUS + 0.1, baseRadius: HULL_RADIUS + 0.9 });
    const shipJets = createThrusters(halo, { top: 35, base: 15, topRadius: HULL_RADIUS + 0.1, baseRadius: HULL_RADIUS + 0.1 });
    vehicle.booster.group.add(boosterJets.group);
    vehicle.ship.group.add(shipJets.group);
    /** Makes the base of a site from `moonSite.ts`, with the dust that the engines blow away. */
    const createBase = (id: BodyId) => {
      const { group } = SITES[id]!.usesBooster ? venus : createMoonSite(environment, materials);
      const { mu, radius } = ctx.bodies[id];
      const [dark, bright] = GROUND_LOOKS[id]?.dust ?? GROUND_LOOKS.moon!.dust!;
      const dust = createParticles(puff, ctx.quality === 'low' ? 200 : 500, dark, bright);
      const color = new Color(bright);
      const moonColor = new Color(GROUND_LOOKS.moon!.dust![1]);
      const sheet = createDustSheet([color.r / moonColor.r, color.g / moonColor.g, color.b / moonColor.b]);
      group.add(dust.sprite, sheet.mesh);
      /** The pad, and for a site with a booster also the place where the ship lands. */
      const centers: [number, number][] = SITES[id]!.usesBooster ? [[SHIP_LANDING_OFFSET, 0], [0, 0]] : [[0, 0]];
      const lamps = (GROUND_LOOKS[id]?.floods ?? 0) > 0 ? createFloodlights(group, materials, centers) : [];
      return { id, group, dust, sheet, lamps, gravity: mu / (radius * radius) };
    };
    /** The bases of the moons and of Pluto appear when the camera comes near. */
    const bases = (Object.keys(SITES) as BodyId[]).filter((id) => id !== 'earth' && !isMoon(id)).map(createBase);

    const engineLight = new PointLight(0xffa25c, 0, 0, 2);
    const vapor = createParticles(puff, 260, 0x9aa0a8, 0xf4f5f6);
    const clouds = createClouds(
      ctx.quality === 'low' ? 340 : ctx.quality === 'medium' ? 520 : 720,
      ctx.quality === 'low' ? 450 : ctx.quality === 'medium' ? 700 : 950,
    );
    const ice = paint(environment, { color: 0xe8eef4, roughness: 0.35 });
    const launch = createLaunchEffects(clouds, ice);
    const fire = createGlow(halo, 0xff7a20, true);
    const blaze = createGlow(halo, 0xffdc9a, true);
    const padLight = new PointLight(0xff8b33, 0, 0, 2);
    padLight.position.set(0, 14, 16);
    earth.group.add(clouds.group, launch.ice, vapor.sprite, fire.sprite, blaze.sprite, padLight);

    const separation = new Group();
    const burst = createParticles(puff, 140, 0x8a8f99, 0xffffff);
    const flash = createGlow(halo, 0xffc48a);
    flash.sprite.position.y = BOOSTER_HEIGHT;
    separation.add(burst.sprite, flash.sprite);

    ctx.scene.add(vehicle.ship.group, vehicle.booster.group, earth.group, ...bases.map(({ group }) => group), separation, engineLight);
    return { ...vehicle, boosterJets, shipJets, earth, venus, waiting, bases, createBase, engineLight, fire, blaze, padLight, vapor, clouds, launch, burst, flash, separation };
  }

  const world = new Vector3();
  const boosterWorld = new Vector3();
  const up = new Vector3();
  const local = new Vector3();
  const inverse = new Quaternion();

  function place(ctx: GameContext, id: BodyId, group: Group): SiteFrame {
    const frame = siteFrame(SITES[id]!, ctx.bodies[id], ctx.ephemeris, ctx.state.time);
    ctx.toRender(frame.origin, group.position);
    group.quaternion.copy(frame.orientation);
    group.visible = group.position.length() < SITE_VIEW_DISTANCE;
    return frame;
  }

  /** True when the camera can see the base of the site on a body. */
  function nearSite(ctx: GameContext, id: BodyId): boolean {
    const reach = ctx.bodies[id].radius + SITE_VIEW_DISTANCE;
    if (ctx.cameraPosition.distanceTo(ctx.ephemeris.position(id, ctx.state.time, new Vector3())) > reach) return false;
    return ctx.cameraPosition.distanceTo(siteFrame(SITES[id]!, ctx.bodies[id], ctx.ephemeris, ctx.state.time).origin) < SITE_VIEW_DISTANCE;
  }

  /** The position of an engine end in the frame of a site. */
  function inSite(frame: SiteFrame, position: Vector3, out: Vector3): Vector3 {
    return out.copy(position).sub(frame.origin).applyQuaternion(inverse.copy(frame.orientation).invert());
  }

  function updateEnvironment(ctx: GameContext): number {
    const { state } = ctx;
    const body = ctx.bodies[state.ship.referenceBody];
    up.copy(state.ship.position).sub(ctx.ephemeris.position(body.id, state.time, world)).normalize();
    environment.up.value.copy(up);
    environment.sun.value.copy(state.ship.position).negate().normalize();
    const day = smooth(-0.1, 0.25, up.dot(environment.sun.value));
    environment.day.value = day;
    const altitude = state.environment.altitude;
    environment.space.value = body.atmosphere ? smooth(12_000, 70_000, altitude) : 1;
    const look = GROUND_LOOKS[body.id] ?? GROUND_LOOKS.earth;
    environment.ground.value.set(altitude > 30_000 ? look.highGround : look.ground);
    environment.bounce.value = 1 + (look.bounce - 1) * (1 - smooth(500, 20_000, altitude));
    environment.horizon.value.set(look.horizon);
    environment.zenith.value.set(look.zenith);
    const nearPad = body.id === 'earth' || look.floods > 0 ? 1 - smooth(200, 2000, altitude) : 0;
    environment.flood.value = (1 - day) * nearPad * 0.6;
    return day;
  }

  const spawn: ParticleSpawn = { position: new Vector3(), velocity: new Vector3(), life: 1, size: 1, endSize: 2, opacity: 1, shade: 1, heat: 0, drag: 0, lift: 0 };

  /** Runs `emit` at `rate` times each real second. */
  function emitters(rate: number, dt: number, emit: () => void): void {
    animation.emit += rate * dt;
    for (; animation.emit >= 1; animation.emit--) emit();
  }

  function baseDust(p: ReturnType<typeof build>['bases'][number], below: Vector3, throttle: number, dt: number): void {
    const near = throttle * (1 - smooth(8, 70, below.y));
    p.sheet.set(below.x, below.z, near, animation.time);
    if (near <= 0.01 || Math.hypot(below.x, below.z) > 250) return;
    emitters(380 * near, dt, () => {
      const a = Math.random() * Math.PI * 2;
      const speed = 35 + Math.random() * 60;
      const start = 3 + Math.random() * 10;
      spawn.position.set(below.x + Math.sin(a) * start, 0.3 + Math.random(), below.z + Math.cos(a) * start);
      spawn.velocity.set(Math.sin(a) * speed, Math.random() * Math.random() * 8, Math.cos(a) * speed);
      spawn.life = 0.7 + Math.random() * 1.1;
      spawn.size = 0.8;
      spawn.endSize = 2.5 + Math.random() * 3.5;
      spawn.opacity = 0.12 + Math.random() * 0.22;
      spawn.shade = Math.random();
      spawn.heat = 0;
      spawn.drag = 0;
      spawn.lift = -p.gravity;
      p.dust.spawn(spawn);
    });
  }

  function venting(p: ReturnType<typeof build>, dt: number): void {
    if (Math.random() > dt * 9) return;
    const a = Math.random() < 0.5 ? 1.9 : -1.9;
    const height = SITES.earth!.mountHeight + (Math.random() < 0.6 ? 8 : 52);
    spawn.position.set(Math.sin(a) * 4.7, height, Math.cos(a) * 4.7);
    spawn.velocity.set(Math.sin(a) * 4 + 1, -0.5, Math.cos(a) * 4);
    spawn.life = 4 + Math.random() * 3;
    spawn.size = 0.8;
    spawn.endSize = 7;
    spawn.opacity = 0.35;
    spawn.shade = 1;
    spawn.heat = 0;
    spawn.drag = 0.5;
    spawn.lift = -0.8;
    p.vapor.spawn(spawn);
  }

  function separationBurst(p: ReturnType<typeof build>): void {
    animation.separation = 1;
    for (let i = 0; i < 140; i++) {
      const a = Math.random() * Math.PI * 2;
      const speed = 6 + Math.random() * 22;
      spawn.position.set(Math.sin(a) * 4.4, BOOSTER_HEIGHT - 1.5 + Math.random() * 2, Math.cos(a) * 4.4);
      spawn.velocity.set(Math.sin(a) * speed, (Math.random() - 0.5) * 12, Math.cos(a) * speed);
      spawn.life = 1.2 + Math.random() * 2.3;
      spawn.size = 2;
      spawn.endSize = 8 + Math.random() * 9;
      spawn.opacity = 0.5;
      spawn.shade = Math.random();
      spawn.heat = Math.random() * 0.8;
      spawn.drag = 0.7;
      spawn.lift = 0;
      p.burst.spawn(spawn);
    }
  }

  const light: CloudLight = { sun: new Vector3(), sunColor: new Color(), day: 1, fire: new Vector3(), fireStrength: 0, rocket: { from: new Vector3(), to: new Vector3() } };
  const exhaustDown = new Vector3();
  let sunLamp: DirectionalLight | undefined;

  function updateLaunch(ctx: GameContext, p: ReturnType<typeof build>, frame: SiteFrame, engine: Vector3, lit: number, dt: FrameTime, day: number): void {
    const { state } = ctx;
    const below = inSite(frame, engine, local);
    const attached = state.booster.attached;
    exhaustDown.set(0, -1, 0).applyQuaternion(state.ship.orientation).applyQuaternion(inverse.copy(frame.orientation).invert());
    p.launch.update({
      dt: Math.min(dt.game, 3),
      countdown: state.phase === 'launchpad' && attached ? state.launch.clock : null,
      engine: below,
      down: exhaustDown,
      throttle: lit,
      liftoff: attached && (state.phase === 'ascent' || state.phase === 'launchpad'),
    });

    const height = below.y - SITES.earth!.mountHeight;
    const splash = lit * (1 - smooth(30, 260, height)) * (Math.hypot(below.x, below.z) < 200 ? 1 : 0) * (1 + 0.14 * Math.sin(animation.time * 29) * Math.sin(animation.time * 13));
    p.fire.sprite.position.set(below.x, 12, below.z + 10);
    p.fire.set(75 * splash, 0.32 * splash);
    p.blaze.sprite.position.set(below.x, 10, below.z + 14);
    p.blaze.set(34 * splash, 0.85 * splash);
    p.padLight.position.set(below.x, 14, below.z + 16);
    p.padLight.intensity = 45_000 * splash;

    sunLamp ??= ctx.scene.children.find((c): c is DirectionalLight => c instanceof DirectionalLight);
    light.sun.copy(environment.sun.value).applyQuaternion(inverse.copy(frame.orientation).invert());
    if (sunLamp) light.sunColor.copy(sunLamp.color).multiplyScalar(sunLamp.intensity * 0.3);
    light.day = day;
    light.fire.set(below.x, Math.max(Math.min(below.y - 30, 16), 6), below.z + 8);
    light.fireStrength = splash;
    light.rocket.from.copy(below).addScaledVector(exhaustDown, 8);
    light.rocket.to.copy(below).addScaledVector(exhaustDown, attached ? -122 : -52);
    p.clouds.update(Math.min(dt.game, 3), light, p.earth.group, ctx.camera);
  }

  /** The cold gas that falls from the arm and from the tower. */
  function streams(p: ReturnType<typeof build>, dt: number, active: boolean): void {
    if (!active) return;
    for (const [x, y, z, rate] of QUICK_DISCONNECT_VENTS) {
      if (Math.random() > dt * rate) continue;
      spawn.position.set(x, y, z);
      spawn.velocity.set(-2.5 - Math.random(), -2 - Math.random() * 2, 1 + Math.random());
      spawn.life = 2.5 + Math.random() * 2;
      spawn.size = 0.7;
      spawn.endSize = 3.5 + Math.random() * 2;
      spawn.opacity = 0.6;
      spawn.shade = 1;
      spawn.heat = 0;
      spawn.drag = 0.25;
      spawn.lift = -2.2;
      p.vapor.spawn(spawn);
    }
  }

  return {
    loading: { label: 'Launch vehicle', share: 0.3 },
    init(ctx) {
      parts = build(ctx);
    },

    update(ctx: GameContext, dt: FrameTime) {
      const p = parts!;
      const { state } = ctx;
      const { ship, booster, phase } = state;
      const attached = booster.attached;
      const step = dt.real;
      animation.time += step;
      const { time } = animation;

      if (phase === 'launchpad' && animation.phase !== 'launchpad') {
        for (const system of [p.launch, ...p.bases.map(({ dust }) => dust), p.vapor, p.burst]) system.clear();
        animation.wasAttached = attached;
        animation.separation = 0;
      }
      if (phase === 'launchpad' && animation.phase === 'landed' && ship.referenceBody === 'venus') animation.crane = 0;
      else if (phase !== 'launchpad' && phase !== 'ascent') animation.crane = null;
      else if (animation.crane !== null) animation.crane = Math.min(CRANE_END, animation.crane + step / CRANE_SECONDS);
      animation.phase = phase;

      const daylight = updateEnvironment(ctx);

      p.ship.group.quaternion.copy(ship.orientation);
      ctx.toRender(ship.position, p.ship.group.position);
      p.ship.group.visible = p.ship.group.position.length() < VEHICLE_VIEW_DISTANCE;
      if (attached) {
        boosterWorld.set(0, -BOOSTER_HEIGHT, 0).applyQuaternion(ship.orientation).add(ship.position);
        p.booster.group.quaternion.copy(ship.orientation);
      } else {
        boosterWorld.copy(booster.position);
        p.booster.group.quaternion.copy(booster.orientation);
      }
      ctx.toRender(boosterWorld, p.booster.group.position);
      p.booster.group.visible = p.booster.group.position.length() < VEHICLE_VIEW_DISTANCE;

      const air = airFactor(state.environment.density);
      const boosterThrottle = attached ? Math.max(booster.throttle, ship.throttle) : booster.landed ? 0 : booster.throttle;
      const shipThrottle = attached ? 0 : ship.throttle;
      const padDistance = SITES[state.ship.referenceBody]?.usesBooster && state.environment.altitude < 400 ? Math.max(state.environment.altitude - (attached ? BOOSTER_HEIGHT : 0), 2) : Infinity;
      p.boosterExhaust.set(boosterThrottle, attached ? air : airFactor(booster.density) * 0.85, time, attached ? padDistance : Infinity);
      p.boosterJets.set(booster.thrusters, time);
      p.shipJets.set(ship.thrusters, time);
      p.shipExhaust.set(shipThrottle, air, time);
      p.booster.setEngineGlow(boosterThrottle);
      p.ship.setEngineGlow(shipThrottle);

      const lit = Math.max(boosterThrottle, shipThrottle);
      const source = boosterThrottle >= shipThrottle ? p.booster.group : p.ship.group;
      p.engineLight.position.set(0, -12, 0).applyQuaternion(source.quaternion).add(source.position);
      p.engineLight.intensity = lit * (boosterThrottle >= shipThrottle ? 60_000 : 12_000) * (0.25 + 0.75 * air) * (1 + 0.08 * Math.sin(time * 37));

      p.booster.setFrost(ship.referenceBody !== 'earth' ? 0 : phase === 'crew' || phase === 'boarding' || phase === 'launchpad' ? 1 : phase === 'ascent' ? 1 - smooth(10, 110, state.launch.clock) : 0);
      p.ship.setFlaps(clamp01(air * 2) * (attached ? 0.25 : 1), time);
      animation.legs = approach(animation.legs, legsWanted(phase, attached, ship.landedOn !== null, state.environment.altitude) ? 1 : 0, step / 3);
      p.ship.setLegs(animation.legs);
      animation.door = approach(animation.door, doorWanted(phase) ? 1 : 0, step / 2);
      p.ship.setDoor(animation.door);

      if (animation.wasAttached && !attached) {
        separationBurst(p);
        p.separation.quaternion.copy(p.booster.group.quaternion);
      }
      if (attached) p.burst.clear();
      animation.wasAttached = attached;
      animation.separation = Math.max(animation.separation - step / 1.4, 0);
      p.flash.set(24 + (1 - animation.separation) * 40, animation.separation * animation.separation * 0.85);
      p.separation.position.copy(p.booster.group.position);
      p.burst.update(step, daylight);

      const airVelocity = local.copy(ship.velocity).sub(ctx.ephemeris.velocity(ship.referenceBody, state.time, world));
      const heating = attached || ship.landedOn ? 0 : reentryIntensity(phase, state.environment.speed, state.environment.density);
      p.reentry.set(airVelocity.applyQuaternion(inverse.copy(ship.orientation).invert()), heating, time);

      const earthFrame = place(ctx, 'earth', p.earth.group);
      const boosterActive = boosterThrottle >= shipThrottle;

      if (p.earth.group.visible) {
        updateLaunch(ctx, p, earthFrame, boosterActive ? boosterWorld : ship.position, lit, dt, daylight);
        if (phase === 'launchpad' && lit === 0) venting(p, step);
        if (lit === 0 || (phase === 'ascent' && state.environment.altitude < 150)) streams(p, step, phase === 'launchpad' || phase === 'ascent');

        const atMount = attached && inSite(earthFrame, boosterWorld, local).distanceTo(up.set(0, SITES.earth!.mountHeight, 0)) < 8;
        const bridge = atMount && (phase === 'crew' || phase === 'boarding' || phase === 'landed' || phase === 'surface');
        animation.bridge = approach(animation.bridge, bridge ? 1 : 0, step / 4);
        const back = inSite(earthFrame, boosterWorld, local);
        const caught = !attached && Math.hypot(back.x, back.z) < 12 && back.y < 45;
        animation.arms = approach(animation.arms, caught ? 1 : 0, step / 3);
        animation.disconnect = approach(animation.disconnect, lit > 0 || !atMount ? 1 : 0, step / 2.5);
        p.earth.set(animation.bridge, animation.arms, animation.disconnect);
        p.vapor.update(step, daylight);
      }
      if (!p.earth.group.visible) p.launch.clear();
      let lamps: readonly Lamp[] = [];
      for (const id of MOON_IDS) {
        if (p.bases.some((base) => base.id === id) || !nearSite(ctx, id)) continue;
        const base = p.createBase(id);
        ctx.scene.add(base.group);
        p.bases.push(base);
      }
      for (const base of p.bases) {
        const frame = place(ctx, base.id, base.group);
        if (!base.group.visible) continue;
        const sunHeight = up.set(0, 1, 0).applyQuaternion(frame.orientation).dot(world.copy(frame.origin).negate().normalize());
        const power = (GROUND_LOOKS[base.id]?.floods ?? 0) * (1 - smooth(-0.05, 0.15, sunHeight));
        for (const lamp of base.lamps) lamp.power = power;
        lamps = base.lamps;
        if (base.id === 'venus') {
          const below = inSite(frame, boosterWorld, local);
          const here = below.length() < SITE_VIEW_DISTANCE;
          p.waiting.visible = !here;
          const position = p.venus.set(animation.crane);
          if (animation.crane !== null && animation.crane < 1) {
            const offset = new Vector3(position.x, position.y - SITES.venus!.mountHeight - BOOSTER_HEIGHT, position.z).applyQuaternion(frame.orientation);
            p.ship.group.position.add(offset);
          }
          if (attached) baseDust(base, inSite(frame, boosterWorld, local), boosterThrottle, step);
          else baseDust(base, inSite(frame, ship.position, local), shipThrottle, step);
        } else baseDust(base, inSite(frame, ship.position, local), shipThrottle, step);
        base.dust.update(step, daylight);
      }
      setSiteLamps(lamps);
    },
  };
}
