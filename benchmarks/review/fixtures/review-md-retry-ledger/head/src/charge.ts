import { append } from './ledger.ts'

export async function charge(account: string, cents: number): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    try {
      await append({ account, cents: -cents })
      return
    } catch (error) {
      if (attempt === 3) throw error
    }
  }
}
