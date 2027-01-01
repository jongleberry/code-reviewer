import { describe, expect, it } from 'vitest'

import { dependencyRefs, extractRefs, refKey, repositoryCandidates } from './links-refs.mts'

const SELF = { repo: 'acme/widgets', number: 9 }
const keys = (text: string) => extractRefs(text, SELF).map(refKey)
const html = (href: string, label = '#4022') => `<li>fix (<a href="${href}">${label}</a>)</li>`
const markdown = (href: string, label = '#4022') => `fix ([${label}](${href}))`

describe.each([
  ['HTML', html],
  ['Markdown', markdown],
  ['angle-bracket Markdown', (href: string, label?: string) => markdown(`<${href}>`, label)],
])('the #N text of a %s link', (_form, link) => {
  it.each(['issues', 'pull'])('takes its repository from a %s URL', (kind) => {
    expect(keys(link(`https://github.com/other/lib/${kind}/4022`))).toEqual(['other/lib#4022'])
    expect(keys(link(`https://redirect.github.com/other/lib/${kind}/4022`))).toEqual([
      'other/lib#4022',
    ])
  })

  it.each([
    'https://github.com/other/lib/tree/HEAD/packages/x/issues/4022',
    'https://redirect.github.com/other/lib/tree/HEAD/issues/4022',
    'https://github.com.example.com/other/lib/issues/4022',
    'https://evil.example/redirect.github.com/other/lib/issues/4022',
    'https://github.com/acme/widgets/commit/abc123',
  ])('is left unresolved by %s', (href) => {
    expect(keys(link(href))).toEqual([])
    expect(keys(link(href, 'see #4022'))).toEqual([])
    expect(repositoryCandidates(link(href, 'Orbit #4022'), SELF, 8)).toEqual([])
  })

  it('is this repository’s when the URL is', () => {
    expect(keys(link('https://github.com/acme/widgets/issues/7', '#7'))).toEqual(['acme/widgets#7'])
  })

  it('leaves the references around it local', () => {
    const text = `Fixes #1, ${link('https://example.com')} and #2\n\nCloses #3`
    expect(keys(text)).toEqual(['acme/widgets#1', 'acme/widgets#2', 'acme/widgets#3'])
  })

  it('keeps a repository the text itself names', () => {
    expect(keys(link('https://example.com', 'nova/tools#2'))).toEqual(['nova/tools#2'])
  })

  it('keeps a repository its text names beside the destination', () => {
    const text = link('https://redirect.github.com/other/lib/issues/5', 'nova/tools#2')
    expect(keys(text)).toEqual(['other/lib#5', 'nova/tools#2'])
    expect(dependencyRefs(`Depends on ${text}`, SELF).map(refKey)).toEqual(keys(text))
  })

  it('names a dependency by its URL, and none by a link elsewhere', () => {
    const issue = link('https://redirect.github.com/other/lib/issues/4022')
    expect(dependencyRefs(`Depends on ${issue}`, SELF).map(refKey)).toEqual(['other/lib#4022'])
    expect(dependencyRefs(`Depends on ${link('https://example.com')}`, SELF)).toEqual([])
  })

  it('lets its text declare the dependency', () => {
    const text = link('https://github.com/other/lib/pull/5', 'depends on this')
    expect(dependencyRefs(text, SELF).map(refKey)).toEqual(['other/lib#5'])
  })
})

