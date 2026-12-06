import { logger } from '../logger.mts'

export type Check = { name: string; run: () => Promise<void>; timeoutMs?: number }

export type CheckResult = { name: string; ok: boolean; ms: number; error?: string }

async function withTimeout(work: Promise<void>, ms: number): Promise<void> {
  let timer: NodeJS.Timeout | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`timed out after ${ms}ms`)), ms)
  })
  try {
    await Promise.race([work, timeout])
  } finally {
    clearTimeout(timer)
  }
}

export async function runCheck(check: Check): Promise<CheckResult> {
  const started = Date.now()
  try {
    await withTimeout(check.run(), check.timeoutMs ?? 2000)
    return { name: check.name, ok: true, ms: Date.now() - started }
  } catch (error) {
    const message = (error as Error).message
    logger.warn('health check failed', { name: check.name, message })
    return { name: check.name, ok: false, ms: Date.now() - started, error: message }
  }
}

export async function runChecks(
  checks: readonly Check[],
): Promise<{ ok: boolean; results: CheckResult[] }> {
  const results = await Promise.all(checks.map(runCheck))
  return { ok: results.every((result) => result.ok), results }
}
