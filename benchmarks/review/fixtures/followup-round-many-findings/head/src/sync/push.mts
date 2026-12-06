import { retry } from '../util/retry.mts'
import { sendBatch, type Row } from './remote.mts'

/** Sends a batch of rows to the remote, trying up to five times when it fails. */
export function pushBatch(batch: Row[]): Promise<void> {
  return retry(5, () => sendBatch(batch))
}
