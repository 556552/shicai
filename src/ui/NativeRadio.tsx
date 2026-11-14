import { forwardRef, type InputHTMLAttributes } from 'react'

export type NativeRadioProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'type'>

/** 保留原生单选语义、键盘行为及属性透传，由使用处组合标签与布局。 */
export const NativeRadio = forwardRef<HTMLInputElement, NativeRadioProps>(function NativeRadio(props, ref) {
  return <input {...props} ref={ref} type="radio" />
})