import { Quaternion, Vector3 } from 'three';
import { setGroundCenter } from '../core/groundCenter';
import { setLampCenter } from '../core/lamps';
import { headlightShadow } from '../core/lampShadow';
import { MOON_IDS } from '../core/moons';
import { groundFrame, siteFrame, SITES, type Site } from '../core/sites';
import type { BodyId, CrewMember, GameContext, GameModule } from '../core/types';
import { Boarding } from './boarding';
import { Cast } from './cast';
import { lighting } from './materials';
import { Studio } from './studio';
import { Surface } from './surface';
import { buildMarsTerrain } from './mars-terrain';
import { buildMercuryTerrain } from './mercury-terrain';
import { buildVenusTerrain } from './venus-terrain';
import { buildSmallTerrain } from './small-terrain';
import { SOILS } from './soils';
import { MoonField } from './moon-field';
import { buildEarthTerrain } from './earth-terrain';
import type { MoonBuild, MoonStart } from './moon-light.worker';
import type { Place } from './terrain-height';
import { buildMoonTerrain, Regolith, type Ground as GroundPatch } from './terrain';
import { GroundShade } from './ground-shade';
import { hasHillShade } from './hill-shade';
import { terrainShade } from '../core/terrainShade';

/** The light of the Earth during the night on the Moon, relative to the weak light in the shadows of the day. */
const MOON_NIGHT = 0.18;

/** The ground exists when the camera is nearer than this to its center, in m. */
const LOAD_DISTANCE = 150_000;

/** Builds the ground of each site. The ground of the Moon needs a worker, so it has its own code. */
const BUILDERS: Partial<Record<BodyId, typeof buildEarthTerrain>> = {
  earth: buildEarthTerrain, mars: buildMarsTerrain, mercury: buildMercuryTerrain, venus: buildVenusTerrain,
  ...Object.fromEntries(MOON_IDS.map((id) => [id, (site: Site, radius: number, lowQuality: boolean) => buildSmallTerrain(id, site, radius, lowQuality)])),
};

const DEFAULT_CAPTAIN: CrewMember = { id: 'captain', type: 'adult-female', name: 'Captain', country: 'us', appearance: { hairStyle: 'ponytail', hairColor: 'brown', facialHair: 'none', skin: 'light', eyes: 'brown' } };

interface Ground {
  site: Site;
  terrain: GroundPatch;
  regolith: Regolith | null;
  /** The hill shadows. The Moon makes its own, and some bodies have none. */
  shade: GroundShade | null;
}

