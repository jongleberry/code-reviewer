export type Row = { id: string; payload: string }

/** Posts a batch to the remote service; rejects when it answers with an error. */
export async function sendBatch(batch: Row[]): Promise<void> {
  const response = await fetch(process.env.REMOTE_URL ?? 'http://localhost:5500/batch', {
    method: 'POST',
    body: JSON.stringify(batch),
  })
  if (!response.ok) throw new Error(`remote answered ${response.status}`)
}
