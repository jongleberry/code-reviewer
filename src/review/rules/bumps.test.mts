import { it, expect } from 'vitest'
import { bumps } from './bumps.mts'
import { input } from './stage-fixture.mts'
const bump = { name: '@fruit/pear', action: false, old: '1.2.0', next: '1.10.0' }
const manifest = '{"dependencies":{"@fruit/pear":"^VERSION"}}'

it('keeps the importer upgrade separate from a new install', async () => {
  const lock = (version: string, extra: boolean) =>
    JSON.stringify({
      importers: {
        app: { dependencies: { pear: { version } } },
        ...(extra && { new: { dependencies: { pear: { version: '2.0.0' } } } }),
      },
      packages: { ['pear@' + version]: {}, ...(extra && { 'pear@2.0.0': {} }) },
    })
  expect(
    await bumps(
      input({
        changedPaths: ['pnpm-lock.yaml'],
        readBase: async () => lock(bump.old, false),
        readHead: async () => lock(bump.next, true),
      }),
      [],
    ),
  ).toEqual([{ ...bump, name: 'pear' }])
})
it('keeps a transitive upgrade alongside an unchanged direct install', async () => {
  const lock = (version: string) =>
    JSON.stringify({
      importers: { app: { dependencies: { pear: { version: '2.0.0' } } } },
      packages: { 'pear@2.0.0': {}, ['pear@' + version]: {} },
    })
  expect(
    await bumps(
      input({
        changedPaths: ['pnpm-lock.yaml'],
        readBase: async () => lock(bump.old),
        readHead: async () => lock(bump.next),
      }),
      [],
    ),
  ).toEqual([{ ...bump, name: 'pear' }])
})
it('reports an ambiguous Yarn split without substituting manifest minima', async () => {
  const notes: string[] = []
  const files = (lock: string, version: string) => async (path: string) =>
    path === 'yarn.lock' ? lock : manifest.replace('VERSION', version)
  const items = await bumps(
    input({
      changedPaths: ['package.json', 'yarn.lock'],
      readBase: files('"@fruit/pear@^1":\n  version "1.9.0"', '1.0.0'),
      readHead: files(
        '"@fruit/pear@^2":\n  version "2.9.0"\n"@fruit/pear@^3":\n  version "3.9.0"',
        '2.0.0',
      ),
    }),
    notes,
  )
  expect(items).toEqual([])
  expect(notes).toEqual(['@fruit/pear: could not pair changed versions'])
})

it('limits ambiguous lockfile precedence to its own directory tree', async () => {
  const files = (lock: string, version: string) => async (path: string) =>
    path === 'frontend/yarn.lock'
      ? lock
      : manifest.replace('VERSION', path.startsWith('frontend/') ? '2' + version : version)
  const notes: string[] = []
  const items = await bumps(
    input({
      changedPaths: ['frontend/app/package.json', 'frontend/yarn.lock', 'tools/package.json'],
      readBase: files('"@fruit/pear@^1":\n  version "1.9.0"', bump.old),
      readHead: files(
        '"@fruit/pear@^2":\n  version "2.9.0"\n"@fruit/pear@^3":\n  version "3.9.0"',
        bump.next,
      ),
    }),
    notes,
  )
  expect(items).toEqual([bump])
  expect(notes).toEqual(['@fruit/pear: could not pair changed versions'])
})
