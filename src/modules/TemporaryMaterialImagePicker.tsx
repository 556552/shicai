import { useRef } from 'react'
import { ImagePlus, X } from 'lucide-react'
import { NativeButton, NativeIconButton, NativeTextField } from '../ui/native'
import { formatFileSize } from './appSupport'

type TemporaryMaterialImagePickerProps = {
  files: readonly File[]
  onAdd: (files: File[]) => void
  onRemove: (index: number) => void
  disabled?: boolean
}

/** 录入与编辑共用附件选择，只保留 File；校验由父级执行，不创建图片预览或 URL。 */
export function TemporaryMaterialImagePicker({ files, onAdd, onRemove, disabled = false }: TemporaryMaterialImagePickerProps) {
  const inputRef = useRef<HTMLInputElement>(null)
  return <div className="temporary-material-image-picker">
    <div className="temporary-material-image-toolbar">
      <NativeButton className="native-action-button" leadingIcon={<ImagePlus size={16} />} disabled={disabled} onClick={() => inputRef.current?.click()}>添加图片</NativeButton>
      <small>{files.length ? `已添加 ${files.length} 张图片` : '支持 JPG、PNG、WebP、GIF'}</small>
    </div>
    <NativeTextField
      ref={inputRef}
      type="file"
      aria-label="选择图片"
      accept="image/jpeg,image/png,image/webp,image/gif"
      multiple
      hidden
      disabled={disabled}
      onChange={(event) => {
        const selected = Array.from(event.target.files ?? [])
        // 先清除控件值，同一文件移除后重新选择仍能触发 change。
        event.target.value = ''
        if (selected.length) onAdd(selected)
      }}
    />
    {files.length ? <ul className="temporary-material-image-list" aria-label="已添加图片">
      {files.map((file, index) => <li className="temporary-material-image-file" key={`${index}:${file.name}`}>
        <span className="temporary-material-image-name" title={file.name}>{file.name}</span>
        <small className="temporary-material-image-size">{formatFileSize(file.size)}</small>
        <NativeIconButton icon={<X size={16} />} label={`移除图片 ${index + 1}`} disabled={disabled} onClick={() => onRemove(index)} />
      </li>)}
    </ul> : null}
  </div>
}