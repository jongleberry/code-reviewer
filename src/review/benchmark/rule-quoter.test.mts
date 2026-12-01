import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import { ruleQuoter } from './rule-quoter.mts'

const PLUGIN = fileURLToPath(new URL('../context/fixtures/plugin', import.meta.url))
const plugins = JSON.stringify([
  { id: 'ratchet-workflows@m', enabled: true, scope: 'user', installPath: PLUGIN },
])

describe('ruleQuoter', () => {
  it('quotes the selected skills for a pillar that is given rule text, and nothing for the others', async () => {
    const quote = await ruleQuoter({ exec: async () => plugins })
    const selected = ['ratchet-workflows:sample-rules']
    expect(quote('design', 'PILLAR', selected).join('\n')).toContain('MUST NOT paint a widget')
    expect(quote('correctness', 'PILLAR', selected)).toHaveLength(1)
    expect(quote('rules', 'PILLAR', selected)).toEqual([])
    expect(quote('design', 'PILLAR', [])).toEqual([])
  })
})
