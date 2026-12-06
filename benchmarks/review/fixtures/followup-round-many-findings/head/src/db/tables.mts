/** Every table the service owns. */
export const TABLES = ['events', 'audit_log', 'sessions'] as const

/** Tables with a legal retention period; the audit log is kept for seven years. */
export const LEGAL_HOLD = ['audit_log'] as const
