type Listener = (key: string) => void

const listeners: Listener[] = []

/** Registers a function that runs for every key that is invalidated. */
export function onInvalidate(listener: Listener): void {
  listeners.push(listener)
}

/** Runs every registered listener for one key. */
export function notify(key: string): void {
  for (const listener of listeners) listener(key)
}
