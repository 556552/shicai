import { BookmarkPlus, Copy, Download, Eye, EyeOff, KeyRound, Save, Send, Terminal, Upload, Webhook } from 'lucide-react'
import { useMemo, useState } from 'react'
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
  const [secretsVisible, setSecretsVisible] = useState(false)
  const [eventsDraft, setEventsDraft] = useState<{ text: string; value: string } | null>(null)
  const normalized = normalizeOpenCapabilitySettings(settings)
  const webhookEvents = normalized.webhook.events.join(', ')
  const apiBase = browserAddress || 'http://127.0.0.1:4174'
  const tokenLabel = secretsVisible ? apiToken || '<API_TOKEN>' : maskedSecret(apiToken, '<API_TOKEN>')
  const cliText = useMemo(() => cliExamples(apiBase, apiToken), [apiBase, apiToken])
  const visibleCliText = useMemo(() => cliExamples(apiBase, secretsVisible ? apiToken : '<API_TOKEN>'), [apiBase, apiToken, secretsVisible])
  const bookmarklet = useMemo(() => bookmarkletCode(apiBase, bookmarkToken || '<BOOKMARK_TOKEN>'), [apiBase, bookmarkToken])
  const visibleBookmarklet = useMemo(() => bookmarkletCode(apiBase, secretsVisible ? bookmarkToken : '<BOOKMARK_TOKEN>'), [apiBase, bookmarkToken, secretsVisible])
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
            {/* 只读示例也保留明确名称，便于读屏定位和复制。 */}
            <NativeTextField aria-label="HTTP API token" value={tokenLabel} readOnly />
            <NativeButton
              className="native-icon-action"
              type="button"
              title={secretsVisible ? '隐藏令牌' : '显示令牌'}
              aria-label={secretsVisible ? '隐藏令牌' : '显示令牌'}
              aria-pressed={secretsVisible}
              onClick={() => setSecretsVisible((current) => !current)}
            >
              {secretsVisible ? <EyeOff size={16} /> : <Eye size={16} />}
            </NativeButton>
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
                type="password"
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
                value={eventsDraft?.value === webhookEvents ? eventsDraft.text : webhookEvents}
                onChange={(event) => {
                  const text = event.target.value
                  const events = text.split(/[,，]/).map((entry) => entry.trim()).filter(Boolean)
                  // 保留分隔符和清空中的草稿；设置仍使用标准数组，外部更新可立即接管显示。
                  setEventsDraft({ text, value: events.length ? events.join(', ') : '*' })
                  updateWebhook({ events: events.length ? events : ['*'] })
                }}
                onBlur={() => setEventsDraft(null)}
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
        <NativeTextArea aria-label="CLI 命令示例" value={visibleCliText} readOnly rows={5} />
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
        <NativeTextArea aria-label="浏览器书签工具代码" value={visibleBookmarklet} readOnly rows={3} />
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

function maskedSecret(value: string, fallback: string) {
  if (!value) return fallback
  return `••••••••${value.slice(-4)}`
}
