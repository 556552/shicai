import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useBackupActions } from './modules/useBackupActions'

const transport = vi.hoisted(() => ({
  pick: vi.fn(), legacyPick: vi.fn(), restore: vi.fn(), capabilities: vi.fn(), download: vi.fn(),
}))
vi.mock('./backend', () => ({
  BROWSER_BACKUP_RESTORE_MAX_BYTES: 160 * 1024 * 1024,
  BROWSER_JSON_BACKUP_RESTORE_MAX_BYTES: 24 * 1024 * 1024,
  downloadBackupZipFromBrowser: transport.download,
  loadLibraryFileCapabilities: transport.capabilities,
  pickBrowserFiles: transport.pick,
  pickBinaryFileFromBrowser: transport.legacyPick,
  restoreBackupZipFromBrowser: transport.restore,
}))

describe('ZIP 备份恢复流式文件传输', () => {
  beforeEach(() => vi.clearAllMocks())
  it.each([true, false])('确认覆盖后直接上传 File，并按服务端 ZIP/JSON 分别预检（浏览器：%s）', async (browserMode) => {
    const file = new File(['small zip fixture'], 'backup.zip', { type: 'application/zip' })
    const arrayBuffer = vi.spyOn(file, 'arrayBuffer')
    transport.pick.mockResolvedValue([file])
    transport.legacyPick.mockResolvedValue({ fileName: file.name, type: file.type, content: new ArrayBuffer(8) })
    transport.capabilities.mockResolvedValue({ maxZipRestoreBytes: 1024 * 1024 * 1024, maxJsonRestoreBytes: 2 * 1024 * 1024 })
    transport.restore.mockResolvedValue({ message: '已恢复', data: null })
    const confirm = vi.fn(async (action: { onConfirm: () => Promise<void> }) => { await action.onConfirm(); return true })
    const actions = useBackupActions({ browserMode, data: null, fileBackend: {}, opsBackend: {},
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

function useDesktopActions(overrides: Record<string, unknown> = {}) {
  return useBackupActions({ browserMode: false, data: null,
    fileBackend: { exportTextFile: vi.fn(), importTextFile: vi.fn() }, opsBackend: {},
    applyData: vi.fn(), background: { refreshAfterRestore: vi.fn(), summary: {} }, requestConfirm: vi.fn(),
    runAction: async (action: () => Promise<void>) => { await action(); return true }, setNotice: vi.fn(),
    ...overrides,
  } as never)
}

describe('桌面完整备份格式回退', () => {
  beforeEach(() => vi.clearAllMocks())

  it.each(['BACKUP_JSON_BODY_BUDGET_EXCEEDED', 'BACKUP_JSON_ASSET_BUDGET_EXCEEDED'])('JSON 超出 %s 时导出 ZIP', async (code) => {
    const createBackup = vi.fn().mockRejectedValue(Object.assign(new Error('请使用 ZIP 备份'), { code }))
    const exportTextFile = vi.fn()
    const setNotice = vi.fn()
    transport.download.mockResolvedValue({ fileName: 'full.zip', assetBytes: 1024, warningCount: 0 })
    await useDesktopActions({ opsBackend: { createBackup }, fileBackend: { exportTextFile }, setNotice }).exportBackup()
    expect(createBackup).toHaveBeenCalledOnce()
    expect(transport.download).toHaveBeenCalledOnce()
    expect(exportTextFile).not.toHaveBeenCalled()
    expect(setNotice).toHaveBeenLastCalledWith(expect.stringContaining('full.zip'))
  })

  it('普通 JSON 导出保留原生保存，非容量错误不重试 ZIP', async () => {
    const backup = { version: 12, assetBytes: 0 }
    const createBackup = vi.fn().mockResolvedValueOnce(backup).mockRejectedValueOnce(new Error('数据库连接失败'))
    const exportTextFile = vi.fn().mockResolvedValue('/tmp/full.json')
    const actions = useDesktopActions({ opsBackend: { createBackup }, fileBackend: { exportTextFile } })
    await actions.exportBackup()
    expect(exportTextFile).toHaveBeenCalledWith(expect.stringMatching(/\.json$/), JSON.stringify(backup))
    await expect(actions.exportBackup()).rejects.toThrow('数据库连接失败')
    expect(transport.download).not.toHaveBeenCalled()
  })

  it('桌面 JSON 按服务端容量恢复，不受通用文本导入 8 MiB 限制', async () => {
    const file = new File(['{"version":12}', ' '.repeat(9 * 1024 * 1024)], 'full.json', { type: 'application/json' })
    transport.pick.mockResolvedValue([file])
    transport.capabilities.mockResolvedValue({ maxJsonRestoreBytes: 32 * 1024 * 1024 })
    const restoreBackup = vi.fn().mockResolvedValue({ message: '已恢复', data: null })
    const importTextFile = vi.fn()
    const confirm = vi.fn(async (action: { onConfirm: () => Promise<void> }) => { await action.onConfirm(); return true })
    await useDesktopActions({ opsBackend: { restoreBackup }, fileBackend: { importTextFile }, requestConfirm: confirm }).importBackup()
    await vi.waitFor(() => expect(restoreBackup).toHaveBeenCalledWith({ version: 12 }))
    expect(confirm).toHaveBeenCalledOnce()
    expect(importTextFile).not.toHaveBeenCalled()
    expect(transport.restore).not.toHaveBeenCalled()
  })

  it('桌面取消覆盖确认时不恢复 ZIP', async () => {
    transport.pick.mockResolvedValue([new File(['zip'], 'full.zip')])
    transport.capabilities.mockResolvedValue({})
    const confirm = vi.fn().mockResolvedValue(false)
    await useDesktopActions({ requestConfirm: confirm }).importBackup()
    expect(confirm).toHaveBeenCalledOnce()
    expect(transport.restore).not.toHaveBeenCalled()
  })
})