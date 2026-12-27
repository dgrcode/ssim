import type { Appearance } from './appearance';
import type { PerspectiveCamera, Quaternion, Scene, Vector3 } from 'three';
import type { WebGPURenderer } from 'three/webgpu';

/** The bodies in the current build. Add an id here and an entry in `src/space/bodies.ts` to add a body. */
export type BodyId = 'sun' | 'earth' | 'moon' | 'mars' | 'mercury' | 'venus' | 'jupiter' | 'saturn' | 'uranus' | 'neptune' | 'pluto'
  | 'phobos' | 'deimos' | 'io' | 'europa' | 'ganymede' | 'callisto' | 'mimas' | 'enceladus' | 'tethys' | 'dione' | 'rhea' | 'titan' | 'iapetus'
  | 'miranda' | 'ariel' | 'umbriel' | 'titania' | 'oberon' | 'triton' | 'charon';

/** The physical data of a body, in SI units. */
export interface BodyData {
  id: BodyId;
  name: string;
  kind: 'star' | 'planet' | 'moon';
  /** The body that this body orbits. `null` for the Sun. */
  parent: BodyId | null;
  /** Mean radius in m. The game treats each body as a sphere. */
  radius: number;
  /** Gravitational parameter in m³/s². */
  mu: number;
  hasSolidSurface: boolean;
  /** `null` means that the body has no significant atmosphere. */
  atmosphere: AtmosphereData | null;
  /** Mean surface temperature in K. */
  surfaceTemperature: number;
  /** For a body without an atmosphere: the temperatures in K at which the alert levels start, in place of the usual limits. */
  temperatureLimits?: readonly [number, number, number];
}

export interface AtmosphereData {
  /** Pressure at the surface in Pa. */
  surfacePressure: number;
  /** Density at the surface in kg/m³. */
  surfaceDensity: number;
  /** Scale height in m. */
  scaleHeight: number;
  /** Altitude in m above which the game treats the space as a vacuum. */
  top: number;
  /** Main gases, largest fraction first. */
  composition: { gas: string; fraction: number }[];
  hazard: 'breathable' | 'unbreathable' | 'toxic' | 'corrosive';
  /** Measured values that replace the exponential model. The altitudes increase. */
  profile?: readonly AtmosphereLevel[];
  /** The temperatures in K at which the alert levels start, in place of the usual limits. */
  temperatureLimits?: readonly [number, number, number];
}

/** The altitude in m, the pressure in Pa, the density in kg/m³, and the temperature in K at one level of an atmosphere. */
export type AtmosphereLevel = readonly [altitude: number, pressure: number, density: number, temperature: number];

/**
 * Positions, velocities, and orientations of the bodies.
 *
 * World frame: inertial, origin at the center of the Sun, m and s. +Y is ecliptic north. +X points to the vernal equinox.
 * Body-fixed frame: +Y is the north pole, latitude 0 longitude 0 is at +X, and longitude 90° east is at -Z. This matches the UV layout of `SphereGeometry`.
 * `time` is seconds since J2000 (2000-01-01T12:00:00).
 */
export interface Ephemeris {
  position(id: BodyId, time: number, out: Vector3): Vector3;
  velocity(id: BodyId, time: number, out: Vector3): Vector3;
  /** The rotation from the body-fixed frame to the world frame. */
  orientation(id: BodyId, time: number, out: Quaternion): Quaternion;
}

/**
 * - `crew`: the player selects the crew.
 * - `boarding`: the cinematic of the crew on the bridge.
 * - `launchpad`: the ship is on the pad and the launch timeline runs until ignition.
 * - `ascent`: from ignition to orbit.
 * - `space`: orbit, travel, and manual flight.
 * - `landing`: from the landing command to touchdown.
 * - `landed`: the ship is on a surface with the crew inside.
 * - `surface`: the captain walks outside.
 */
export type GamePhase = 'crew' | 'boarding' | 'launchpad' | 'ascent' | 'space' | 'landing' | 'landed' | 'surface';

export type ViewMode = 'third-person' | 'first-person' | 'cinematic';

/** `coast` means that no engine or guidance acts on the ship. */
export type AutopilotMode = 'coast' | 'manual' | 'ascent' | 'transfer' | 'orbit' | 'landing' | 'hold';

/** A rigid object in the world frame. Local +Y points to the nose. The local origin is the center of the engine end. */
export interface RigidState {
  position: Vector3;
  velocity: Vector3;
  orientation: Quaternion;
  /** Engine output from 0 to 1. */
  throttle: number;
}

