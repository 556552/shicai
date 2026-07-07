import { BookmarkPlus, Copy, Download, KeyRound, Save, Send, Terminal, Upload, Webhook } from 'lucide-react'
import { useMemo } from 'react'
import { NativeButton, NativeSwitch, NativeTextArea, NativeTextField } from '../ui/native'
import { bookmarkletCode, cliExamples, normalizeOpenCapabilitySettings } from './openCapabilities'
import type { OpenCapabilitySettings, OpenExportFormat, OpenImportKind } from './openCapabilitiesTypes'

type OpenCapabilitiesPanelProps = {
  apiToken: string
  bookmarkToken: string
  browserAddress: string
  browserMode: boolean
  busy: boolean
  settings: OpenCapabilitySettings
  statusOk: boolean
  onCopyText: (value: string) => void
  onExport: (format: OpenExportFormat) => void | Promise<void>
  onImport: (kind: OpenImportKind) => void | Promise<void>
  onIssueApiToken: () => void | Promise<void>
  onSaveSettings: () => void | Promise<void>
  onSettingsChange: (settings: OpenCapabilitySettings) => void
  onTestWebhook: () => void | Promise<void>
}

const exportFormats: Array<{ format: OpenExportFormat; label: string }> = [
  { format: 'obsidian', label: 'Obsidian' },
  { format: 'notion', label: 'Notion CSV' },
  { format: 'anki', label: 'Anki TSV' },
  { format: 'templates_rules_json', label: '模板/规则 JSON' },
]

