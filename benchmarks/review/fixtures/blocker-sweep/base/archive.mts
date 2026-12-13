// null disables scheduling. Only an omitted interval gets the default.
export function archiveDays(days?: number | null): number | null {
  return days === undefined ? 30 : days
}
