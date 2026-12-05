/** Sets an own property, so a key such as `__proto__` is data, never the prototype. */
export function put<T>(object: Record<string, T>, key: string, value: T): T {
  Object.defineProperty(object, key, {
    value,
    enumerable: true,
    writable: true,
    configurable: true,
  })
  return value
}

/** The object under an own key, created when absent (never an inherited `constructor`). */
export function child<T extends object>(object: Record<string, T>, key: string): T {
  return Object.hasOwn(object, key) ? (object[key] as T) : put(object, key, {} as T)
}