// 中文注释：开放能力面板只负责展示和收集设置，实际保存、导入导出由 App 统一编排。
export function OpenCapabilitiesPanel({
  apiToken,
  bookmarkToken,
  browserAddress,
  browserMode,
  busy,
  settings,
  statusOk,
  onCopyText,
  onExport,
  onImport,
  onIssueApiToken,
  onSaveSettings,
  onSettingsChange,
  onTestWebhook,
}: OpenCapabilitiesPanelProps) {
  const normalized = normalizeOpenCapabilitySettings(settings)
  const apiBase = browserAddress || 'http://127.0.0.1:4174'
  const tokenLabel = apiToken || '<API_TOKEN>'
  const cliText = useMemo(() => cliExamples(apiBase, apiToken), [apiBase, apiToken])
  const bookmarklet = useMemo(() => bookmarkletCode(apiBase, bookmarkToken || '<BOOKMARK_TOKEN>'), [apiBase, bookmarkToken])
  const tokenReady = browserMode && statusOk && Boolean(apiToken)
  const bookmarkReady = browserMode && statusOk && Boolean(bookmarkToken)
  const serverReady = browserMode && statusOk

  function updateWebhook(patch: Partial<OpenCapabilitySettings['webhook']>) {
    onSettingsChange({
      ...normalized,
      webhook: {
        ...normalized.webhook,
        ...patch,
      },
    })
  }

  return (
    <section className="system-settings-card open-capabilities-panel">
      <div className="system-settings-card-head open-capabilities-head">
        <span className="eyebrow">开放能力</span>
        <strong>API、Webhook 与外部工具</strong>
        <small>面向脚本、浏览器书签工具和知识库软件的通用接入入口。</small>
      </div>

      <div className="open-capabilities-grid">
        <div className="open-capability-block">
          <div className="open-capability-title">
            <KeyRound size={17} />
            <strong>HTTP API token</strong>
          </div>
          <div className="open-capability-token">
            <NativeTextField value={tokenLabel} readOnly />
            <NativeButton className="native-action-button" type="button" onClick={onIssueApiToken} disabled={!serverReady || busy}>
              <KeyRound size={16} />
              <span>签发</span>
            </NativeButton>
            <NativeButton className="native-action-button" type="button" onClick={() => onCopyText(apiToken)} disabled={!apiToken}>
              <Copy size={16} />
              <span>复制</span>
            </NativeButton>
          </div>
          <small className="open-capability-note">{serverReady ? `API 地址：${apiBase}/api/{command}` : 'HTTP API 仅浏览器服务模式可用。'}</small>
        </div>

        <div className="open-capability-block">
          <div className="open-capability-title">
            <Webhook size={17} />
            <strong>Webhook 回调</strong>
          </div>
          <NativeSwitch
            checked={normalized.webhook.enabled}
            disabled={!serverReady || busy}
            label="启用命令成功回调"
            onChange={(event) => updateWebhook({ enabled: event.target.checked })}
          />
          <div className="open-capability-form-grid">
            <label>
              <span>回调地址</span>
              <NativeTextField
                disabled={!serverReady || busy}
                placeholder="https://example.com/webhook"
                value={normalized.webhook.url}
                onChange={(event) => updateWebhook({ url: event.target.value })}
              />
            </label>
            <label>
              <span>签名密钥</span>
              <NativeTextField
                disabled={!serverReady || busy}
                placeholder={normalized.webhook.secretConfigured ? '已设置，输入新密钥可替换' : '可选，使用 HMAC SHA-256'}
                value={normalized.webhook.secret}
                onChange={(event) => updateWebhook({ secret: event.target.value })}
              />
            </label>
            <label className="wide">
              <span>事件过滤</span>
              <NativeTextField
                disabled={!serverReady || busy}
                placeholder="* 或 add_items, save_generation_history"
                value={normalized.webhook.events.join(', ')}
                onChange={(event) => updateWebhook({
                  events: event.target.value.split(/[,，]/).map((entry) => entry.trim()).filter(Boolean),
                })}
              />
            </label>
          </div>
          <div className="button-row">
            <NativeButton className="native-action-button" type="button" onClick={onSaveSettings} disabled={!serverReady || busy}>
              <Save size={16} />
              <span>保存设置</span>
            </NativeButton>
            <NativeButton className="native-action-button" type="button" onClick={onTestWebhook} disabled={!serverReady || busy || !normalized.webhook.url}>
              <Send size={16} />
              <span>测试</span>
            </NativeButton>
          </div>
        </div>
      </div>

      <div className="open-capability-block">
        <div className="open-capability-title">
          <Terminal size={17} />
          <strong>CLI 命令</strong>
          <NativeButton className="native-action-button compact" type="button" onClick={() => onCopyText(cliText)} disabled={!tokenReady}>
            <Copy size={15} />
            <span>复制</span>
          </NativeButton>
        </div>
        <NativeTextArea value={cliText} readOnly rows={5} />
      </div>

      <div className="open-capability-block">
        <div className="open-capability-title">
          <BookmarkPlus size={17} />
          <strong>浏览器书签工具</strong>
          <NativeButton className="native-action-button compact" type="button" onClick={() => onCopyText(bookmarklet)} disabled={!bookmarkReady}>
            <Copy size={15} />
            <span>复制</span>
          </NativeButton>
        </div>
        <NativeTextArea value={bookmarklet} readOnly rows={3} />
      </div>

      <div className="open-capability-block">
        <div className="open-capability-title">
          <Download size={17} />
          <strong>导入导出</strong>
        </div>
        <div className="open-capability-actions">
          {exportFormats.map((entry) => (
            <NativeButton className="native-action-button" type="button" key={entry.format} onClick={() => onExport(entry.format)} disabled={!statusOk || busy}>
              <Download size={16} />
              <span>{entry.label}</span>
            </NativeButton>
          ))}
          <NativeButton className="native-action-button" type="button" onClick={() => onImport('markdown_frontmatter')} disabled={!statusOk || busy}>
            <Upload size={16} />
            <span>Markdown frontmatter</span>
          </NativeButton>
          <NativeButton className="native-action-button" type="button" onClick={() => onImport('templates_rules_json')} disabled={!statusOk || busy}>
            <Upload size={16} />
            <span>模板/规则 JSON</span>
          </NativeButton>
        </div>
      </div>
    </section>
  )
}
