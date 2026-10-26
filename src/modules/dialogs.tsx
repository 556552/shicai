import { Check, Save, Trash2, X } from 'lucide-react'
import type { SmartSeparatorMode } from '../documentImport'
import {
  importAcceptedCount,
  importPreviewCounts,
  type ImportConflictStrategy,
  type ImportPreviewState,
} from '../importPreview'
import {
  importRowStatusLabel,
  smartSeparatorConfidenceLabel,
  smartSeparatorModeLabel,
  type SmartSeparatorPreviewState,
  type SmartSeparatorSettings,
} from './appSupport'
import {
  DialogPortal,
  NativeButton,
  NativeMenu,
  NativeTextField,
  useDismissTransition
} from '../ui/native'

export function SmartSeparatorPreviewDialog({
  preview,
  onApply,
  onCancel,
  onChange,
  onSaveSettings,
}: {
  preview: SmartSeparatorPreviewState
  onApply: () => void
  onCancel: () => void
  onChange: (partial: Partial<SmartSeparatorSettings>) => void
  onSaveSettings: (settings: SmartSeparatorSettings) => void
}) {
  const { result, settings } = preview
  const previewBlocks = result.blockDetails.slice(0, 80)
  const { closing, requestClose } = useDismissTransition(onCancel)

  return (
    <DialogPortal>
    <section className={`confirm-overlay smart-separator-overlay${closing ? ' closing' : ''}`} role="dialog" aria-modal="true" aria-label="智能分隔预览">
      <div className={`confirm-dialog smart-separator-dialog${closing ? ' closing' : ''}`}>
        <header className="smart-separator-header">
          <div>
            <span className="eyebrow">智能分隔预览</span>
            <strong>{result.blockCount} 条文本块</strong>
            <small>
              新增 {result.insertedCount} 个分隔符 · 置信度 {smartSeparatorConfidenceLabel(result.confidence)}
            </small>
          </div>
          <NativeButton className="native-icon-action" leadingIcon={<X size={18} />} title="关闭" onClick={requestClose} />
        </header>

        <div className="smart-separator-controls">
          <label>
            <span>拆分模式</span>
            <NativeMenu
              value={settings.smartMode}
              onChange={
                (event) => onChange({ smartMode: event.target.value as SmartSeparatorMode })}
            >
              <option value="conservative">{smartSeparatorModeLabel('conservative')}</option>
              <option value="balanced">{smartSeparatorModeLabel('balanced')}</option>
              <option value="aggressive">{smartSeparatorModeLabel('aggressive')}</option>
            </NativeMenu>
          </label>
          <label>
            <span>分隔符</span>
            <NativeTextField
              value={settings.separator}
              onChange={
                (event) => onChange({ separator: event.target.value })}
            />
          </label>
          <label>
            <span>最小字数</span>
            <NativeTextField
              type="number"
              min={0}
              value={settings.minChars}
              onChange={
                (event) => onChange({ minChars: Number(event.target.value) })}
            />
          </label>
          <label>
            <span>最大字数</span>
            <NativeTextField
              type="number"
              min={80}
              value={settings.maxChars}
              onChange={
                (event) => onChange({ maxChars: Number(event.target.value) })}
            />
          </label>
        </div>

        {result.warning ? <div className={`smart-separator-warning ${result.confidence}`}>{result.warning}</div> : null}

        <div className="smart-separator-list">
          {previewBlocks.map(
            (block, index) => (
            <article key={`${index}-${block.text.slice(0, 24)}`}>
              <span>{index + 1}</span>
              <div>
                <em>{block.reasonLabel} · {smartSeparatorConfidenceLabel(block.confidence)} · {block.score} 分</em>
                <p>{block.text}</p>
              </div>
            </article>
          ))}
          {result.blockDetails.length > previewBlocks.length ? (
            <div className="import-preview-more">仅预览前 {previewBlocks.length} 条，其余会按同一规则处理。</div>
          ) : null}
        </div>

        <div className="button-row stretch">
          <NativeButton className="native-action-button" leadingIcon={<X size={17} />} onClick={requestClose}>
            取消
          </NativeButton>
          <NativeButton className="native-action-button" leadingIcon={<Save size={17} />} onClick={
            () => onSaveSettings(settings)}>
            保存配置
          </NativeButton>
          <NativeButton
            className="native-action-button primary"
            disabled={!result.blockCount}
            leadingIcon={<Check size={17} />}
            onClick={onApply}
            variant="primary"
          >
            应用分隔
          </NativeButton>
        </div>
      </div>
    </section>
    </DialogPortal>
  )
}

