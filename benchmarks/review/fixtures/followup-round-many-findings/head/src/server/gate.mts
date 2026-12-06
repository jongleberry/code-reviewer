import { FLAG_FOR_PATH, flagIsOn } from '../config/flags.mts'

/** Wraps a handler so a path that belongs to a flag answers 404 while the flag is off. */
export function gate(path: string, handler: () => unknown): () => unknown {
  const flag = FLAG_FOR_PATH[path]
  if (flag === undefined) return handler
  return () => {
    if (!flagIsOn(flag)) throw new Error('404 Not Found')
    return handler()
  }
}
