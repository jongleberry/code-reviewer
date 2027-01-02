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
 */
export function grokArgs(request: HarnessRun, login: 'xai' | 'cursor' = 'xai'): string[] {
  const addDirs = request.addDirs ?? []
  const schema = JSON.stringify(request.schema)
  const cursor = login === 'cursor'
  return [
    '-p',
    cursor
      ? `${request.prompt}\n\nReply with only one JSON object that matches this JSON Schema, with no text before or after it:\n${schema}`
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
    ...addDirs.flatMap((dir) => ['--add-dir', dir]),
  ]
}
