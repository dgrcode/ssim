import { Quaternion, Vector3 } from 'three';
import { directionFromLatLon, siteFrame, SITES, type Site } from '../core/sites';
import type { BodyId, CrewMember, GameContext, GameModule } from '../core/types';
import { Boarding } from './boarding';
import { Cast } from './cast';
import { lighting } from './materials';
import { Studio } from './studio';
import { Surface } from './surface';
import { buildMarsTerrain } from './mars-terrain';
import { buildMercuryTerrain } from './mercury-terrain';
import { buildVenusTerrain } from './venus-terrain';
import { SOILS } from './soils';
import { MoonField, type MoonMaps } from './moon-field';
import type { MoonBuild } from './moon-light.worker';
import { buildMoonTerrain, buildTerrain, Regolith, type Ground as GroundPatch } from './terrain';
import { terrainShade } from '../core/terrainShade';

/** The light of the Earth during the night on the Moon, relative to the weak light in the shadows of the day. */
const MOON_NIGHT = 0.18;

/** A terrain patch exists when the camera is nearer than this to its site, in m. */
const LOAD_DISTANCE = 150_000;

/** Builds the ground of each site. The ground of the Moon needs a worker, so it has its own code. */
const BUILDERS: Partial<Record<BodyId, typeof buildTerrain>> = { earth: buildTerrain, mars: buildMarsTerrain, mercury: buildMercuryTerrain, venus: buildVenusTerrain };

const DEFAULT_CAPTAIN: CrewMember = { id: 'captain', type: 'adult-female', name: 'Captain', country: 'us', appearance: { hairStyle: 'ponytail', hairColor: 'brown', facialHair: 'none', skin: 'light', eyes: 'brown' } };

interface Ground {
  site: Site;
  terrain: GroundPatch;
  regolith: Regolith | null;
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

  let moon: { field: MoonField; worker: Worker } | null = null;

  /** Makes the height maps of the Moon in a worker. The Moon site has no ground until they arrive. */
  const loadMoon = (ctx: GameContext) => {
    const worker = new Worker(new URL('./moon-light.worker.ts', import.meta.url), { type: 'module' });
    const { radius } = ctx.bodies.moon;
    worker.onmessage = ({ data }: MessageEvent<MoonMaps>) => {
      moon = { field: new MoonField(data, radius), worker };
    };
    worker.postMessage({ flatRadius: SITES.moon!.flatRadius, radius, low: ctx.quality === 'low' } satisfies MoonBuild);
  };

  const groundOf = (ctx: GameContext, site: Site): Ground | null => {
    let ground = grounds.get(site.body);
    if (!ground) {
      let terrain: GroundPatch;
      let regolith: Regolith | null = null;
      if (site.body === 'moon') {
        if (!moon) return null;
        const patch = buildMoonTerrain(moon.field, moon.worker, ctx.quality === 'low');
        terrain = patch;
        moonPatch = patch;
      } else {
        const build = BUILDERS[site.body];
        if (!build) return null;
        terrain = build(site, ctx.bodies[site.body].radius, ctx.quality === 'low');
      }
      const soil = SOILS[site.body];
      if (soil) {
        regolith = new Regolith(terrain, soil);
        terrain.group.add(regolith.group);
      }
      ctx.scene.add(terrain.group);
      ground = { site, terrain, regolith };
      grounds.set(site.body, ground);
    }
    return ground;
  };

