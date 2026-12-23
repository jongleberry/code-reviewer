import { describe, expect, it } from 'vitest'

import {
  repositoryCandidates,
  dependencyRefs,
  extractRefs,
  refKey,
  refName,
} from './links-refs.mts'

const SELF = { repo: 'acme/widgets', number: 9 }

describe('extractRefs', () => {
  it('resolves repository names without borrowing the local issue number', () => {
    const text = 'Orbit #7, Mirage #8, see #4, fixes #5, Widgets #6, Comet #1 and nova/tools#2'
    expect(
      extractRefs(
        text,
        SELF,
        new Map([
          ['orbit', 'acme/orbit'],
          ['comet', 'nova/comet'],
        ]),
      ),
    ).toEqual([
      { repo: 'acme/orbit', number: 7 },
      { repo: 'acme/widgets', number: 4 },
      { repo: 'acme/widgets', number: 5 },
      { repo: 'acme/widgets', number: 6 },
      { repo: 'nova/comet', number: 1 },
      { repo: 'nova/tools', number: 2 },
    ])
  })

  it('keeps capitalized verbs local and follows repository aliases and dot names', () => {
    const text = 'Background ...see #4, Addresses #5, Tracks #6, .orbit #7, oldname #8'
    expect(repositoryCandidates(text, SELF, 8)).toEqual(['acme/.orbit', 'acme/oldname'])
    expect(
      extractRefs(
        text,
        SELF,
        new Map([
          ['.orbit', 'acme/.orbit'],
          ['oldname', 'acme/newname'],
        ]),
      ),
    ).toEqual([
      { repo: SELF.repo, number: 4 },
      { repo: SELF.repo, number: 5 },
      { repo: SELF.repo, number: 6 },
      { repo: 'acme/.orbit', number: 7 },
      { repo: 'acme/newname', number: 8 },
    ])
  })

  it('bounds repository probes and skips code and duplicate names', () => {
    expect(repositoryCandidates('`Ghost #1` Orbit #2 Orbit #3 Comet #4 Star #5', SELF, 2)).toEqual([
      'acme/Orbit',
      'acme/Comet',
    ])
  })

  it('reads local, cross-repository and URL references in order, once each', () => {
    const text =
      'See #4, acme/lib#12 and https://github.com/other/svc/pull/7. Again #4 and acme/lib#12.'
    expect(extractRefs(text, SELF)).toEqual([
      { repo: 'acme/widgets', number: 4 },
      { repo: 'acme/lib', number: 12 },
      { repo: 'other/svc', number: 7 },
    ])
  })

  it('reads an issue URL and a pull request URL, and keeps a URL out of the local pattern', () => {
    const refs = extractRefs(
      'https://github.com/acme/widgets/issues/3 https://github.com/acme/widgets/pull/3#issuecomment-1',
      SELF,
    )
    expect(refs).toEqual([{ repo: 'acme/widgets', number: 3 }])
  })

  it('skips the pull request itself, code spans, fenced code, and look-alikes', () => {
    const text = [
      'Closes #9 and `#5`.',
      '```',
      'fix #6',
      '```',
      'color #fff, v1#2x, a&#39; and path/to#8',
      'real #10',
    ].join('\n')
    expect(extractRefs(text, SELF)).toEqual([
      { repo: 'path/to', number: 8 },
      { repo: 'acme/widgets', number: 10 },
    ])
  })

  it('finds nothing in text without references', () => {
    expect(extractRefs('', SELF)).toEqual([])
    expect(extractRefs('no links here', SELF)).toEqual([])
  })
})

