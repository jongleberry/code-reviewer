export type Job = { name: string; data: unknown }

export type KeyValueStore = {
  get(key: string): Promise<string | null>
  set(key: string, value: string): Promise<void>
  delete(key: string): Promise<void>
}

export type JobQueue = {
  add(name: string, data: unknown, options: { jobId: string }): Promise<void>
  getJob(jobId: string): Promise<Job | null>
}

/** An in-memory store whose operations settle on the next microtask. */
export function createMemoryStore(): KeyValueStore {
  const values = new Map<string, string>()
  return {
    get: async (key) => values.get(key) ?? null,
    set: async (key, value) => {
      values.set(key, value)
    },
    delete: async (key) => {
      values.delete(key)
    },
  }
}

/** An in-memory queue that admits a job after a network-like delay. */
export function createMemoryQueue(delayMs = 20): JobQueue {
  const jobs = new Map<string, Job>()
  return {
    add: async (name, data, { jobId }) => {
      await new Promise((resolve) => setTimeout(resolve, delayMs))
      jobs.set(jobId, { name, data })
    },
    getJob: async (jobId) => jobs.get(jobId) ?? null,
  }
}
