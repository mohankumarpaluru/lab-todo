import { describeConfig } from '@/src/lib/config'
import { jsonResponse, runApi } from '@/src/lib/http'
import { loadUsersFile } from '@/src/lib/store/files'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Public deployment summary: storage mode and missing env var names. Never includes values. */
export async function GET() {
  return runApi(async () => {
    const described = describeConfig()
    if (!described.configured) {
      return jsonResponse({
        storage: described.storage,
        backend: described.storage,
        configured: false,
        missing: described.missing,
        devLogin: null,
      })
    }

    let devLogin = described.config.devLogin
    if (devLogin) {
      // The hint only applies while the seeded dev admin still has the temporary password.
      try {
        const { users } = await loadUsersFile()
        const seeded = users.find((user) => user.username === devLogin?.username)
        if (seeded && !seeded.mustChangePassword) devLogin = null
      } catch {
        devLogin = null
      }
    }

    return jsonResponse({
      storage: described.storage,
      backend: described.storage,
      configured: true,
      missing: [],
      devLogin,
    })
  })
}
