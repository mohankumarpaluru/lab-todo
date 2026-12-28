import { BoardView } from '@/components/workspace/board-view'

export const dynamic = 'force-dynamic'

export default async function BoardPage({ params }: { params: Promise<{ id: string }> }) {
  await params
  return <BoardView />
}
