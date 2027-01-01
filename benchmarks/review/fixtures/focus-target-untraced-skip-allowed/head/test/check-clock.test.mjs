import { resolve } from 'node:path'
import { expect, it } from 'vitest'
import { checkFile } from '../scripts/check-clock.mjs'

const clock = { 'lib/clock.mjs': 'export function now() { return Date.now() }\n' }

function kinds(files, file = 'app/a.mjs') {
  const byPath = new Map(
    Object.entries({ ...clock, ...files }).map(([name, text]) => [resolve(name), text]),
  )
  const read = (path) => {
    if (!byPath.has(path)) throw new Error(`ENOENT ${path}`)
    return byPath.get(path)
  }
  return checkFile(file, read).map((problem) => problem.kind)
}

it('reports a direct, a renamed and a namespace import', () => {
  expect(kinds({ 'app/a.mjs': "import { now } from '../lib/clock.mjs'\nnow()\n" })).toEqual([
    'clock-call',
  ])
  expect(kinds({ 'app/a.mjs': "import { now as t } from '../lib/clock.mjs'\nt()\n" })).toEqual([
    'clock-call',
  ])
  expect(kinds({ 'app/a.mjs': "import * as c from '../lib/clock.mjs'\nc.now()\n" })).toEqual([
    'clock-call',
  ])
})

it('follows a re-export, an alias and export star in other modules', () => {
  const files = {
    'app/time.mjs': "import { now } from '../lib/clock.mjs'\nexport const stamp = now\n",
    'app/index.mjs':
      "export { stamp as tick } from './time.mjs'\nexport * from '../lib/clock.mjs'\n",
    'app/a.mjs': "import { now, tick } from './index.mjs'\ntick()\nnow()\n",
  }
  expect(kinds(files)).toEqual(['clock-call', 'clock-call'])
})

it('follows a default export of the clock under another name', () => {
  const files = {
    'app/time.mjs': "import { now } from '../lib/clock.mjs'\nexport default now\n",
    'app/a.mjs': "import stamp from './time.mjs'\nstamp()\n",
  }
  expect(kinds(files)).toEqual(['clock-call'])
})

it('does not report a name built by a call, here or in another module', () => {
  const files = {
    'app/make.mjs':
      "import { now } from '../lib/clock.mjs'\nexport function make() { return now }\n",
    'app/time.mjs': "import { make } from './make.mjs'\nexport const stamp = make()\n",
    'app/a.mjs':
      "import { stamp } from './time.mjs'\nimport { make } from './make.mjs'\nconst tick = make()\nstamp()\ntick()\n",
  }
  expect(kinds(files)).toEqual([])
})

it('reports a file it cannot parse', () => {
  expect(kinds({ 'app/a.mjs': 'import {\n' })).toEqual(['unreadable'])
})
