import { retry } from './retry.mts'

export function deliver(send: () => Promise<Response>): Promise<Response> {
  return retry(send, 3, 200)
}
