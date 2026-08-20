import type { CustomFieldValue, MaterialFieldSchema } from '../customFields'
import { displayCustomFieldValue, materialCustomFieldValue, normalizeCustomFieldValues, normalizeMaterialFieldSchema } from '../customFields'
import { NativeCheckbox, NativeMenu, NativeTextArea, NativeTextField } from '../ui/native'
import type { MaterialItem } from './appSupport'
import { MaterialRelationFieldEditor } from './materialRelationFieldEditor'

export function CustomFieldValuesEditor({ schema: schemaValue, item, values, onChange }: {
  schema: MaterialFieldSchema
  item: Pick<MaterialItem, 'id' | 'title' | 'value' | 'itemType'>
  values: Record<string, CustomFieldValue>
  onChange: (values: Record<string, CustomFieldValue>) => void
}) {
  const schema = normalizeMaterialFieldSchema(schemaValue)
  const normalized = normalizeCustomFieldValues(schema, values)
  return <div className="custom-field-values-editor">{schema.fields.map((field) => {
    const value = field.type === 'formula' ? materialCustomFieldValue({ ...item, customFields: normalized }, field, schema) : normalized[field.id] ?? ''
    const update = (next: CustomFieldValue) => onChange(normalizeCustomFieldValues(schema, { ...normalized, [field.id]: next }))
    if (field.type === 'boolean') {
      return <div className="custom-field-value-control" key={field.id}><span>{field.name}{field.required ? ' *' : ''}</span><NativeCheckbox checked={value === true} label="是" onChange={(event) => update(event.target.checked)} /></div>
    }
    if (field.type === 'relation') {
      return (
        <div className="custom-field-value-control" key={field.id}>
          <span>{field.name}{field.required ? ' *' : ''}</span>
          <MaterialRelationFieldEditor
            field={field}
            itemId={item.id}
            value={Array.isArray(value) ? value.map(Number).filter((id) => Number.isSafeInteger(id) && id > 0) : []}
            onChange={update}
          />
        </div>
      )
    }
    return <label key={field.id}><span>{field.name}{field.required ? ' *' : ''}</span>{field.type === 'textarea' ? <NativeTextArea value={String(value ?? '')} onChange={(event) => update(event.target.value)} /> : field.type === 'single_select' ? <NativeMenu value={String(value ?? '')} onChange={(event) => update(event.target.value)}><option value="">未选择</option>{(field.options ?? []).map((option) => <option key={option}>{option}</option>)}</NativeMenu> : field.type === 'multi_select' ? <NativeTextField value={Array.isArray(value) ? value.join(', ') : ''} placeholder={(field.options ?? []).join('、')} onChange={(event) => update(splitValues(event.target.value))} /> : field.type === 'formula' ? <output>{displayCustomFieldValue(value)}</output> : <NativeTextField type={field.type === 'number' ? 'number' : field.type === 'date' ? 'date' : field.type === 'url' || field.type === 'image' ? 'url' : 'text'} value={String(value ?? '')} onChange={(event) => update(field.type === 'number' ? (event.target.value === '' ? null : Number(event.target.value)) : event.target.value)} />}</label>
  })}</div>
}

function splitValues(value: string) {
  return [...new Set(value.split(/[,，;；|]/).map((entry) => entry.trim()).filter(Boolean))]
}
