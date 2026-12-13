// null disables scheduling. Only an omitted interval gets the default.
export function reminderDays(days?: number | null): number | null {
  return days === undefined ? 1 : days
}
