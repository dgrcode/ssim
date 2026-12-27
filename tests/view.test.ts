import { Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { textRun, textWidth } from '../src/view/strokeFont';
import { formatElapsed, TEMPERATURE_SCALE, visorAreas } from '../src/view/visorHud';
import { BODY_ICONS } from '../src/view/hud';
import { icon } from '../src/view/icons';
import { COLORS } from '../src/view/orbitMap';
import { rimAt, rimLine } from '../src/view/visorShape';
import { BODIES } from '../src/space/bodies';
import { keepOutsideCylinder } from '../src/view/clearance';
import { createState } from '../src/core/state';
import type { BodyData, BodyId, PersonType } from '../src/core/types';
import { addCrew, assign, captainOf, changeAstronaut, defaultRoster, deleteAstronaut, deleteCrew, makeCaptain, MAX_CREW, parseRoster, peopleOf, recruit, unassign, type Roster } from '../src/view/roster';
import { existsSync } from 'node:fs';
import { COUNTRIES, countriesFrom } from '../src/view/countries';
import { countryFrom } from '../src/view/homeCountry';
import { formatClock, formatDistance, formatDuration, formatGravity, formatPressure, formatSpeed, formatTemperature } from '../src/view/format';
import { isHeldOrbit, orbitOf } from '../src/view/orbit';
import { gamepadAxes, keyboardAxes, mergeAxes, stepTimeScale, TIME_SCALES, timeStepKey } from '../src/view/mapping';
import { ARROW_GAP, isOccluded, layoutLabels, placeArrows, projectMarker, type LabelMemory, type Rect } from '../src/view/markers';
import { gasFormula } from '../src/view/readouts';
import { nextFocus } from '../src/view/nav';
import { cabinShake, outsideShake, shakeAngles } from '../src/view/shake';
import { canFastTravel, selectShot, showsAutopilot } from '../src/view/shots';
import { bodySystems, openSystem, systemOf } from '../src/view/targets';
import { canHaveMark, chooseMarks, importantMarks } from '../src/view/markRank';
import { outline, projectLocal, runningEngines } from '../src/view/gauges';
import { arcPoint, eventAngle, flatArc, panelLayout, placeLabels, spreadAngles, timelineSpan } from '../src/view/timeline';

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
    const [a, b, c] = placeArrows([{ x: 20, y: 200 }, { x: 20, y: 210 }, { x: 500, y: 20 }], vp);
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
    expect(overlapping([...rects, ...blocked], rects.length)).toBe(0);
  });

  it('moves an edge arrow out of a blocked area', () => {
    const panel = { x: 0, y: 400, width: 1000, height: 100 };
    const [arrow] = placeArrows([{ x: 500, y: 460 }], vp, [panel]);
    expect(arrow!.x).toBe(500);
    expect(arrow!.y).toBeLessThan(panel.y);
  });

  it('leaves out a label that has no free position', () => {
    const request = { id: 'a', x: 500, y: 250, width: 80, height: 30 };
    expect(layoutLabels([request], vp, 22, [{ x: 0, y: 0, width: 1000, height: 500 }]).size).toBe(0);
  });

  it('keeps the offset of a label until a different position is much better', () => {
    const memory: LabelMemory = new Map();
    const request = (x: number) => [{ id: 'a', x, y: 250, width: 80, height: 30 }];
    const offset = (x: number, blocked: readonly Rect[]) => layoutLabels(request(x), vp, 22, blocked, memory).get('a')!.x - x;
    expect(offset(500, [{ x: 520, y: 200, width: 100, height: 100 }])).toBe(-102);
    expect(offset(499, [])).toBe(-102);
  });

  it('moves a label that cannot stay as little as possible', () => {
    const memory: LabelMemory = new Map();
    const request = [{ id: 'a', x: 500, y: 250, width: 80, height: 30 }];
    const before = layoutLabels(request, vp, 22, [], memory).get('a')!;
    const after = layoutLabels(request, vp, 22, [{ x: 560, y: 200, width: 40, height: 100 }], memory).get('a')!;
    expect(after).toEqual({ ...before, x: 480 });
  });
});

