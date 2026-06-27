import { forwardRef, type SelectHTMLAttributes } from 'react'
import { nativeClassNames } from './nativeClassNames'

export type NativeMenuProps = SelectHTMLAttributes<HTMLSelectElement>

export const NativeMenu = forwardRef<HTMLSelectElement, NativeMenuProps>(function NativeMenu({
  className,
  ...props
}, ref) {
  return <select className={nativeClassNames(!className ? 'native-menu' : 'native-menu', className)} ref={ref} {...props} />
})
