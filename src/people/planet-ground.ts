import { BufferAttribute, BufferGeometry, Group, InterleavedBuffer, InterleavedBufferAttribute, Mesh, Vector2, Vector3 } from 'three';
import type { Node } from 'three/webgpu';
import { attribute, Fn, mix, normalize, normalLocal, positionGeometry, positionLocal, smoothstep, uniform, vec2, vec3 } from 'three/tsl';
import { ON_TERRAIN } from '../core/terrainShade';
import type { Site } from '../core/sites';
import { Anchored } from './anchored';
import type { litMaterial } from './materials';
import { Scatter, type Kind } from './scatter';
import { fader, SINK, wrapGrain, type Ground, type GroundMove, type HeightAt, type Skin } from './terrain';
import { TerrainGrid, VALUES, type Paint } from './terrain-grid';
import { createTerrain, nextCenter, type Place, type Terrain } from './terrain-height';

/** The visible ground starts to fade at this part of its radius. */
const FADE_START = 0.68;
/** The part of the radius that is always in the opaque mesh, also when the player is not at the center. */
const OPAQUE = FADE_START - 0.05;
/** A body with a radius in m below this value has ground normals that include the curve of the body. */
const CURVED_LIGHT = 1.5e6;
/** The time in ms for each frame in which the ground around the player is calculated. */
const BUDGET = 3;
/** When the player is farther than this from the center in m, the ground is calculated at once. */
const LOST = 1500;

type Material = ReturnType<typeof litMaterial>;

/** A surface with a relief: the ground, or the sea of the Earth. */
export interface Sheet {
  /** Height in m above the mean radius at a map position. */
  relief(x: number, z: number, flatRadius: number): number;
  paint: Paint;
  /** Makes the material. `place` is the position on the map of the site, for a pattern. */
  material(color: Node<'vec3'>, place: Node<'vec3'>): Material;
}

/** The differences between the grounds of the planets. */
export interface PlanetLook {
  ground: Sheet;
  sea?: Sheet;
  /** The top of the pads at a map position, or -Infinity where there is no pad. */
  pad(x: number, z: number): number;
  /** The loose objects on the ground. `place` is the same as in `Sheet`. */
  kinds(place: Node<'vec3'>, terrain: Terrain): Kind[];
  /** The radius in m of the visible ground around the player. The default is `EXTENT`. */
  extent?: number;
  /** The heights in m of the camera between which the ground fades into the planet. */
  fade: readonly [number, number];
  /** The look of marks in the ground, for a body with loose ground. */
  skin?(place: Node<'vec3'>): Omit<Skin, 'tint'>;
  setSunHeight?(sine: number): void;
}

/** The mesh of a grid. Its vertices move in the shader, so that a new center needs only new values. */
class SheetMesh {
  readonly meshes: Mesh[];
  private blend = uniform(1);
  private buffers: InterleavedBuffer[];

  constructor(readonly grid: TerrainGrid, sheet: Sheet, place: Node<'vec3'>, focus: Node<'vec2'>, presence: Node<'float'>) {
    const { radii, segments, terrain } = grid;
    const positions = new Float32Array(radii.length * segments * 3);
    const up = new Float32Array(positions.length);
    for (let i = 0; i < radii.length; i++) {
      for (let j = 0; j < segments; j++) {
        const [x, z] = grid.point(i, j);
        positions.set([x, 0, z], (i * segments + j) * 3);
        up[(i * segments + j) * 3 + 1] = 1;
      }
    }
    const inner: number[] = [];
    const outer: number[] = [];
    for (let i = 0; i < radii.length - 1; i++) {
      const list = radii[i + 1]! < terrain.extent * OPAQUE ? inner : outer;
      for (let j = 0; j < segments; j++) {
        const k = (j + 1) % segments;
        const [a, b, c, d] = [i * segments + j, i * segments + k, (i + 1) * segments + j, (i + 1) * segments + k];
        if (i > 0) list.push(a, b, c);
        list.push(c, b, d);
      }
    }
    this.buffers = [grid.values, grid.before].map((values) => new InterleavedBuffer(values, VALUES));
    const shared = new BufferGeometry();
    shared.setAttribute('position', new BufferAttribute(positions, 3));
    shared.setAttribute('normal', new BufferAttribute(up, 3));
    this.buffers.forEach((buffer, i) => {
      const name = i === 0 ? 'Now' : 'Before';
      shared.setAttribute(`aRelief${name}`, new InterleavedBufferAttribute(buffer, 1, 0));
      shared.setAttribute(`aColor${name}`, new InterleavedBufferAttribute(buffer, 3, 1));
      shared.setAttribute(`aSlope${name}`, new InterleavedBufferAttribute(buffer, 2, 4));
    });

    const { blend } = this;
    const p = positionGeometry.xz;
    const relief = mix(attribute<'float'>('aReliefBefore', 'float'), attribute<'float'>('aReliefNow', 'float'), blend);
    const slope = mix(attribute<'vec2'>('aSlopeBefore', 'vec2'), attribute<'vec2'>('aSlopeNow', 'vec2'), blend);
    const color = mix(attribute<'vec3'>('aColorBefore', 'vec3'), attribute<'vec3'>('aColorNow', 'vec3'), blend);
    const away = (at: Node<'vec2'>) => at.sub(focus).length().div(terrain.extent);
    // On a small body, the light must follow the curve of the ground.
    const bend = terrain.radius < CURVED_LIGHT ? p.div(terrain.radius) : vec2(0, 0);
    const position = Fn(() => {
      const lean = slope.add(bend).toVar();
      normalLocal.assign(normalize(vec3(lean.x, lean.dot(lean).oneMinus().max(0).sqrt(), lean.y)));
      const height = relief.mul(smoothstep(0.75, 0.98, away(p)).oneMinus());
      return vec3(p.x, height.sub(p.dot(p).div(2 * terrain.radius)).sub(SINK), p.y);
    })();
    const edge = smoothstep(FADE_START, 0.985, away(positionLocal.xz)).oneMinus();
    this.meshes = [inner, outer].map((index, i) => {
      const geometry = new BufferGeometry();
      for (const [name, value] of Object.entries(shared.attributes)) geometry.setAttribute(name, value);
      geometry.setIndex(index);
      const material = sheet.material(color, place);
      material.positionNode = position;
      // All materials are transparent, so that a fade does not compile a new shader.
      material.transparent = true;
      material.userData[ON_TERRAIN] = true;
      material.opacityNode = i === 1 ? edge.mul(presence) : presence;
      const mesh = new Mesh(geometry, material);
      mesh.frustumCulled = false;
      mesh.receiveShadow = true;
      mesh.renderOrder = -2;
      return mesh;
    });
  }

