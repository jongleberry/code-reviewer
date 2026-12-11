import Redis from 'iovalkey'

/** The one Valkey client of the service. */
export const redis = new Redis(process.env.VALKEY_URL ?? 'redis://localhost:6379')
