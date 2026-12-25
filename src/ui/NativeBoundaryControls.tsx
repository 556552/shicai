import { useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type Ref } from 'react'

// 中文注释：认证和崩溃边界保持零业务依赖，避免登录壳提前加载解锁后的共享组件。
export function NativeBoundaryButton(props: ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button {...props} />
}

export function NativeBoundaryInput(props: InputHTMLAttributes<HTMLInputElement>) {
  if (props.type === 'password') return <NativePasswordField {...props} />
  return <input {...props} />
}

export function NativePasswordField({ ref, ...props }: InputHTMLAttributes<HTMLInputElement> & { ref?: Ref<HTMLInputElement> }) {
  const [visible, setVisible] = useState(false)
  return <span className="native-password-field">
    <input {...props} ref={ref} type={visible ? 'text' : 'password'} />
    <NativeBoundaryButton type="button" disabled={props.disabled} aria-label={visible ? '隐藏密码' : '显示密码'}
      onClick={() => setVisible(!visible)}>{visible ? '隐藏' : '显示'}</NativeBoundaryButton>
  </span>
}
