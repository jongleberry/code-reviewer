export const first = <T,>(items: readonly T[]): T | undefined => items[0]

export const lastN = <T,>(items: readonly T[], n: number): T[] => items.slice(items.length - n)