export interface ShipState extends RigidState {
  autopilot: AutopilotMode;
  /** The body whose surface supports the ship. `null` in flight. */
  landedOn: BodyId | null;
  /** The body with the strongest gravitational influence on the ship. */
  referenceBody: BodyId;
  /** True when the safety system stopped the ship before an impact or a crush depth. */
  crashIndicator: boolean;
  /** From 0 (normal flight) to 1 (full fast travel speed). */
  fastTravel: number;
  /** The torque of the gas thrusters in local axes. The length is the power, from 0 to 1. */
  thrusters: Vector3;
}

export interface BoosterState extends RigidState {
  attached: boolean;
  /** Remaining fuel from 0 to 1. */
  fuel: number;
  landed: boolean;
  /** True when the boostback burn runs at full power, and after it, also on the ground. */
  returning: boolean;
  /** The air density in kg/m³ at the booster. */
  density: number;
  /** The torque of the gas thrusters in local axes. The length is the power, from 0 to 1. */
  thrusters: Vector3;
}

/** The reason why the game holds the time multiplier below the selected value. */
export type TimeLimitReason = 'launch' | 'separation' | 'booster' | 'orbit' | 'arrival' | 'surface' | 'manual' | 'landing';

export type AlertLevel = 'normal' | 'warning' | 'critical' | 'failure';

/** The readings that the ship or the suit shows. */
export interface EnvironmentReading {
  /** Altitude in m above `referenceBody`. */
  altitude: number;
  /** Speed in m/s relative to the surface in an atmosphere or on the ground, and to the center of `referenceBody` in space. */
  speed: number;
  /** Local gravity in m/s². */
  gravity: number;
  /** External pressure in Pa. */
  pressure: number;
  /** External density in kg/m³. */
  density: number;
  /** External temperature in K, with the effect of speed through the atmosphere. */
  temperature: number;
  atmosphere: AtmosphereData | null;
  alerts: { pressure: AlertLevel; temperature: AlertLevel; aerodynamic: AlertLevel; atmosphere: AlertLevel };
  /** Distance in m from the ship to the surface of the target. `null` without a target. */
  targetDistance: number | null;
  /** Game seconds until arrival. `null` if no arrival is predicted. */
  arrivalTime: number | null;
  /** Seconds that a radio signal needs to reach Earth. */
  radioDelay: number;
}

export type PersonType = 'adult-male' | 'adult-female' | 'teen-male' | 'teen-female' | 'kid-male' | 'kid-female' | 'baby';

export interface CrewMember {
  id: string;
  type: PersonType;
  name: string;
  /** ISO 3166-1 alpha-2 code in lower case. */
  country: string;
  appearance: Appearance;
}

/** The walking state of the captain, in the world frame. `velocity` includes the motion of the ground. Local +Y is up and local -Z is forward. The origin is between the feet. */
export interface CaptainState {
  position: Vector3;
  velocity: Vector3;
  orientation: Quaternion;
  /** Angle in rad. Positive values look up. */
  lookPitch: number;
  grounded: boolean;
  /** `near`: the captain can get on the quad. `null`: there is no quad in reach. */
  quad: 'near' | 'driving' | null;
  /** `ready`: the captain can start the jetpack. `landing`: the jetpack goes down and lands. `null`: the captain cannot fly now. */
  jetpack: 'ready' | 'flying' | 'landing' | null;
  /** The output of the jets of the jetpack, from 0 to 1. */
  jets: number;
  /** The height in m above the ground below the captain. */
  height: number;
  /** False when the night or a hill hides the Sun from the captain. */
  sunlit: boolean;
}

export type LaunchEventId = 'countdown' | 'ignition' | 'separation' | 'booster-landing' | 'orbit';

export interface LaunchState {
  events: { id: LaunchEventId; time: number; needsPlayer: boolean; done: boolean }[];
  /** Seconds relative to ignition. The clock stops at an event that waits for the player. */
  clock: number;
  waitingFor: LaunchEventId | null;
}

/** What the crew selection shows in 3D. */
export interface CrewStage {
  people: CrewMember[];
  /** The id of the captain, or `null` when the people are not a crew. */
  captain: string | null;
  /** The id of the only visible person, or `null` for all people. */
  focus: string | null;
  /** True to show the face of the person in `focus`, and not the full body. */
  closeUp: boolean;
  /** The position of the camera around the people: angles in rad, and a factor for the distance. */
  orbit: { yaw: number; pitch: number; zoom: number };
  /** The part of the window without panels. The values are from 0 to 1, from the top left corner. */
  free: { x: number; y: number; width: number; height: number };
}

