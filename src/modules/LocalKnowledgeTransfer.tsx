import { useRef, useState } from 'react'
import { NativeButton } from '../ui/NativeButton'
import { downloadTextFileFromBrowser, isTauriRuntime, pickTextFileFromBrowser } from '../backend'
import { useFileBackend } from './backendHooks'
import { serializeLocalKnowledgeBackup } from './localKnowledgeStorage'

/** 此入口随知识工作区懒加载；服务端整库备份无法读取浏览器本地内容。 */
export function LocalKnowledgeTransfer({ name, fileName, exportData, importData, maxBytes = 24 * 1024 * 1024 }: {
  name: string
  fileName: string
  exportData: () => Promise<unknown>
  importData: (value: unknown) => Promise<number>
  maxBytes?: number
}) {
  const { exportTextFile } = useFileBackend()
  const running = useRef(false)
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  async function run(action: () => Promise<string>) {
    if (running.current) return
    running.current = true
    setBusy(true)
    setStatus('')
    setError('')
    try { setStatus(await action()) } catch (cause) { setError(cause instanceof Error ? cause.message : '本机知识备份操作失败，请重试。') }
    finally { running.current = false; setBusy(false) }
  }
  return (
    <section aria-label={`${name}本机备份`}>
      <p>个人知识仅保存在当前浏览器或客户端，不会自动跨设备同步，也不包含在服务端完整备份中。换设备或清理存储前请导出；导入会合并新条目，遇到冲突会保留现有内容并提示。</p>
      <NativeButton disabled={busy} onClick={() => void run(async () => {
        const content = serializeLocalKnowledgeBackup(await exportData(), maxBytes)
        if (isTauriRuntime()) {
          const saved = await exportTextFile(fileName, content)
          if (!saved) return '已取消导出。'
        } else downloadTextFileFromBrowser(fileName, content, 'application/json;charset=utf-8')
        return '已生成本机知识备份，请保管下载的 JSON 文件。'
      })}>导出个人知识</NativeButton>
      <NativeButton disabled={busy} onClick={() => void run(async () => {
        const file = await pickTextFileFromBrowser('.json,application/json', { maxBytes, label: '知识文件' })
        if (!file) return '已取消导入。'
        let value: unknown
        try { value = JSON.parse(file.content) } catch { throw new Error('知识文件不是有效 JSON，未导入任何内容。') }
        const count = await importData(value)
        return `已导入 ${count} 条新知识；相同内容已跳过。`
      })}>导入个人知识</NativeButton>
      {error ? <p role="alert">{error}</p> : null}
      {status ? <p role="status">{status}</p> : null}
    </section>
  )
}