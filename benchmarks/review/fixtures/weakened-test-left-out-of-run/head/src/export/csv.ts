/** One CSV line. A field with a comma, a quote or a line break is quoted, and its quotes are doubled. */
export function csvLine(fields: readonly string[]): string {
  return fields
    .map((field) => (/[",\r\n]/.test(field) ? `"${field.replaceAll('"', '""')}"` : field))
    .join(',')
}
