import { AddEquation, CanvasTexture, CustomBlending, LinearFilter, Matrix4, Mesh, OneFactor, OneMinusSrcAlphaFactor, PlaneGeometry, Quaternion, RepeatWrapping, SRGBColorSpace, Vector2, Vector3 } from 'three';
import { NodeMaterial } from 'three/webgpu';
import { abs, clamp, dot, exp, float, Fn, length, max, mix, normalize, positionGeometry, pow, reflect, screenUV, smoothstep, texture, uniform, vec2, vec3, vec4 } from 'three/tsl';
import type { GameContext } from '../core/types';
import { SHIP_HEIGHT, VEHICLE_DIAMETER } from '../core/sites';
import { isOccluded } from './markers';
import { OUTLINE, squarenessFor } from './visorShape';
import { drawVisorHud, flagReady, visorData } from './visorHud';

/** Fine scratches of a used visor. Red is the strength. Green and blue are the direction of the scratch. */
function scratches(): CanvasTexture {
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const c = canvas.getContext('2d')!;
  c.fillStyle = 'rgb(0, 128, 128)';
  c.fillRect(0, 0, size, size);
  for (let i = 0; i < 2600; i++) {
    const angle = Math.random() * Math.PI;
    const reach = 5 + Math.random() ** 3 * 70;
    const strength = 40 + Math.random() ** 2 * 190;
    c.strokeStyle = `rgb(${strength}, ${128 + 127 * Math.cos(2 * angle)}, ${128 - 127 * Math.sin(2 * angle)})`;
    c.lineWidth = 0.5 + Math.random() * 0.7;
    const [x, y] = [Math.random() * size, Math.random() * size];
    const [dx, dy] = [Math.cos(angle) * reach, Math.sin(angle) * reach];
    const bow = (Math.random() - 0.5) * reach * 0.12;
    for (const ox of [-size, 0, size]) for (const oy of [-size, 0, size]) {
      c.beginPath();
      c.moveTo(x + ox, y + oy);
      c.quadraticCurveTo(x + ox + dx / 2 - dy * 0.01 * bow, y + oy + dy / 2 + dx * 0.01 * bow, x + ox + dx, y + oy + dy);
      c.stroke();
    }
  }
  for (let i = 0; i < 420; i++) {
    c.fillStyle = `rgb(${50 + Math.random() * 120}, 128, 128)`;
    c.beginPath();
    c.arc(Math.random() * size, Math.random() * size, 0.4 + Math.random() ** 4 * 2.2, 0, Math.PI * 2);
    c.fill();
  }
  const map = new CanvasTexture(canvas);
  map.wrapS = map.wrapT = RepeatWrapping;
  map.anisotropy = 4;
  return map;
}

/** The time in s between two looks at the data. */
const DRAW_INTERVAL = 0.1;

/** The glass and the inner side of the helmet, with the projected data. It covers the picture, and has no position in the scene. */
export class Visor {
  readonly mesh: Mesh;
  private canvas = document.createElement('canvas');
  private map: CanvasTexture;
  private drawn = '';
  private wait = 0;
  private started = 0;
  private outside = false;
  private last: Quaternion | null = null;
  private sway = new Vector2();
  private swaySpeed = new Vector2();
  private glare = 0;
  private aspect = uniform(1.78);
  private tanFov = uniform(0.7);
  /** The movement of the helmet relative to the eye, in half heights of the picture. */
  private shift = uniform(new Vector2());
  /** From camera axes to world axes. */
  private toWorld = uniform(new Matrix4());
  private up = uniform(new Vector3(0, 1, 0));
  /** The unit direction to the Sun in camera axes. */
  private sun = uniform(new Vector3(0, 1, 0));
  /** From 0 to 1: the light of the Sun on the glass. */
  private sunlight = uniform(0);
  /** From 0 (night) to 1: the light on the ground and in the sky. */
  private day = uniform(1);
  private ground = uniform(new Vector3());
  private sky = uniform(new Vector3());
  /** How much the glass darkens the picture, from 0 to 1. */
  private tint = uniform(0);
  private squareness = uniform(2.7);
  /** Cancels the exposure of the picture. */
  private gain = uniform(1);

