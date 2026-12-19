import { type Transcript } from './transcript.mts'
import { ReviewError } from '../review/finding.mts'
import type { HarnessResult } from './types.mts'
import { IncompleteRun, parseUsage, resultEvent } from './claude-usage.mts'
import { isObject, jsonEvents, jsonLines, toolParts } from './json.mts'
import { shellCommands } from './claude-shell.mts'
import { answerCalls, DISAGREEMENT } from './claude-answers.mts'

export function finalResultDetector() {
  const observe = trackAgents()
  return (line: string) => {
    const [event] = jsonEvents(line)
    if (!event || !observe(event)) return false
    return (
      event.type === 'result' &&
      event.parent_tool_use_id == null &&
      event.is_error !== true &&
      isObject(event.structured_output)
    )
  }
}

type Part = {
  type?: unknown
  name?: unknown
  id?: unknown
  input?: {
    run_in_background?: unknown
    skill?: unknown
    file_path?: unknown
    pattern?: unknown
    path?: unknown
    glob?: unknown
  }
  tool_use_id?: unknown
  is_error?: unknown
}

// A background tool_result acknowledges launch. Only the matching terminal
// notification releases it, sometimes by task ID alone.
function trackAgents() {
  const pending = new Map<string, { background: boolean; task?: string }>()
  return (event: Record<string, unknown>) => {
    if (event.type === 'system' && event.subtype === 'task_notification') {
      for (const [id, agent] of pending) {
        if (
          event.tool_use_id === id ||
          (agent.task !== undefined && agent.task === event.task_id)
        ) {
          pending.delete(id)
        }
      }
    }
    const content = isObject(event.message) ? event.message.content : undefined
    if (Array.isArray(content)) {
      for (const part of content as Part[]) {
        if (
          event.type === 'assistant' &&
          part?.type === 'tool_use' &&
          part.name === 'Agent' &&
          typeof part.id === 'string'
        ) {
          pending.set(part.id, { background: part.input?.run_in_background === true })
        }
        if (
          event.type !== 'user' ||
          part?.type !== 'tool_result' ||
          typeof part.tool_use_id !== 'string'
        )
          continue
        const agent = pending.get(part.tool_use_id)
        if (!agent) continue
        const result = isObject(event.tool_use_result) ? event.tool_use_result : undefined
        if (
          part.is_error === true ||
          result?.status === 'completed' ||
          (!agent.background && result?.status !== 'async_launched')
        ) {
          pending.delete(part.tool_use_id)
        } else if (typeof result?.agentId === 'string') {
          agent.task = result.agentId
        }
      }
    }
    return pending.size === 0
  }
}

type Use = { kind: 'skills' | 'reads' | 'searches'; value: string }

function searchLabel(input: NonNullable<Part['input']>): string | undefined {
  const { pattern, path, glob } = input
  if (typeof pattern !== 'string') return undefined
  const where = [
    typeof path === 'string' ? `in ${path}` : '',
    typeof glob === 'string' ? `glob ${glob}` : '',
  ]
  return [pattern, ...where.filter(Boolean)].join(' ')
}

function toolUseOf(part: Part): Use | undefined {
  const input = part.input ?? {}
  const value =
    part.name === 'Skill'
      ? input.skill
      : part.name === 'Read'
        ? input.file_path
        : searchLabel(input)
  if (typeof value !== 'string') return undefined
  if (part.name === 'Skill') return { kind: 'skills', value }
  if (part.name === 'Read') return { kind: 'reads', value }
  return part.name === 'Grep' || part.name === 'Glob' ? { kind: 'searches', value } : undefined
}

type Tools = { skills: string[]; reads: string[]; searches: string[] }

/**
 * Distinct skills loaded, files read and searches made by a stream-json run, in first-use order:
 * each `Skill`, `Read`, `Grep` or `Glob` tool_use whose tool_result came back without an error. A
 * request that failed or got no result does not count; a subagent's calls count like any other.
 */
function toolUses(events: Iterable<Record<string, unknown>>): Tools {
  const requested = new Map<unknown, Use>()
  const succeeded = new Set<unknown>()
  for (const event of events) {
    for (const { id, call, result } of toolParts(event)) {
      if (call) {
        const use = toolUseOf(call)
        if (use) requested.set(id, use)
      } else if (result.is_error !== true) succeeded.add(id)
    }
  }
  const done = [...requested].filter(([id]) => succeeded.has(id)).map(([, use]) => use)
  const pick = (kind: Use['kind']) => [
    ...new Set(done.filter((use) => use.kind === kind).map((use) => use.value)),
  ]
  return { skills: pick('skills'), reads: pick('reads'), searches: pick('searches') }
}

type RunStream = Pick<
  HarnessResult,
  'structured' | 'reads' | 'searches' | 'skills' | 'commands' | 'usage'
>

/** Use the last top-level answer after agent completion; differing `StructuredOutput` calls throw. */
export function readStream(stdout: string | Transcript, what: string): RunStream {
  let printed = false
  const events = jsonLines(stdout)
  const observe = trackAgents()
  const calls = answerCalls()
  let answer: Record<string, unknown> | undefined
  let incomplete = false
  let result
  for (const event of events) {
    printed = true
    if (!isObject(event)) continue
    if (event.type === 'result') result = event
    const settled = observe(event)
    calls.observe(event, settled)
    if (!settled) {
      incomplete = true
      answer = undefined
    } else if (event.parent_tool_use_id == null && isObject(event.structured_output)) {
      answer = event
      incomplete = false
    }
  }
  if (!printed) throw new ReviewError(`${what} did not print JSON.`)
  const final = result ?? answer
  const commands = shellCommands(jsonEvents(stdout))
  if (incomplete) throw new IncompleteRun(what, parseUsage(final), commands)
  if (calls.disagree()) throw new IncompleteRun(what, parseUsage(final), commands, DISAGREEMENT)
  return {
    structured: answer?.structured_output,
    ...toolUses(jsonEvents(stdout)),
    commands,
    usage: parseUsage(final),
  }
}

/** A `stream-json` run: the stream's answer, skills, reads and searches, and what its last result event reported. */
export function readTranscript(stdout: string | Transcript, what: string): HarnessResult {
  const stream = readStream(stdout, what)
  const event = resultEvent(stdout)
  return { ...stream, reportedUsage: event === undefined ? null : parseUsage(event) }
}

/** One `--output-format json` object: the answer is its `structured_output`. */
export function readResult(stdout: string): HarnessResult {
  const parsed = JSON.parse(stdout) as { structured_output?: unknown } | null
  const usage = parseUsage(resultEvent(stdout))
  return {
    structured: parsed?.structured_output,
    skills: [],
    reads: [],
    searches: [],
    usage,
    reportedUsage: usage,
  }
}
