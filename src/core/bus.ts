import type { CommandBus, Commands } from './types';

/** Creates a synchronous command bus. */
export function createBus(): CommandBus {
  const handlers = new Map<keyof Commands, Set<(payload: never) => void>>();
  return {
    send(name, ...payload) {
      for (const handler of [...(handlers.get(name) ?? [])]) handler(payload[0] as never);
    },
    on(name, handler) {
      const set = handlers.get(name) ?? new Set();
      handlers.set(name, set);
      set.add(handler);
      return () => set.delete(handler);
    },
  };
}
