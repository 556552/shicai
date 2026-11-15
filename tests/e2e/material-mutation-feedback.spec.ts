import { build } from 'esbuild'
import { expect, test } from '@playwright/test'

let fixture = ''
test.beforeAll(async () => {
  // 真实行控件、动作工厂和离线写入入口；只控制服务回执，不访问用户数据。
  const result = await build({
    stdin: { contents: `
    import React, { useState } from 'react'
    import { createRoot } from 'react-dom/client'
    import { MaterialListRow } from './src/modules/materialListRow.tsx'
    import { useMaterialItemActions } from './src/modules/useMaterialItemActions.ts'
    import { useOfflineEditQueue } from './src/modules/useOfflineEditQueue.ts'
    const noop = () => {}
    const requests = []
    window.finishMutation = (failed = false) => {
      const next = requests.shift()
      if (failed) next.reject(new Error('保存失败，请重试'))
      else next.resolve({ message: '已保存', revision: 2 })
    }
    function Fixture() {
      const [items, setItems] = useState([1, 2].map(id => ({ id, groupId: 1, revision: 1, enabled: true, weight: 1,
        title: null, value: '素材 ' + id, itemType: 'text', contentHash: null, assetCount: 0, createdAt: '', updatedAt: '' })))
      const [busy, setBusy] = useState(false)
      const [notice, setNotice] = useState('')
      const [count, setCount] = useState(0)
      const offlineEdits = useOfflineEditQueue({ browserMode: false, accessUnlocked: true, datasetReady: true, isOnline: true,
        selectedGroupId: 1, clearUploadProgress: noop, loadDataForGroup: async () => true, setBusy, setIsOnline: noop, setNotice })
      const actions = useMaterialItemActions({ applyData: () => { throw new Error('不应重置整页数据') },
        backend: { updateItem: () => new Promise((resolve, reject) => requests.push({ resolve, reject })) }, offlineEdits,
        patchOfflineMaterialItem: (id, patch) => setItems(current => current.map(item => item.id === id ? { ...item, ...patch } : item)),
        requestConfirm: async () => true, runAction: async action => { await action(); return true }, setNotice, setUndoableBatchNotice: noop,
        setters: {}, state: { currentItems: items, filteredItems: items, selectedItemIds: new Set(), selectedGroupId: 1 } })
      return React.createElement(React.Fragment, null,
        React.createElement('button', { disabled: busy, onClick: () => setCount(value => value + 1) }, '继续其他操作 ' + count),
        React.createElement('p', { role: 'status' }, notice),
        ...items.map(item => React.createElement(MaterialListRow, { key: item.id, item, selected: false, editing: false,
          onCancelEdit: noop, onDelete: noop, onEdit: noop, onFavorite: noop, onPin: noop, onSave: noop, onSelect: noop, onOpen: noop,
          onToggle: actions.toggleItem })))
    }
    createRoot(document.getElementById('root')).render(React.createElement(Fixture))
    `, resolveDir: process.cwd(), loader: 'tsx' },
    bundle: true, write: false, jsx: 'automatic', format: 'iife',
    loader: { '.svg': 'dataurl', '.css': 'empty', '.tsv': 'text' },
    define: { 'import.meta.env': '{}', 'process.env.NODE_ENV': '"production"' },
    logLevel: 'silent',
  })
  fixture = result.outputFiles[0].text
})

test('material controls show local pending state without blocking other work and recover from failures', async ({ page }) => {
  await page.setContent('<main id="root"></main>')
  await page.addScriptTag({ content: fixture })
  const rows = page.locator('.material-row')
  const first = rows.nth(0).getByRole('switch')
  await first.click()
  await expect(first).toBeDisabled()
  await expect(rows.nth(0)).toContainText('保存中…')
  await expect(rows.nth(1).getByRole('switch')).toBeEnabled()
  await page.getByRole('button', { name: '继续其他操作 0' }).click()
  await expect(page.getByRole('button', { name: '继续其他操作 1' })).toBeEnabled()
  await page.evaluate(() => (window as unknown as { finishMutation: () => void }).finishMutation())
  await expect(first).toBeEnabled()
  await expect(first).not.toBeChecked()
  await first.click()
  await page.evaluate(() => (window as unknown as { finishMutation: (failed: boolean) => void }).finishMutation(true))
  await expect(first).toBeEnabled()
  await expect(first).not.toBeChecked()
  await expect(page.getByText('保存失败，请重试', { exact: true })).toBeVisible()
})