import { describe, expect, it } from 'vitest'

import { createCommandRunner } from '../gh-cli/exec.mts'
import { classifyFailure } from '../gh-cli/failure.mts'
import { githubMessage } from './github-failure.mts'

/** A reply body over several lines that ends in the marker, with text a classifier looks for. */
const BODY =
  'Fixed the HTTP 502 retry and the socket hang up.\n<!-- final-review-reply state=settled -->'

/** The rejection of the real runner: a child that exits 1 after writing its last argument to stderr. */
const failedRun = (stderr: string): Promise<unknown> =>
  createCommandRunner(process.execPath)([
    '-e',
    'process.stderr.write(process.argv.at(-1)); process.exit(1)',
    '--',
    `body=${BODY}`,
    '--silent',
    stderr,
  ]).catch((error: unknown) => error)

describe('githubMessage on a failed run', () => {
  it("names GitHub's error, not a later line of the echoed command", async () => {
    const error = await failedRun('gh: Validation Failed (HTTP 422)\n')
    expect(githubMessage(error)).toBe('gh: Validation Failed (HTTP 422)')
  })

  it('presents no part of the command when the child wrote no error text', async () => {
    expect(githubMessage(await failedRun(''))).toBe('no message')
  })

  it('keeps the message of a failure that is not a failed command', () => {
    expect(githubMessage(new Error('spawn gh ENOENT'))).toBe('spawn gh ENOENT')
  })
})

describe('classifyFailure on a failed run', () => {
  it('reads the status from the error text, not from the arguments', async () => {
    const error = await failedRun('gh: Validation Failed (HTTP 422)\n')
    expect(classifyFailure(error)).toEqual({ kind: 'permanent', reason: 'HTTP 422' })
  })

  it('does not read a network failure from the arguments', async () => {
    const error = await failedRun('gh: something else\n')
    expect(classifyFailure(error)).toEqual({ kind: 'permanent', reason: 'not a transient failure' })
  })
})
