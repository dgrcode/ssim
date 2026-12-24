import { createAudioModule } from './audio';
import { startEngine } from './core/engine';
import { isDebugPage, startDebug } from './debug';
import { SITES } from './core/sites';
import { nextMorning } from './core/startTime';
import { finishLoading, showLoading } from './loading';
import { createFlightModule } from './flight';
import { createPeopleModule } from './people';
import { createSpaceModule } from './space';
import { BODIES } from './space/bodies';
import { ephemeris } from './space/ephemeris';
import { createVehicleModule } from './vehicle';
import { createViewModule } from './view';

const flight = createFlightModule();

await startEngine({
  bodies: BODIES,
  ephemeris,
  prepare({ state }) {
    state.time = nextMorning(SITES.earth!, BODIES.earth, ephemeris, state.time);
  },
  ready(ctx) {
    if (isDebugPage()) startDebug(ctx, flight);
  },
  progress: showLoading,
  started: finishLoading,
  modules: [flight, createPeopleModule(), createViewModule(), createSpaceModule(), createVehicleModule(), createAudioModule()],
});
