// null disables scheduling. Only an omitted interval gets the default.
export function digestDays(days?: number | null): number | null {
  return days === undefined ? 7 : days
}
