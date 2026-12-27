import { Vector3 } from 'three';
import type { GameContext, GameModule } from '../core/types';
import { CameraRig } from './camera';
import { Cockpit } from './cockpit';
import { CrewScreen } from './crewScreen';
import { el } from './dom';
import { Focus } from './focus';
import { Hud } from './hud';
import { InputController, type Press } from './input';
import { stepTimeScale, TIME_SCALES } from './mapping';
import { MarkerLayer } from './markerLayer';
import type { Rect } from './markers';
import { PhotoMode } from './photoMode';
import { canFastTravel } from './shots';
import { Tools } from './tools';
import { Visor } from './visor';
import { arrowInsets, visorAreas } from './visorHud';
import './view.css';

/** The time between two updates of the text indicators, in s. */
const HUD_INTERVAL = 0.1;

export function createViewModule(): GameModule {
  const rig = new CameraRig();
  let cockpit: Cockpit;
  let visor: Visor;
  let input: InputController;
  let hud: Hud;
  let crew: CrewScreen;
  let markers: MarkerLayer;
  let focus: Focus;
  let tools: Tools;
  let photo: PhotoMode;
  let hudTimer = 0;
  let interfaceAreas: Rect[] = [];
  let lastPhase = '';

  const inCrew = (ctx: GameContext) => ctx.state.phase === 'crew';
  const refresh = () => (hudTimer = 0);

  function press(ctx: GameContext, event: Press): void {
    const { state, bus } = ctx;
    if (state.phase === 'boarding') {
      if (event.type === 'action' || event.type === 'confirm') bus.send('action');
      return;
    }
    refresh();
    if (photo.press(event)) return;
    if (tools.overlay && event.type === 'back') return tools.close();
    if (event.type === 'nav') {
      if (focus.key === null) focus.set(null);
      focus.move(event.direction);
    } else if (event.type === 'confirm') {
      if (inCrew(ctx) && focus.key === null) focus.move('down');
      else focus.confirm();
    }
    else if (event.type === 'back') {
      if (inCrew(ctx)) crew.back();
      else {
        if (hud.menu) hud.openMenu(null);
        focus.set(null);
      }
    } else if (inCrew(ctx)) return;
    else if (event.type === 'action') {
      if (state.phase === 'landed') bus.send('exitShip');
      else bus.send('action');
    } else if (event.type === 'menu') {
      hudTimer = 0;
      focus.set(null);
      focus.move('right');
    } else if (event.type === 'photo') photo.enter(rig.inside);
    else if (event.type === 'view') bus.send('toggleView');
    else if (event.type === 'target') {
      hud.openMenu('target');
      focus.set(null);
      if (hud.menu) focus.move('right');
    } else if (event.type === 'land') {
      if (state.phase === 'space') bus.send('land');
    } else if (event.type === 'fast') {
      const fast = state.ship.fastTravel > 0 || canFastTravel(state.target, state.ship.referenceBody, ctx.bodies);
      if (state.phase === 'space' && fast) bus.send('toggleFastTravel');
    } else if (event.type === 'quad') bus.send('toggleQuad');
    else if (event.type === 'jetpack') bus.send('toggleJetpack');
    else if (event.type === 'timeScale') bus.send('setTimeScale', { scale: TIME_SCALES[event.index]! });
    else if (event.type === 'timeStep') bus.send('setTimeScale', { scale: stepTimeScale(state.timeScaleTarget, event.step) });
  }

  return {
    inPhoto: 'live',
    init(ctx) {
      const root = el('div', 'view-ui', ctx.ui);
      input = new InputController({
        canvas: ctx.renderer.domElement,
        menuActive: () => ctx.state.phase !== 'boarding' && (inCrew(ctx) || tools.overlay !== null || hud.menu !== null || focus.key !== null),
        press: (event) => press(ctx, event),
      });
      cockpit = new Cockpit();
      visor = new Visor();
      ctx.scene.add(cockpit.group, visor.mesh);
      markers = new MarkerLayer(root);
      hud = new Hud(ctx, root, input, () => ctx.bus.send('toggleView'), () => photo.enter(rig.inside));
      crew = new CrewScreen(ctx, root);
      tools = new Tools(root);
      focus = new Focus(() => (photo.active ? photo.screen.root : null) ?? tools.overlay ?? (inCrew(ctx) ? crew.overlay : null) ?? (hud.menu ? hud.popup : root));
      photo = new PhotoMode(ctx, root, markers, focus);
      if (ctx.state.view === 'first-person') rig.userView = 'first-person';

      ctx.bus.on('toggleView', () => {
        rig.toggle();
        refresh();
      });
      input.tap = (x, y) => {
        if (photo.active) {
          void photo.focusAt(x, y);
          return focus.set(null);
        }
        const screen = cockpit.screenAt(ctx.camera, x, y);
        if (screen === 'navigation') hud.openMenu('target');
        else if (screen === 'flight') hud.openMenu('time');
        else if (hud.menu) hud.openMenu(null);
        focus.set(null);
        refresh();
      };
      const useTouch = () => document.body.classList.add('has-touch');
      if (matchMedia('(pointer: coarse)').matches) useTouch();
      addEventListener('touchstart', useTouch, { once: true, passive: true });
      addEventListener('pointerdown', (e) => {
        if (!(e.target as HTMLElement).closest?.('.nav')) return;
        focus.set(null);
      });
    },

    update(ctx, dt) {
      const { state } = ctx;
      input.update(ctx.input, dt.real, state.photo || state.phase !== 'surface' ? 'fly' : state.captain.quad === 'driving' ? 'drive' : 'walk');
      const look = input.takeLook();
      const cinematicOwner = state.phase === 'crew' || state.phase === 'boarding';

      if (state.phase !== lastPhase) {
        lastPhase = state.phase;
        focus.set(null);
        hud.openMenu(null);
        refresh();
      }

      if (state.photo) photo.update(ctx.input, { ...look, stickX: input.stickLook.x, stickY: input.stickLook.y }, dt.real, (c) => rig.stayAboveGround(c));
      else if (inCrew(ctx)) crew.turn({ x: look.x, y: look.y, zoom: look.zoom, stickX: input.stickLook.x, stickY: input.stickLook.y }, dt.real);
      if (cinematicOwner) rig.reset();
      else if (!state.photo) {
        rig.update(ctx, dt.real, { dragX: look.x, dragY: look.y, zoom: look.zoom, stickX: input.stickLook.x, stickY: input.stickLook.y });
      }

      /** The glass and the screens stand still in a photo. */
      const elapsed = state.photo ? 0 : dt.real;
      const seated = !cinematicOwner && state.view === 'first-person' && state.phase !== 'surface' && rig.inside;
      const eye = seated ? ctx.cameraPosition : new Vector3();
      cockpit.update(ctx, seated, eye, rig.cockpitOrientation, elapsed);
      const helmet = state.phase === 'surface' && state.view === 'first-person' && rig.inside;
      visor.update(ctx, helmet, elapsed);

      crew.root.hidden = !inCrew(ctx);
      tools.update(inCrew(ctx));
      if (inCrew(ctx)) crew.update();

      hudTimer -= dt.real;
      if (hudTimer <= 0) {
        hudTimer = HUD_INTERVAL;
        if (!state.photo) hud.update(ctx, seated);
        focus.paint();
        interfaceAreas = hud.blockedAreas();
      }
      const areas = [...interfaceAreas, ...cockpit.screenAreas(ctx.camera), ...(helmet ? visorAreas(innerWidth, innerHeight) : [])];
      const edges = helmet ? arrowInsets(innerWidth, innerHeight, state.captain.quad === 'driving') : null;
      markers.update(ctx, !cinematicOwner && (state.photo || state.view !== 'cinematic'), areas, (x, y) => cockpit.blocks(ctx.camera, x, y), helmet || seated, edges, hud.band);
    },
  };
}
