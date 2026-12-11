/** A naming heuristic, not a price check: a `-free` suffix on the model part of the id. */
export function isFreeModel(id: string): boolean {
  return id.slice(id.indexOf('/') + 1).endsWith('-free')
}
