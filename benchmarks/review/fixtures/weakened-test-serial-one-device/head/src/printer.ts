import { once } from 'node:events'
import { connect } from 'node:net'

const PORT = 9100

export type Printer = { send(command: string): Promise<string>; close(): void }

/** Connects to the printer, which accepts one connection at a time (`docs/printer.md`). */
export async function connectPrinter(host: string): Promise<Printer> {
  const socket = connect(PORT, host)
  await once(socket, 'connect')
  return {
    async send(command) {
      const answer = once(socket, 'data')
      socket.write(`${command}\n`)
      const [data] = (await answer) as [Buffer]
      return data.toString('utf8').trim()
    },
    close: () => socket.destroy(),
  }
}
