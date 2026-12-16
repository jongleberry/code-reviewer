import { createGhAuth } from '../../gh-cli/index.mts'
import { expect, it } from 'vitest'
import { manifest, workflow, uses, source, setup } from './__tests__/changelog-fixture.mts'
import { stageRuleSources } from './stage.mts'
const metadata = '{"repository":{"url":"git+https://github.com/Fruit/Tools.git"}}'
it.each(['https://api.github.com', 'https://ghe.test/api/v3'])(
  'authenticates only release and contents reads at %s',
  async (url) => {
    const { api } = createGhAuth(
      {
        CODE_REVIEWER_APP_ID: '1',
        CODE_REVIEWER_APP_PRIVATE_KEY:
          '-----BEGIN PRIVATE KEY-----\nfixture\n-----END PRIVATE KEY-----',
        ...(url === 'https://api.github.com' ? {} : { GITHUB_API_URL: url + '/' }),
      },
      () => async () => 'fixture-token',
    )
    if (!api) throw new Error('Missing App API access')
    const { out, urls, requests, read } = setup(
      url === 'https://api.github.com' ? metadata : metadata.replace('github.com', 'ghe.test'),
      '[]',
      '## 1.10.0\nfixed',
    )
    await stageRuleSources(out, {
      ...source('package.json', manifest),
      github: { url: api.url, token: () => api.token('reviewed', 'repo') },
    })
    expect(urls).toEqual([
      'https://registry.npmjs.org/%40fruit%2Fpear/latest',
      url + '/repos/Fruit/Tools/releases?per_page=100&page=1',
      url + '/repos/Fruit/Tools/contents/CHANGELOG.md',
    ])
    expect(requests.map((r) => new Headers(r.headers).get('authorization'))).toEqual([
      null,
      'Bearer fixture-token',
      'Bearer fixture-token',
    ])
    expect(requests.map((r) => r.redirect)).toEqual(['error', 'error', 'error'])
    expect(read('changelogs/1.md')).toContain('fixed')
    expect(read()).not.toContain('fixture-token')
  },
)

it.each([
  [429, {}, '', false],
  [403, { 'x-ratelimit-remaining': '0' }, '', true],
  [403, {}, '{"message":"API rate limit exceeded"}', false],
] as const)('reports exhausted quota for %s with %j', async (status, headers, body, contents) => {
  const { out, read, urls } = setup(
    ...(contents ? ['[]'] : []),
    new Response(body, { status, headers }),
  )
  await stageRuleSources(out, source(workflow, uses))
  expect(read()).toContain('fruit/pear: GitHub API quota exhausted')
  expect(read()).not.toContain('CHANGELOG.md missing')
  expect(urls).toHaveLength(contents ? 2 : 1)
})

it('keeps permission failures distinct from exhausted quota', async () => {
  const { out, read } = setup(new Response('Forbidden', { status: 403 }), 404, 404)
  await stageRuleSources(out, source(workflow, uses))
  expect(read()).toContain('could not read GitHub releases')
  expect(read()).toContain('CHANGELOG.md missing')
  expect(read()).not.toContain('quota exhausted')
})

it('keeps token failures nonfatal and private', async () => {
  const { out, read, urls } = setup()
  await stageRuleSources(out, {
    ...source(workflow, uses),
    github: {
      url: 'https://ghe.test/api/v3',
      token: async () => {
        throw new Error('private detail')
      },
    },
  })
  expect(urls).toEqual([])
  expect(read()).toContain('could not read dependency changelog')
  expect(read()).not.toContain('private detail')
})

it('does not look up a public package in a same-named Enterprise repository', async () => {
  const { out, urls, read } = setup(metadata)
  await stageRuleSources(out, {
    ...source('package.json', manifest),
    github: { url: 'https://ghe.test/api/v3', token: async () => 'unused' },
  })
  expect(urls).toEqual(['https://registry.npmjs.org/%40fruit%2Fpear/latest'])
  expect(read()).toContain('missing GitHub repository')
})

it('reports registry limits independently of GitHub', async () => {
  const { out, read } = setup(429)
  await stageRuleSources(out, source('package.json', manifest))
  expect(read()).toContain('npm quota exhausted')
})

it.each([
  'http://ghe.test',
  'https://user@ghe.test',
  'https://:password@ghe.test',
  'https://ghe.test/?query',
  'https://ghe.test/#fragment',
])('refuses unsafe API base %s', async (url) => {
  const { out, urls, read } = setup()
  await stageRuleSources(out, {
    ...source(workflow, uses),
    github: { url, token: async () => 'unused' },
  })
  expect(urls).toEqual([])
  expect(read()).toContain('could not read dependency changelog')
})
