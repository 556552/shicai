import { forwardRef, type SelectHTMLAttributes } from 'react'
import { nativeClassNames } from './nativeClassNames'

export type NativeMenuProps = SelectHTMLAttributes<HTMLSelectElement>

export const NativeMenu = forwardRef<HTMLSelectElement, NativeMenuProps>(/* 中文注释：是什么：forwardRef 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 forwardRef 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。*/ function NativeMenu({
  className,
  ...props
}, ref) {
  return <select className={nativeClassNames(!className ? 'native-menu' : 'native-menu', className)} ref={ref} {...props} />
})
