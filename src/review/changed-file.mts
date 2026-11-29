import type { ChangedFile } from './triggers.mts'

export type CompareJson = {
  status?: string
  files?: { filename: string; status?: string; additions?: number; deletions?: number }[]
}

export const MAX_COMPARE_FILES = 300

export const changedFile = (file: {
  filename: string
  status?: string
  additions?: number
  deletions?: number
}): ChangedFile => ({
  path: file.filename,
  lines: (file.additions ?? 0) + (file.deletions ?? 0),
  ...(file.status === 'renamed' ? { renamed: true } : {}),
})
