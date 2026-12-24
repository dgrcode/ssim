import { Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { textRun, textWidth } from '../src/view/strokeFont';
import { formatElapsed, visorAreas } from '../src/view/visorHud';
import { rimAt, rimLine } from '../src/view/visorShape';
import { BODIES } from '../src/space/bodies';
import { keepOutsideCylinder } from '../src/view/clearance';
import { createState } from '../src/core/state';
import type { CrewMember } from '../src/core/types';
import { addMember, changeMember, createMember, MAX_CREW, removeMember } from '../src/view/crew';
import { formatClock, formatDistance, formatDuration, formatPressure, formatSpeed, formatTemperature } from '../src/view/format';
import { gamepadAxes, keyboardAxes, mergeAxes, stepTimeScale, TIME_SCALES } from '../src/view/mapping';
import { isOccluded, layoutLabels, projectMarker, spreadEdgeMarkers } from '../src/view/markers';
import { gasFormula } from '../src/view/readouts';
import { nextFocus } from '../src/view/nav';
import { shakeAngles, shakeStrength } from '../src/view/shake';
import { canFastTravel, selectShot, showsAutopilot } from '../src/view/shots';
import { launchUiHeight } from '../src/view/timeline';
import { arcPoint, eventAngle, spreadAngles, spreadLabels, timelineSpan } from '../src/view/timeline';

describe('format', () => {
  it('uses units that people know', () => {
    expect(formatSpeed(10)).toEqual({ value: '36', unit: 'km/h' });
    expect(formatTemperature(273.15)).toEqual({ value: '0', unit: '°C' });
    expect(formatPressure(101325)).toEqual({ value: '1.01', unit: 'bar' });
    expect(formatPressure(0).value).toBe('0');
    expect(formatDistance(500)).toEqual({ value: '500', unit: 'm' });
    expect(formatDistance(384400000)).toEqual({ value: '384,400', unit: 'km' });
    expect(formatDistance(1.5e11).value).toBe('150 million');
  });

  it('formats durations and the countdown clock', () => {
    expect(formatDuration(null)).toBe('—');
    expect(formatDuration(13)).toBe('13 s');
    expect(formatDuration(263000)).toBe('3 d 1 h');
    expect(formatDuration(3600)).toBe('1 h 0 min');
    expect(formatClock(-9.2)).toBe('T-00:10');
    expect(formatClock(155)).toBe('T+02:35');
  });
});

describe('marker projection', () => {
  const vp = { width: 1000, height: 500, fov: 90 };
  const insets = { left: 20, right: 20, top: 20, bottom: 20 };
  const camera = new Quaternion();

  it('puts a point in front on the screen', () => {
    expect(projectMarker(new Vector3(0, 0, -10), camera, vp, insets)).toMatchObject({ x: 500, y: 250, onScreen: true });
    expect(projectMarker(new Vector3(10, 0, -10), camera, vp, insets).x).toBeCloseTo(750);
  });

  it('puts an arrow on the edge for a point off screen or behind', () => {
    const right = projectMarker(new Vector3(100, 0, -1), camera, vp, insets);
    expect(right).toMatchObject({ x: 980, y: 250, onScreen: false, behind: false });
    const behindLeft = projectMarker(new Vector3(-5, 0, 10), camera, vp, insets);
    expect(behindLeft).toMatchObject({ behind: true, onScreen: false });
    expect(behindLeft.x).toBeLessThan(500);
    expect(behindLeft.y).toBeCloseTo(480);
    const straightBack = projectMarker(new Vector3(0, 0, 10), camera, vp, insets);
    expect(straightBack.y).toBeCloseTo(480);
  });

  it('points up to a high object in front, and down to a high object behind', () => {
    const up = new Vector3(0, 1, 0);
    const lookDown = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -1);
    for (const turn of [camera, lookDown]) {
      expect(projectMarker(new Vector3(0, 10, -6), turn, vp, insets, up).angle).toBeCloseTo(-Math.PI / 2);
      expect(projectMarker(new Vector3(0, 10, 6), turn, vp, insets, up).angle).toBeCloseTo(Math.PI / 2);
    }
  });

  it('moves the arrow without a jump while a person turns around', () => {
    let last: number | null = null;
    for (let turn = 0.9; turn < Math.PI; turn += 0.01) {
      const { angle } = projectMarker(new Vector3(Math.sin(turn), 0.8, -Math.cos(turn)), camera, vp, { ...insets, round: true });
      if (last !== null) expect(Math.abs(angle - last)).toBeLessThan(0.1);
      last = angle;
    }
  });

  it('turns with the camera', () => {
    const left = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI / 2);
    expect(projectMarker(new Vector3(-10, 0, 0), left, vp, insets)).toMatchObject({ onScreen: true, behind: false });
  });

  it('finds a body behind a planet', () => {
    const planet = new Vector3(0, 0, -100);
    expect(isOccluded(new Vector3(0, 0, -1000), planet, 10)).toBe(true);
    expect(isOccluded(new Vector3(0, 0, -50), planet, 10)).toBe(false);
    expect(isOccluded(new Vector3(500, 0, -1000), planet, 10)).toBe(false);
    expect(isOccluded(new Vector3(0, 0, 1000), planet, 10)).toBe(false);
  });

  it('keeps edge arrows apart', () => {
    const [a, b, c] = spreadEdgeMarkers([{ x: 20, y: 200 }, { x: 20, y: 210 }, { x: 500, y: 20 }], vp);
    expect(a).toEqual({ x: 20, y: 200 });
    expect(Math.abs(b!.y - a!.y)).toBeGreaterThanOrEqual(48);
    expect(b!.x).toBe(20);
    expect(c).toEqual({ x: 500, y: 20 });
  });

  it('keeps labels apart and away from blocked areas', () => {
    const requests = [0, 1, 2, 3, 4, 5].map((i) => ({ id: `${i}`, x: 500, y: 250, width: 80, height: 30 }));
    const blocked = [{ x: 520, y: 200, width: 200, height: 100 }];
    const rects = [...layoutLabels(requests, vp, 22, blocked).values()];
    expect(rects).toHaveLength(6);
    const all = [...rects, ...blocked];
    for (let i = 0; i < all.length; i++) {
      for (let j = i + 1; j < all.length; j++) {
        const [a, b] = [all[i]!, all[j]!];
        expect(a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height).toBe(false);
      }
    }
  });
});

