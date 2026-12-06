import { notify } from './subscribers.mts'

/** Tells every listener about each key, in the order given. */
export function flush(keys: Iterable<string>): void {
  for (const key of keys) notify(key)
}
