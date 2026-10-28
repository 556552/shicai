import { Trash2, X } from 'lucide-react'
import '../styles/apple-custom-fields.css'
import { useRef, useState, type CSSProperties } from 'react'
import emptyFieldsIcon from '../assets/states/file-text.svg'
import type { CustomFieldColumnTarget, CustomFieldImportEntry, CustomFieldTable } from '../customFieldImport'
import { mapCustomFieldRows, readCustomFieldTable, suggestCustomFieldMappings } from '../customFieldImport'
import type { CustomFieldDefinition, MaterialFieldSchema } from '../customFields'
import { createCustomFieldId, normalizeMaterialFieldSchema } from '../customFields'
import { DialogPortal, NativeButton, NativeCheckbox, NativeEmptyState, NativeMenu, NativeTextArea, NativeTextField } from '../ui/native'
import { useDismissTransition } from '../ui/useDismissTransition'
import type { MaterialGroup } from './appSupport'

const FIELD_TYPES: Array<{ value: CustomFieldDefinition['type']; label: string }> = [
  { value: 'text', label: '单行文字' },
  { value: 'textarea', label: '多行文字' },
  { value: 'number', label: '数字' },
  { value: 'date', label: '日期' },
  { value: 'single_select', label: '单选' },
  { value: 'multi_select', label: '多选' },
  { value: 'boolean', label: '布尔值' },
  { value: 'url', label: '链接' },
  { value: 'image', label: '图片' },
  { value: 'relation', label: '关联素材' },
  { value: 'formula', label: '计算字段' },
]

type CustomFieldManagerDialogProps = {
  group: MaterialGroup
  groups: MaterialGroup[]
  busy: boolean
  onClose: () => void
  onSave: (schema: MaterialFieldSchema) => void | Promise<void>
  onImport: (entries: CustomFieldImportEntry[], schema: MaterialFieldSchema) => void | Promise<void>
  onExport: () => void | Promise<void>
}

type CustomFieldDraft = CustomFieldDefinition & { optionsText?: string; aliasesText?: string }
type CustomFieldSchemaDraft = Omit<MaterialFieldSchema, 'fields'> & { fields: CustomFieldDraft[] }