/** The number of pairs that overlap, where the first rectangle of a pair is one of the first `count`. */
function overlapping(rects: readonly Rect[], count: number): number {
  let pairs = 0;
  for (let i = 0; i < count; i++) {
    for (let j = i + 1; j < rects.length; j++) {
      const [a, b] = [rects[i]!, rects[j]!];
      if (a.x < b.x + b.width - 1e-6 && b.x < a.x + a.width - 1e-6 && a.y < b.y + b.height - 1e-6 && b.y < a.y + a.height - 1e-6) pairs++;
    }
  }
  return pairs;
}

describe('marks of ten bodies', () => {
  let seed = 1;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;

  it.each([[1280, 720], [1920, 1080], [390, 844]])('never overlap each other or the interface at %d × %d', (width, height) => {
    const size = { width, height, fov: 55 };
    const narrow = width < 720;
    const column = narrow ? 170 : 270;
    const blocked = [
      { x: 0, y: 0, width: column, height: 190 },
      { x: width - column, y: 0, width: column, height: 190 },
      { x: width - 180, y: 200, width: 168, height: 220 },
      { x: 14, y: 150, width: 150, height: 28 },
      { x: 0, y: height - 190, width, height: 190 },
    ];
    for (let turn = 0; turn < 200; turn++) {
      const places = Array.from({ length: 10 }, () => projectMarker(
        new Vector3(random() - 0.5, random() - 0.5, random() - 0.5), new Quaternion(), size, { left: 28, right: 28, top: 90, bottom: 130 }));
      const edge = places.filter((p) => !p.onScreen);
      const arrows = placeArrows(edge, size, blocked);
      arrows.forEach((position, i) => Object.assign(edge[i]!, position));
      const rings = places.map((p) => ({ x: p.x - 14, y: p.y - 14, width: 28, height: 28 }));
      const requests = places.map((p, i) => ({ id: `${i}`, x: p.x, y: p.y, width: 100, height: 34 }));
      const labels = [...layoutLabels(requests, size, 22, [...blocked, ...rings]).values()];
      expect(overlapping([...labels, ...blocked, ...rings], labels.length)).toBe(0);
      expect(labels.length).toBeGreaterThanOrEqual(narrow ? 8 : 10);
      for (const label of labels) {
        expect(label.x >= 0 && label.y >= 0 && label.x + label.width <= width && label.y + label.height <= height).toBe(true);
      }
      arrows.forEach((a, i) => {
        for (const b of arrows.slice(i + 1)) expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(ARROW_GAP - 1e-6);
      });
    }
  });

  it('do not jump while the camera turns slowly', () => {
    const size = { width: 1280, height: 720, fov: 55 };
    const bodies = Array.from({ length: 10 }, () => new Vector3(random() - 0.5, (random() - 0.5) * 0.3, -0.6));
    const blocked = [{ x: 500, y: 250, width: 280, height: 200 }];
    const memory: LabelMemory = new Map();
    const last = new Map<string, { dx: number; dy: number }>();
    let jumps = 0;
    for (let step = 0; step < 300; step++) {
      const turned = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), step * 0.001);
      const requests = bodies.map((body, i) => ({ ...projectMarker(body, turned, size, { left: 28, right: 28, top: 90, bottom: 130 }), id: `${i}`, width: 100, height: 34 }))
        .filter((r) => r.onScreen);
      const rects = layoutLabels(requests, size, 22, blocked, memory);
      for (const { id, x, y } of requests) {
        const rect = rects.get(id);
        if (!rect) continue;
        const now = { dx: rect.x - x, dy: rect.y - y };
        const before = last.get(id);
        if (before && Math.hypot(now.dx - before.dx, now.dy - before.dy) > 20) jumps++;
        last.set(id, now);
      }
    }
    expect(jumps).toBeLessThanOrEqual(10);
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

  it('moves the ignition mark with an almost constant speed during the countdown', () => {
    const times = [-10, 0, 150, 440, 500];
    const at = (clock: number) => spreadAngles(times.map((time) => eventAngle(time, clock, timelineSpan(times))), 0.13, Math.PI / 2)[1]!;
    const steps = Array.from({ length: 20 }, (_, i) => at(-10 + i) - at(-9 + i));
    expect(Math.min(...steps)).toBeGreaterThan(0);
    expect(Math.max(...steps) / Math.min(...steps)).toBeLessThan(1.15);
  });

  it('keeps the marks apart and in order at all times', () => {
    const times = [-10, 0, 150, 440, 500];
    for (let clock = -10; clock <= 520; clock += 2) {
      const angles = spreadAngles(times.map((time) => eventAngle(time, clock, timelineSpan(times))), 0.13, Math.PI / 2);
      angles.forEach((angle, i) => {
        expect(Math.abs(angle)).toBeLessThanOrEqual(Math.PI / 2 + 1e-9);
        if (i) expect(angle - angles[i - 1]!).toBeGreaterThan(0.13 - 1e-9);
      });
    }
  });
});

