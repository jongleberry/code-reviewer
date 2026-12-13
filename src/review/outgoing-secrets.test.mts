import { expect, it, vi } from 'vitest'

import { createGhAnswerIo } from './answers-post.mts'
import { createGhReviewIo } from './github.mts'
import { renderFindingBody } from './render.mts'
import { PossibleSecret } from './secrets.mts'

const target = { repo: 'acme/widgets', pr: 7 }
const text = 'Ordinary context. '.repeat(20) + 'ghp_' + 'x'.repeat(36)
const suggestion = renderFindingBody({
  pillar: 'design',
  severity: 'low',
  title: 'Guard',
  body: 'Replace this line.',
  path: 'a.ts',
  line: 1,
  suggestion: text,
})

it.each([
  ['review body', text, 'clean'],
  ['inline comment', 'clean', text],
  ['inline suggestion', 'clean', suggestion],
  ['thread reply', 'clean', text],
])('refuses the final %s before invoking GitHub', async (part, body, inline) => {
  const run = vi.fn(async () => '')
  const send =
    part === 'thread reply'
      ? createGhAnswerIo(target, run).reply('thread', inline)
      : createGhReviewIo(target, run).postReview({
          event: 'COMMENT',
          commit_id: 'a'.repeat(40),
          body,
          comments: [{ path: 'a.ts', line: 1, side: 'RIGHT', body: inline }],
        })
  await expect(send).rejects.toThrow(PossibleSecret)
  expect(run).not.toHaveBeenCalled()
})
