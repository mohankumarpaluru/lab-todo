import { readConfig } from '../config'
import { GitHubContentsTransport } from './github-transport'
import { LocalFileTransport } from './local-transport'
import type { FileTransport } from './transport'

let override: FileTransport | null = null
let githubTransport: { key: string; transport: GitHubContentsTransport } | null = null
let localTransport: { root: string; transport: LocalFileTransport } | null = null

/** Tests (and local tooling) inject a transport so only the GitHub HTTP layer is faked. */
export function setFileTransportForTests(transport: FileTransport | null): void {
  override = transport
  githubTransport = null
  localTransport = null
}

export function getFileTransport(): FileTransport {
  if (override) return override

  const config = readConfig()
  if (config.storage.mode === 'github') {
    const { owner, repo, token, branch } = config.storage
    const key = [owner, repo, token, branch ?? ''].join('\u0000')
    if (!githubTransport || githubTransport.key !== key) {
      githubTransport = {
        key,
        transport: new GitHubContentsTransport({ owner, repo, token, branch }),
      }
    }
    return githubTransport.transport
  }

  if (!localTransport || localTransport.root !== config.storage.root) {
    localTransport = {
      root: config.storage.root,
      transport: new LocalFileTransport(config.storage.root),
    }
  }
  return localTransport.transport
}