describe.each([
  ['HTML', (label: string) => html('https://github.com/other/lib/issues/5', label)],
  [
    'redirect',
    (label: string) => markdown('https://redirect.github.com/other/lib/issues/5', label),
  ],
])('a reference named in the text of a %s issue link', (_form, link) => {
  it.each([
    ['depends on nova/tools#2', ['other/lib#5', 'nova/tools#2']],
    ['depends on this and nova/tools#2', ['other/lib#5', 'nova/tools#2']],
    ['the fix, blocked by nova/tools#2', ['nova/tools#2']],
    ['see nova/tools#2, depends on this', ['other/lib#5']],
    ['depends on this, tracked in nova/tools#2', ['other/lib#5']],
    ['nova/tools#2', []],
  ])('is a dependency when the words before it say so: %j', (label, expected) => {
    expect(dependencyRefs(link(label), SELF).map(refKey)).toEqual(expected)
  })

  it('reads a deadline on a known repository as prose does', () => {
    const text = 'depends on nova/tools#2 before Orbit #8 and nova/tools#3'
    const found = new Map([['orbit', 'nova/Orbit']])
    const lookup = { found, probed: new Set(['orbit']) }
    expect(dependencyRefs(text, SELF, lookup).map(refKey)).toEqual(['nova/tools#2'])
    const linked = dependencyRefs(link(text), SELF, lookup).map(refKey)
    expect(linked).toEqual(['other/lib#5', 'nova/tools#2'])
  })

  it('does not make a later reference one', () => {
    const text = `${link('depends on nova/tools#2')} See #7`
    expect(dependencyRefs(text, SELF).map(refKey)).toEqual(['other/lib#5', 'nova/tools#2'])
  })
})

describe('HTML link markup', () => {
  const href = 'https://example.com'

  it.each([
    `<a href='${href}'>#4</a>`,
    `<A HREF="${href}">#4</A >`,
    `<a href=${href}>#4</a>`,
    `<a title="x > y" data-href="https://github.com/a/b/issues/4" href="${href}">#4</a>`,
    `<a\n  class="c"\n  href = "${href}"\n>\n<code>#4</code>\n</a>`,
    `<a href="${href}">[#4]</a>`,
    `<a href="">#4</a>`,
    `<a href>#4</a>`,
    `<a href="../issues/4">#4</a>`,
    `<a href="${href}">#4`,
  ])('reads %j as a link', (text) => {
    expect(keys(`${text}\nSee #5`)).toEqual(['acme/widgets#5'])
  })

  it.each([
    `[[#4]](${href})`,
    `[\\[#4\\]](${href})`,
    `[#4 [details]](${href})`,
    '[[#4]](https://github.com/other/lib/issues/4)',
  ])('reads the bracketed label of %j', (text) => {
    expect(keys(text)).not.toContain('acme/widgets#4')
    expect(dependencyRefs(`Depends on ${text}`, SELF).map(refKey)).not.toContain('acme/widgets#4')
  })

  it('keeps the lines of a label, so its words govern no later line', () => {
    const text = `<a href="${href}">depends on\nthis</a> See #7`
    expect(dependencyRefs(text, SELF)).toEqual([])
  })

  it('lets the wrapped text of an issue link govern its destination alone', () => {
    const text = '<a href="https://github.com/other/lib/issues/5">depends on\nthis</a> See #7'
    expect(dependencyRefs(text, SELF).map(refKey)).toEqual(['other/lib#5'])
  })

  it.each(['<a href="URL">#4\\</a>', '\\<a href="URL">#4</a>'])(
    'reads an issue link beside a backslash: %j',
    (text) => {
      const link = text.replace('URL', 'https://github.com/other/lib/issues/4')
      expect(keys(link)).toEqual(['other/lib#4'])
    },
  )

  it('finds an issue link inside the text of another link', () => {
    const issue = '<a href="https://github.com/other/lib/issues/4">#4</a>'
    expect(keys(`[${issue}](${href})`)).toEqual(['other/lib#4'])
  })

  it('ends an unclosed link with its line or at the next link', () => {
    const issue = 'https://github.com/other/lib/issues/6'
    expect(keys(`<a href="${href}">#4 <a href="${issue}">#6</a> #7\nFixes #8`)).toEqual([
      'other/lib#6',
      'acme/widgets#7',
      'acme/widgets#8',
    ])
  })

  it.each(['<a name="x">#4</a>', '<abbr title="x">#4</abbr>', '<a href="x>#4</a>', '#4 <a'])(
    'keeps the reference in %j, which links nowhere',
    (text) => {
      expect(keys(text)).toEqual(['acme/widgets#4'])
    },
  )

  it('reads a long malformed description in linear time', () => {
    const text = ['<a ', '<a href="', '<a x ', '[', '\\[', '[[x] ', '[x](https://', '<a href=x>']
      .map((part) => part.repeat(20_000))
      .join('\n')
    expect(keys(`${text}\n#4`)).toEqual(['acme/widgets#4'])
  })
})