export function ConfirmDialog({
  dialogClassName = '',
  eyebrow,
  title,
  description,
  confirmText,
  danger = false,
  busy = false,
  onCancel,
  onConfirm,
}: {
  dialogClassName?: string
  eyebrow: string
  title: string
  description: string
  confirmText: string
  danger?: boolean
  busy?: boolean
  onCancel: () => void
  onConfirm: () => void
}) {
  const { closing, requestClose } = useDismissTransition(onCancel)
  return (
    <DialogPortal>
    <section
      className={`confirm-overlay${closing ? ' closing' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-label={eyebrow || title}
      aria-busy={busy}
      data-dialog-busy={busy ? 'true' : undefined}
    >
      <div className={`confirm-dialog ${dialogClassName}${closing ? ' closing' : ''}`}>
        <div>
          {eyebrow && eyebrow !== title ? <span className="eyebrow">{eyebrow}</span> : null}
          <strong>{title}</strong>
          <p>{description}</p>
        </div>
        <div className="button-row stretch">
          <NativeButton className="native-action-button" disabled={busy} leadingIcon={<X size={17} />} onClick={requestClose}>
            取消
          </NativeButton>
          <NativeButton
            className={danger ? 'native-action-button danger-text' : 'native-action-button primary'}
            disabled={busy}
            leadingIcon={danger ? <Trash2 size={17} /> : <Check size={17} />}
            onClick={() => requestClose(onConfirm)}
            variant={danger ? 'danger' : 'primary'}
          >
            {confirmText}
          </NativeButton>
        </div>
      </div>
    </section>
    </DialogPortal>
  )
}

export function ImportPreviewDialog({
  preview,
  busy,
  onCancel,
  onStrategyChange,
  onConfirm,
}: {
  preview: ImportPreviewState
  busy: boolean
  onCancel: () => void
  onStrategyChange: (strategy: ImportConflictStrategy) => void
  onConfirm: () => void | Promise<unknown>
}) {
  const counts = importPreviewCounts(preview.rows)
  const acceptedCount = importAcceptedCount(preview, counts)
  const { closing, requestClose } = useDismissTransition(onCancel)
  return (
    <DialogPortal>
    <section
      className={`confirm-overlay${closing ? ' closing' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-label={preview.target === 'materials' ? '素材导入预览' : '语录导入预览'}
      aria-busy={busy}
      data-dialog-busy={busy ? 'true' : undefined}
    >
      <div className={`confirm-dialog import-preview-dialog${closing ? ' closing' : ''}`}>
        <div>
          <span className="eyebrow">{preview.target === 'materials' ? '素材导入预览' : '语录导入预览'}</span>
          <strong>{preview.fileName}</strong>
          <p>
            共 {preview.rows.length} 条；新增 {counts.newCount} 条，已存在 {counts.existingCount}{' '}
            条，文件内重复 {counts.duplicateCount} 条。
          </p>
        </div>

        <label className="template-box">
          <span>冲突处理</span>
          <NativeMenu
            value={preview.strategy}
            onChange={
              (event) => onStrategyChange(event.target.value as ImportConflictStrategy)}
          >
            <option value="skip">跳过已存在和文件内重复</option>
            <option value="keep">保留重复并直接导入</option>
            <option value="merge">合并已有项标签</option>
            <option value="replace">覆盖已有项文本</option>
          </NativeMenu>
        </label>

        <div className="import-preview-list">
          {preview.rows.slice(0, 80).map(
            (row, index) => (
            <div className={`import-preview-row ${row.status}`} key={`${row.value}:${index}`}>
              <span>{importRowStatusLabel(row.status)}</span>
              <strong>{row.value}</strong>
            </div>
          ))}
          {preview.rows.length > 80 ? (
            <div className="import-preview-more">仅预览前 80 条，其余会按同一规则处理。</div>
          ) : null}
        </div>

        <div className="button-row stretch">
          <NativeButton className="native-action-button" disabled={busy} leadingIcon={<X size={17} />} onClick={requestClose}>
            取消
          </NativeButton>
          <NativeButton
            className="native-action-button primary"
            disabled={busy || acceptedCount === 0}
            leadingIcon={<Check size={17} />}
            onClick={() => void onConfirm()}
            variant="primary"
          >
            确认处理 {acceptedCount} 条
          </NativeButton>
        </div>
      </div>
    </section>
    </DialogPortal>
  )
}