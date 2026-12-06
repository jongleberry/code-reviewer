type Handler = (payload: unknown) => void

const handlers = new Map<string, Handler[]>()

export function subscribe(topic: string, handler: Handler): void {
  handlers.set(topic, [...(handlers.get(topic) ?? []), handler])
}

export function publish(topic: string, payload: unknown): void {
  for (const handler of handlers.get(topic) ?? []) handler(payload)
}
