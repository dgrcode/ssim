import { BackSide, CustomBlending, DataTexture, LinearFilter, LinearMipmapLinearFilter, Matrix4, Mesh, OneFactor, RepeatWrapping, SphereGeometry, SrcAlphaFactor, SRGBColorSpace, TextureLoader, ZeroFactor, type Data3DTexture, type Texture } from 'three';
import { Discard, dot, float, Fn, If, normalize, positionLocal, texture, uniform, vec3, vec4 } from 'three/tsl';
import { NodeMaterial, type TextureNode } from 'three/webgpu';
import type { BodyId, GameContext } from '../core/types';
import { createAirTables, type AirModel, type AirTables } from './air';
import { GIANTS } from './giants';
import { createBodyFrame, createGlobe, type BodyFrame } from './globe';
import { MARS } from './mars';
import { MERCURY } from './mercury';
import { SMALL_BODIES } from './small-bodies';
import { TITAN } from './titan';
import { VENUS } from './venus';
import { marchAtmosphere, sphereDistance, SUN_IRRADIANCE as E } from './shading';

/** What the material of a planet can use. */
export interface PlanetParts {
  /** The color map. It is one flat color until the planet is near. */
  map: TextureNode;
  /** `null` for a planet without an atmosphere. */
  tables: AirTables | null;
  noise: Data3DTexture;
  craters: Data3DTexture;
  frame: BodyFrame;
  /** The angle of one screen pixel in rad. */
  pixelAngle: ReturnType<typeof uniform<'float', number>>;
  sunRadius: ReturnType<typeof uniform<'float', number>>;
  /** The altitude of the camera above the radius of the body in m. It can be negative. */
  altitude: ReturnType<typeof uniform<'float', number>>;
  /** The number of steps through the atmosphere. */
  steps: number;
}

/** A planet that `createPlanets` draws. Earth and the Moon have their own code in `index.ts`. */
export interface PlanetDefinition {
  id: BodyId;
  /** The file name in `public/textures` without the size prefix. */
  map: string;
  /** The mean color of the map in sRGB, from 0 to 255. */
  tint: readonly [number, number, number];
  air: AirModel | null;
  createMaterial(parts: PlanetParts): NodeMaterial;
  /** An opaque cloud deck that the camera sees from above. */
  clouds?: { altitude: number; createMaterial(parts: PlanetParts): NodeMaterial };
  /** Replaces the sky that `air` gives. The material draws radiance and the fraction that the background keeps. */
  createSky?(parts: PlanetParts, toBody: ReturnType<typeof uniform<'mat4', Matrix4>>): NodeMaterial;
  /** The altitude in m below which clouds hide the Sun and the stars. */
  overcast?: number;
  /** Only the small map exists. */
  onlySmallMap?: boolean;
  /** The sizes of the small and the large map file. `null` for a planet without map files. The default is `2k` and `8k`. */
  maps?: readonly [string, string] | null;
  /** The part of the view that clouds around the camera hide, from 0 to 1. At 1, the globe is not visible. */
  cover?(altitude: number): number;
  /** The globe has the geometry of a sphere with the radius 1, which all such planets share. */
  sharedMesh?: boolean;
  /** More meshes of the planet. */
  createExtras?(parts: PlanetParts, ctx: GameContext): { meshes: Mesh[]; update(): void };
}

/** Add an entry here to draw a planet. */
export const PLANETS: readonly PlanetDefinition[] = [MERCURY, VENUS, MARS, ...GIANTS, TITAN, ...SMALL_BODIES];

/** The apparent radius in rad at which each texture loads. The large texture goes away below `release`. */
const LOAD = { small: 1e-4, large: 0.02, release: 0.005 };

/** Loads the color map of a planet when the camera comes near. */
function createMap({ map, tint, onlySmallMap, maps = ['2k', '8k'] }: PlanetDefinition, high: boolean, anisotropy: number) {
  const setUp = (t: Texture) => {
    t.colorSpace = SRGBColorSpace;
    t.wrapS = RepeatWrapping;
    t.magFilter = LinearFilter;
    t.minFilter = LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = anisotropy;
    t.needsUpdate = true;
    return t;
  };
  const node = texture(setUp(new DataTexture(new Uint8Array([...tint, 255]), 1, 1)));
  const loader = new TextureLoader().setPath(`${import.meta.env.BASE_URL}textures/`);
  const loaded: Partial<Record<'small' | 'large', Texture>> = {};
  const asked = new Set<string>();
  let wanted: 'small' | 'large' | null = null;

  const load = async (size: 'small' | 'large') => {
    if (!maps || asked.has(size)) return;
    asked.add(size);
    try {
      loaded[size] = setUp(await loader.loadAsync(`${maps[size === 'small' ? 0 : 1]}_${map}.jpg`));
    } catch {
      console.warn(`The ${size} texture of ${map} did not load.`);
    }
  };

  return {
    node,
    update(apparentRadius: number) {
      if (apparentRadius > LOAD.small) {
        wanted ??= 'small';
        void load('small');
      }
      if (high && !onlySmallMap && apparentRadius > LOAD.large) {
        wanted = 'large';
        void load('large');
      } else if (wanted === 'large' && apparentRadius < LOAD.release) wanted = 'small';
      const best = (wanted === 'large' && loaded.large) || loaded.small;
      if (best && node.value !== best) node.value = best;
      if (wanted === 'small' && loaded.large) {
        loaded.large.dispose();
        delete loaded.large;
        asked.delete('large');
      }
    },
  };
}

