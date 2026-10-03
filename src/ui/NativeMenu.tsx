import { forwardRef, type SelectHTMLAttributes } from 'react'
import { nativeClassNames } from './nativeClassNames'

export type NativeMenuProps = SelectHTMLAttributes<HTMLSelectElement>

export const NativeMenu = forwardRef<HTMLSelectElement, NativeMenuProps>(function NativeMenu({
  className,
  ...props
}, ref) {
  // 共用选择框箭头不拦截点击；实际选择、键盘和辅助功能仍由原生 select 处理。
  return <span className="native-menu-field"><select className={nativeClassNames('native-menu', className)} ref={ref} {...props} /></span>
})
