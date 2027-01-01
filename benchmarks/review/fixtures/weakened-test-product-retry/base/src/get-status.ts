export type StatusIo = { fetch(url: string): Promise<Response> }

/** Reads the service's status text. */
export async function getStatus(io: StatusIo, base: string): Promise<string> {
  const response = await io.fetch(`${base}/status`)
  if (!response.ok) throw new Error(`status read failed: ${response.status}`)
  return response.text()
}