describe('timeline labels', () => {
  it('keeps labels apart and out of the clock', () => {
    const marks = [260, 300, 340, 380, 420, 640].map((x) => ({ x, y: 40 }));
    const placed = placeLabels(marks, 90, 350, 60);
    placed.forEach((a, i) => {
      for (const b of placed.slice(i + 1)) expect(Math.abs(a.x - b.x) >= 90 || Math.abs(a.y - b.y) >= 12).toBe(true);
      if (Math.abs(a.x - 350) <= 60) expect(a.y).toBeLessThan(40);
    });
  });

  it('puts the ends of the flat arc at the given rise', () => {
    const { cx, cy, radius, reach } = flatArc(600, 40, 30);
    expect(arcPoint(cx, cy, radius, 0)).toEqual({ x: 300, y: 30 });
    const end = arcPoint(cx, cy, radius, reach);
    expect(end.x).toBeCloseTo(600);
    expect(end.y).toBeCloseTo(70);
  });
});

describe('launch gauges', () => {
  it('starts the inner engines first', () => {
    expect([0, 0.2, 0.5, 1].map((throttle) => runningEngines(33, throttle))).toEqual([0, 13, 33, 33]);
  });

  it('shows up at the top, east on the right, and north behind the horizon line', () => {
    expect(projectLocal(0, 1, 0).y).toBeGreaterThan(0.9);
    expect(projectLocal(1, 0, 0).x).toBeGreaterThan(0.85);
    expect(projectLocal(0, 0, 1).near).toBeLessThan(0);
  });

  it('finds the outline of points', () => {
    expect(outline([[0, 0], [2, 0], [1, 1], [2, 2], [0, 2], [1, 0]])).toHaveLength(4);
  });

  it('leaves space for the events and the buttons between the instruments', () => {
    for (const [width, height] of [[1920, 1080], [1280, 720], [900, 700], [844, 390], [700, 380]] as const) {
      const { span, gauge } = panelLayout(width, height, true);
      expect(span + 2 * gauge + 42).toBeLessThan(width / 2);
      expect(span).toBeGreaterThan(150);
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
    expect(timeStepKey({ key: '.', code: 'Period', shiftKey: false })).toBe(1);
    expect(timeStepKey({ key: ';', code: 'Comma', shiftKey: true })).toBe(-1);
    expect(timeStepKey({ key: ';', code: 'Semicolon', shiftKey: false })).toBe(null);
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

describe('roster', () => {
  const start = defaultRoster();
  const crewOf = (roster: Roster, id = 'crew-1') => peopleOf(roster, roster.crews.find((c) => c.id === id)!);
  const add = (roster: Roster, type: PersonType) => {
    const next = recruit(roster, 'es');
    const { id } = next.astronauts.at(-1)!;
    return assign(changeAstronaut(next, id, { type }), 'crew-1', id);
  };

  it('has any number of astronauts with different ids, and at most 20 people in a crew', () => {
    let roster = start;
    for (let i = 0; i < 150; i++) roster = add(roster, 'adult-male');
    expect(new Set(roster.astronauts.map((a) => a.id)).size).toBe(151);
    expect(crewOf(roster)).toHaveLength(MAX_CREW);
    expect(parseRoster(JSON.stringify(roster))!.astronauts).toHaveLength(151);
  });

  it('puts the captain first, and never a baby', () => {
    const three = add(add(start, 'baby'), 'adult-male');
    const [first, baby, adult] = three.astronauts.map((a) => a.id) as [string, string, string];
    const types = (roster: Roster) => crewOf(roster).map((m) => m.type);
    expect(types(three)).toEqual(['kid-male', 'baby', 'adult-male']);
    expect(types(unassign(three, 'crew-1', first))).toEqual(['adult-male', 'baby']);
    expect(types(makeCaptain(three, 'crew-1', adult))[0]).toBe('adult-male');
    expect(makeCaptain(three, 'crew-1', baby)).toBe(three);
    expect(captainOf(crewOf(unassign(unassign(three, 'crew-1', first), 'crew-1', adult)))).toBeNull();
    expect(captainOf(crewOf(addCrew(three), 'crew-2'))).toBeNull();
  });

  it('shares the astronauts between the crews, each with its own captain', () => {
    const one = add(start, 'adult-male');
    const id = one.astronauts[1]!.id;
    const two = makeCaptain(addCrew(one, one.crews[0]!.members), 'crew-2', id);
    const names = (roster: Roster, crew: string) => crewOf(roster, crew).map((m) => m.name);
    const changed = changeAstronaut(two, id, { name: 'Zed' });
    expect(names(changed, 'crew-1')).toEqual(['Alex', 'Zed']);
    expect(names(changed, 'crew-2')).toEqual(['Zed', 'Alex']);
    const removed = unassign(changed, 'crew-2', id);
    expect(removed.astronauts).toHaveLength(2);
    expect(names(removed, 'crew-1')).toEqual(['Alex', 'Zed']);
    expect(deleteAstronaut(changed, id).crews.map((c) => c.members.length)).toEqual([1, 1]);
  });

  it('never uses a crew id twice', () => {
    const roster = addCrew(deleteCrew(addCrew(addCrew(start)), 'crew-2'));
    expect(new Set(roster.crews.map((c) => c.id)).size).toBe(3);
    expect(deleteCrew(start, 'crew-1').crews).toEqual([]);
  });

  it('reads what it saved, and repairs or refuses other data', () => {
    const roster = addCrew(add(start, 'teen-male'), start.crews[0]!.members);
    expect(parseRoster(JSON.stringify(roster))).toEqual(roster);
    expect(parseRoster(JSON.stringify({ version: 1, astronauts: [], crews: [] }))).toEqual({ version: 1, astronauts: [], crews: [] });
    expect(parseRoster('')).toBeNull();
    expect(parseRoster('{"version":1}')).toBeNull();
    const damaged = { ...roster, astronauts: [{ id: 'a-1', type: 'robot', name: 5, country: '"><b>', appearance: { skin: 'green' } }, { id: '"><b>' }] };
    expect(parseRoster(JSON.stringify(damaged))!.astronauts).toEqual([{ id: 'a-1', type: 'adult-female', name: '', country: 'es', appearance: { hairStyle: 'short', hairColor: 'black', facialHair: 'none', skin: 'light', eyes: 'brown' } }]);
  });

  it('reads the missions of older data as crews', () => {
    const { astronauts } = add(start, 'teen-male');
    const ids = astronauts.map((a) => a.id).reverse();
    const old = { version: 1, astronauts, missions: [{ id: 'mission-1', name: 'Moon base', crew: ids }], current: 'mission-1' };
    expect(parseRoster(JSON.stringify(old))!.crews).toEqual([{ id: 'mission-1', name: 'Moon base', members: ids }]);
  });
});

describe('home country', () => {
  it('prefers the time zone to the language', () => {
    expect(countryFrom('Europe/Madrid', ['en-US'])).toBe('es');
    expect(countryFrom('America/Argentina/Cordoba', ['es-ES'])).toBe('ar');
    expect(countryFrom('Asia/Calcutta', ['en-GB'])).toBe('in');
    expect(countryFrom('Asia/Kolkata', ['en-GB'])).toBe('in');
  });

  it('uses the first language with a known region when the time zone does not help', () => {
    expect(countryFrom('UTC', ['en', 'es-419', 'fr-CA', 'en-US'])).toBe('ca');
    expect(countryFrom(undefined, ['zh-Hans-CN'])).toBe('cn');
    expect(countryFrom('America/Nuuk', ['da', 'es-419'])).toBeNull();
    expect(countryFrom('', [])).toBeNull();
  });

  it('knows a time zone of each country', () => {
    const zones = Intl.supportedValuesOf('timeZone');
    const found = new Set(zones.map((zone) => countryFrom(zone, [])));
    expect(COUNTRIES.map(([code]) => code).filter((code) => !found.has(code))).toEqual(['xk']);
    expect(countryFrom('Europe/Belgrade', ['sr-RS'])).toBe('rs');
    expect(countryFrom('Europe/Belgrade', ['en-US', 'sq-XK'])).toBe('xk');
  });

  it('has a flag for each country, and each country one time', () => {
    const codes = COUNTRIES.map(([code]) => code);
    expect(new Set(codes).size).toBe(codes.length);
    expect(codes.filter((code) => !existsSync(`public/flags/${code}.svg`))).toEqual([]);
  });

  it('lists the current country and the home country first', () => {
    const codes = countriesFrom(['jp', 'at', 'jp']).map(([code]) => code);
    expect(codes.slice(0, 3)).toEqual(['jp', 'at', 'af']);
    expect(codes).toHaveLength(COUNTRIES.length);
    expect(countriesFrom(['es', 'es'])[0]![0]).toBe('es');
  });

  it('gives the country to the first captain', () => {
    expect(defaultRoster('jp').astronauts[0]).toMatchObject({ name: 'Alex', country: 'jp' });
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
    const separated = { ...launch, events: [{ ...launch.events[0]!, done: true }] };
    const free = { ...booster, attached: false };
    expect(shot(0, { launch: separated, booster: free })).toBe('stern');
    expect(shot(0, { launch: separated, booster: { ...free, returning: true } })).toBe(null);
    expect(shot(0, { launch: separated, booster: { ...free, landed: true } })).toBe(null);
    expect(shot(0, { phase: 'landing' })).toBe('landing');
    expect(shot(0, { phase: 'landing', environment: { ...environment, altitude: 5000 } })).toBe(null);
    expect(shot(0, { phase: 'space' })).toBe(null);
  });

  it('shakes less with distance and not without thrust', () => {
    expect(outsideShake(0, 10, 1.225)).toBe(0);
    expect(outsideShake(1, 0, 1.225)).toBe(1);
    expect(outsideShake(1, 300, 1.225)).toBeCloseTo(0.5);
    expect(Math.abs(shakeAngles(1.234, 1, 55).pitch)).toBeLessThanOrEqual(0.006);
  });

  it('shakes less in thin air', () => {
    expect(outsideShake(1, 0, 0)).toBe(0);
    expect(outsideShake(1, 0, 0.1)).toBeLessThan(0.3);
    expect(cabinShake(1, 0, 7000)).toBeLessThan(0.1);
    expect(cabinShake(1, 0, 7000)).toBeGreaterThan(0);
    expect(cabinShake(1, 0.6, 400)).toBeGreaterThan(cabinShake(1, 1.2, 0));
    expect(cabinShake(0, 0, 7000)).toBe(0);
  });

  it('keeps the launch interface low', () => {
    for (const [width, height] of [[1280, 720], [390, 760], [760, 360]] as const) {
      expect(panelLayout(width, height, true).height).toBeLessThanOrEqual(height * 0.41);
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

/** Bodies with made-up distances, in the order of the ids, to test the rules for moons. */
function fakeBodies() {
  const body = (id: string, kind: 'star' | 'planet' | 'moon', parent: string | null, far: number) => ({ id, name: id, kind, parent, radius: 1000, far });
  const list = [
    body('sun', 'star', null, 0), body('jupiter', 'planet', 'sun', 5), body('earth', 'planet', 'sun', 1), body('moon', 'moon', 'earth', 1),
    body('europa', 'moon', 'jupiter', 2), body('io', 'moon', 'jupiter', 1), body('pluto', 'planet', 'sun', 40), body('charon', 'moon', 'pluto', 1),
    body('mercury', 'planet', 'sun', 0.4),
  ];
  const bodies = Object.fromEntries(list.map((b) => [b.id, b])) as unknown as Record<BodyId, BodyData>;
  const far = (id: BodyId) => list.find((b) => b.id === id)!.far;
  return { bodies, distance: (_from: BodyId, to: BodyId) => far(to), id: (name: string) => name as BodyId };
}

describe('target list', () => {
  const { bodies, distance, id } = fakeBodies();
  const systems = bodySystems(bodies, distance);

  it('puts the Sun and the planets first, each with its moons, in the order of distance', () => {
    expect(systems.map((s) => [s.head.id, ...s.moons.map((m) => m.id)].join(' '))).toEqual(['sun', 'mercury', 'earth moon', 'jupiter io europa', 'pluto charon']);
  });

  it('opens the system of the ship, or the system of a target moon', () => {
    expect(openSystem(systems, bodies, null, id('io'))).toBe('jupiter');
    expect(openSystem(systems, bodies, id('jupiter'), id('earth'))).toBe('earth');
    expect(openSystem(systems, bodies, id('europa'), id('earth'))).toBe('jupiter');
    expect(openSystem(systems, bodies, id('pluto'), id('mercury'))).toBe('pluto');
    expect(openSystem(systems, bodies, id('mercury'), id('sun'))).toBeNull();
  });

  it('counts a moon as part of the system of its planet', () => {
    expect(systemOf(id('charon'), bodies)).toBe('pluto');
    expect(canFastTravel(id('io'), id('europa'), bodies)).toBe(false);
    expect(canFastTravel(id('io'), id('earth'), bodies)).toBe(true);
  });
});

describe('marks of moons', () => {
  const { bodies, id } = fakeBodies();

  it('gives a moon of a far planet a mark only as the target', () => {
    expect(canHaveMark(id('io'), bodies, null, id('earth'))).toBe(false);
    expect(canHaveMark(id('io'), bodies, id('io'), id('earth'))).toBe(true);
    expect(canHaveMark(id('io'), bodies, null, id('europa'))).toBe(true);
    expect(canHaveMark(id('jupiter'), bodies, null, id('earth'))).toBe(true);
    expect(canHaveMark(id('moon'), bodies, null, id('sun'))).toBe(false);
  });

  it('puts the target, the reference body, its parent, the Sun, and Earth first', () => {
    expect(importantMarks(bodies, id('europa'), id('io'))).toEqual(['europa', 'direction', 'ship', 'booster', 'io', 'jupiter', 'sun', 'earth']);
    expect(importantMarks(bodies, null, id('earth'))).toContain('moon');
  });

  const place = (name: string, x: number, apparent = 0.01, onScreen = true) => ({ id: name, x, y: 100, onScreen, apparent, distance: 1 });
  const ids = (marks: { id: string }[]) => marks.map((m) => m.id);

  it('hides a minor mark that is close to a more important one', () => {
    const marks = [place('a', 100, 0.001), place('b', 105, 0.02), place('jupiter', 110, 0.0001), place('c', 300)];
    expect(ids(chooseMarks(marks, ['jupiter'], new Set()))).toEqual(['jupiter', 'c']);
    expect(ids(chooseMarks([marks[0]!, marks[1]!], [], new Set()))).toEqual(['b']);
    expect(ids(chooseMarks([place('jupiter', 0), place('earth', 1)], ['jupiter', 'earth'], new Set()))).toEqual(['jupiter', 'earth']);
  });

  it('does not let a mark flicker between shown and hidden', () => {
    const pair = (gap: number) => [place('jupiter', 100), place('io', 100 + gap)];
    let last = new Set<string>();
    const seen = [40, 31, 25, 21, 19, 25, 29, 31].map((gap) => {
      last = new Set(ids(chooseMarks(pair(gap), ['jupiter'], last)));
      return last.has('io');
    });
    expect(seen).toEqual([true, true, true, true, false, false, false, true]);
  });

  it('keeps the order of two moons of a similar size', () => {
    let last = new Set<string>(['io']);
    for (const step of [0, 1, 2, 3, 4, 5]) {
      const marks = [place('io', 100, 0.01), place('europa', 110, step % 2 ? 0.0101 : 0.0099)];
      last = new Set(ids(chooseMarks(marks, [], last)));
      expect([...last]).toEqual(['io']);
    }
  });
});

describe('very small and very cold moons', () => {
  it('shows a small gravity with more digits', () => {
    expect(formatGravity(9.80665)).toEqual({ value: '1.00', unit: 'g' });
    expect(formatGravity(1.62).value).toBe('0.17');
    expect(formatGravity(0.62).value).toBe('0.063');
    expect(formatGravity(0.0057).value).toBe('0.0006');
    expect(formatGravity(0).value).toBe('0.00');
  });

  it('shows a temperature of 40 K, on the helmet scale too', () => {
    expect(formatTemperature(40).value).toBe('-233');
    expect(TEMPERATURE_SCALE.cold).toBeLessThan(38);
  });

  // Phobos: a radius of 11.08 km, and GM = 7.087e5 m³/s². An orbit of 1500 s at 5 km is faster than the escape speed.
  it('knows that the autopilot holds an orbit that the gravity cannot hold', () => {
    const radius = 16_080;
    const at = (speed: number) => orbitOf(new Vector3(radius, 0, 0), new Vector3(0, 0, -speed), 7.087e5);
    const held = at((2 * Math.PI * radius) / 1500);
    expect(isHeldOrbit('orbit', held)).toBe(true);
    expect(isHeldOrbit('manual', held)).toBe(false);
    expect(isHeldOrbit('orbit', at(Math.sqrt(7.087e5 / radius)))).toBe(false);
  });
});

describe('icons and colors of the moons, Pluto, and Charon', () => {
  const ids = ['phobos', 'deimos', 'io', 'europa', 'ganymede', 'callisto', 'mimas', 'enceladus', 'tethys', 'dione', 'rhea', 'titan', 'iapetus', 'miranda', 'ariel', 'umbriel', 'titania', 'oberon', 'triton', 'pluto', 'charon'];

  it('gives each body its own icon and a color', () => {
    expect(new Set(ids.map((id) => icon(BODY_ICONS[id]!))).size).toBe(ids.length);
    for (const id of ids) {
      expect(icon(BODY_ICONS[id]!)).not.toContain('undefined');
      expect(COLORS[id]).toMatch(/^#[0-9a-f]{6}$/);
    }
  });
});