  /** Sends the values of the grid to the GPU after a change. */
  refresh(): void {
    for (const buffer of this.buffers) buffer.needsUpdate = true;
  }

  update(): void {
    this.blend.value = this.grid.blend;
  }
}

/** Builds the ground around the player on a planet. It moves with the player, so it has no end. */
export function createPlanetGround(site: Site, radius: number, lowQuality: boolean, look: PlanetLook): Ground {
  const group = new Anchored();
  const presence = uniform(1);
  const focus = uniform(new Vector2());
  const offset = uniform(new Vector3());
  const place = positionLocal.add(offset);
  const terrain = createTerrain(site, radius, look.ground.relief, look.extent);
  const sheets = [look.ground, ...(look.sea ? [look.sea] : [])].map((sheet, i) => {
    const grid = new TerrainGrid(i === 0 ? terrain : createTerrain(site, radius, sheet.relief, look.extent), lowQuality ? 224 : 384, sheet.paint);
    return new SheetMesh(grid, sheet, place, focus, presence);
  });
  const { grid } = sheets[0]!;
  const land: HeightAt = (x, z) => grid.height(x, z) - SINK;
  const scatter = new Scatter(look.kinds(place, terrain), land);
  const details = new Group();
  details.add(scatter.group);
  group.add(...sheets.flatMap(({ meshes }) => meshes), details);

  const moved = (old: Place): GroundMove => {
    const { center } = grid;
    offset.value.set(wrapGrain(center.x), 0, wrapGrain(center.z));
    for (const sheet of sheets) sheet.refresh();
    const move: GroundMove = { old, center, rise: (x, z) => terrain.curve(x - old.x, z - old.z) - terrain.curve(x - center.x, z - center.z) };
    scatter.move(center, move.rise);
    scatter.settle();
    return move;
  };

  const { skin } = look;
  return {
    group,
    get center() {
      return grid.center;
    },
    follow(player, dt) {
      const old = grid.center;
      const lost = Math.hypot(player.x - old.x, player.z - old.z) > LOST;
      const center = nextCenter(old, player.x, player.z);
      let move: GroundMove | null = null;
      if (lost) {
        for (const sheet of sheets) sheet.grid.jump(center);
        move = moved(old);
      } else {
        for (const sheet of sheets) {
          sheet.grid.advance(dt);
          sheet.grid.move(center);
        }
        if (sheets.map((sheet) => sheet.grid.work(BUDGET / sheets.length)).every(Boolean)) {
          for (const sheet of sheets) sheet.grid.commit();
          move = moved(old);
        }
      }
      for (const sheet of sheets) sheet.update();
      focus.value.set(player.x - grid.center.x, player.z - grid.center.z);
      scatter.update(player, lost ? Infinity : undefined);
      return move;
    },
    rocks: scatter.field,
    ...(skin && { skin: { ...skin(place), tint: (x, z, out) => look.ground.paint(x, z, terrain.relief(x, z), out) } }),
    get presence() {
      return presence.value;
    },
    setViewHeight: fader(details, presence, ...look.fade),
    ...(look.setSunHeight && { setSunHeight: look.setSunHeight }),
    ground: (x, z) => Math.max(land(x, z), look.pad(x, z) - terrain.curve(x - grid.center.x, z - grid.center.z)),
    soft: (x, z) => look.pad(x, z) < 0,
  };
}
