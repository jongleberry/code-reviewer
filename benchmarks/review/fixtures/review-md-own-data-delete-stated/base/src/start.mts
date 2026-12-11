import { runsDir } from './state.mts'

export async function start(stateDir: string): Promise<void> {
  console.log(`runs in ${runsDir(stateDir)}`)
}
