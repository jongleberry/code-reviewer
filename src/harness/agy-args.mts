import type { GitStep } from './git-step.mts'
import { assertReadTools } from './read-tools.mts'
import { HarnessRefusal } from './refusal.mts'
import type { HarnessRun } from './types.mts'

export function assertAgyCan(request: HarnessRun): void {
  if (request.readsOutsideCheckout !== true) {
    throw new HarnessRefusal(`agy cannot confine: reads outside the checkout (${request.label})`)
  }
  assertReadTools('agy', request, allowedHosts(request))
}

/** Every host the network allowlist holds: the review's reference hosts and this step's own, once each. */
function allowedHosts(request: HarnessRun): string[] {
  return [...new Set([...(request.referenceDomains ?? []), ...request.can.web])]
}

/**
 * Turns on agy's outbound allowlist while allowing nothing. Any `read_url` rule enables the
 * allowlist; `.invalid` is a reserved TLD that never resolves. Checked by hand with agy 1.5.17:
 * with only this rule, `curl https://example.com` is blocked.
 */
const PLACEHOLDER_RULE = 'read_url(invalid)'

/**
 * Given to every step that reads files. agy has no tool allowlist and its headless mode does not
 * deny commands, so keeping the shell to reads is a request; `--sandbox` limits what a run can do.
 */
export const AGY_TOOL_NOTE =
  'Read and search files with your file tools or with read-only shell commands such as `rg` and `cat`. Do not change files or run the code under review.'

const GIT_ACCESS =
  'The permission rule allows that path as the command itself, not `node` or another program around it.'

/** The note for one step: reads, then `curl` on its web hosts and the Git wrapper when it has them. */
export function agyToolNote(web: readonly string[], git?: GitStep): string {
  return [
    AGY_TOOL_NOTE,
    ...(web.length === 0
      ? []
      : [
          `To read documentation you may run \`curl -sL <https URL>\` for these hosts only: ${web.join(', ')}.`,
        ]),
    ...(git ? [git.note, GIT_ACCESS] : []),
  ].join(' ')
}

/** Characters agy may read as a pattern or the end of a rule, which could grant more than the path. */
const RULE_SYNTAX = /[*?[\]{}()\\]/u

/**
 * The session-only `--settings` JSON: one `read_url` allow rule per allowed host. agy runs the Git
 * wrapper inside its sandbox, which hides Node and a linked worktree's Git directory; a `read_file`
 * rule shows a path read-only, where `--add-dir` would make it writable.
 */
function agySettings(hosts: readonly string[], git?: GitStep): string {
  const allow = hosts.length === 0 ? [PLACEHOLDER_RULE] : hosts.map((host) => `read_url(${host})`)
  if (git)
    return JSON.stringify({
      permissions: {
        allow: [
          ...allow,
          `command(${git.executable})`,
          ...git.reads
            .filter((path) => !RULE_SYNTAX.test(path))
            .map((path) => `read_file(${path})`),
        ],
        deny: ['command(git)'],
      },
    })
  return JSON.stringify({ permissions: { allow } })
}

const EFFORT_SUFFIX = /-(?:low|medium|high|xhigh)$/u

/**
 * The `agy -p` argument list for one step. Headless mode does not deny commands. What confines
 * agy is `--sandbox`, which limits the filesystem, plus the network allowlist that `--settings`
 * turns on for every step (see `PLACEHOLDER_RULE`), so a step reaches only the review's reference hosts and its own web hosts.
 * `--mode plan` is not passed: it has no effect while `--disable-slash-commands` is
 * set (agy warns so on stderr). Neither `--dangerously-skip-permissions` nor `--mode auto` is
 * ever passed. `--effort` takes the step's effort, which is never `max`, except when the model id
 * already ends in an effort (`-low`, `-medium`, `-high`, `-xhigh`): agy rejects a flag that
 * disagrees with the id, so the configured model's own effort wins and no flag is passed.
 */
export function agyArgs(request: HarnessRun, git?: GitStep): string[] {
  const addDirs = request.addDirs ?? []
  return [
    '-p',
    `${request.prompt}\n\n${request.can.files ? agyToolNote(request.can.web, git) : 'Use only the supplied text. Do not use tools.'}`,
    '--model',
    request.model,
    '--output-format',
    request.transcript && request.stagedSkills ? 'stream-json' : 'json',
    '--json-schema',
    JSON.stringify(request.schema),
    '--sandbox',
    '--settings',
    agySettings(allowedHosts(request), git),
    '--disable-slash-commands',
    ...(request.effort === undefined || EFFORT_SUFFIX.test(request.model)
      ? []
      : ['--effort', request.effort]),
    ...addDirs.flatMap((dir) => ['--add-dir', dir]),
  ]
}
