import { ApiWorkspaceRepository } from './api-repository'
import type { WorkspaceRepository } from './repository'

let instance: WorkspaceRepository | null = null

/** Browser-side singleton talking to the /todo/api route handlers. */
export function getRepository(): WorkspaceRepository {
  if (!instance) instance = new ApiWorkspaceRepository()
  return instance
}