export interface GameState {
  /** Seconds since J2000. */
  time: number;
  /** The multiplier in use. It moves gradually to `timeScaleTarget`, and the flight module can hold it lower. */
  timeScale: number;
  /** The multiplier that the player selected. */
  timeScaleTarget: number;
  /** `null` when the game can use the selected multiplier. */
  timeLimitReason: TimeLimitReason | null;
  phase: GamePhase;
  view: ViewMode;
  /** True in the photo mode. The time stands still, and only the camera moves. */
  photo: boolean;
  target: BodyId | null;
  ship: ShipState;
  booster: BoosterState;
  captain: CaptainState;
  /** The first member is the captain. */
  crew: CrewMember[];
  crewStage: CrewStage;
  launch: LaunchState;
  environment: EnvironmentReading;
}

/** Analog values are from -1 to 1. */
export interface ControlInput {
  pitch: number;
  yaw: number;
  roll: number;
  /** From 0 to 1. */
  thrust: number;
  moveX: number;
  moveForward: number;
  lookX: number;
  lookY: number;
  /** A jump on foot, the brake on the quad, and a climb with the jetpack. */
  jump: boolean;
}

export type StepSurface = 'grass' | 'regolith' | 'metal';

/** One contact of a foot with the ground. */
export interface Footstep {
  surface: StepSurface;
  /** The distance in m from the camera to the person. */
  distance: number;
  /** The height of the person in m. A small person makes a lighter sound. */
  height: number;
  /** The position in the picture: -1 is left and 1 is right. */
  pan: number;
}

/** The requests and the events that modules send to each other. */
export interface Commands {
  /** The main button. Its effect depends on the phase and on `launch.waitingFor`. */
  action: void;
  crewReady: { crew: CrewMember[] };
  boardingDone: void;
  footstep: Footstep;
  ignite: void;
  separate: void;
  setTarget: { body: BodyId | null };
  land: void;
  takeOff: void;
  exitShip: void;
  /** Selects where the captain starts the next walk, in m to the east and to the south of the site. Only the debug starts use it. */
  placeCaptain: { x: number; z: number };
  enterShip: void;
  /** Gets on or off the quad. */
  toggleQuad: void;
  /** Starts the jetpack, or lands with it. */
  toggleJetpack: void;
  setTimeScale: { scale: number };
  toggleFastTravel: void;
  toggleView: void;
  /** The player takes a photo. */
  takePhoto: void;
  /** Moves the sunlight for the next picture to a point of the disc of the Sun. The disc has the radius 1, and 0, 0 is its center. */
  sampleSun: { x: number; y: number };
}

export type Quality = 'low' | 'medium' | 'high';

export interface CommandBus {
  send<K extends keyof Commands>(name: K, ...payload: Commands[K] extends void ? [] : [Commands[K]]): void;
  on<K extends keyof Commands>(name: K, handler: (payload: Commands[K]) => void): () => void;
}

export interface GameContext {
  /** The height in m of a world point above the visible ground of the site where the captain walks, or `null` at other times. */
  groundClearance: ((point: Vector3) => number) | null;
  state: GameState;
  input: ControlInput;
  bus: CommandBus;
  bodies: Record<BodyId, BodyData>;
  ephemeris: Ephemeris;
  scene: Scene;
  /** The camera stays at the render origin. Set `cameraPosition` to move it, and set `camera.quaternion` to turn it. */
  camera: PerspectiveCamera;
  /** The camera position in the world frame. */
  cameraPosition: Vector3;
  renderer: WebGPURenderer;
  /** Draws the frame in place of the usual picture of `scene`. `null` means the usual picture. */
  draw: (() => void) | null;
  /** The parent element for DOM interfaces. */
  ui: HTMLElement;
  quality: Quality;
  /** Converts a world position to a render position relative to the camera. */
  toRender(world: Vector3, out: Vector3): Vector3;
}

export interface FrameTime {
  /** Real seconds since the last frame, at most 0.1. */
  real: number;
  /** Game seconds since the last frame. */
  game: number;
}

export interface GameModule {
  /** The step of the loading screen for `init`. `share` is the part of the full loading time, from 0 to 1. */
  loading?: { label: string; share: number };
  /** What the module gets in the photo mode. `skip`: no updates. `live`: the real seconds go on. The default is updates with zero seconds. */
  inPhoto?: 'skip' | 'live';
  /** `report` tells the loading screen which part of `init` is complete, from 0 to 1. */
  init(ctx: GameContext, report?: (part: number) => void): void | Promise<void>;
  update(ctx: GameContext, dt: FrameTime): void;
  /** Runs after `update` of all modules. Here the camera and all positions belong to the same moment. */
  lateUpdate?(ctx: GameContext): void;
}
