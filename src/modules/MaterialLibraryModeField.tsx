import { NativeButton, NativeMenu } from '../ui/native'
import { MATERIAL_LIBRARY_MODES, rememberMaterialLibraryMode, type MaterialLibraryMode } from './materialLibraryModes'

/** 创建和设置复用相同模式定义，默认偏好只影响今后创建。 */
export function MaterialLibraryModeField({ value, onChange, disabled, remember = false }: {
  value: MaterialLibraryMode; onChange: (mode: MaterialLibraryMode) => void; disabled?: boolean; remember?: boolean
}) {
  return <label className="workspace-field-with-hint"><span>素材库形式</span>
    <NativeMenu aria-label="素材库形式" value={value} disabled={disabled} onChange={(event) => onChange(event.target.value as MaterialLibraryMode)}>
      {MATERIAL_LIBRARY_MODES.map((mode) => <option key={mode.value} value={mode.value}>{mode.label}</option>)}
    </NativeMenu>
    <small className="helper-text">{MATERIAL_LIBRARY_MODES.find((mode) => mode.value === value)?.description}</small>
    {remember ? <NativeButton type="button" disabled={disabled} onClick={() => rememberMaterialLibraryMode(value)}>设为新建默认形式</NativeButton> : null}
  </label>
}