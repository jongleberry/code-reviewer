export const ASK_OF = ['author', 'product'] as const
export type AskOf = (typeof ASK_OF)[number]

/** Something the code and context cannot settle, whose answer could change the review. */
export type Question = {
  question: string
  askOf: AskOf
  /** What the answer changes about the review. */
  why: string
}

export const QUESTIONS_SCHEMA = {
  type: 'array',
  items: {
    type: 'object',
    required: ['question', 'askOf', 'why'],
    additionalProperties: false,
    properties: {
      question: { type: 'string' },
      askOf: { type: 'string', enum: [...ASK_OF] },
      why: { type: 'string' },
    },
  },
} as const

const HEADING = '### Questions'
const WHO: Record<AskOf, string> = { author: 'Author', product: 'Product' }
const QUESTION_RE = /^- \*\*(Author|Product):\*\* (.+)\n {2}Why it matters: (.+)$/gmu

function oneLine(text: string): string {
  return text.replace(/\s+/gu, ' ').trim()
}

/** Renders the review body's Questions section; empty when there are none. */
export function renderQuestions(questions: readonly Question[]): string[] {
  if (questions.length === 0) return []
  const rows = questions.map(
    (item) =>
      `- **${WHO[item.askOf]}:** ${oneLine(item.question)}\n  Why it matters: ${oneLine(item.why)}`,
  )
  return [`${HEADING}\n\n${rows.join('\n')}`]
}

/** Reads the questions a posted review body carries, so a follow-up does not ask them again. */
export function parseQuestions(body: string): Question[] {
  // Only the rendered section counts: an earlier look-alike in the summary is not a question.
  const at = body.lastIndexOf(`\n\n${HEADING}\n\n`)
  if (at === -1) return []
  const section = body.slice(at + HEADING.length + 4).split('\n\n')[0] as string
  return [...section.matchAll(QUESTION_RE)].map((match) => ({
    askOf: match[1] === 'Product' ? 'product' : 'author',
    question: match[2] as string,
    why: match[3] as string,
  }))
}

/** Hidden marker on the thread comment that carries one author question, so it is never read as a finding. */
export const QUESTION_MARKER = '<!-- final-review-question -->'

/** A question already posted as a thread: it is counted and rendered in the body, never posted again. */
export type StandingQuestion = { standing?: true }

const THREAD_RE =
  /^<!-- final-review-question -->\n\*\*Question for the author:\*\* (.+)\n\nWhy it matters: (.+)/u

/** The text of the thread that holds an author question, where the author answers it. */
export function renderQuestionComment(item: Question): string {
  return `${QUESTION_MARKER}\n**Question for the author:** ${oneLine(item.question)}\n\nWhy it matters: ${oneLine(item.why)}\n\nReply in this thread; the reply gets a re-check.`
}

/** The question a thread's first comment holds; undefined for any other comment. Read it only on a comment by the trusted identity. */
export function parseQuestionComment(body: string): { question: string; why: string } | undefined {
  const found = THREAD_RE.exec(body)
  return found === null ? undefined : { question: found[1] as string, why: found[2] as string }
}

/** The one line a Comment review states as its reason: the open questions and how to get a re-check. */
export function questionReason(questions: readonly Question[]): string[] {
  const open = questions.filter((item) => item.askOf === 'author').length
  if (open === 0) return []
  const noun = open === 1 ? 'question' : 'questions'
  const reply = open === 1 ? 'its thread' : "each question's thread"
  return [
    `Comment because of ${open} open ${noun} for the author. A reply in ${reply} gets a re-check.`,
  ]
}
