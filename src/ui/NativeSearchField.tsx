import { Search } from 'lucide-react'
import { forwardRef, type InputHTMLAttributes } from 'react'
import { NativeTextField } from './NativeTextField'
import { nativeClassNames } from './nativeClassNames'

export type NativeSearchFieldProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> & {
  fieldClassName?: string
}

export const NativeSearchField = forwardRef<HTMLInputElement, NativeSearchFieldProps>(/* 中文注释：是什么：forwardRef 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 forwardRef 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。*/ function NativeSearchField({
  className,
  fieldClassName,
  ...props
}, ref) {
  return (
    <NativeTextField
      className={nativeClassNames('native-search-input', className)}
      fieldClassName={nativeClassNames('native-search-field', fieldClassName)}
      leadingIcon={<Search size={16} />}
      ref={ref}
      type="search"
      {...props}
    />
  )
})
