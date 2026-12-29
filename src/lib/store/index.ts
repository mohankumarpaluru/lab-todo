import { readConfig } from '../config'
import { GitHubContentsTransport } from './github-transport'
import { LocalFileTransport } from './local-transport'
import { R2FileTransport } from './r2-transport'
import type { FileTransport } from './transport'

let override: FileTransport | null = null
let r2Transport: { key: string; transport: R2FileTransport } | null = null
let githubTransport: { key: string; transport: GitHubContentsTransport } | null = null
let localTransport: { root: string; transport: LocalFileTransport } | null = null

/** Tests (and local tooling) inject a transport so only the storage HTTP layer is faked. */
export function setFileTransportForTests(transport: FileTransport | null): void {
  override = transport
  r2Transport = null
  githubTransport = null
  localTransport = null
}

export function getFileTransport(): FileTransport {
  if (override) return override

  const config = readConfig()
  if (config.storage.mode === 'r2') {
    const { accountId, accessKeyId, secretAccessKey, bucket } = config.storage
    const key = [accountId, accessKeyId, secretAccessKey, bucket].join('\u0000')
    if (!r2Transport || r2Transport.key !== key) {
      r2Transport = {
        key,
        transport: new R2FileTransport({ accountId, accessKeyId, secretAccessKey, bucket }),
      }
    }
    return r2Transport.transport
  }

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
