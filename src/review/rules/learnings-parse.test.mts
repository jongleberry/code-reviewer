import { describe, expect, it } from 'vitest'

import { resolveLearnings } from '../settings.mts'
import { parseRepoConfig, type RepoConfigs } from './config.mts'

const FILE = 'acme/web.json'

describe('parseRepoConfig learnings', () => {
  it('reads the service URL, trims a trailing slash, and defaults the token variable', () => {
    expect(
      parseRepoConfig('{"learnings":{"url":"https://learn.example/"}}', FILE).learnings,
    ).toEqual({ url: 'https://learn.example', tokenEnv: 'AGENT_LEARNINGS_TOKEN' })
    expect(
      parseRepoConfig(
        '{"learnings":{"url":"http://127.0.0.1:8787","tokenEnv":"MY_TOKEN"}}',
        'acme.json',
        'owner',
      ).learnings,
    ).toEqual({ url: 'http://127.0.0.1:8787', tokenEnv: 'MY_TOKEN' })
  })

  it('enables writing only explicitly', () => {
    expect(
      parseRepoConfig('{"learnings":{"url":"https://learn.example","write":true}}', FILE).learnings
        ?.write,
    ).toBe(true)
  })
  it.each([
    ['invalid write', '{"url":"https://learn.example","write":"yes"}', 'write: must be a boolean'],
    ['not an object', '"https://learn.example"', 'must be an object'],
    ['no URL', '{}', 'url: must be an https:// URL'],
    [
      'plain http to another host',
      '{"url":"http://learn.example"}',
      'url: must be an https:// URL',
    ],
    ['a URL with a query', '{"url":"https://learn.example/?t=1"}', 'url: must be'],
    ['a URL ending in a bare ?', '{"url":"https://learn.example/?"}', 'url: must be'],
    ['a URL ending in a bare #', '{"url":"https://learn.example#"}', 'url: must be'],
    ['a URL with credentials', '{"url":"https://u:p@learn.example"}', 'url: must be'],
    ['not a URL', '{"url":"learn"}', 'url: must be'],
    [
      'a token variable that is not a name',
      '{"url":"https://l.example","tokenEnv":"a-b"}',
      'tokenEnv',
    ],
    ['an unknown key', '{"url":"https://l.example","token":"x"}', 'unknown key "token"'],
  ])('rejects %s with a problem naming the file and key', (_name, value, reason) => {
    const parsed = parseRepoConfig(`{"learnings":${value}}`, FILE)
    expect(parsed.learnings).toBeUndefined()
    expect(parsed.problems).toEqual([expect.stringContaining(`${FILE} learnings`)])
    expect(parsed.problems.join()).toContain(reason)
  })

  it('ignores it in the reviewed repository own file and says it is machine-only', () => {
    const file = 'acme/web/.code-reviewer.json'
    expect(
      parseRepoConfig('{"learnings":{"url":"https://l.example"}}', file, 'target').problems,
    ).toEqual([`${file}: learnings is machine-only; ignored`])
  })

  it('resolves the repository file over the owner file, and none when neither sets it', () => {
    const repo = parseRepoConfig('{"learnings":{"url":"https://repo.example"}}', FILE)
    const owner = parseRepoConfig(
      '{"learnings":{"url":"https://owner.example"}}',
      'acme.json',
      'owner',
    )
    const configs: RepoConfigs = {
      byRepo: new Map([['acme/web', repo]]),
      byOwner: new Map([['acme', owner]]),
      problems: [],
    }
    expect(resolveLearnings(configs, 'acme/web')).toEqual({
      value: { url: 'https://repo.example', tokenEnv: 'AGENT_LEARNINGS_TOKEN' },
      from: 'machine repo',
    })
    expect(resolveLearnings(configs, 'acme/api').value?.url).toBe('https://owner.example')
    expect(resolveLearnings(configs, 'other/api')).toEqual({ value: undefined, from: null })
  })
})
