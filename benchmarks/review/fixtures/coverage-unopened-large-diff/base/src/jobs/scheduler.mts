import { logger } from '../logger.mts'

export type Job = { name: string; everyMs: number; run: () => Promise<void> }

/** Runs each job on its own interval; a run that is still going is not started again. */
export class Scheduler {
  private readonly timers = new Map<string, NodeJS.Timeout>()
  private readonly running = new Set<string>()

  start(job: Job): void {
    if (this.timers.has(job.name)) throw new Error(`job ${job.name} is already scheduled`)
    const timer = setInterval(() => void this.tick(job), job.everyMs)
    timer.unref()
    this.timers.set(job.name, timer)
    logger.info('job scheduled', { name: job.name, everyMs: job.everyMs })
  }

  private async tick(job: Job): Promise<void> {
    if (this.running.has(job.name)) {
      logger.warn('job still running, skipping this tick', { name: job.name })
      return
    }
    this.running.add(job.name)
    try {
      await job.run()
    } catch (error) {
      logger.error('job failed', { name: job.name, message: (error as Error).message })
    } finally {
      this.running.delete(job.name)
    }
  }

  stop(name: string): boolean {
    const timer = this.timers.get(name)
    if (timer === undefined) return false
    clearInterval(timer)
    return this.timers.delete(name)
  }

  names(): string[] {
    return [...this.timers.keys()]
  }
}
