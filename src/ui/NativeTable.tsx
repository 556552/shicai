import { type TableHTMLAttributes } from 'react'
import { nativeClassNames } from './nativeClassNames'

export type NativeTableProps = TableHTMLAttributes<HTMLTableElement>

export function NativeTable({ className, ...props }: NativeTableProps) {
  return (
    <div className="native-table-shell">
      <table className={nativeClassNames('native-table', className)} {...props} />
    </div>
  )
}