/** The atmosphere for the rays that do not hit the ground. The result is radiance and the fraction that the background keeps. */
function createAirSky(tables: AirTables, frame: BodyFrame, toBody: ReturnType<typeof uniform<'mat4', Matrix4>>, steps: number) {
  const material = new NodeMaterial();
  material.fragmentNode = Fn(() => {
    const direction = normalize(toBody.mul(vec4(positionLocal, 0)).xyz).toVar();
    // The logarithmic depth buffer writes the depth in the fragment shader, so the GPU has no early depth test.
    If(sphereDistance(frame.camera, direction, tables.air.ground - 1).lessThan(1e8), () => {
      Discard();
    });
    const air = marchAtmosphere({
      tables, origin: frame.camera, direction, limit: sphereDistance(frame.camera, direction, tables.air.ground - 0.01), sun: frame.sun, steps, eclipse: float(1),
    });
    return vec4(air.light.mul(E), dot(air.through, vec3(1 / 3)));
  })();
  return material;
}

/** A sphere around the camera that draws the sky of a planet. */
function createDome(id: BodyId, material: NodeMaterial, toBody: ReturnType<typeof uniform<'mat4', Matrix4>>, tables: AirTables, frame: BodyFrame) {
  material.side = BackSide;
  material.transparent = true;
  material.depthWrite = false;
  material.blending = CustomBlending;
  material.blendSrc = OneFactor;
  material.blendDst = SrcAlphaFactor;
  // The renderer divides by the frame buffer alpha before tone mapping, so the sky must keep that alpha.
  material.blendSrcAlpha = ZeroFactor;
  material.blendDstAlpha = OneFactor;
  const mesh = new Mesh(new SphereGeometry(1, 96, 48), material);
  mesh.frustumCulled = false;
  mesh.renderOrder = -10;
  mesh.name = `${id} atmosphere`;
  const top = tables.air.top * 1000;
  return {
    mesh,
    update() {
      const distance = frame.fromCenter.length();
      mesh.visible = top / distance > 0.001;
      mesh.scale.setScalar((distance + top) * 1.02);
      toBody.value.makeRotationFromQuaternion(frame.toBody);
    },
  };
}

export type Planet = ReturnType<typeof createPlanets>[number];

/** Creates the globes and the skies of all `PLANETS`. */
export function createPlanets(ctx: GameContext, noise: Data3DTexture, craters: Data3DTexture, steps: number) {
  const { bodies, quality, renderer } = ctx;
  const anisotropy = Math.min(4, renderer.getMaxAnisotropy());
  return PLANETS.map((definition) => {
    const { id, air } = definition;
    const { radius } = bodies[id];
    const frame = createBodyFrame();
    const tables = air && createAirTables(air);
    const map = createMap(definition, quality === 'high', anisotropy);
    const pixelAngle = uniform(0.001);
    const sunRadius = uniform(0.00465);
    const altitude = uniform(0);
    const parts: PlanetParts = { map: map.node, tables, noise, craters, frame, pixelAngle, sunRadius, altitude, steps };
    const globe = createGlobe(id, quality, frame, definition.createMaterial(parts), radius, definition.sharedMesh);
    const toBody = uniform(new Matrix4().identity());
    const sky = definition.createSky?.(parts, toBody) ?? (tables && createAirSky(tables, frame, toBody, steps));
    const dome = tables && sky && createDome(id, sky, toBody, tables, frame);
    // A sky that hides all must also be in front of the rings of a planet.
    if (dome && definition.overcast !== undefined) dome.mesh.renderOrder = -8;
    const { clouds } = definition;
    const cloudFrame = createBodyFrame();
    const deck = clouds && createGlobe(id, quality, cloudFrame, clouds.createMaterial({ ...parts, frame: cloudFrame }), radius + clouds.altitude);
    if (deck) deck.mesh.name = `${id} clouds`;
    const extras = definition.createExtras?.(parts, ctx);
    return {
      id,
      frame,
      tables,
      radius,
      overcast: definition.overcast,
      meshes: [globe.mesh, ...(deck ? [deck.mesh] : []), ...(dome ? [dome.mesh] : []), ...(extras?.meshes ?? [])],
      /** See `PlanetDefinition.cover`. */
      cover: 0,
      update(pixel: number, sun: number) {
        globe.update(ctx);
        altitude.value = frame.altitude;
        this.cover = definition.cover?.(frame.altitude) ?? 0;
        const apparent = radius / frame.fromCenter.length();
        globe.mesh.visible = apparent > pixel * 0.1 && this.cover < 1;
        map.update(apparent);
        if (deck) {
          deck.update(ctx);
          deck.mesh.visible = globe.mesh.visible && cloudFrame.altitude > 0;
        }
        dome?.update();
        extras?.update();
        pixelAngle.value = pixel;
        sunRadius.value = sun;
      },
    };
  });
}
