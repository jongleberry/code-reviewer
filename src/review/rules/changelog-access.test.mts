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

const bearer = (requests: RequestInit[]) =>
  requests.map((request) => new Headers(request.headers).get('authorization'))
const publicRepo = '{"private":false,"visibility":"public"}'
const viaToken = 'Bearer fixture-token'
function consumer(repos: readonly string[]) {
  return {
    byRepo: new Map([
      [
        'other/app',
        parseRepoConfig(
          JSON.stringify({ consumes: repos.map((repo) => ({ repo })) }),
          'other/app.json',
        ),
      ],
    ]),
    byOwner: new Map(),
    problems: [],
  }
}
function related(base: ReturnType<typeof source>, repo = 'fruit/pear') {
  return base.related.map((item) => ({ ...item, repo }))
}

it.each([
  ['fruit/app', []],
  ['other/app', ['Fruit/Pear']],
] as const)(
  'reads allowlisted repositories for %s with the credential, without a visibility check',
  async (repoId, repos) => {
    const { out, requests, read } = setup('[]', '## 1.10.0\nfixed')
    const token = vi.fn(async () => 'fixture-token')
    const base = source(workflow, uses)
    await stageRuleSources(out, {
      ...base,
      repoId,
      configs: consumer(repos),
      related: related(base),
      github: { url: 'https://api.github.com', token },
    })
    expect(token).toHaveBeenCalledTimes(1)
    expect(bearer(requests)).toEqual([viaToken, viaToken])
    expect(read('changelogs/1.md')).toContain('fixed')
  },
)

it.each([
  ['other/app', ['fruit/other']],
  [undefined, []],
] as const)(
  'reads a public third-party repository for %s with the credential after a visibility check',
  async (repoId, repos) => {
    const { out, requests, urls, read } = setup(publicRepo, '[]', '## 1.10.0\nfixed')
    const base = source(workflow, uses)
    await stageRuleSources(out, {
      ...base,
      ...(repoId && { repoId }),
      configs: consumer(repos),
      related: related(base),
      github: { url: 'https://api.github.com', token: async () => 'fixture-token' },
    })
    expect(urls[0]).toBe('https://api.github.com/repos/fruit/pear')
    expect(bearer(requests)).toEqual([viaToken, viaToken, viaToken])
    expect(requests.map((request) => request.redirect)).toEqual(['error', 'error', 'error'])
    expect(read('changelogs/1.md')).toContain('fixed')
  },
)

it.each([
  ['private', '{"private":true,"visibility":"private"}'],
  ['internal', '{"private":false,"visibility":"internal"}'],
  ['unspecified', '{}'],
  ['missing', 404],
] as const)('skips a %s third-party repository without reading it', async (_name, response) => {
  const { out, requests, urls, read } = setup(response, '[]', '## 1.10.0\nsecret')
  const base = source(workflow, uses)
  await stageRuleSources(out, {
    ...base,
    repoId: 'other/app',
    configs: consumer([]),
    related: related(base),
    github: { url: 'https://api.github.com', token: async () => 'fixture-token' },
  })
  expect(urls).toEqual(['https://api.github.com/repos/fruit/pear'])
  expect(bearer(requests)).toEqual([viaToken])
  expect(read()).toContain('fruit/pear 1.2.0 → 1.10.0: repository is not public')
})

it.each([
  ['a failed read', new Response('boom', { status: 500 })],
  ['exhausted quota', new Response('', { status: 429 })],
  ['malformed data', 'not json'],
])('falls back to anonymous reads when the visibility check has %s', async (_name, response) => {
  const { out, requests, read } = setup(response, '[]', '## 1.10.0\npublic')
  const base = source(workflow, uses)
  await stageRuleSources(out, {
    ...base,
    repoId: 'other/app',
    configs: consumer([]),
    related: related(base),
    github: { url: 'https://api.github.com', token: async () => 'fixture-token' },
  })
  expect(bearer(requests)).toEqual([viaToken, null, null])
  expect(read('changelogs/1.md')).toContain('public')
})

it('falls back to anonymous reads when the credential is unavailable for a third-party repository', async () => {
  const { out, requests, read } = setup('[]', '## 1.10.0\npublic')
  const base = source(workflow, uses)
  await stageRuleSources(out, {
    ...base,
    repoId: 'other/app',
    configs: consumer([]),
    related: related(base),
    github: {
      url: 'https://api.github.com',
      token: async () => {
        throw new Error('private detail')
      },
    },
  })
  expect(bearer(requests)).toEqual([null, null])
  expect(read('changelogs/1.md')).toContain('public')
  expect(read()).not.toContain('private detail')
})

it('reads a third-party repository anonymously when the reviewer has no credential', async () => {
  const { out, requests, read } = setup('[]', '## 1.10.0\npublic')
  await stageRuleSources(out, source(workflow, uses))
  expect(bearer(requests)).toEqual([null, null])
  expect(read('changelogs/1.md')).toContain('public')
})

it('shares one credential across repositories and checks each third-party repository once', async () => {
  const { out, requests, read } = setup(
    '[]',
    '## 1.10.0\nfirst',
    publicRepo,
    '[]',
    '## 1.10.0\nsecond',
  )
  const token = vi.fn(async () => 'fixture-token')
  await stageRuleSources(out, {
    ...source(workflow, uses + '\n' + uses.replace('fruit/pear', 'other/tool')),
    repoId: 'fruit/app',
    github: { url: 'https://api.github.com', token },
  })
  expect(token).toHaveBeenCalledTimes(1)
  expect(bearer(requests)).toEqual([viaToken, viaToken, viaToken, viaToken, viaToken])
  expect(read('changelogs/2.md')).toContain('second')
})

it('reads external npm changelogs anonymously when no credential is configured', async () => {
  const { out, requests, read } = setup(metadata, '[]', '## 1.10.0\npublic')
  await stageRuleSources(out, { ...source('package.json', manifest), repoId: 'other/app' })
  expect(bearer(requests)).toEqual([null, null, null])
  expect(read('changelogs/1.md')).toContain('public')
})
