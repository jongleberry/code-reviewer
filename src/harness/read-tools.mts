import { HarnessRefusal } from './refusal.mts'
import type { HarnessRun } from './types.mts'

export function assertReadTools(
  harness: string,
  request: Pick<HarnessRun, 'can' | 'label'>,
  hosts: readonly string[],
): void {
  if (request.can.shell.length > 0 && request.can.readOnlyShell === false) {
    throw new HarnessRefusal(`${harness} cannot confine: shell prefixes (${request.label})`)
  }
  for (const host of hosts) {
    if (!PLAIN_HOSTNAME.test(host)) {
      throw new HarnessRefusal(
        `${harness} cannot confine: web host ${JSON.stringify(host)} (${request.label})`,
      )
    }
  }
}

/** A dotted hostname: no wildcard, scheme, port, path, space or parenthesis. */
const PLAIN_HOSTNAME =
  /^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/i
