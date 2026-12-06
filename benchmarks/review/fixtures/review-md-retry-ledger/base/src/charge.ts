import { append } from './ledger.ts'

export async function charge(account: string, cents: number): Promise<void> {
  await append({ account, cents: -cents })
}
