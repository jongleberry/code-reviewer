import { expect, it } from 'vitest'

import { setup, source, steps, uses, workflow } from './__tests__/changelog-fixture.mts'
import { rangesRead } from './changelog-pages.mts'
import { input } from './stage-fixture.mts'
import { stageRuleSources } from './stage.mts'

const bump = (old: string, next: string, name = 'pear') => ({ name, action: false, old, next })

it.each([
  ['a minor bump down to the old version', '1.2.0', '1.3.0', ['1.3.0', '1.2.0'], true],
  ['a patch bump down to an older patch', '1.2.3', '1.2.5', ['1.2.5', '1.2.4', '1.2.2'], true],
  ['a patch bump that has not reached the old version', '1.2.3', '1.2.5', ['1.2.5'], false],
  // 1.3.0 may be older than the 1.2.5 backport.
  ['a backported old version', '1.2.5', '1.3.1', ['1.3.1', '1.2.5'], false],
  ['a backported old version, past its minor', '1.2.5', '1.3.1', ['1.3.1', '1.2.5', '1.2.0'], true],
  ['a major bump without the first major release', '1.9.0', '2.0.1', ['2.0.1', '1.9.0'], false],
  ['a major bump', '1.9.0', '2.0.1', ['2.0.1', '2.0.0', '1.9.0'], true],
  ['a skipped major', '1.9.0', '3.0.0', ['3.0.0', '1.9.0'], false],
  ['a far-off major', '1.0.0', '4294967297.0.0', ['4294967297.0.0', '1.0.0'], false],
  ['rolling action tags', '4', '5', ['v5.1.0', 'v5.0.0', 'v4.3.0'], true],
  ['no release in the range', '1.2.0', '1.3.0', ['1.2.0', '1.1.0'], false],
  ['tags of another package', '1.2.0', '1.3.0', ['fig@1.3.0', 'fig@1.2.0'], false],
  [
    'an unprefixed series below a prefixed range',
    '1.2.0',
    '1.3.0',
    ['pear@1.3.0', 'v1.2.0'],
    false,
  ],
  ['both tag spellings of a package', '1.2.0', '1.3.0', ['pear@1.3.0', 'pear_v1.2.0'], true],
  ['a prefixed series', '1.2.0', '1.3.0', ['pear@1.3.0', 'fig@9.0.0', 'pear@1.2.0'], true],
])('tells whether older pages matter for %s', (_, old, next, tags, expected) => {
  expect(rangesRead(tags, [bump(old, next)])).toBe(expected)
})

it('needs every package of a group', () => {
  const ranges = [bump('1.2.0', '1.3.0'), bump('1.2.0', '1.3.0', 'fig')]
  const tags = ['pear@1.3.0', 'fig@1.3.0', 'pear@1.2.0']
  expect(rangesRead(tags, ranges)).toBe(false)
  expect(rangesRead([...tags, 'fig@1.2.0'], ranges)).toBe(true)
})

const page = (...first: string[]) =>
  JSON.stringify(
    Array.from({ length: 100 }, (_, index) => ({
      tag_name: first[index] ?? 'v0.1.' + (100 - index),
      body: 'fixed',
    })),
  )

it('stops at the first page that holds the whole range, without a note', async () => {
  const { out, read, urls } = setup(page('v1.10.0', 'v1.3.0', 'v1.2.0'), page(), page())
  await stageRuleSources(out, source(workflow, uses))
  expect(urls).toHaveLength(1)
  expect(read()).not.toContain('release page limit')
  expect(read('changelogs/1.md')).toContain('v1.3.0')
})

it('reads on to a range that ends on a later page', async () => {
  const { out, read, urls } = setup(page('v1.10.0'), page('v1.3.0', 'v1.2.0'), page())
  await stageRuleSources(out, source(workflow, uses))
  expect(urls).toHaveLength(2)
  expect(read()).not.toContain('release page limit')
  expect(read('changelogs/1.md')).toContain('v1.3.0')
})

it('notes the page limit when part of the range may be older', async () => {
  const { out, read, urls } = setup(page('v1.10.0'), page(), page())
  await stageRuleSources(out, source(workflow, uses))
  expect(urls).toHaveLength(3)
  expect(read()).toContain('release page limit reached')
})

it('names the dependency whose changelog the byte limit cuts', async () => {
  const release = (body: string) => JSON.stringify([{ tag_name: 'v1.3.0', body }])
  const { out, read } = setup(release('x'.repeat(40_000)), release('short'))
  const text = (version: string) => async () =>
    steps(`- uses: fruit/pear@v${version}\n- uses: fruit/fig@v${version}`)
  await stageRuleSources(
    out,
    input({ changedPaths: [workflow], readBase: text('1.2.0'), readHead: text('1.3.0') }),
  )
  const notes = read()
    .split('\n')
    .filter((line) => line.includes('limit of 32768 bytes'))
  expect(notes).toHaveLength(1)
  expect(notes[0]).toContain('fruit/pear 1.2.0 → 1.3.0')
})
