import { useEffect, useRef, useState } from 'react'
import { ImagePlus, X } from 'lucide-react'
import { NativeButton, NativeIconButton, NativeTextField } from '../ui/native'
import { formatFileSize } from './appSupport'

type TemporaryMaterialImagePickerProps = {
  files: readonly File[]
  onAdd: (files: File[]) => void
  onRemove: (index: number) => void
  disabled?: boolean
}

const IMAGE_PAGE_SIZE = 80

/** 录入与编辑共用附件选择，只保留 File；校验由父级执行，不创建图片预览或 URL。 */
export function TemporaryMaterialImagePicker({ files, onAdd, onRemove, disabled = false }: TemporaryMaterialImagePickerProps) {
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLUListElement>(null)
  const [page, setPage] = useState(0)
  const lastPage = Math.max(0, Math.ceil(files.length / IMAGE_PAGE_SIZE) - 1)
  const currentPage = Math.min(page, lastPage)
  // 删除末页或清空后立即收敛页码，随后重新选择图片也从有效页开始。
  if (page !== currentPage) setPage(currentPage)
  const offset = currentPage * IMAGE_PAGE_SIZE
  useEffect(() => { listRef.current?.scrollTo({ top: 0, behavior: 'instant' }) }, [currentPage])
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
    {files.length ? <ul ref={listRef} className="temporary-material-image-list" aria-label="已添加图片">
      {files.slice(offset, offset + IMAGE_PAGE_SIZE).map((file, index) => {
        const fileIndex = offset + index
        return <li className="temporary-material-image-file" key={`${fileIndex}:${file.name}`}>
          <span className="temporary-material-image-name" title={file.name}>{file.name}</span>
          <small className="temporary-material-image-size">{formatFileSize(file.size)}</small>
          <NativeIconButton icon={<X size={16} />} label={`移除图片 ${fileIndex + 1}`} disabled={disabled} onClick={() => onRemove(fileIndex)} />
        </li>
      })}
    </ul> : null}
    {files.length > IMAGE_PAGE_SIZE ? <div className="button-row" role="group" aria-label="图片分页" style={{ flexWrap: 'wrap' }}>
      <NativeButton className="native-action-button" aria-label="上一页图片" disabled={disabled || currentPage === 0} onClick={() => setPage(currentPage - 1)}>上一页</NativeButton>
      <small role="status">第 {offset + 1}–{Math.min(files.length, offset + IMAGE_PAGE_SIZE)} 张，共 {files.length} 张</small>
      <NativeButton className="native-action-button" aria-label="下一页图片" disabled={disabled || currentPage === lastPage} onClick={() => setPage(currentPage + 1)}>下一页</NativeButton>
    </div> : null}
  </div>
}