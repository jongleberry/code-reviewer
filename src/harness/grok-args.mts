import { assertReadTools } from './read-tools.mts'
import type { HarnessRun } from './types.mts'

const READ_TOOLS = 'read_file,list_dir,grep'
/** The gateway to the user's MCP servers, by its xAI and then its Cursor tool names; never offered. */
const GATEWAY_TOOLS = 'search_tool,use_tool,GetMcpTools,CallMcpTool,FetchMcpResource'
/**
 * Under a Cursor login an empty `--tools` offers every tool, the shell and file writes included
 * (grok 2.0.31), so a no-tools step names the one tool that reads and changes nothing.
 */
const CURSOR_NO_TOOLS = 'todo_write'

/** Switches that stop Grok loading the user's Claude and Cursor skills, rules, MCP servers, hooks and agents. */
export const GROK_ENV: Record<string, string> = Object.fromEntries(
  ['CLAUDE', 'CURSOR'].flatMap((product) =>
    ['SKILLS', 'RULES', 'MCPS', 'HOOKS', 'AGENTS'].map((kind) => [
      `GROK_${product}_${kind}_ENABLED`,
      '0',
    ]),
  ),
)

export function assertGrokCan(request: HarnessRun): void {
  assertReadTools('grok', request, request.can.web)
}

/**
 * The `grok -p` argument list for one step: read tools only, no gateway, no subagents, no web search.
 * Under a Cursor login Grok refuses `--json-schema`, so the prompt carries the schema instead.
 * `addDirs` is not passed: Grok refuses a folder it does not trust, trusting one would load the
 * hooks and settings of the code under review, and its read tools reach those folders without it.
 */
export function grokArgs(request: HarnessRun, login: 'xai' | 'cursor' = 'xai'): string[] {
  const schema = JSON.stringify(request.schema)
  const cursor = login === 'cursor'
  // Without this, Grok spends its turns calling file tools it does not have.
  const noTools = request.can.files
    ? ''
    : '\n\nYou cannot read files or run commands in this step. Answer now, from the text above alone.'
  return [
    '-p',
    cursor
      ? `${request.prompt}${noTools}\n\nReply with only one JSON object that matches this JSON Schema, with no text before or after it:\n${schema}`
      : request.prompt,
    '-m',
    request.model,
    '--output-format',
    'json',
    ...(cursor ? [] : ['--json-schema', schema]),
    '--tools',
    request.can.files ? READ_TOOLS : cursor ? CURSOR_NO_TOOLS : '',
    '--disallowed-tools',
    GATEWAY_TOOLS,
    '--permission-mode',
    'dontAsk',
    '--max-turns',
    String(request.maxTurns),
    '--no-subagents',
    '--disable-web-search',
    ...(request.effort === undefined ? [] : ['--reasoning-effort', request.effort]),
  ]
}
