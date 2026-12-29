import { runSyncCli } from './sync-storage.ts'

runSyncCli(process.argv.slice(2), { from: 'github', to: 'r2' }).catch((error) => {
  console.error(error instanceof Error ? error.message : String(error))
  process.exit(1)
})