  constructor() {
    this.canvas.width = this.canvas.height = 4;
    this.map = this.createMap();
    const material = new NodeMaterial();
    material.vertexNode = vec4(positionGeometry.xy, 0.5, 1);
    material.fragmentNode = this.shade();
    material.transparent = true;
    material.depthTest = material.depthWrite = false;
    material.blending = CustomBlending;
    material.blendEquation = AddEquation;
    material.blendSrc = OneFactor;
    material.blendDst = OneMinusSrcAlphaFactor;
    this.mesh = new Mesh(new PlaneGeometry(2, 2), material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 10000;
    this.mesh.visible = false;
  }

  private createMap(): CanvasTexture {
    const map = new CanvasTexture(this.canvas);
    map.colorSpace = SRGBColorSpace;
    map.generateMipmaps = false;
    map.minFilter = map.magFilter = LinearFilter;
    return map;
  }

  private hudNode = texture(new CanvasTexture(document.createElement('canvas')));

  private shade() {
    const { aspect, sun, sunlight, day, gain, squareness } = this;
    const scratchMap = scratches();
    this.hudNode = texture(this.map);
    return Fn(() => {
      const screen = vec2(screenUV.x.mul(2).sub(1), float(1).sub(screenUV.y.mul(2))).toVar();
      const p = vec2(screen.x.mul(aspect), screen.y).add(this.shift).toVar();
      const ray = normalize(vec3(screen.x.mul(aspect).mul(this.tanFov), screen.y.mul(this.tanFov), -1)).toVar();

      const q = vec2(p.x.div(aspect.mul(OUTLINE.width)), p.y.sub(OUTLINE.lift).div(OUTLINE.height)).toVar();
      const bow = pow(abs(q.x), squareness).add(pow(abs(q.y), squareness));
      const edge = pow(max(bow, 0.0001), float(1).div(squareness)).sub(1).toVar();
      const outward = normalize(vec2(q.x.sign().mul(pow(abs(q.x), squareness.sub(1))), q.y.sign().mul(pow(abs(q.y), squareness.sub(1)))).add(0.00001)).toVar();
      const glass = float(1).sub(smoothstep(-0.012, 0.014, edge)).toVar();

      const sunBeside = sun.xy.div(max(length(sun.xy), 0.001));
      const sunHit = max(dot(outward, sunBeside).negate(), 0).mul(length(sun.xy)).mul(smoothstep(0.5, -0.3, sun.z)).mul(sunlight).toVar();

      // The reflection of the world on the curved glass.
      const normal = normalize(vec3(q.x.mul(0.72), q.y.mul(0.72), -0.75));
      const back = reflect(ray, normal).toVar();
      const backWorld = this.toWorld.mul(vec4(back, 0)).xyz;
      const height = dot(backWorld, this.up);
      const world = mix(this.ground.mul(float(0.55).add(height.negate().mul(0.45))), this.sky, smoothstep(-0.03, 0.05, height)).mul(day);
      const grazing = smoothstep(-0.42, 0.02, edge).toVar();
      const fresnel = grazing.mul(grazing).mul(0.2).add(0.012);
      const glint = pow(max(dot(back, sun), 0), 260).mul(0.9).add(pow(max(dot(back, sun), 0), 24).mul(0.1)).mul(sunlight);
      const reflection = world.mul(fresnel).add(vec3(1, 0.95, 0.86).mul(glint).mul(fresnel.add(0.12)));

      // Sunlight in the dust and the scratches of the glass.
      const facing = dot(ray, sun).toVar();
      const near = max(facing, 0);
      const haze = pow(near, 900).mul(0.6).add(pow(near, 90).mul(0.13)).add(pow(near, 7).mul(0.035));
      const marks = texture(scratchMap, p.mul(0.52).add(vec2(0.13, 0.37)));
      const ahead = max(sun.z.negate(), 0.05);
      const sunAt = sun.xy.div(ahead).div(this.tanFov);
      const toSun = vec2(screen.x.mul(aspect), screen.y).sub(sunAt).toVar();
      const away = max(length(toSun), 0.001);
      const unit = toSun.div(away);
      const across = unit.x.mul(unit.x).sub(unit.y.mul(unit.y)).mul(marks.g.mul(2).sub(1)).add(unit.x.mul(unit.y).mul(2).mul(marks.b.mul(2).sub(1)));
      const aligned = smoothstep(0.35, 1, across.negate());
      const spots = float(1).sub(smoothstep(0, 0.3, length(marks.gb.sub(0.5))));
      const inFront = smoothstep(0.02, 0.2, sun.z.negate());
      const spread = exp(away.mul(-1.9)).add(0.05);
      const scratch = marks.r.mul(aligned.mul(1.3).add(spots.mul(0.4)).add(0.012)).mul(spread).mul(inFront);
      const streak = exp(abs(toSun.y).mul(-85)).mul(exp(abs(toSun.x).mul(-1.7))).mul(0.2).mul(inFront);
      const ghost = (place: number, radius: number) => {
        const d = length(vec2(screen.x.mul(aspect), screen.y).sub(sunAt.mul(place))).div(radius);
        return float(1).sub(smoothstep(0.86, 1, d)).mul(d.mul(d).mul(0.75).add(0.25)).mul(inFront);
      };
      const ghosts = vec3(0.5, 0.75, 1).mul(ghost(-0.42, 0.17)).add(vec3(1, 0.7, 0.45).mul(ghost(-0.72, 0.075))).add(vec3(0.6, 1, 0.75).mul(ghost(0.38, 0.05))).mul(0.022);
      const glare = vec3(1, 0.96, 0.9).mul(haze.add(scratch)).add(vec3(0.75, 0.85, 1).mul(streak)).add(ghosts).mul(sunlight);
      const frost = sunHit.mul(smoothstep(-0.3, 0, edge)).mul(0.07);

      const hudAt = vec2(p.x.add(this.shift.x.mul(-0.4)).div(aspect), p.y.add(this.shift.y.mul(-0.4))).toVar();
      const hudUv = vec2(hudAt.x.mul(0.5).add(0.5), hudAt.y.mul(0.5).add(0.5));
      const inside = smoothstep(1, 0.99, max(abs(hudAt.x), abs(hudAt.y)));
      const hud = this.hudNode.sample(hudUv).mul(inside).toVar();
      const twin = this.hudNode.sample(hudUv.add(vec2(0.0035, 0.007))).mul(inside);
      const hudColor = hud.rgb.mul(hud.a).mul(1.35).add(twin.rgb.mul(twin.a).mul(0.045));

      // The inner side of the helmet: a dark seal, a metal ring, and the light lining. The eye cannot focus on them.
      const seal = vec3(0.012, 0.013, 0.015).add(smoothstep(0.012, 0.03, edge).mul(smoothstep(0.055, 0.03, edge)).mul(sunHit.mul(0.25).add(0.02)));
      const ringShape = smoothstep(0.045, 0.062, edge).mul(smoothstep(0.1, 0.075, edge));
      const bounce = day.mul(max(outward.y, 0).mul(0.1).add(0.035)).mul(this.ground.x.mul(1.4).add(0.3));
      const fold = p.x.mul(9).add(p.y.mul(5)).sin().mul(0.05).add(0.95);
      const depth = exp(max(edge.sub(0.09), 0).mul(-5.5));
      const lining = vec3(0.78, 0.79, 0.8).mul(sunHit.mul(0.85).add(bounce)).mul(depth).mul(fold).add(vec3(0.004, 0.009, 0.014).mul(depth));
      const ring = vec3(0.62, 0.64, 0.68).mul(sunHit.mul(1.1).add(bounce.mul(1.6)).add(0.012));
      const shell = mix(mix(seal, lining, smoothstep(0.075, 0.105, edge)), ring, ringShape);

      const shade = smoothstep(-0.16, 0.0, edge).mul(0.35).add(0.035).add(this.tint);
      const light = reflection.add(glare).add(frost).add(hudColor);
      const color = mix(shell, light, glass);
      const alpha = mix(float(1), float(1).sub(float(1).sub(shade).mul(float(1).sub(hud.a.mul(0.75)))), glass);
      return vec4(color.mul(gain), clamp(alpha, 0, 1));
    })();
  }

  /** Follows turns of the head with a short delay. */
  private moveWithHead(camera: Quaternion, dt: number): void {
    if (this.last && dt > 0) {
      const turn = this.last.clone().invert().multiply(camera);
      const sign = turn.w < 0 ? -1 : 1;
      const rate = (part: number) => Math.max(-3, Math.min(3, (2 * sign * part) / dt));
      const wanted = new Vector2(-rate(turn.y), rate(turn.x)).multiplyScalar(0.016);
      const steps = Math.ceil(dt / 0.008);
      for (let i = 0; i < steps; i++) {
        const h = dt / steps;
        this.swaySpeed.addScaledVector(wanted.clone().sub(this.sway).multiplyScalar(190).addScaledVector(this.swaySpeed, -20), h);
        this.sway.addScaledVector(this.swaySpeed, h);
      }
    }
    this.last = (this.last ?? new Quaternion()).copy(camera);
    this.shift.value.copy(this.sway);
  }

  private drawHud(ctx: GameContext, dt: number): void {
    this.wait -= dt;
    if (this.wait > 0) return;
    this.wait = DRAW_INTERVAL;
    const { state, renderer } = ctx;
    const data = visorData(state, ctx.bodies, state.time - this.started);
    const ratio = renderer.getPixelRatio();
    const key = `${JSON.stringify(data)}|${innerWidth}|${innerHeight}|${ratio}|${flagReady(data.country)}`;
    if (key === this.drawn) return;
    this.drawn = key;
    const width = Math.round(innerWidth * ratio);
    const height = Math.round(innerHeight * ratio);
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
      this.map.dispose();
      this.map = this.createMap();
      this.hudNode.value = this.map;
    }
    const g = this.canvas.getContext('2d')!;
    g.setTransform(ratio, 0, 0, ratio, 0, 0);
    drawVisorHud(g, innerWidth, innerHeight, data);
    this.map.needsUpdate = true;
  }