describe('timeline', () => {
  it('puts the present at the top and the future on the right', () => {
    expect(eventAngle(5, 5, 100)).toBe(0);
    expect(eventAngle(50, 0, 100)).toBeGreaterThan(0);
    expect(eventAngle(-10, 0, 100)).toBeLessThan(0);
    expect(eventAngle(1000, 0, 100)).toBeCloseTo(Math.PI / 2);
    expect(timelineSpan([-10, 0, 540])).toBe(550);
    expect(arcPoint(0, 0, 10, 0)).toEqual({ x: 0, y: -10 });
  });
});

describe('timeline labels', () => {
  it('moves labels that share a line', () => {
    const points = [{ x: 0, y: 100 }, { x: 10, y: 105 }, { x: 20, y: 100 }];
    const placed = spreadLabels(points, [0, 0, 0]);
    for (let i = 0; i < placed.length; i++) {
      for (let j = i + 1; j < placed.length; j++) expect(Math.abs(placed[i]!.y - placed[j]!.y)).toBeGreaterThanOrEqual(15);
    }
  });
});

describe('timeline marks', () => {
  it('keeps marks apart and inside the arc', () => {
    const angles = spreadAngles([0, 0.05, 1.55, 1.57], 0.25, 1.34);
    for (let i = 1; i < angles.length; i++) expect(angles[i]! - angles[i - 1]!).toBeGreaterThanOrEqual(0.249);
    expect(Math.max(...angles)).toBeLessThanOrEqual(1.34);
  });
});

describe('camera clearance', () => {
  const axis = new Vector3(0, 1, 0);
  const clear = (camera: Vector3, target: Vector3) => keepOutsideCylinder(camera, target, new Vector3(), axis, 7, 56);

  it('stops the camera in front of the hull', () => {
    const camera = clear(new Vector3(0, 2, 0), new Vector3(12, 2, 0));
    expect(camera.x).toBeCloseTo(7);
  });

  it('pushes the camera out when the target is also inside', () => {
    expect(clear(new Vector3(1, 2, 0), new Vector3(5, 2, 0)).x).toBeCloseTo(7);
  });

  it('does not move a camera that is clear', () => {
    expect(clear(new Vector3(20, 2, 0), new Vector3(12, 2, 0)).x).toBe(20);
    expect(clear(new Vector3(0, 80, 0), new Vector3(12, 80, 0)).x).toBe(0);
  });
});

