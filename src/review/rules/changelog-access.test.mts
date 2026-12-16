import { createGhAuth } from '../../gh-cli/index.mts'
import { expect, it, vi } from 'vitest'
import { manifest, workflow, uses, source, setup } from './__tests__/changelog-fixture.mts'
import { parseRepoConfig } from './config.mts'
import { stageRuleSources } from './stage.mts'
const metadata = '{"repository":{"url":"git+https://github.com/Fruit/Tools.git"}}'
it.each([
  ['https://api.github.com', 'github.com'],
  ['https://ghe.test/api/v3', 'ghe.test'],
  ['https://api.fruit.ghe.com', 'fruit.ghe.com'],
])('authenticates only release and contents reads at %s', async (url, host) => {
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
    metadata.replace('github.com', host),
    '[]',
    '## 1.10.0\nfixed',
  )
  await stageRuleSources(out, {
    ...source('package.json', manifest),
    repoId: 'fruit/app',
    github: { url: api.url, token: () => api.token('fruit', 'app') },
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
})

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
    repoId: 'Fruit/app',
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

it.each([
  ['fruit/app', [], true],
  ['other/app', [], false],
  ['other/app', ['Fruit/Pear'], true],
  ['other/app', ['fruit/other'], false],
  [undefined, [], false],
] as const)(
  'scopes workflow changelog access for %s consuming %j',
  async (repoId, repos, authenticated) => {
    const { out, requests, read } = setup('[]', '## 1.10.0\nfixed')
    const token = vi.fn(async () => 'fixture-token')
    const config = parseRepoConfig(
      JSON.stringify({ consumes: repos.map((repo) => ({ repo })) }),
      'other/app.json',
    )
    const base = source(workflow, uses)
    await stageRuleSources(out, {
      ...base,
      ...(repoId && { repoId }),
      configs: { byRepo: new Map([['other/app', config]]), byOwner: new Map(), problems: [] },
      related: base.related.map((item) => ({ ...item, repo: 'fruit/pear' })),
      github: { url: 'https://api.github.com', token },
    })
    expect(token).toHaveBeenCalledTimes(authenticated ? 1 : 0)
    const header = authenticated ? 'Bearer fixture-token' : null
    expect(requests.map((request) => new Headers(request.headers).get('authorization'))).toEqual([
      header,
      header,
    ])
    expect(read('changelogs/1.md')).toContain('fixed')
  },
)

it('does not reuse a cached credential for another owner in the same review', async () => {
  const { out, requests, read } = setup('[]', '## 1.10.0\nfirst', '[]', '## 1.10.0\nsecond')
  await stageRuleSources(out, {
    ...source(workflow, uses + '\n' + uses.replace('fruit/pear', 'other/tool')),
    repoId: 'fruit/app',
    github: { url: 'https://api.github.com', token: async () => 'fixture-token' },
  })
  expect(requests.map((request) => new Headers(request.headers).get('authorization'))).toEqual([
    'Bearer fixture-token',
    'Bearer fixture-token',
    null,
    null,
  ])
  expect(read('changelogs/2.md')).toContain('second')
})

it('reads external npm changelogs anonymously without a configured link', async () => {
  const { out, requests, read } = setup(metadata, '[]', '## 1.10.0\npublic')
  const token = vi.fn(async () => 'unused')
  await stageRuleSources(out, {
    ...source('package.json', manifest),
    repoId: 'other/app',
    github: { url: 'https://api.github.com', token },
  })
  expect(token).not.toHaveBeenCalled()
  expect(requests.map((request) => new Headers(request.headers).get('authorization'))).toEqual([
    null,
    null,
    null,
  ])
  expect(read('changelogs/1.md')).toContain('public')
})
