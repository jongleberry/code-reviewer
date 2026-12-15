import { expect, it } from 'vitest'
import { parseRepoConfig } from '../review/rules/config.mts'
import { fakeIo } from './doctor-fake-io.mts'
import { priceChecks } from './price-checks.mts'

it('names the unpriced fallback and the machine key once', () => {
  const models = {
    tiers: {
      small: ['codex', 'agy'].map((harness) => ({
        harness,
        model: harness,
        readsOutsideCheckout: true,
      })),
    },
    prices: { codex: { input: 1, cachedInput: 0, output: 5 } },
  }
  const owner = parseRepoConfig(JSON.stringify({ models }), 'acme.json', 'owner')
  const { io } = fakeIo({
    io: {
      configs: () => ({ byOwner: new Map([['acme', owner]]), byRepo: new Map(), problems: [] }),
    },
  })
  expect(priceChecks({ io, flags: { offline: true } })).toMatchObject([
    { status: 'warn', fix: expect.stringContaining('models.prices.agy') },
  ])
})
