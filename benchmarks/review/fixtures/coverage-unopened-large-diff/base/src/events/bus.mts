import { logger } from '../logger.mts'

type Handler<T> = (payload: T) => void | Promise<void>

/** A small in-process event bus; a handler that throws does not stop the others. */
export class EventBus<Events extends Record<string, unknown>> {
  private readonly handlers = new Map<keyof Events, Set<Handler<never>>>()

  on<K extends keyof Events>(name: K, handler: Handler<Events[K]>): () => void {
    const set = this.handlers.get(name) ?? new Set()
    set.add(handler as Handler<never>)
    this.handlers.set(name, set)
    return () => set.delete(handler as Handler<never>)
  }

  async emit<K extends keyof Events>(name: K, payload: Events[K]): Promise<number> {
    const set = this.handlers.get(name)
    if (set === undefined) return 0
    let failed = 0
    for (const handler of set) {
      try {
        await (handler as Handler<Events[K]>)(payload)
      } catch (error) {
        failed += 1
        logger.error('event handler failed', {
          event: String(name),
          message: (error as Error).message,
        })
      }
    }
    return set.size - failed
  }

  listenerCount(name: keyof Events): number {
    return this.handlers.get(name)?.size ?? 0
  }
}
