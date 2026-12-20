import { describe, expect, it } from 'vitest'

import { MAX_MENTIONS, pathMentions, sinceFilesBlock } from './mentions.mts'

describe('pathMentions', () => {
  it('finds whole file names and paths, once each, without a leading ./', () => {
    expect(
      pathMentions('Fix ./src/parse.ts and src/parse.ts, see run.mts. Also x.test.ts'),
    ).toEqual(['src/parse.ts', 'run.mts', 'x.test.ts'])
  })

  it('finds extensionless file names and dotfiles, alone or after a directory', () => {
    expect(
      pathMentions('Edit Dockerfile, docker/Makefile and .gitignore, then .github/CODEOWNERS.'),
    ).toEqual(['Dockerfile', 'docker/Makefile', '.gitignore', '.github/CODEOWNERS'])
  })

  it('does not take prose for a file name', () => {
    expect(pathMentions('Wait...and see. A Dockerfiles list; MyDockerfile too.')).toEqual([])
  })

  it('stops at the cap', () => {
    const text = Array.from({ length: MAX_MENTIONS + 5 }, (_, at) => `f${at}.ts`).join(' ')
    expect(pathMentions(text)).toHaveLength(MAX_MENTIONS)
  })
})

describe('sinceFilesBlock', () => {
  it('lists the files, and says nothing when the head did not move', () => {
    expect(sinceFilesBlock(undefined)).toEqual([])
    expect(sinceFilesBlock(['a.ts']).join('\n')).toContain('"a.ts"')
  })
})
