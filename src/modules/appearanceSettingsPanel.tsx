import { useEffect, useEffectEvent, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { Check, RotateCcw } from 'lucide-react'
import { NativeButton, NativeSelectField, NativeTextField } from '../ui/native'
import { APPEARANCE_PRESETS, DEFAULT_APPEARANCE_COLORS, appearancePreviewStyle, normalizeAppearanceColors, type AppearanceColors } from './appearancePalette'
import { readAppearanceColors, saveAppearanceColors } from './appearancePreferences'
import { subscribeAppearancePreferences } from './appearanceRuntime'
import { resolvedColorSchemeSnapshot, subscribeResolvedColorScheme } from '../colorScheme'

const COLOR_FIELDS: Array<{ role: keyof AppearanceColors; label: string }> = [
  { role: 'action', label: '主操作色' },
  { role: 'selection', label: '选中强调色' },
  { role: 'tint', label: '界面色调' },
]
const DEFAULT_DRAFT = DEFAULT_APPEARANCE_COLORS
const sameColors = (first: AppearanceColors | null, second: AppearanceColors | null) => JSON.stringify(first) === JSON.stringify(second)
const presetForColors = (colors: AppearanceColors | null) => APPEARANCE_PRESETS.find((option) => sameColors(option.colors, colors))?.id ?? 'custom'

export function AppearanceSettingsPanel({ disabled = false }: { disabled?: boolean }) {
  const [saved, setSaved] = useState(readAppearanceColors)
  const [draft, setDraft] = useState<AppearanceColors | null>(saved)
  const [previewColors, setPreviewColors] = useState<AppearanceColors | null>(saved)
  const [preset, setPreset] = useState(() => presetForColors(saved))
  const [message, setMessage] = useState('')
  const applying = useRef(false)
  const theme = useSyncExternalStore(subscribeResolvedColorScheme, resolvedColorSchemeSnapshot, () => 'light' as const)
  const normalized = useMemo(() => normalizeAppearanceColors(draft), [draft])
  const valid = draft === null || normalized !== null
  const dirty = valid && !sameColors(saved, normalized)
  const previewStyle = useMemo(() => ({ ...appearancePreviewStyle(previewColors, theme), background: 'var(--apple-surface)' }), [previewColors, theme])

  // 外部变化更新已应用值；未提交和非法草稿都保留，避免另一页面打断正在输入的颜色。
  const syncSaved = useEffectEvent(() => {
    const colors = readAppearanceColors()
    if (applying.current || sameColors(saved, colors)) return
    const edited = draft !== null && normalized === null || !sameColors(saved, normalized)
    setSaved(colors)
    // 同值外页保存也结束草稿；非法中间输入仍保留，不能与默认值 null 混为一谈。
    if (edited && (!valid || !sameColors(normalized, colors))) { setMessage('其他页面已更新配色，当前草稿已保留。'); return }
    setDraft(colors)
    setPreviewColors(colors)
    setPreset(presetForColors(colors))
    setMessage('已同步其他页面的配色。')
  })
  useEffect(() => {
    let active = true
    const unsubscribe = subscribeAppearancePreferences(() => syncSaved())
    // 订阅后补读已错过通知的外部更新；微任务避免在 effect 中同步更新状态，卸载时取消。
    queueMicrotask(() => { if (active) syncSaved() })
    return () => { active = false; unsubscribe() }
  }, [])

  // 中间输入可以暂时不合法；只有完整有效的颜色才更新局部预览，避免退回默认闪色。
  function editDraft(colors: AppearanceColors | null, nextPreset = 'custom') {
    setDraft(colors)
    setPreset(nextPreset)
    setMessage('')
    const next = normalizeAppearanceColors(colors)
    if (colors === null || next) setPreviewColors(next)
  }

  function apply(colors: AppearanceColors | null) {
    // 本页保存也会通知订阅者；由本次操作统一更新草稿和反馈，不误报为外部修改。
    applying.current = true
    let stored: boolean
    try { stored = saveAppearanceColors(colors) } finally { applying.current = false }
    if (!stored) { setMessage('未能保存配色，请检查浏览器存储是否可用后重试。'); return }
    setSaved(colors)
    setDraft(colors)
    setPreviewColors(colors)
    if (colors === null) setPreset('default')
    setMessage(colors ? '配色已应用，并保存到当前浏览器。' : '已恢复默认配色。')
  }

  return (
    <section className="system-settings-card" aria-label="界面配色">
      <div className="system-settings-card-head">
        <span className="eyebrow">外观</span>
        <strong>界面配色</strong>
        <small>选择一套配色，或自定义颜色。自动适配浅色与深色，并调整明度保持文字可读；仅保存在当前浏览器。</small>
      </div>
      <NativeSelectField
        label="配色方案"
        aria-label="配色方案"
        value={valid ? preset : 'custom'}
        options={[...APPEARANCE_PRESETS.map((option) => ({ value: option.id, label: option.label })), { value: 'custom', label: '自定义' }]}
        disabled={disabled}
        onChange={(id) => {
          const option = APPEARANCE_PRESETS.find((entry) => entry.id === id)
          editDraft(option ? option.colors : draft ?? saved ?? DEFAULT_DRAFT, id)
        }}
      />
      {draft ? (
        <div className="form-grid experience-settings-grid">
          {COLOR_FIELDS.map(({ role, label }) => (
            <label key={role}>
              <span>{label}</span>
              <NativeTextField
                type="color"
                className="native-text-field"
                aria-label={`${label}选色器`}
                value={normalizeAppearanceColors({ ...DEFAULT_DRAFT, [role]: draft[role] })?.[role] ?? previewColors?.[role] ?? DEFAULT_DRAFT[role]}
                disabled={disabled}
                onChange={(event) => editDraft({ ...draft, [role]: event.target.value })}
              />
              <NativeTextField
                aria-label={`${label}十六进制`}
                value={draft[role]}
                placeholder={DEFAULT_DRAFT[role]}
                maxLength={7}
                autoCapitalize="none"
                autoComplete="off"
                spellCheck={false}
                aria-invalid={!normalizeAppearanceColors({ ...DEFAULT_DRAFT, [role]: draft[role] })}
                disabled={disabled}
                onChange={(event) => editDraft({ ...draft, [role]: event.target.value })}
              />
            </label>
          ))}
        </div>
      ) : null}
      <div className="experience-setting-block" style={previewStyle} aria-label="配色预览">
        <div><strong>效果预览</strong><small>{draft ? '先在这里预览，点击应用后更新整个界面。界面色调会柔和融入背景。' : '使用产品默认配色。'}</small></div>
        <div className="button-row">
          <span className="native-action-button primary">主操作</span>
          <span className="native-action-button" style={{ color: 'var(--apple-selected)', background: 'var(--apple-selected-soft)' }}><Check size={16} aria-hidden="true" />当前选中</span>
        </div>
      </div>
      <div className="button-row">
        <NativeButton className="native-action-button primary" type="button" disabled={disabled || !dirty} onClick={() => apply(normalized)}>应用配色</NativeButton>
        <NativeButton className="native-action-button" type="button" disabled={disabled || (saved === null && draft === null)} onClick={() => apply(null)}><RotateCcw size={16} />恢复默认配色</NativeButton>
      </div>
      <small role="status" aria-live="polite">{!valid ? `请输入 #RGB 或 #RRGGBB 格式的颜色。当前显示最近有效的预览。${message ? ` ${message}` : ''}` : message || (dirty ? '配色尚未应用。' : '')}</small>
    </section>
  )
}