import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, onTestFinished, vi } from 'vitest'
import { input } from '../stage-fixture.mts'
export const bump = { name: '@fruit/pear', action: false, old: '1.2.0', next: '1.10.0' }
export const manifest = '{"dependencies":{"@fruit/pear":"^VERSION"}}'
export const workflow = '.github/workflows/build.yml'
export const uses = '- uses: fruit/pear/sub@vVERSION'
export function steps(text: string) {
  return (
    'jobs:\n  build:\n    steps:\n' +
    text
      .split('\n')
      .map((line) => '      ' + line)
      .join('\n')
  )
}
export function source(path: string, template: string) {
  if (path === workflow) template = steps(template)
  return input({
    changedPaths: [path],
    readBase: async () => template.replaceAll('VERSION', bump.old),
    readHead: async () => template.replaceAll('VERSION', bump.next),
  })
}
export function setup(...responses: (string | number | Response)[]) {
  onTestFinished(() => {
    vi.unstubAllGlobals()
  })
  const out = mkdtempSync(join(tmpdir(), 'changelogs-'))
  onTestFinished(() => rmSync(out, { recursive: true, force: true }))
  const urls: string[] = []
  const requests: RequestInit[] = []
  onTestFinished(() => {
    for (const request of requests) expect(request.signal).toBeInstanceOf(AbortSignal)
  })
  vi.stubGlobal('fetch', async (url: string, options: RequestInit) => {
    urls.push(url)
    requests.push(options)
    const value = responses.shift() ?? 404
    if (value instanceof Response) return value
    return typeof value === 'string' ? new Response(value) : new Response(null, { status: value })
  })
  return {
    out,
    urls,
    requests,
    read: (path = 'INDEX.md') => readFileSync(join(out, 'rules', path), 'utf8'),
  }
}
