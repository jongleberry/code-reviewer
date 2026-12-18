export function deliver(send: () => Promise<Response>): Promise<Response> {
  return send()
}
