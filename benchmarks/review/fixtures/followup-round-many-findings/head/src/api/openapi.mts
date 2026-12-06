import { MAX_LIMIT } from './limits.mts'

/** The `limit` parameter as the generated API description states it. */
export const limitParameter = {
  name: 'limit',
  in: 'query',
  schema: { type: 'integer', minimum: 1, maximum: MAX_LIMIT },
}
