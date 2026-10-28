import { useState, useSyncExternalStore } from 'react'
import { RotateCcw } from 'lucide-react'
import { NativeButton, NativeSelectField } from '../ui/native'
import { WorkspaceIcon } from './workspaceIdentity'
import { SETTINGS_DESIGN_GLYPHS } from './settingsDesignGlyphs'
import { WORKSPACE_MODULE_REGISTRY, type WorkspaceModule } from './workspaceRegistry'
import { DEFAULT_ICON_PREFERENCES, getIconPreferencesSnapshot, normalizeIconPreferences, saveIconPreferences, subscribeIconPreferences, type IconPreferences } from './iconPreferences'
import '../styles/apple-icon-settings.css'

const SYMBOL_OPTIONS = WORKSPACE_MODULE_REGISTRY.map((registration) => ({ value: registration.id, label: `${registration.label}图标` }))
const samePreferences = (first: IconPreferences, second: IconPreferences) => JSON.stringify(first) === JSON.stringify(second)

export function IconSettingsPanel({ disabled = false }: { disabled?: boolean }) {
  const saved = useSyncExternalStore(subscribeIconPreferences, getIconPreferencesSnapshot, () => DEFAULT_ICON_PREFERENCES)
  const [draftState, setDraftState] = useState(() => ({ base: saved, value: saved }))
  const [message, setMessage] = useState('')
  // 没有编辑时直接跟随共享快照；另一页面更新后，未提交草稿仍保留自己的值。
  const edited = !samePreferences(draftState.base, draftState.value)
  const draft = edited ? draftState.value : saved
  const dirty = !samePreferences(draft, saved)
  // 外页保存与草稿收敛后重建基线，清除旧失败反馈，之后的外页变化继续自动跟随。
  if (edited && !dirty) {
    setDraftState({ base: saved, value: saved })
    setMessage('已同步其他页面的图标设置。')
  }
  const externalChange = edited && !samePreferences(draftState.base, saved)
  const currentMessage = edited || samePreferences(draftState.base, saved) ? message : ''

  function editDraft(value: IconPreferences) {
    const next = normalizeIconPreferences(value)
    if (!next) return
    setDraftState({ base: saved, value: next })
    setMessage('')
  }

  function apply(value: IconPreferences) {
    if (!saveIconPreferences(value)) { setMessage('未能保存图标设置，请稍后重试。'); return }
    const next = getIconPreferencesSnapshot()
    setDraftState({ base: next, value: next })
    setMessage(samePreferences(next, DEFAULT_ICON_PREFERENCES) ? '已恢复默认图标。' : '图标已应用，并保存到当前浏览器。')
  }

  return (
    <section className="system-settings-card icon-settings-panel" style={{ color: 'var(--apple-text)' }} aria-label="界面图标">
      <div className="system-settings-card-head">
        <span className="eyebrow">外观</span>
        <strong>界面图标</strong>
        <small>线条粗细用于界面线条图标；符号、颜色与底形用于模块图标。系统增强对比度会优先保证线条清晰。先预览再应用，仅保存在当前浏览器。</small>
      </div>
      <div className="form-grid icon-settings-fields">
        <NativeSelectField<IconPreferences['weight']>
          label="图标线条"
          aria-label="图标线条"
          value={draft.weight}
          options={[{ value: 'fine', label: '轻盈' }, { value: 'regular', label: '标准' }, { value: 'strong', label: '清晰' }]}
          disabled={disabled}
          onChange={(weight) => editDraft({ ...draft, weight })}
        />
        <NativeSelectField<IconPreferences['tone']>
          label="模块图标颜色"
          aria-label="模块图标颜色"
          value={draft.tone}
          options={[{ value: 'module', label: '模块识别色' }, { value: 'accent', label: '跟随界面强调色' }, { value: 'monochrome', label: '单色' }]}
          disabled={disabled}
          onChange={(tone) => editDraft({ ...draft, tone })}
        />
        <NativeSelectField<IconPreferences['badge']>
          label="模块图标底形"
          aria-label="模块图标底形"
          value={draft.badge}
          options={[{ value: 'soft-square', label: '柔和圆角' }, { value: 'circle', label: '圆形' }, { value: 'plain', label: '纯线条' }]}
          disabled={disabled}
          onChange={(badge) => editDraft({ ...draft, badge })}
        />
        {WORKSPACE_MODULE_REGISTRY.map((registration) => (
          <NativeSelectField<WorkspaceModule>
            key={registration.id}
            label={`${registration.label}模块图标`}
            aria-label={`${registration.label}模块图标`}
            value={draft.symbols[registration.id] ?? registration.id}
            options={SYMBOL_OPTIONS}
            disabled={disabled}
            onChange={(symbol) => editDraft({ ...draft, symbols: { ...draft.symbols, [registration.id]: symbol } })}
          />
        ))}
      </div>
      <div className="experience-setting-block" aria-label="图标预览">
        <div className="system-settings-card-head"><strong>图标预览</strong><small>先查看各模块的符号与风格，再应用到界面。</small></div>
        <div className="icon-settings-preview-list">
          {WORKSPACE_MODULE_REGISTRY.map((registration) => (
            <div className="workspace-order-row icon-settings-preview-row" key={registration.id}><span><WorkspaceIcon module={registration.id} size="preview" preferences={draft} glyphs={SETTINGS_DESIGN_GLYPHS} /><strong>{registration.label}</strong></span></div>
          ))}
        </div>
      </div>
      <div className="button-row">
        <NativeButton className="native-action-button primary" type="button" disabled={disabled || !dirty} onClick={() => apply(draft)}>应用图标</NativeButton>
        <NativeButton className="native-action-button" type="button" disabled={disabled || (!dirty && samePreferences(saved, DEFAULT_ICON_PREFERENCES))} onClick={() => apply(DEFAULT_ICON_PREFERENCES)}><RotateCcw size={16} />恢复默认图标</NativeButton>
      </div>
      <small role="status" aria-live="polite">{[currentMessage, externalChange ? '其他页面已更新图标，当前草稿已保留。' : '', dirty && !currentMessage && !externalChange ? '图标设置尚未应用。' : ''].filter(Boolean).join(' ')}</small>
    </section>
  )
}