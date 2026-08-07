import type { ButtonHTMLAttributes, InputHTMLAttributes } from 'react'

// 中文注释：认证和崩溃边界保持零业务依赖，避免登录壳提前加载解锁后的共享组件。
export function NativeBoundaryButton(props: ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button {...props} />
}

export function NativeBoundaryInput(props: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} />
}
