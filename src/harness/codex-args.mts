import { HarnessRefusal } from './refusal.mts'
import type { HarnessRun } from './types.mts'

/**
 * Throws before anything runs when the step needs what Codex cannot confine. Codex reads files
 * through its one shell tool, so it cannot offer "no tools", nor allow only some shell prefixes
 * or web hosts. Its read-only sandbox also reads the whole disk, and no supported flag limits
 * that to the checkout, so a step runs only on a candidate the machine config marks
 * `readsOutsideCheckout`. Read-only shell steps accept the offline sandbox in place of prefix enforcement.
 */
export function assertCodexCan(request: HarnessRun): void {
  if (request.readsOutsideCheckout !== true) {
    throw new HarnessRefusal(`codex cannot confine: reads outside the checkout (${request.label})`)
  }
  if (!request.can.files) {
    throw new HarnessRefusal(`codex cannot confine: no-tools steps (${request.label})`)
  }
  if (request.can.shell.length > 0 && !request.can.readOnlyShell) {
    throw new HarnessRefusal(`codex cannot confine: shell prefixes (${request.label})`)
  }
  if (request.can.web.length > 0) {
    throw new HarnessRefusal(`codex cannot confine: web hosts (${request.label})`)
  }
}

const COMMAND_OUTPUT_TOKENS = 25_000
export const REQUESTED_OUTPUT_BYTES = COMMAND_OUTPUT_TOKENS * 4
const TOOL_OUTPUT_TOKENS = 32_768
const OUTPUT_INSTRUCTIONS = [
  `For each command, set max_output_tokens to ${COMMAND_OUTPUT_TOKENS} on exec_command and write_stdin.`,
  `When using functions.exec, start each call with // @exec: {"max_output_tokens":${TOOL_OUTPUT_TOKENS}} on its own line.`,
  'Read files separately.',
].join(' ')

/** Where `codex exec` reads the schema from and writes the final message to. */
export type CodexFiles = { schema: string; lastMessage: string }

/**
 * The `codex exec` argument list for one step. The sandbox is always `read-only`, which also
 * lets the step read the run directory, so `addDirs` is not passed: Codex's `--add-dir` grants
 * write access. The prompt follows `--` so one that starts with a dash is not read as a flag.
 */
export function codexArgs(request: HarnessRun, files: CodexFiles): string[] {
  return [
    'exec',
    '-m',
    request.model,
    '-s',
    'read-only',
    '--json',
    '--ephemeral',
    '--ignore-user-config',
    '--ignore-rules',
    '--skip-git-repo-check',
    '--output-schema',
    files.schema,
    '-o',
    files.lastMessage,
    '-c',
    'web_search="disabled"',
    '-c',
    'project_doc_max_bytes=0',
    '-c',
    `developer_instructions=${JSON.stringify(OUTPUT_INSTRUCTIONS)}`,
    '-c',
    `tool_output_token_limit=${TOOL_OUTPUT_TOKENS}`,
    ...(request.effort === undefined ? [] : ['-c', `model_reasoning_effort="${request.effort}"`]),
    '--',
    request.prompt,
  ]
}
