import { ArchiveRestore } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { BufferedSearchField } from '../ui/BufferedSearchField'
import { DialogPortal, NativeButton, NativeDialog, NativeEmptyState } from '../ui/native'
import { useMaterialBackend } from './backendHooks'
import type { ArchivedMaterialGroupsPage } from './materialArchiveTypes'
import '../styles/apple-material-archive.css'

type Props = { busy: boolean; onClose: () => void; onRestore: (id: number) => Promise<boolean> }

/** 归档独立查询并按页替换，避免把不可用库带入正常目录和生成候选。 */
export function MaterialArchiveDialog({ busy, onClose, onRestore }: Props) {
  const backend = useMaterialBackend()
  const [search, setSearch] = useState('')
  const [positions, setPositions] = useState<Array<number | null>>([null])
  const [page, setPage] = useState<ArchivedMaterialGroupsPage | null>(null)
  const [loadedKey, setLoadedKey] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [revision, setRevision] = useState(0)
  const saving = useRef(false)
  const beforeId = positions.at(-1) ?? null
  const requestKey = JSON.stringify([search, beforeId, revision])
  const loading = loadedKey !== requestKey
  useEffect(() => {
    let current = true
    void backend.loadArchivedMaterialGroups({ search, beforeId }).then((next) => {
      if (!current) return
      setPage(next); setError('')
      if (!next.items.length && beforeId !== null) setPositions((previous) => previous.slice(0, -1))
    }).catch((reason: unknown) => {
      if (current) { setPage(null); setError(reason instanceof Error ? reason.message : '归档列表加载失败') }
    }).finally(() => { if (current) setLoadedKey(requestKey) })
    return () => { current = false }
  }, [backend, search, beforeId, requestKey])

  async function restore(id: number) {
    if (saving.current) return
    saving.current = true; setPending(true); setError('')
    try {
      if (await onRestore(id)) setRevision((value) => value + 1)
      else setError('恢复失败，请重试')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '恢复失败，请重试')
    } finally { saving.current = false; setPending(false) }
  }

  return <DialogPortal>
    <NativeDialog className="material-archive-dialog" label="已归档素材库" title="已归档素材库" onClose={onClose} data-dialog-busy={pending}
      footer={<>
        <NativeButton type="button" disabled={loading || pending || positions.length === 1} onClick={() => setPositions((previous) => previous.slice(0, -1))}>上一页</NativeButton>
        <span aria-live="polite">第 {positions.length} 页</span>
        <NativeButton type="button" disabled={loading || pending || !page?.hasMore} onClick={() => setPositions((previous) => [...previous, page!.nextBeforeId])}>下一页</NativeButton>
      </>}>
      <div className="dialog-form-fields">
      <BufferedSearchField aria-label="搜索已归档素材库" placeholder="搜索素材库或父库" value={search} disabled={pending}
        onValueChange={(value) => { setSearch(value); setPositions([null]) }} />
      {!loading && error ? <div role="alert" className="button-row"><span>{error}</span><NativeButton type="button" disabled={pending} onClick={() => setRevision((value) => value + 1)}>重试</NativeButton></div> : null}
      <div className="dialog-form-fields" aria-busy={loading}>
        {loading ? <p role="status">正在加载…</p> : page?.items.length ? page.items.map((group) => <article className="material-library-card button-row material-archive-row" key={group.id} aria-label={group.name}>
          <div className="material-library-card-copy material-archive-name"><strong title={group.name}>{group.name}</strong><span>{group.restoreAncestorName ? `需先恢复：${group.restoreAncestorName}` : group.parentName ? `父库：${group.parentName}` : group.contentMode === 'modules' ? '仅包含子库' : group.contentMode === 'mixed' ? '素材与子库' : '仅保存素材'}</span></div>
          <NativeButton type="button" className="native-action-button" disabled={busy || pending}
            onClick={() => void restore(group.restoreAncestorId ?? (group.parentArchived ? group.parentGroupId! : group.id))}>
            <ArchiveRestore size={16} aria-hidden="true" /><span>{group.parentArchived ? '先恢复父库' : '恢复'}</span>
          </NativeButton>
        </article>) : !error ? <NativeEmptyState title={search ? '没有匹配的归档素材库' : '暂无已归档素材库'} /> : null}
      </div>
      </div>
    </NativeDialog>
  </DialogPortal>
}