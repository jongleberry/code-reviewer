import { catalog } from './catalog.mts'
import { dynamic } from './dynamic.mts'
import { health } from './health.mts'
import type { Handler, RouteOptions } from './types.mts'

type Entry = { handler: Handler; kind: 'static' | 'dynamic' }

const entries: Record<string, Entry> = {
  health: { handler: health, kind: 'static' },
  catalog: { handler: catalog, kind: 'dynamic' },
}

export function lookup(name: string): Handler {
  return (entries[name] as Entry).handler
}

/** A dynamic route answers differently for different callers. */
export function isDynamic(name: string): boolean {
  return entries[name]?.kind === 'dynamic'
}

export function dynamicFor(_name: string, handler: Handler, options: RouteOptions): Handler {
  return dynamic(handler, options)
}