export function CustomFieldManagerDialog({ group, groups, busy, onClose, onSave, onImport, onExport }: CustomFieldManagerDialogProps) {
  const [draftState, setDraftState] = useState<{ groupId: number; schema: CustomFieldSchemaDraft }>(() => ({ groupId: group.id, schema: normalizeMaterialFieldSchema(group.fieldSchema) }))
  const [importState, setImportState] = useState<{
    groupId: number
    fileName: string
    table: CustomFieldTable
    mappings: Record<string, CustomFieldColumnTarget>
  } | null>(null)
  const [errorMessage, setErrorMessage] = useState('')
  const [readingFile, setReadingFile] = useState(false)
  const inputRef = useRef<HTMLInputElement | null>(null)
  const { closing, requestClose } = useDismissTransition(onClose)
  const schema: CustomFieldSchemaDraft = draftState.groupId === group.id ? draftState.schema : normalizeMaterialFieldSchema(group.fieldSchema)
  const activeImport = importState?.groupId === group.id ? importState : null
  const importError = Boolean(errorMessage && !schema.fields.length && !activeImport)
  const locked = busy || readingFile
  const names = schema.fields.map((field) => field.name.trim().toLocaleLowerCase())
  const invalidFieldIds = new Set(schema.fields.filter((_, index) => !names[index] || names.indexOf(names[index]) !== index).map((field) => field.id))
  const schemaError = invalidFieldIds.size ? '字段名不能为空或重复，请修改后保存。' : ''
  // 编辑时保留空名称、分隔符和模板空格；只在保存或导入边界规范化，避免吞掉草稿。
  const updateSchema = (next: CustomFieldSchemaDraft) => setDraftState({ groupId: group.id, schema: next })
  const updateField = (fieldId: string, patch: Partial<CustomFieldDraft>) => updateSchema({
    ...schema,
    fields: schema.fields.map((field) => field.id === fieldId ? { ...field, ...patch } : field),
  })

  async function selectImportFile(file: File | null) {
    if (!file) return
    setErrorMessage('')
    setReadingFile(true)
    try {
      const table = await readCustomFieldTable(file)
      if (!table.headers.length || !table.rows.length) throw new Error('文件中没有可导入的数据')
      setImportState({ groupId: group.id, fileName: file.name, table, mappings: suggestCustomFieldMappings(table.headers, schema) })
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : '读取字段文件失败')
    } finally {
      setReadingFile(false)
    }
  }

  async function confirmImport() {
    if (!activeImport || locked || schemaError) return
    setErrorMessage('')
    const savedSchema = normalizeMaterialFieldSchema(schema)
    const entries = mapCustomFieldRows(activeImport.table, activeImport.mappings, savedSchema)
    if (!entries.length) {
      setErrorMessage('请至少映射“内容”或“标题”列')
      return
    }
    // 成功由父层关闭弹窗；失败保留文件与映射，允许原位重试。
    await onImport(entries, savedSchema)
  }

  return (
    <DialogPortal>
      <section className={`native-dialog-overlay custom-fields-overlay${closing ? ' closing' : ''}`} data-dialog-root data-dialog-busy={locked ? 'true' : undefined} role="dialog" aria-modal="true" aria-busy={locked} aria-label={`${group.name} 自定义字段`} onMouseDown={(event) => {
        if (!locked && event.target === event.currentTarget) requestClose()
      }}>
        <div data-field-state={importError ? 'import-error' : undefined} className={`custom-fields-dialog${closing ? ' closing' : ''}`}>
          <header className="native-dialog-header">
            <div><span className="eyebrow">自定义字段</span><strong>{group.name}</strong></div>
            <NativeButton className="native-icon-action" title="关闭" onClick={requestClose} disabled={locked}><X size={18} /></NativeButton>
          </header>

          <fieldset className="custom-fields-scroll" disabled={locked} aria-busy={locked}>
          <legend className="visually-hidden">字段配置与映射导入</legend>
          {!importError ? <p className="custom-fields-description">字段配置会统一用于导入、查询、随机和导出</p> : null}
          <div className="custom-fields-toolbar">
            <NativeButton className="native-action-button" onClick={() => updateSchema({ ...schema, fields: [...schema.fields, createField(schema.fields)] })} disabled={locked || schema.fields.length >= 100}>
              <span>添加字段</span>
            </NativeButton>
            <NativeButton className="native-action-button" onClick={() => inputRef.current?.click()} disabled={busy}>
              <span>{readingFile ? '正在读取…' : '映射导入'}</span>
            </NativeButton>
            {!importError ? <NativeButton className="native-action-button" onClick={() => void onExport()} disabled={busy}>
              <span>导出 CSV</span>
            </NativeButton> : null}
            <NativeTextField ref={inputRef} className="visually-hidden" type="file" accept=".csv,.tsv,.xlsx,.xls,text/csv,text/tab-separated-values" onChange={(event) => {
              void selectImportFile(event.target.files?.[0] ?? null)
              event.currentTarget.value = ''
            }} />
          </div>

          <div className="custom-fields-body">
            <section className="custom-field-schema-panel">
              {!importError ? <div className="custom-field-section-heading"><strong>字段结构</strong><small>{schema.fields.length} 个字段</small></div> : null}
              {schema.fields.length ? schema.fields.map((field) => (
                <section className="custom-field-card" key={field.id} aria-label={`字段：${field.name || '未命名'}`}>
                  <div className="custom-field-grid">
                    <label><span>字段名</span><NativeTextField value={field.name} maxLength={80} aria-invalid={invalidFieldIds.has(field.id)} aria-describedby={invalidFieldIds.has(field.id) ? 'custom-field-validation' : undefined} onChange={(event) => updateField(field.id, { name: event.target.value })} /></label>
                    <label><span>类型</span><NativeMenu value={field.type} onChange={(event) => updateField(field.id, { type: event.target.value as CustomFieldDefinition['type'] })}>{FIELD_TYPES.map((type) => <option key={type.value} value={type.value}>{type.label}</option>)}</NativeMenu></label>
                    {(field.type === 'single_select' || field.type === 'multi_select') ? (
                      <label><span>选项（逗号分隔）</span><NativeTextField value={field.optionsText ?? (field.options ?? []).join(', ')} onChange={(event) => updateField(field.id, { optionsText: event.target.value, options: splitValues(event.target.value) })} /></label>
                    ) : null}
                    {field.type === 'relation' ? (
                      <>
                        <label><span>关联素材库</span><NativeMenu value={field.relationGroupId ?? ''} onChange={(event) => updateField(field.id, { relationGroupId: Number(event.target.value) || null })}><option value="">当前素材库</option>{groups.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}</NativeMenu></label>
                        <label><span>对应关系类型</span><NativeTextField value={field.relationTypeKey ?? 'related'} placeholder="related" onChange={(event) => updateField(field.id, { relationTypeKey: event.target.value.toLowerCase() })} /></label>
                      </>
                    ) : null}
                    {field.type === 'formula' ? (
                      <label><span>公式（用 {'{字段名}'} 引用）</span><NativeTextField value={field.formula ?? ''} placeholder="{数量} * {单价}" onChange={(event) => updateField(field.id, { formula: event.target.value })} /></label>
                    ) : null}
                    <label className={['single_select', 'multi_select', 'relation', 'formula'].includes(field.type) ? undefined : 'wide'}><span>导入别名（逗号分隔）</span><NativeTextField value={field.aliasesText ?? (field.importAliases ?? []).join(', ')} onChange={(event) => updateField(field.id, { aliasesText: event.target.value, importAliases: splitValues(event.target.value) })} /></label>
                  </div>
                  <div className="custom-field-flags">
                    {([['required', '必填'], ['searchable', '搜索'], ['filterable', '筛选'], ['sortable', '排序'], ['groupable', '分组'], ['randomEligible', '随机'], ['showInList', '列表展示'], ['exportable', '导出']] as const).map(([key, label]) => (
                      <NativeCheckbox key={key} checked={key === 'required' ? Boolean(field[key]) : field[key] !== false} label={label} onChange={(event) => updateField(field.id, { [key]: event.target.checked })} />
                    ))}
                    <NativeButton className="native-icon-action compact danger-text" title={`删除字段：${field.name || '未命名'}`} onClick={() => updateSchema({ ...schema, fields: schema.fields.filter((entry) => entry.id !== field.id) })}><Trash2 size={15} /></NativeButton>
                  </div>
                </section>
              )) : <NativeEmptyState icon={<span className="native-asset-icon custom-field-empty-icon" style={{ '--workspace-glyph': `url("${emptyFieldsIcon}")` } as CSSProperties} aria-hidden="true" />} title="尚未配置字段" description="添加后即可将素材库用于题库、菜谱、人员名单等结构化场景。" action={<NativeButton className="native-action-button" onClick={() => updateSchema({ ...schema, fields: [createField([])] })}>添加字段</NativeButton>} />}
              {!importError ? <label className="custom-field-template"><span>展示模板</span><NativeTextArea value={schema.displayTemplate ?? ''} placeholder="{序号}. {内容}（{难度}）" onChange={(event) => updateSchema({ ...schema, displayTemplate: event.target.value })} /></label> : null}
            </section>

            {activeImport ? (
              <section className="custom-field-import-panel">
                <div className="custom-field-section-heading"><strong>映射导入</strong><small>{activeImport.fileName} · {activeImport.table.rows.length} 行</small></div>
                {activeImport.table.headers.map((header) => (
                  <label className="custom-field-mapping" key={header}><span>{header}</span><NativeMenu value={activeImport.mappings[header] ?? 'ignore'} onChange={(event) => setImportState({ ...activeImport, mappings: { ...activeImport.mappings, [header]: event.target.value as CustomFieldColumnTarget } })}>
                    <option value="ignore">忽略</option><option value="value">内容</option><option value="title">标题</option><option value="enabled">启用状态</option><option value="weight">权重</option>
                    {schema.fields.filter((field) => field.type !== 'formula').map((field) => <option key={field.id} value={`field:${field.id}`}>{field.name}</option>)}
                  </NativeMenu></label>
                ))}
                <div className="button-row"><NativeButton className="native-action-button" onClick={() => { setImportState(null); setErrorMessage('') }}>取消</NativeButton><NativeButton className="native-action-button primary" onClick={() => void confirmImport()} disabled={locked || Boolean(schemaError)}><span>导入 {activeImport.table.rows.length} 行</span></NativeButton></div>
              </section>
            ) : null}
          </div>
          {schemaError || errorMessage ? <div id="custom-field-validation" className="custom-field-error" role="alert">{schemaError || errorMessage}</div> : null}
          </fieldset>
          <footer className="native-dialog-footer"><NativeButton className="native-action-button" onClick={requestClose} disabled={locked}>{importError ? '关闭' : '取消'}</NativeButton>{!importError ? <NativeButton className="native-action-button primary" onClick={() => void onSave(normalizeMaterialFieldSchema(schema))} disabled={locked || Boolean(schemaError)}><span>保存字段配置</span></NativeButton> : null}</footer>
        </div>
      </section>
    </DialogPortal>
  )
}

function createField(fields: CustomFieldDefinition[]): CustomFieldDefinition {
  const names = new Set(fields.map((field) => field.name.trim().toLocaleLowerCase()))
  let name = '新字段'
  for (let index = 2; names.has(name.toLocaleLowerCase()); index += 1) name = `新字段 ${index}`
  return { id: createCustomFieldId(), name, type: 'text', searchable: true, filterable: true, sortable: true, groupable: true, randomEligible: true, showInList: true, exportable: true }
}

function splitValues(value: string) {
  return [...new Set(value.split(/[,，;；|]/).map((entry) => entry.trim()).filter(Boolean))]
}
