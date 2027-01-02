import type { DocumentPreviewItem } from './documentImportPreviewSupport'

// 大批图片使用浏览器的 Blob 存储，取回独立文件句柄。同一事务清空临时键，
// 包括中断回滚在内都不留下文档副本，不占用离线队列的版本和事务。
function openSpool() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('document-preview-spool', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('files')
    request.onerror = () => reject(request.error ?? new Error('无法打开图片暂存'))
    request.onsuccess = () => resolve(request.result)
  })
}

function storeFiles(db: IDBDatabase, files: File[]) {
  return new Promise<File[]>((resolve, reject) => {
    const transaction = db.transaction('files', 'readwrite')
    const store = transaction.objectStore('files')
    store.put(files, 1)
    const read = store.get(1)
    store.delete(1)
    transaction.onabort = () => reject(transaction.error ?? new Error('暂存事务已中止'))
    transaction.oncomplete = () => {
      const result: unknown = read.result
      if (!Array.isArray(result) || result.length !== files.length || files.some((file, index) =>
        !(result[index] instanceof File) || result[index].size !== file.size || result[index].name !== file.name)) {
        reject(new Error('预览图片暂存校验失败'))
      } else resolve(result as File[])
    }
  })
}

export function pdfOutputSpool(limit = Math.max(1, Number(import.meta.env.VITE_PDF_OUTPUT_MEMORY_BYTES) || 32 * 1024 * 1024)) {
  let db: IDBDatabase | undefined
  let unavailable = false
  return {
    async stage(items: DocumentPreviewItem[], total: number) {
      if (unavailable || total <= limit || !items.length) return
      try {
        db ??= await openSpool()
        const files = await storeFiles(db, items.flatMap((item) => item.images))
        let offset = 0
        for (const item of items) {
          item.images = files.slice(offset, offset + item.images.length)
          offset += item.images.length
        }
      } catch (error) {
        // WebKit 隐私窗口可能禁止持久化 File。保留原文件与按需预览，仍执行部署容量检查。
        if (error instanceof DOMException && error.name === 'QuotaExceededError') {
          throw new Error('浏览器存储空间不足，请分批加入图片', { cause: error })
        }
        unavailable = true
      }
    },
    close() { db?.close() },
  }
}