describe('fast travel', () => {
  it('applies only between planet systems', () => {
    expect(canFastTravel('moon', 'earth', BODIES)).toBe(false);
    expect(canFastTravel('earth', 'moon', BODIES)).toBe(false);
    expect(canFastTravel('sun', 'earth', BODIES)).toBe(true);
    expect(canFastTravel(null, 'earth', BODIES)).toBe(false);
  });
});

describe('input mapping', () => {
  it('maps keys and a gamepad', () => {
    expect(keyboardAxes(new Set(['KeyW', 'ArrowRight']))).toMatchObject({ moveForward: 1, moveX: 1 });
    const buttons = Array.from({ length: 16 }, () => ({ value: 0, pressed: false }));
    buttons[7] = { value: 0.5, pressed: true };
    const pad = gamepadAxes([0, -1, 0.05, 0.05], buttons);
    expect(pad).toMatchObject({ moveForward: 1, thrust: 0.5, lookX: 0, lookY: 0 });
    expect(mergeAxes(pad, keyboardAxes(new Set(['KeyW']))).moveForward).toBe(1);
  });

  it('steps through the time speeds', () => {
    expect(TIME_SCALES.at(-1)).toBe(3000);
    expect(stepTimeScale(1, 1)).toBe(10);
    expect(stepTimeScale(3000, 1)).toBe(3000);
    expect(stepTimeScale(1, -1)).toBe(1);
    expect(stepTimeScale(300, -1)).toBe(100);
  });

  it('moves the menu focus by position', () => {
    const boxes = [{ x: 0, y: 0, width: 10, height: 10 }, { x: 20, y: 0, width: 10, height: 10 }, { x: 0, y: 20, width: 10, height: 10 }];
    expect(nextFocus(boxes, 0, 'right')).toBe(1);
    expect(nextFocus(boxes, 0, 'down')).toBe(2);
    expect(nextFocus(boxes, 0, 'left')).toBe(0);
    expect(nextFocus(boxes, -1, 'left')).toBe(0);
  });
});

describe('gas formulas', () => {
  it('uses subscript digits', () => {
    expect(gasFormula('N2')).toBe('N₂');
    expect(gasFormula('CO2')).toBe('CO₂');
    expect(gasFormula('Ar')).toBe('Ar');
  });
});

describe('crew', () => {
  const captain = [createMember('adult-female', 'es', [])];

  it('has no baby as captain and at most 20 people', () => {
    expect(addMember([], 'baby', 'es')).toHaveLength(0);
    expect(changeMember(captain, captain[0]!.id, { type: 'baby' })[0]!.type).toBe('adult-female');
    let crew: CrewMember[] = captain;
    for (let i = 0; i < 40; i++) crew = addMember(crew, 'baby', 'es');
    expect(crew).toHaveLength(MAX_CREW);
    expect(new Set(crew.map((m) => m.name)).size).toBe(MAX_CREW);
    expect(new Set(crew.map((m) => m.id)).size).toBe(MAX_CREW);
  });

  it('removes any person, and gives the crew a new captain if necessary', () => {
    const baby = addMember(captain, 'baby', 'es');
    expect(removeMember(baby, captain[0]!.id)).toBe(baby);
    const three = addMember(baby, 'kid-male', 'es');
    expect(removeMember(three, captain[0]!.id).map((m) => m.type)).toEqual(['kid-male', 'baby']);
    expect(removeMember(three, three[1]!.id).map((m) => m.type)).toEqual(['adult-female', 'kid-male']);
  });

  it('keeps a typed name when the type changes, and keeps the captain', () => {
    const named = changeMember(captain, captain[0]!.id, { name: 'Zed' });
    expect(changeMember(named, captain[0]!.id, { type: 'kid-male' })[0]!.name).toBe('Zed');
    expect(removeMember(captain, captain[0]!.id)).toHaveLength(1);
  });
});