describe('dependencyRefs', () => {
  it('recognizes mixed lists of local, qualified and linked references', () => {
    const text =
      'Depends on both #7 and acme/lib#8. Requires either #2 or https://github.com/nova/Orbit/pull/3'
    expect(repositoryCandidates(text, SELF, 8)).toEqual([])
    expect(dependencyRefs(text, SELF).map(refKey)).toEqual([
      'acme/widgets#7',
      'acme/lib#8',
      'acme/widgets#2',
      'nova/Orbit#3',
    ])
  })

  it('limits a linked declaration to its destination and ignores incidental verbs in titles', () => {
    const text =
      '[Depends on Orbit #3](https://github.com/nova/Orbit/pull/3) (see Orbit #8 for background). Related: [Fix crash after restart](https://github.com/nova/Orbit/pull/4)'
    const repositories = { found: new Map([['orbit', 'nova/Orbit']]), probed: new Set(['orbit']) }
    expect(dependencyRefs(text, SELF, repositories).map(refKey)).toEqual(['nova/Orbit#3'])
  })

  it('lets an outer declaration govern the list and a linked subject govern its destination', () => {
    const text =
      'Depends on [Requires the API change](https://github.com/nova/Orbit/pull/1) and Orbit #7. [This PR depends on Orbit #3](https://github.com/nova/Orbit/pull/3)'
    const repositories = { found: new Map([['orbit', 'nova/Orbit']]), probed: new Set(['orbit']) }
    expect(dependencyRefs(text, SELF, repositories).map(refKey)).toEqual([
      'nova/Orbit#1',
      'nova/Orbit#7',
      'nova/Orbit#3',
    ])
  })

  it('reads an article or preposition before #N as prose, not a repository', () => {
    const text = 'Depends on the #7080. Must land after outside #6611.'
    expect(repositoryCandidates(text, SELF, 8)).toEqual([])
    const problems: string[] = []
    const repositories = { found: new Map<string, string | null>(), probed: new Set<string>() }
    expect(
      dependencyRefs(text, SELF, repositories, (problem) => problems.push(problem)).map(refKey),
    ).toEqual(['acme/widgets#7080', 'acme/widgets#6611'])
    expect(problems).toEqual([])
  })

  it('keeps any word that names no repository local, and asks only about a found one', () => {
    const text = 'Must land after turn #8 and after Orbit #3.'
    const problems: string[] = []
    const repositories = {
      found: new Map<string, string | null>([['orbit', 'nova/Orbit']]),
      probed: new Set(['turn', 'orbit']),
    }
    expect(
      dependencyRefs(text, SELF, repositories, (problem) => problems.push(problem)).map(refKey),
    ).toEqual(['acme/widgets#8', 'nova/Orbit#3'])
    expect(problems).toEqual(['Please clarify which repository you mean by `Orbit #3`.'])
  })

  it.each([
    'after #7 but before #8 and #9',
    '1) after #7 but before #8 and #9',
    'after #7 but before owner/repo#8',
    'after #7 but before #8, owner/repo#9, and #10',
    'after #7 till owner/after#8 and #9',
    'Merge after #7 but before/at #8',
    'after #7 but before PR #8',
    'after #7 but before Widgets #8 and #9',
    'after #7 but before either #8 or #9',
    'after #7 but before #8 (see #9 for context)',
    'after the [change](https://github.com/acme/widgets/pull/7) before #8 and #10',
  ])('excludes every deadline in "%s"', (text) => {
    expect(dependencyRefs(text, { ...SELF, number: 1 }).map(refKey)).toEqual(['acme/widgets#7'])
  })

  it.each([
    'Depends on #7, which was merged before this PR, and #8',
    'Depends on #7, which was blocked until yesterday, and #8',
    'Depends on #7, which was pending till Monday, and #8',
  ])('keeps both prerequisites around incidental timing in "%s"', (text) => {
    expect(dependencyRefs(text, SELF).map(refKey)).toEqual(['acme/widgets#7', 'acme/widgets#8'])
  })

  it('reads a repository in another letter case as the same one', () => {
    const text = 'See Acme/Widgets#1, nova/Orbit#3 and Nova/orbit#3.'
    expect(extractRefs(text, { ...SELF, number: 1 }).map(refKey)).toEqual(['nova/Orbit#3'])
  })

  it('keeps the outer list after a parenthetical deadline', () => {
    const text = 'Depends on #7 (needed before #8) and #9'
    expect(dependencyRefs(text, { ...SELF, number: 1 }).map(refKey)).toEqual([
      'acme/widgets#7',
      'acme/widgets#9',
    ])
  })

  it('keeps a precondition inside its aside', () => {
    const text = 'after #7 but before #8 (requires #10) and #11'
    expect(dependencyRefs(text, { ...SELF, number: 1 }).map(refKey)).toEqual([
      'acme/widgets#7',
      'acme/widgets#10',
    ])
  })

  it.each([
    'Depends on #7 and is tracked in #9',
    'Depends on #7 (needed before #8) and is tracked in #9',
    'Depends on #7; tracking in #9',
  ])('leaves the tracking clause out of "%s"', (text) => {
    expect(dependencyRefs(text, { ...SELF, number: 1 }).map(refKey)).toEqual(['acme/widgets#7'])
  })

  it.each([
    ['Depends on #7, which is tracked in #9, and #8', ['acme/widgets#7', 'acme/widgets#8']],
    ['Depends on #7 (the migration; not the rollout), with background in #8', ['acme/widgets#7']],
    ['after #7 (🚧) but before #8 and #9', ['acme/widgets#7']],
  ])('keeps the outer clause right in "%s"', (text, refs) => {
    expect(dependencyRefs(text, { ...SELF, number: 1 }).map(refKey)).toEqual(refs)
  })

  it.each([
    ['Depends on the change tracked in #7', ['acme/widgets#7']],
    ['Blocked by the bug tracked in #9', ['acme/widgets#9']],
  ])('keeps a prerequisite described by where it is tracked in "%s"', (text, refs) => {
    expect(dependencyRefs(text, { ...SELF, number: 1 }).map(refKey)).toEqual(refs)
  })

  it('keeps a reference after an incidental before and a preposition', () => {
    expect(
      dependencyRefs('Depends on the change discussed before in #7', SELF).map(refKey),
    ).toEqual(['acme/widgets#7'])
  })

  it('skips clarification for a repository shorthand in a deadline', () => {
    const problems: string[] = []
    const repositories = {
      found: new Map([['platform', 'nova/Platform']]),
      probed: new Set(['platform']),
    }
    const refs = dependencyRefs('after #7 but before Platform #8', SELF, repositories, (problem) =>
      problems.push(problem),
    )
    expect(refs.map(refKey)).toEqual(['acme/widgets#7'])
    expect(problems).toEqual([])
  })

  it('keeps a prerequisite when before describes a hook', () => {
    expect(dependencyRefs('Depends on the before hook from #7', SELF).map(refKey)).toEqual([
      'acme/widgets#7',
    ])
  })

  it('keeps a deadline word inside a repository name', () => {
    const repositories = {
      found: new Map([['release-before', 'nova/release-before']]),
      probed: new Set(['release-before']),
    }
    expect(dependencyRefs('Depends on release-before #7', SELF, repositories).map(refKey)).toEqual([
      'nova/release-before#7',
    ])
  })

  it('resumes prerequisites after a later precondition', () => {
    expect(
      dependencyRefs('after #7 until #8 and #9, then requires #10', { ...SELF, number: 1 }).map(
        refKey,
      ),
    ).toEqual(['acme/widgets#7', 'acme/widgets#10'])
  })

  it('still probes a capitalized word and keeps a reference after before unresolved', () => {
    expect(repositoryCandidates('Depends on Via #7', SELF, 8)).toEqual(['acme/Via'])
    expect(dependencyRefs('Merge after #7 but before #8', SELF).map(refKey)).toEqual([
      'acme/widgets#7',
    ])
    const repositories = {
      found: new Map([['before', 'nova/Before']]),
      probed: new Set(['before']),
    }
    expect(dependencyRefs('Depends on Before #7', SELF, repositories).map(refKey)).toEqual([
      'nova/Before#7',
    ])
  })

  it('keeps the dependency phrase inside a link and uses only its destination', () => {
    expect(
      dependencyRefs('[Depends on Orbit #3](https://github.com/nova/Orbit/pull/3)', SELF),
    ).toEqual([{ repo: 'nova/Orbit', number: 3 }])
  })

  it('treats Both as a repository name outside a coordinated list', () => {
    expect(repositoryCandidates('Depends on both #7 and Orbit #8', SELF, 8)).toEqual(['acme/Orbit'])
    expect(repositoryCandidates('Depends on Both #7', SELF, 8)).toEqual(['acme/Both'])
    expect(repositoryCandidates('Depends on neither #7 nor #8', SELF, 8)).toEqual([])
    expect(dependencyRefs('Depends on either #7 or #8', SELF)).toEqual([
      { repo: SELF.repo, number: 7 },
      { repo: SELF.repo, number: 8 },
    ])
  })

  it('never assumes a named dependency is local without a lookup', () => {
    expect(dependencyRefs('Depends on Orbit #7', SELF)).toEqual([])
  })

  it('takes only the references on a line that makes them a precondition', () => {
    const text = [
      'Fixes #1.',
      'Depends on #12 and acme/lib#3.',
      'Blocked by https://github.com/other/svc/pull/7',
      'This is stacked on #20.',
      'See also #30 for background.',
    ].join('\n')
    expect(dependencyRefs(text, SELF)).toEqual([
      { repo: 'acme/widgets', number: 12 },
      { repo: 'acme/lib', number: 3 },
      { repo: 'other/svc', number: 7 },
      { repo: 'acme/widgets', number: 20 },
    ])
  })

  it('recognizes the other ways of saying it, in any case', () => {
    for (const line of [
      'REQUIRES #5',
      'waiting on #5',
      'Waiting for #5',
      'needs #5',
      'merge after #5',
      'land after #5',
      'based on #5',
      'builds on #5',
      'build on #5',
      'depend on #5',
      'dependent on #5',
    ]) {
      expect(dependencyRefs(line, SELF)).toEqual([{ repo: 'acme/widgets', number: 5 }])
    }
  })

  it('ignores a keyword inside code, a self reference, and a line without a reference', () => {
    expect(dependencyRefs('`depends on #5`', SELF)).toEqual([])
    expect(dependencyRefs('depends on #9', SELF)).toEqual([])
    expect(dependencyRefs('depends on nothing', SELF)).toEqual([])
    expect(dependencyRefs('afterwards see #5', SELF)).toEqual([])
  })

  it('ignores a keyword that does not lead up to the reference', () => {
    expect(dependencyRefs('Refs #5: the retained jobs require handlers.', SELF)).toEqual([])
    expect(dependencyRefs('This requires care. See #5.', SELF)).toEqual([])
    expect(dependencyRefs(`Requires ${'much '.repeat(20)}thought, see #5`, SELF)).toEqual([])
    expect(dependencyRefs('Tracked in #4; depends on #5.', SELF)).toEqual([
      { repo: 'acme/widgets', number: 5 },
    ])
  })
})

describe('names', () => {
  it('names a local reference by number and another repository in full', () => {
    expect(refKey({ repo: 'a/b', number: 3 })).toBe('a/b#3')
    expect(refName({ repo: 'a/b', number: 3 }, 'a/b')).toBe('#3')
    expect(refName({ repo: 'c/d', number: 3 }, 'a/b')).toBe('c/d#3')
  })
})
