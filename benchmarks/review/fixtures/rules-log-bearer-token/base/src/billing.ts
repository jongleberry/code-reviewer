export type BillingReply = { status: number; body: string }

export async function callBilling(
  url: string,
  token: string,
  log: (line: string) => void,
): Promise<BillingReply> {
  const response = await fetch(url, { headers: { authorization: `Bearer ${token}` } })
  log(`billing GET ${url} -> ${response.status}`)
  return { status: response.status, body: await response.text() }
}
