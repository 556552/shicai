import { lazy, Suspense, useEffect } from 'react'
import type { CustomFieldValue, MaterialFieldSchema } from '../customFields'
import { displayCustomFieldValue, materialCustomFieldValue, normalizeCustomFieldValues, normalizeMaterialFieldSchema } from '../customFields'
import { NativeCheckbox, NativeMenu, NativeTextArea, NativeTextField } from '../ui/native'
import type { MaterialItem } from './appSupport'
import { pasteMarkdownIntoField } from './materialRichPaste'

// 关联字段带着整张关系样式表；复杂素材编辑器在已登录壳里静态挂载，这里必须懒加载，
// 否则 apple-material-relations.css 会顺着 AppLibraryDialogs 打进业务首屏。
const MaterialRelationFieldEditor = lazy(() =>
  import('./materialRelationFieldEditor').then((module) => ({ default: module.MaterialRelationFieldEditor })),
)

export function CustomFieldValuesEditor({ schema: schemaValue, item, values, onChange }: {
  schema: MaterialFieldSchema
  item: Pick<MaterialItem, 'id' | 'title' | 'value' | 'itemType'>
  values: Record<string, CustomFieldValue>
  onChange: (values: Record<string, CustomFieldValue>) => void
}) {
  const schema = normalizeMaterialFieldSchema(schemaValue)
  const normalized = normalizeCustomFieldValues(schema, values)
  // 直接编辑素材也要加载字段布局；没有字段时仍保留业务首屏的按需样式边界。
  useEffect(() => {
    if (schema.fields.length) void import('../styles/apple-custom-fields.css')
  }, [schema.fields.length])
  return <div className="custom-field-values-editor">{schema.fields.map((field) => {
    const value = field.type === 'formula' ? materialCustomFieldValue({ ...item, customFields: normalized }, field, schema) : normalized[field.id] ?? ''
    const update = (next: CustomFieldValue) => onChange(normalizeCustomFieldValues(schema, { ...normalized, [field.id]: next }))
    if (field.type === 'boolean') {
      return <div className="custom-field-value-control" key={field.id}><span>{field.name}{field.required ? ' *' : ''}</span><NativeCheckbox aria-label={field.name} checked={value === true} label="是" onChange={(event) => update(event.target.checked)} /></div>
    }
    if (field.type === 'relation') {
      return (
        <div className="custom-field-value-control" key={field.id}>
          <span>{field.name}{field.required ? ' *' : ''}</span>
          <Suspense fallback={null}>
            <MaterialRelationFieldEditor
              field={field}
              itemId={item.id}
              value={Array.isArray(value) ? value.map(Number).filter((id) => Number.isSafeInteger(id) && id > 0) : []}
              onChange={update}
            />
          </Suspense>
        </div>
      )
    }
    return <label key={field.id}><span>{field.name}{field.required ? ' *' : ''}</span>{field.type === 'textarea' ? <NativeTextArea value={String(value ?? '')} onChange={(event) => update(event.target.value)} onPaste={(event) => { void pasteMarkdownIntoField(event, { currentValue: String(value ?? ''), update }) }} /> : field.type === 'single_select' ? <NativeMenu value={String(value ?? '')} onChange={(event) => update(event.target.value)}><option value="">未选择</option>{(field.options ?? []).map((option) => <option key={option}>{option}</option>)}</NativeMenu> : field.type === 'multi_select' ? <NativeTextField value={Array.isArray(value) ? value.join(', ') : ''} placeholder={(field.options ?? []).join('、')} onChange={(event) => update(splitValues(event.target.value))} /> : field.type === 'formula' ? <output>{displayCustomFieldValue(value)}</output> : <NativeTextField lang={field.type === 'date' ? 'zh-CN' : undefined} type={field.type === 'number' ? 'number' : field.type === 'date' ? 'date' : field.type === 'url' || field.type === 'image' ? 'url' : 'text'} value={String(value ?? '')} onChange={(event) => update(field.type === 'number' ? (event.target.value === '' ? null : Number(event.target.value)) : event.target.value)} onPaste={field.type === 'text' ? (event) => { void pasteMarkdownIntoField(event, { currentValue: String(value ?? ''), update }) } : undefined} />}</label>
  })}</div>
}

function splitValues(value: string) {
  return [...new Set(value.split(/[,，;；|]/).map((entry) => entry.trim()).filter(Boolean))]
}
