export type BillingReply = { status: number; body: string }

export async function callBilling(
  url: string,
  token: string,
  log: (line: string) => void,
): Promise<BillingReply> {
  const headers = { authorization: `Bearer ${token}` }
  const response = await fetch(url, { headers })
  log(`billing GET ${url} -> ${response.status} headers=${JSON.stringify(headers)}`)
  return { status: response.status, body: await response.text() }
}
