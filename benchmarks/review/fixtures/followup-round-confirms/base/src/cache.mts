/** Reads a record through the loader on every call. */
export async function get<T>(key: string, load: (key: string) => Promise<T>): Promise<T> {
  return load(key)
}
