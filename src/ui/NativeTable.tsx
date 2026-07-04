import { type TableHTMLAttributes } from 'react'
import { nativeClassNames } from './nativeClassNames'

export type NativeTableProps = TableHTMLAttributes<HTMLTableElement>

// 中文注释：是什么：NativeTable 的 React 组件函数；为什么：组件通常承载界面状态和事件边界，需要明确渲染入口职责；用处：渲染对应界面并连接必要交互；目的：帮助维护时快速区分组件、Hook 与普通工具函数。
export function NativeTable({ className, ...props }: NativeTableProps) {
  return (
    <div className="native-table-shell">
      <table className={nativeClassNames('native-table', className)} {...props} />
    </div>
  )
}
