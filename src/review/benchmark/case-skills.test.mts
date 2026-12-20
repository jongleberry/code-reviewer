import { describe, expect, it } from 'vitest'

import { installOf } from '../run/plugin-install-fake-io.mts'
import { assertCaseSkills, assertInstalledCaseSkills } from './case-skills.mts'

const INSTALLED = ['ratchet-backend:job-queues', 'ratchet-code:test-authoring']

describe('assertCaseSkills', () => {
  it('passes when every named skill is installed, in any-of groups too', () => {
    expect(() =>
      assertCaseSkills(
        [
          {
            id: 'a',
            expectedSkills: ['ratchet-backend:job-queues', ['ratchet-code:test-authoring']],
            unwantedSkills: [],
          },
          { id: 'b' },
        ],
        INSTALLED,
      ),
    ).not.toThrow()
  })

  it('names each case, field and skill that is not installed, before anything runs', () => {
    expect(() =>
      assertCaseSkills(
        [
          {
            id: 'queue',
            expectedSkills: [['ratchet-backend:glide-mq', 'ratchet-code:test-authoring']],
          },
          { id: 'other', unwantedSkills: ['ratchet-backend:gone'] },
        ],
        INSTALLED,
      ),
    ).toThrow(
      /case queue: expectedSkills names ratchet-backend:glide-mq, which no installed rule plugin provides\.\ncase other: unwantedSkills names ratchet-backend:gone/u,
    )
  })
})

describe('assertInstalledCaseSkills', () => {
  it('reads the skills of the installed rule plugins', () => {
    const backend = installOf('ratchet-backend', { 'job-queues': {} })
    const cases = [{ id: 'a', expectedSkills: ['ratchet-backend:job-queues'] }]
    expect(() => assertInstalledCaseSkills(cases, [backend])).not.toThrow()
    expect(() =>
      assertInstalledCaseSkills(
        [{ id: 'a', expectedSkills: ['ratchet-backend:glide-mq'] }],
        [backend],
      ),
    ).toThrow('case a: expectedSkills names ratchet-backend:glide-mq')
  })

  it('checks nothing when the plugin installs could not be listed', () => {
    expect(() =>
      assertInstalledCaseSkills(
        [{ id: 'a', expectedSkills: ['ratchet-backend:glide-mq'] }],
        undefined,
      ),
    ).not.toThrow()
  })

  it('fails a successfully listed empty inventory like any inventory missing the skill', () => {
    expect(() =>
      assertInstalledCaseSkills([{ id: 'a', expectedSkills: ['ratchet-backend:glide-mq'] }], []),
    ).toThrow('case a: expectedSkills names ratchet-backend:glide-mq')
  })
})
