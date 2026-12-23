import { expect, it } from 'vitest'

import { runGh, runGit } from '../gh-cli/exec.mts'
import { resolvePull } from './config.mts'

it('reads with the local gh login and git unless the caller gives its own', () => {
  const gh = async () => ''
  const target = { repo: 'o/r', pr: 7 }
  expect(resolvePull(target)).toMatchObject({ gh: runGh, git: runGit })
  expect(resolvePull({ ...target, gh, git: gh })).toMatchObject({ gh, git: gh })
})

it('refuses a target that would build another API path', () => {
  expect(() => resolvePull({ repo: 'o/r/../x', pr: 7 })).toThrow('owner/name')
})
