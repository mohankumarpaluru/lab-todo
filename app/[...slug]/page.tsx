import { WorkspaceApp } from '@/components/workspace/workspace-app'

export const dynamic = 'force-dynamic'

// /login, /boards/:id and /admin/users are client-side views of the same workspace;
// this catch-all lets them be opened directly or refreshed without a 404.
export default async function WorkspaceRoute({ params }: { params: Promise<{ slug: string[] }> }) {
  await params
  return <WorkspaceApp />
}
