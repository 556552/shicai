import { useRef, useState, useSyncExternalStore } from 'react'
import { NativeButton } from '../ui/NativeButton'
import '../styles/apple-local-knowledge.css'
import { downloadTextFileFromBrowser, isTauriRuntime, pickTextFileFromBrowser } from '../backend'
import { useFileBackend } from './backendHooks'
import { serializeLocalKnowledgeBackup } from './localKnowledgeStorage'
import type { PersonalKnowledgeStorageControl } from './personalKnowledgePersistence'

/** 存储切换与 JSON 备份共用操作锁，避免导入期间把内容写入另一种存储。 */
export function LocalKnowledgeTransfer({ name, fileName, storage, exportData, importData, localOnlyNote, maxBytes = 24 * 1024 * 1024 }: {
  name: string
  fileName: string
  storage: PersonalKnowledgeStorageControl
  localOnlyNote?: string
  exportData: () => Promise<unknown>
  importData: (value: unknown) => Promise<number>
  maxBytes?: number
}) {
  const { exportTextFile } = useFileBackend()
  const storageStatus = useSyncExternalStore(storage.subscribeStatus, storage.getStatus, storage.getStatus)
  const running = useRef(false)
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const disabled = busy || storageStatus.busy
  const serverMode = storageStatus.mode === 'server'
  async function run(action: () => Promise<string>) {
    if (running.current || storage.getStatus().busy) return
    running.current = true
    setBusy(true)
    setStatus('')
    setError('')
    try { setStatus(await action()) } catch (cause) { setError(cause instanceof Error ? cause.message : '个人知识操作失败，请重试。') }
    finally { running.current = false; setBusy(false) }
  }
  return (
    <section className="local-knowledge-transfer" aria-label={`${name}保存与备份`} aria-busy={disabled}>
      {/* 保存位置始终可见；管理操作按需展开，状态消息留在外侧，折叠后仍能获知失败。 */}
      <details>
      <summary tabIndex={0}><strong>保存方式：{serverMode ? '服务端同步' : '仅本机保存'}</strong> · 保存与备份</summary>
      <div className="native-inspector-section-body">
      <p>{serverMode
        ? '个人知识保存在当前服务端工作区，同一工作区的其他访问者也可查看，并纳入服务端完整备份。保存需要联网；发生冲突时保留编辑内容，请刷新后重新打开条目。'
        : '个人知识保存在当前浏览器，不包含在服务端完整备份中。可合并并上传，也可只连接已有服务端知识；同一编号内容不同则停止合并，保留两边数据。'}</p>
      {localOnlyNote ? <p>{localOnlyNote}</p> : null}
      {!isTauriRuntime() ? <div className="local-knowledge-transfer-actions">
        {serverMode ? <>
          <p>切回本机后显示原有本机条目，服务端知识仍保留。需要把服务端的新内容带回本机，请先导出，再切换并导入。</p>
          <NativeButton disabled={disabled} onClick={() => void run(async () => {
            await storage.refresh()
            return '已读取最新服务端知识。'
          })}>刷新服务端知识</NativeButton>
        </> : null}
        <NativeButton disabled={disabled} onClick={() => void run(async () => {
          await storage.setMode(serverMode ? 'local' : 'server')
          return serverMode ? '已切回原有本机知识，服务端内容仍保留。' : '已启用服务端同步，本机知识副本仍保留。'
        })}>{serverMode ? '切回原有本机知识' : '启用同步并合并本机知识'}</NativeButton>
        {!serverMode ? <NativeButton disabled={disabled} onClick={() => void run(async () => {
          await storage.setMode('server', { mergeLocal: false })
          return '已连接服务端，本机条目未上传且仍保留。'
        })}>连接服务端（不上传本机）</NativeButton> : null}
      </div> : null}
      <p>JSON 导入导出操作当前保存位置的个人条目；导入合并新条目，遇到冲突整批拒绝。</p>
      <div className="local-knowledge-transfer-actions">
      <NativeButton disabled={disabled} onClick={() => void run(async () => {
        const content = serializeLocalKnowledgeBackup(await exportData(), maxBytes)
        if (isTauriRuntime()) {
          const saved = await exportTextFile(fileName, content)
          if (!saved) return '已取消导出。'
        } else downloadTextFileFromBrowser(fileName, content, 'application/json;charset=utf-8')
        return '已导出当前个人知识，请保管下载的 JSON 文件。'
      })}>导出个人知识</NativeButton>
      <NativeButton disabled={disabled} onClick={() => void run(async () => {
        const writeGuard = storage.captureWriteGuard()
        const file = await pickTextFileFromBrowser('.json,application/json', { maxBytes, label: '知识文件' })
        if (!file) return '已取消导入。'
        let value: unknown
        try { value = JSON.parse(file.content) } catch { throw new Error('知识文件不是有效 JSON，未导入任何内容。') }
        writeGuard()
        const count = await importData(value)
        return `已导入 ${count} 条新知识；相同内容已跳过。`
      })}>导入个人知识</NativeButton>
      </div>
      </div>
      </details>
      {error || storageStatus.error ? <p role="alert">{error || storageStatus.error}</p> : null}
      {status ? <p role="status">{status}</p> : null}
    </section>
  )
}