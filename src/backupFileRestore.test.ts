import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useBackupActions } from './modules/useBackupActions'

const transport = vi.hoisted(() => ({
  pick: vi.fn(), legacyPick: vi.fn(), restore: vi.fn(), capabilities: vi.fn(),
}))
vi.mock('./backend', () => ({
  BROWSER_BACKUP_RESTORE_MAX_BYTES: 160 * 1024 * 1024,
  BROWSER_JSON_BACKUP_RESTORE_MAX_BYTES: 24 * 1024 * 1024,
  downloadBackupZipFromBrowser: vi.fn(),
  loadLibraryFileCapabilities: transport.capabilities,
  pickBrowserFiles: transport.pick,
  pickBinaryFileFromBrowser: transport.legacyPick,
  restoreBackupZipFromBrowser: transport.restore,
}))

describe('ZIP 备份恢复流式文件传输', () => {
  beforeEach(() => vi.clearAllMocks())
  it('确认覆盖后直接上传 File，并按服务端 ZIP/JSON 分别预检', async () => {
    const file = new File(['small zip fixture'], 'backup.zip', { type: 'application/zip' })
    const arrayBuffer = vi.spyOn(file, 'arrayBuffer')
    transport.pick.mockResolvedValue([file])
    transport.legacyPick.mockResolvedValue({ fileName: file.name, type: file.type, content: new ArrayBuffer(8) })
    transport.capabilities.mockResolvedValue({ maxZipRestoreBytes: 1024 * 1024 * 1024, maxJsonRestoreBytes: 2 * 1024 * 1024 })
    transport.restore.mockResolvedValue({ message: '已恢复', data: null })
    const confirm = vi.fn(async (action: { onConfirm: () => Promise<void> }) => { await action.onConfirm(); return true })
    const actions = useBackupActions({ browserMode: true, data: null, fileBackend: {}, opsBackend: {},
      applyData: vi.fn(), background: { refreshAfterRestore: vi.fn(), summary: {} }, requestConfirm: confirm,
      runAction: async (action: () => Promise<void>) => { await action(); return true }, setNotice: vi.fn(),
    } as never)
    await actions.importBackup()
    expect(transport.restore).toHaveBeenCalledWith(file)
    expect(arrayBuffer).not.toHaveBeenCalled()
    expect(transport.legacyPick).not.toHaveBeenCalled()
    const options = transport.pick.mock.calls[0][1] as { maxBytes: number; validateFiles: (files: File[]) => void }
    expect(options.maxBytes).toBe(1024 * 1024 * 1024)
    expect(() => options.validateFiles([new File([new Uint8Array(3 * 1024 * 1024)], 'big.json', { type: 'application/json' })])).toThrow('JSON')
  })
})