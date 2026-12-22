import { describe, expect, it } from 'vitest'

import { renderIndex } from './index-render.mts'
import type { Staged } from './index-render.mts'

const staged = (references: string[]): Staged => ({
  instructions: [],
  policies: [],
  skills: [],
  references,
})

const render = (references: string[]) =>
  renderIndex({
    repo: { label: 'acme/web', staged: staged(references) },
    changelogs: [],
    deps: [],
    consumers: [],
    missing: [],
  })

describe('renderIndex references', () => {
  it('lists one bullet per skill references directory', () => {
    const text = render([
      'repo/skills/a/references/one.md',
      'repo/skills/a/references/deep/two.md',
      'repo/skills/b/references/other.md',
    ])
    expect(text).toContain('- repo/skills/a/references/ (2 files; open the ones the skill links)')
    expect(text).toContain('- repo/skills/b/references/ (1 file; open the ones the skill links)')
    expect(text).not.toContain('one.md')
  })

  it('groups loose references by their own directory, and a top-level references directory', () => {
    const text = render(['docs/x.md', 'docs/y.md', 'notes.md', 'references/z.md'])
    expect(text).toContain('- docs/ (2 files;')
    expect(text).toContain('- references/ (1 file;')
    expect(text).toContain('- ./ (1 file;')
  })

  it('renders hundreds of references as one line, sorted', () => {
    const many = Array.from({ length: 448 }, (_, i) => `repo/skills/s/references/f${i}.md`)
    const text = render([...many, 'repo/skills/a/references/x.md'])
    const lines = text.split('\n').filter((line) => line.startsWith('- repo/'))
    expect(lines).toEqual([
      '- repo/skills/a/references/ (1 file; open the ones the skill links)',
      '- repo/skills/s/references/ (448 files; open the ones the skill links)',
    ])
  })
})

describe('renderIndex policies', () => {
  it('names each policy folder once, for this repository and a linked one', () => {
    const policies = (dest: string, names: string[]): Staged => ({
      ...staged([]),
      policies: names.map((name) => `${dest}/.no-mistakes/rules/${name}`),
    })
    const text = renderIndex({
      repo: { label: 'acme/web', staged: policies('repo', ['a.yml', 'policies/b.yml']) },
      changelogs: [],
      deps: [
        { heading: 'lib', label: 'main', code: 'clone', staged: policies('deps/lib', ['c.yml']) },
      ],
      consumers: [],
      missing: [],
    })
    const bullets = text.split('\n').filter((line) => line.startsWith('- '))
    expect(bullets).toEqual([
      '- repo/.no-mistakes/rules/ (2 files)',
      '- deps/lib/.no-mistakes/rules/ (1 file)',
    ])
    expect(text).toContain('not rules to review this change against')
  })
})
