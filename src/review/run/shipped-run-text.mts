import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { parseRunText, RUN_TEXT_FILE } from './run-text.mts'

const FILE = fileURLToPath(
  new URL(`../../../skills/review/references/pillars/${RUN_TEXT_FILE}`, import.meta.url),
)

/** The repository's own `_run.md` text, for tests that fake a prompts directory. */
export const SHIPPED_RUN_MD = readFileSync(FILE, 'utf8')

/** The repository's own `_run.md`, for tests that build a pillar prompt as a review does. */
export const SHIPPED_RUN_TEXT = parseRunText(SHIPPED_RUN_MD, FILE)
