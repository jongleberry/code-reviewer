import { pruneRuns } from './prune.mts'
import { runsDir } from './state.mts'

export async function start(stateDir: string): Promise<void> {
  pruneRuns(runsDir(stateDir), Date.now())
  console.log(`runs in ${runsDir(stateDir)}`)
}