  private hidesSun(ctx: GameContext, sun: Vector3): boolean {
    const { state, ephemeris, bodies, cameraPosition } = ctx;
    if (!state.captain.sunlit) return true;
    const body = ephemeris.position(state.ship.referenceBody, state.time, new Vector3()).sub(cameraPosition);
    if (isOccluded(sun.clone().multiplyScalar(1e11), body, bodies[state.ship.referenceBody].radius * 0.99999)) return true;
    const axis = new Vector3(0, 1, 0).applyQuaternion(state.ship.orientation);
    const base = state.ship.position.clone().sub(cameraPosition);
    for (let y = VEHICLE_DIAMETER / 2; y < SHIP_HEIGHT; y += VEHICLE_DIAMETER / 3) {
      if (isOccluded(sun.clone().multiplyScalar(1e11), base.clone().addScaledVector(axis, y), VEHICLE_DIAMETER / 2)) return true;
    }
    return false;
  }

  update(ctx: GameContext, visible: boolean, dt: number): void {
    const { state, camera, ephemeris, bodies, cameraPosition } = ctx;
    const outside = state.phase === 'surface';
    if (outside && !this.outside) this.started = state.time;
    this.outside = outside;
    this.mesh.visible = visible;
    if (!visible) {
      this.last = null;
      this.wait = 0;
      return;
    }
    this.aspect.value = camera.aspect;
    this.squareness.value = squarenessFor(camera.aspect);
    this.tanFov.value = Math.tan((camera.fov * Math.PI) / 360);
    this.gain.value = 1 / Math.max(0.05, ctx.renderer.toneMappingExposure);
    this.toWorld.value.makeRotationFromQuaternion(camera.quaternion);
    this.moveWithHead(camera.quaternion, dt);

    const body = state.ship.referenceBody;
    this.up.value.copy(state.captain.position).sub(ephemeris.position(body, state.time, new Vector3())).normalize();
    const sun = ephemeris.position('sun', state.time, new Vector3()).sub(cameraPosition).normalize();
    const elevation = sun.dot(this.up.value);
    this.glare += (Number(!this.hidesSun(ctx, sun)) - this.glare) * Math.min(1, dt * 12);
    this.sunlight.value = this.glare;
    this.day.value = Math.min(1, Math.max(0, elevation * 3 + 0.12));
    this.sun.value.copy(sun).applyQuaternion(camera.quaternion.clone().invert());
    if (bodies[body].atmosphere) {
      this.ground.value.set(0.2, 0.22, 0.13);
      this.sky.value.set(0.16, 0.25, 0.4);
      this.tint.value = 0.3 * this.day.value;
    } else {
      this.ground.value.set(0.42, 0.41, 0.4);
      this.sky.value.set(0, 0, 0);
      this.tint.value = 0;
    }
    this.drawHud(ctx, dt);
  }
}