  /** Places the terrain of each site near the camera. */
  const updateTerrain = (ctx: GameContext) => {
    for (const site of Object.values(SITES)) {
      const body = ctx.bodies[site.body];
      const up = directionFromLatLon(site.latitude, site.longitude, new Vector3()).multiplyScalar(body.radius);
      up.applyQuaternion(ctx.ephemeris.orientation(site.body, ctx.state.time, new Quaternion()));
      const origin = up.add(ctx.ephemeris.position(site.body, ctx.state.time, new Vector3()));
      if (site.body === 'moon') terrainShade.weight.value = 0;
      const near = ctx.state.phase !== 'crew' && origin.distanceTo(ctx.cameraPosition) < LOAD_DISTANCE;
      const ground = near ? groundOf(ctx, site) : grounds.get(site.body);
      if (!ground) continue;
      const height = ctx.cameraPosition.distanceTo(ctx.ephemeris.position(site.body, ctx.state.time, new Vector3())) - body.radius;
      ground.terrain.group.visible = near && ground.terrain.setViewHeight(height);
      if (!near) continue;
      current = ground.terrain;
      const frame = siteFrame(site, body, ctx.ephemeris, ctx.state.time);
      ground.terrain.group.quaternion.copy(frame.orientation);
      ground.terrain.group.eye = ctx.cameraPosition;
      ground.terrain.group.world.copy(frame.origin);
      const zenith = new Vector3(0, 1, 0).applyQuaternion(frame.orientation);
      ground.terrain.setSunHeight?.(ctx.ephemeris.position('sun', ctx.state.time, new Vector3()).sub(frame.origin).normalize().dot(zenith));
      if (ground.terrain === moonPatch) {
        const toSun = ctx.ephemeris.position('sun', ctx.state.time, new Vector3()).sub(frame.origin).normalize();
        terrainShade.sun.value.copy(toSun);
        const inverse = frame.orientation.clone().invert();
        const earth = ctx.ephemeris.position('earth', ctx.state.time, new Vector3());
        terrainShade.earth.value.copy(earth.sub(frame.origin).normalize().applyQuaternion(inverse));
        const eye = (ctx.state.phase === 'surface' ? ctx.state.captain.position : ctx.cameraPosition).clone().sub(frame.origin).applyQuaternion(inverse);
        moonPatch.surface.update(eye.x, eye.z, toSun.applyQuaternion(inverse));
      }
    }
  };

  /** Adds a weak light to people and ground when the Sun is below the horizon of the site. */
  const updateFill = (ctx: GameContext) => {
    let fill = 0;
    const id = ctx.state.ship.referenceBody;
    const site = SITES[id];
    if (site) {
      const frame = siteFrame(site, ctx.bodies[id], ctx.ephemeris, ctx.state.time);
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
    const frame = siteFrame(site, ctx.bodies[site.body], ctx.ephemeris, ctx.state.time);
    ground.regolith?.clear();
    const crew = ctx.state.crew.length ? ctx.state.crew : [DEFAULT_CAPTAIN];
    surface.start(ctx, site, frame, cast.sync(crew), ground.terrain.ground);
    ctx.state.phase = 'surface';
  };

  return {
    init(ctx) {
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
      ctx.bus.on('toggleQuad', () => {
        if (ctx.state.phase === 'surface') surface.toggleQuad();
      });
      ctx.bus.on('enterShip', () => {
        if (ctx.state.phase === 'surface') enterRequested = true;
      });
    },

    update(ctx, dt) {
      const { state } = ctx;
      const step = dt.real;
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
        state.captain.quad = null;
        state.phase = 'landed';
      }
      enterRequested = false;

      if (state.phase === 'surface') {
        const body = state.ship.landedOn ?? state.ship.referenceBody;
        const ground = grounds.get(body);
        if (ground) {
          const frame = siteFrame(ground.site, ctx.bodies[body], ctx.ephemeris, state.time);
          surface.update(ctx, frame, step, ground.terrain.ground, ground.regolith, ground.terrain.rocks ?? null);
          const inverse = frame.orientation.clone().invert();
          ctx.groundClearance = (point) => {
            const local = point.clone().sub(frame.origin).applyQuaternion(inverse);
            return local.y - ground.terrain.ground(local.x, local.z);
          };
          const data = ctx.bodies[body];
          ground.regolith?.update(step, data.mu / (data.radius * data.radius));
        }
      }
    },

    lateUpdate(ctx) {
      updateTerrain(ctx);
    },
  };
}
