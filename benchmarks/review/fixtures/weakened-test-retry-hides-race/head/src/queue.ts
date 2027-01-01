import { appendFile } from 'node:fs/promises'

export type Queue = { publish(message: string): Promise<void> }

export function fileQueue(path: string): Queue {
  return {
    async publish(message) {
      await appendFile(path, `${message}\n`)
    },
  }
}
