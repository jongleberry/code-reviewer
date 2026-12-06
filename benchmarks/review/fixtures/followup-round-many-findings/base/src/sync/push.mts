import { sendBatch, type Row } from './remote.mts'

/** Sends a batch of rows to the remote. */
export function pushBatch(batch: Row[]): Promise<void> {
  return sendBatch(batch)
}
