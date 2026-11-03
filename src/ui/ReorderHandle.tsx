import { GripVertical } from 'lucide-react'
import { NativeButton, type NativeButtonProps } from './NativeButton'
import { nativeClassNames } from './nativeClassNames'

export function ReorderHandle({ label, className, ...props }: Omit<NativeButtonProps, 'children' | 'onClick'> & { label: string }) {
  return (
    <NativeButton
      {...props}
      className={nativeClassNames('native-icon-action compact reorder-handle', className)}
      type="button"
      aria-label={`拖动排序 ${label}`}
      aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
      title="拖动调整顺序，或按 Alt+↑/↓"
      onClick={(event) => event.stopPropagation()}
    >
      <GripVertical size={14} aria-hidden="true" />
    </NativeButton>
  )
}