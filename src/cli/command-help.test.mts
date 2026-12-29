import { afterEach, expect, it, vi } from 'vitest'
import { runReviewCommand } from './command.mts'

afterEach(() => {
  vi.restoreAllMocks()
})

it.each([
  ['auth', ''],
  ['settings', '(--repo'],
  ['queue', '(--owner'],
  ['claim', '--repo'],
  ['skip', '--repo'],
  ['prepare', '--repo'],
  ['abort', '--repo'],
  ['review', '--repo'],
  ['run', '--repo'],
  ['replies', '--repo'],
  ['wait', '--owner'],
  ['dispatch', '--owner'],
  ['final-review', '(request|withdraw|status)'],
  ['pr', 'diff PR'],
  ['context', '--repo'],
  ['report', '--out'],
  ['resolve', '--repo'],
  ['post', '--repo'],
  ['diff', '--repo'],
  ['status', '--repo'],
  ['plugins', '[--require'],
  ['tracker', '[--repo'],
  ['explain', '(--run'],
  ['outcomes', '(--repo'],
  ['outcomes digest', '[--day'],
  ['doctor', '[--repo'],
  ['bench', '--cases'],
  ['bench-verifier', '--cases'],
  ['bench-selection', '--cases'],
  ['bench-context', '[--cases'],
  ['bench-replies', '--cases'],
  ['bench-learnings', '--cases'],
  ['bench-results', '--results'],
  ['bench-focus', '--cases'],
])('prints usage for %s without running it', async (command, usage) => {
  const out = vi.spyOn(process.stdout, 'write').mockReturnValue(true)
  const err = vi.spyOn(process.stderr, 'write').mockReturnValue(true)
  for (const flag of ['--help', '-h']) {
    await expect(runReviewCommand([...command.split(' '), flag])).resolves.toBe(0)
    expect(out).toHaveBeenCalledWith(
      expect.stringContaining(`code-reviewer ${command} ${usage}`.trim()),
    )
    out.mockClear()
    expect(err).not.toHaveBeenCalled()
  }
})

it('rejects a partial command name instead of showing another command’s help', async () => {
  const out = vi.spyOn(process.stdout, 'write').mockReturnValue(true)
  const err = vi.spyOn(process.stderr, 'write').mockReturnValue(true)
  await expect(runReviewCommand(['ben', '--help'])).resolves.toBe(2)
  expect(out).not.toHaveBeenCalled()
  expect(err).toHaveBeenCalledWith(expect.stringContaining('--help'))
})
