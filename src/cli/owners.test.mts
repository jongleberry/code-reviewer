import { afterEach, describe, expect, it, vi } from 'vitest'

import { runReviewCommand } from './command.mts'
import type { ReviewDeps } from './deps.mts'
import { assertSingleOwner, parseOwners } from './owners.mts'

afterEach(() => void vi.restoreAllMocks())

describe('--owner on a command that takes one login', () => {
  it.each(['settings', 'outcomes', 'auth', 'doctor'])(
    'rejects a comma list for %s before any work',
    async (subcommand) => {
      const written: string[] = []
      vi.spyOn(process.stderr, 'write').mockImplementation((chunk) => {
        written.push(String(chunk))
        return true
      })
      const checkInstallation = vi.fn()
      const deps = { checkInstallation } as unknown as ReviewDeps
      await expect(runReviewCommand([subcommand, '--owner', 'acme,other'], deps)).resolves.toBe(2)
      expect(written.join('')).toContain('--owner takes one login')
      expect(checkInstallation).not.toHaveBeenCalled()
    },
  )
})

describe('parseOwners', () => {
  it('splits a comma list and drops empty entries', () => {
    expect(parseOwners('a,b,,c,')).toEqual(['a', 'b', 'c'])
    expect(parseOwners('a')).toEqual(['a'])
  })

  it('drops a repeated login, whatever its case', () => {
    expect(parseOwners('a,B,a,b,c')).toEqual(['a', 'B', 'c'])
  })

  it('returns no owners for a missing or empty value', () => {
    expect(parseOwners(undefined)).toEqual([])
    expect(parseOwners('')).toEqual([])
  })
})

describe('assertSingleOwner', () => {
  it('accepts a missing value and one login', () => {
    expect(() => assertSingleOwner(undefined)).not.toThrow()
    expect(() => assertSingleOwner('acme')).not.toThrow()
  })

  it('rejects a comma list naming the flag', () => {
    expect(() => assertSingleOwner('a,b')).toThrow('--owner takes one login')
  })
})
