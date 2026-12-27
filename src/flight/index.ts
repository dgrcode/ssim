import type { GameContext, GameModule } from '../core/types';
import { createFlight } from './flight';

export function createFlightModule(): GameModule {
  let flight: ReturnType<typeof createFlight>;
  return {
    inPhoto: 'skip',
    init(ctx: GameContext) {
      flight = createFlight(ctx);
      flight.init();
    },
    update(_ctx, dt) {
      flight.update(dt);
    },
    lateUpdate() {
      flight.lateUpdate();
    },
  };
}