export function createPeopleModule(): GameModule {
  const cast = new Cast();
  const studio = new Studio();
  const boarding = new Boarding();
  const surface = new Surface();
  const grounds = new Map<BodyId, Ground>();
  let moonPatch: ReturnType<typeof buildMoonTerrain> | null = null;
  /** The ground near the camera. The lamps and the hill shadows use its frame. */
  let current: GroundPatch | null = null;
  let exitRequested = false;
  let enterRequested = false;
  let skipRequested = false;

  /** The real time in s of the present frame, for `lateUpdate`. */
  let frameTime = 0;
  let shadeWorker: Worker | null = null;
  let moon: { field: MoonField; start: MoonStart; worker: Worker } | null = null;
  /** The place for the captain after the next step out of the ship. */
  let captainPlace: Place | null = null;

  /** Makes the height maps of the Moon in a worker. The Moon site has no ground until they arrive. */
  const loadMoon = (ctx: GameContext) => {
    const worker = new Worker(new URL('./moon-light.worker.ts', import.meta.url), { type: 'module' });
    const { radius } = ctx.bodies.moon;
    worker.onmessage = ({ data }: MessageEvent<MoonStart>) => {
      moon = { field: new MoonField(data.maps, radius), start: data, worker };
    };
    worker.postMessage({ flatRadius: SITES.moon!.flatRadius, radius, low: ctx.quality === 'low' } satisfies MoonBuild);
  };

  const groundOf = (ctx: GameContext, site: Site): Ground | null => {
    let ground = grounds.get(site.body);
    if (!ground) {
      let terrain: GroundPatch;
      let regolith: Regolith | null = null;
      let shade: GroundShade | null = null;
      if (site.body === 'moon') {
        if (!moon) return null;
        const patch = buildMoonTerrain(moon.field, moon.start, moon.worker, ctx.quality === 'low', (map) => ctx.renderer.initTexture(map));
        terrain = patch;
        moonPatch = patch;
      } else {
        const build = BUILDERS[site.body];
        if (!build) return null;
        const { radius } = ctx.bodies[site.body];
        const low = ctx.quality === 'low';
        terrain = build(site, radius, low);
        if (hasHillShade(site.body)) {
          shadeWorker ??= new Worker(new URL('./hill-shade.worker.ts', import.meta.url), { type: 'module' });
          shade = new GroundShade(site.body, radius, site.flatRadius, low, shadeWorker, (map) => ctx.renderer.initTexture(map));
        }
      }
      const soil = SOILS[site.body];
      if (soil) {
        regolith = new Regolith(terrain, soil);
        terrain.group.add(regolith.group);
      }
      ctx.scene.add(terrain.group);
      ground = { site, terrain, regolith, shade };
      grounds.set(site.body, ground);
    }
    return ground;
  };

  /** The frame of the ground of a site, for the present center of the ground. */
  const frameOf = (ctx: GameContext, site: Site) => {
    const { x, z } = grounds.get(site.body)?.terrain.center ?? { x: 0, z: 0 };
    return groundFrame(site, ctx.bodies[site.body], ctx.ephemeris, ctx.state.time, x, z);
  };

  const onSurface = (ctx: GameContext, site: Site) => ctx.state.phase === 'surface' && ctx.state.ship.landedOn === site.body;

  /** Keeps the ground around the captain, or around the site when nobody is outside. */
  const followCaptain = (ctx: GameContext, step: number) => {
    for (const { site, terrain, regolith } of grounds.values()) {
      const outside = onSurface(ctx, site);
      const move = terrain.follow(outside ? surface.place : { x: 0, z: 0 }, step);
      if (!move) continue;
      regolith?.move(move);
      if (outside) surface.move(move);
    }
  };

  /** Places the terrain of each site near the camera. */
  const updateTerrain = (ctx: GameContext, step: number) => {
    terrainShade.weight.value = 0;
    for (const site of Object.values(SITES)) {
      const body = ctx.bodies[site.body];
      // Most sites are far away and have no ground. Their frames are not necessary.
      if (site.body !== 'moon' && !grounds.has(site.body) && ctx.ephemeris.position(site.body, ctx.state.time, new Vector3()).distanceTo(ctx.cameraPosition) > body.radius + LOAD_DISTANCE) continue;
      const { origin, center, orientation } = frameOf(ctx, site);
      const near = ctx.state.phase !== 'crew' && center.distanceTo(ctx.cameraPosition) < LOAD_DISTANCE;
      const ground = near ? groundOf(ctx, site) : grounds.get(site.body);
      if (!ground) continue;
      const { terrain } = ground;
      const height = ctx.cameraPosition.distanceTo(ctx.ephemeris.position(site.body, ctx.state.time, new Vector3())) - body.radius;
      terrain.group.visible = near && terrain.setViewHeight(height);
      if (!near) continue;
      current = terrain;
      headlightShadow.ground = terrain.group;
      terrain.group.quaternion.copy(orientation);
      terrain.group.eye = ctx.cameraPosition;
      terrain.group.world.copy(center);
      setLampCenter(terrain.center);
      setGroundCenter(site.body, center.clone().sub(ctx.ephemeris.position(site.body, ctx.state.time, new Vector3())).applyQuaternion(ctx.ephemeris.orientation(site.body, ctx.state.time, new Quaternion()).invert()).normalize());
      const inverse = orientation.clone().invert();
      const toSun = ctx.ephemeris.position('sun', ctx.state.time, new Vector3()).sub(center);
      const sunWidth = (2 * ctx.bodies.sun.radius) / toSun.length();
      toSun.normalize();
      const sunHere = toSun.clone().applyQuaternion(inverse);
      terrain.setSunHeight?.(sunHere.y);
      ground.shade?.update(onSurface(ctx, site) ? surface.place : { x: 0, z: 0 }, terrain.center, sunHere, sunWidth, terrain.presence, step);
      if (terrain === moonPatch) {
        terrainShade.sun.value.copy(toSun);
        const earth = ctx.ephemeris.position('earth', ctx.state.time, new Vector3());
        terrainShade.earth.value.copy(earth.sub(center).normalize().applyQuaternion(inverse));
        const eye = ctx.cameraPosition.clone().sub(origin).applyQuaternion(inverse);
        const outside = onSurface(ctx, site);
        moonPatch.surface.update(outside ? surface.place : eye, outside ? surface.place : { x: 0, z: 0 }, sunHere);
      }
    }
  };

  /** Adds a weak light to people and ground when the Sun is below the horizon of the site. */
  const updateFill = (ctx: GameContext) => {
    let fill = 0;
    const id = ctx.state.ship.referenceBody;
    const site = SITES[id];
    if (site) {
      const frame = frameOf(ctx, site);
      const toSun = ctx.ephemeris.position('sun', ctx.state.time, new Vector3()).sub(frame.origin).normalize();
      const elevation = toSun.dot(new Vector3(0, 1, 0).applyQuaternion(frame.orientation));
      if (id === 'moon') lighting.fillFrom.value.copy(ctx.ephemeris.position('earth', ctx.state.time, new Vector3())).sub(frame.origin).normalize();
      else lighting.fillFrom.value.set(0, 1, 0).applyQuaternion(frame.orientation);
      const night = id === 'moon' ? MOON_NIGHT + (1 - MOON_NIGHT) * Math.min(1, Math.max(0, (elevation + 0.08) / 0.13)) : 1;
      fill = 0.16 * night * Math.min(1, Math.max(0, (0.2 - elevation) / 0.3));
    }
    lighting.fill.value = fill;
  };

  const leaveShip = (ctx: GameContext) => {
    const body = ctx.state.ship.landedOn;
    const site = body && SITES[body];
    const ground = site && groundOf(ctx, site);
    if (!ground) return;
    const frame = frameOf(ctx, site);
    ground.regolith?.clear();
    const crew = ctx.state.crew.length ? ctx.state.crew : [DEFAULT_CAPTAIN];
    surface.start(ctx, site, frame, cast.sync(crew), ground.terrain.ground);
    ctx.state.phase = 'surface';
    if (!captainPlace) return;
    surface.moveCaptain(captainPlace, { gravity: ctx.bodies[site.body].mu / ctx.bodies[site.body].radius ** 2, ground: ground.terrain.ground });
    captainPlace = null;
  };

  return {
    init(ctx) {
      headlightShadow.setQuality(ctx.quality === 'low');
      loadMoon(ctx);
      terrainShade.toSite.onRenderUpdate(() => {
        if (current) terrainShade.toSite.value.copy(current.group.matrixWorld).invert();
      });
      ctx.scene.add(studio.group, boarding.group, surface.group);
      studio.group.visible = boarding.group.visible = surface.group.visible = false;
      ctx.bus.on('crewReady', ({ crew }) => {
        if (ctx.state.phase !== 'crew') return;
        ctx.state.crew = crew;
        studio.hide();
        boarding.start(cast.sync(crew.length ? crew : [DEFAULT_CAPTAIN]));
        ctx.state.phase = 'boarding';
      });
      ctx.bus.on('action', () => {
        if (ctx.state.phase === 'boarding') skipRequested = true;
      });
      ctx.bus.on('exitShip', () => {
        if (ctx.state.phase === 'landed') exitRequested = true;
      });
      ctx.bus.on('placeCaptain', (place) => {
        captainPlace = place;
      });
      ctx.bus.on('toggleQuad', () => {
        if (ctx.state.phase === 'surface') surface.toggleQuad();
      });
      ctx.bus.on('toggleJetpack', () => {
        if (ctx.state.phase === 'surface') surface.toggleJetpack();
      });
      ctx.bus.on('enterShip', () => {
        if (ctx.state.phase === 'surface') enterRequested = true;
      });
    },

    update(ctx, dt) {
      const { state } = ctx;
      const step = dt.real;
      frameTime = step;
      const stage = state.phase === 'crew';
      lighting.studio.value = stage ? 1 : 0;
      lighting.air.value = stage || ctx.bodies[state.ship.referenceBody].atmosphere ? 1 : 0;
      ctx.groundClearance = null;
      lighting.gain.value = stage ? 1 / Math.max(0.05, ctx.renderer.toneMapping ? ctx.renderer.toneMappingExposure : 1) : 1;

      if (stage) {
        const site = SITES.earth!;
        const frame = siteFrame(site, ctx.bodies.earth, ctx.ephemeris, state.time);
        const anchor = new Vector3(0, 3000, 0).applyQuaternion(frame.orientation).add(frame.origin);
        studio.update(ctx, cast.prepare(state.crewStage.people, state.crewStage.captain), step, anchor, frame.orientation);
        lighting.fill.value = 0;
      } else {
        if (studio.group.visible) studio.hide();
        updateFill(ctx);
      }

      if (state.phase === 'boarding') {
        const frame = siteFrame(SITES.earth!, ctx.bodies.earth, ctx.ephemeris, state.time);
        const done = boarding.update(ctx, frame, step);
        if (done || skipRequested) {
          boarding.stop();
          state.phase = 'launchpad';
          ctx.bus.send('boardingDone');
        }
      }
      skipRequested = false;

      if (exitRequested) leaveShip(ctx);
      if (state.phase !== 'landed') exitRequested = false;
      if (enterRequested && state.phase === 'surface') {
        surface.stop();
        Object.assign(state.captain, { quad: null, jetpack: null, jets: 0 });
        state.phase = 'landed';
      }
      enterRequested = false;

      followCaptain(ctx, step);

      if (state.phase === 'surface') {
        const body = state.ship.landedOn ?? state.ship.referenceBody;
        const ground = grounds.get(body);
        if (ground) {
          const frame = frameOf(ctx, ground.site);
          if (!state.photo) surface.update(ctx, frame, step, ground.terrain.ground, ground.terrain.center, ground.regolith, ground.terrain.rocks ?? null);
          const inverse = frame.orientation.clone().invert();
          ctx.groundClearance = (point) => {
            const local = point.clone().sub(frame.origin).applyQuaternion(inverse);
            return local.y - ground.terrain.ground(local.x, local.z);
          };
          const data = ctx.bodies[body];
          if (!state.photo) ground.regolith?.update(step, data.mu / (data.radius * data.radius));
        }
      }
    },

    lateUpdate(ctx) {
      updateTerrain(ctx, frameTime);
    },
  };
}