describe('flight signs', () => {
  const state = createState(0);
  state.ship.landedOn = null;
  state.phase = 'space';

  it('shows the autopilot sign only in flight under automatic control', () => {
    for (const [autopilot, shown] of [['ascent', true], ['transfer', true], ['orbit', true], ['landing', true], ['hold', true], ['manual', false], ['coast', false]] as const) {
      expect(showsAutopilot({ phase: 'space', ship: { ...state.ship, autopilot } })).toBe(shown);
    }
    expect(showsAutopilot({ phase: 'landed', ship: { ...state.ship, autopilot: 'hold', landedOn: 'earth' } })).toBe(false);
    expect(showsAutopilot({ phase: 'surface', ship: { ...state.ship, autopilot: 'hold' } })).toBe(false);
  });

  it('selects the special camera views', () => {
    const launch = { events: [{ id: 'separation' as const, time: 160, needsPlayer: true, done: false }], clock: 20, waitingFor: null };
    const environment = { ...state.environment, altitude: 100 };
    const booster = { ...state.booster, attached: true };
    const shot = (rise: number, over: Partial<Parameters<typeof selectShot>[0]> = {}) => selectShot({ phase: 'ascent', launch, environment, booster, ...over }, rise);
    expect(shot(0, { phase: 'launchpad' })).toBe('pad');
    expect([shot(0), shot(30), shot(200), shot(800)]).toEqual(['pad', 'engine', 'aerial', 'chase']);
    expect(shot(30, { booster: { ...booster, attached: false } })).toBe('track');
    expect(shot(30, { launch: { ...launch, waitingFor: 'separation' } })).toBe('separation');
    expect(shot(0, { phase: 'landing' })).toBe('landing');
    expect(shot(0, { phase: 'landing', environment: { ...environment, altitude: 5000 } })).toBe(null);
    expect(shot(0, { phase: 'space' })).toBe(null);
  });

  it('shakes less with distance and not without thrust', () => {
    expect(shakeStrength(0, 10)).toBe(0);
    expect(shakeStrength(1, 0)).toBe(1);
    expect(shakeStrength(1, 300)).toBeCloseTo(0.5);
    expect(Math.abs(shakeAngles(1.234, 1, 55).pitch)).toBeLessThanOrEqual(0.006);
  });

  it('keeps the launch interface low', () => {
    for (const [width, height] of [[1280, 720], [390, 760], [760, 360]] as const) {
      expect(launchUiHeight(width, height)).toBeLessThanOrEqual(height * 0.41);
    }
  });
});

describe('helmet projection', () => {
  it('keeps a rim line at a constant distance from the outline', () => {
    const [outline, line] = [rimLine(1280, 720, 0), rimLine(1280, 720, 40)];
    for (const point of line.slice(20, -20)) {
      expect(Math.min(...outline.map((o) => Math.hypot(o.x - point.x, o.y - point.y)))).toBeCloseTo(40, 0);
    }
    expect(rimAt(line, 100).x).toBeLessThan(rimAt(line, 300).x);
  });

  it('gives each letter a different shape, except the ones that people read from the context', () => {
    const letters = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'];
    expect(new Set(letters.map((letter) => textRun(letter).path)).size).toBe(letters.length);
  });

  it('has all characters of the readings, and reports the others', () => {
    expect(textRun('−1,234.5 °C < 0.001 bar 3 billion km/h ×3,000 N₂ 78% 1.2 AU').missing).toEqual([]);
    expect(textRun('Aé').missing.map(({ char }) => char)).toEqual(['é']);
  });

  it('measures the text in proportion to its size', () => {
    expect(textWidth('EARTH', 12)).toBeCloseTo(2 * textWidth('EARTH', 6));
    expect(textWidth('', 12)).toBe(0);
  });

  it('formats the time outside', () => {
    expect([formatElapsed(0), formatElapsed(3725.9), formatElapsed(360000)]).toEqual(['00:00:00', '01:02:05', '100:00:00']);
  });

  it('keeps space for marks between the data in a wide window, and below the data in a narrow one', () => {
    expect(visorAreas(390, 844)[0]!.height).toBeLessThan(844 / 3);
    for (const [width, height] of [[1280, 720], [2560, 1300], [844, 390]] as const) {
      const [left, right] = visorAreas(width, height);
      expect(left!.x).toBe(0);
      expect(right!.x - left!.width).toBeGreaterThan(width * 0.08);
    }
  });
});
