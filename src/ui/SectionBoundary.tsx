import { Component, type ReactNode } from 'react'
import { NativeButton } from './NativeButton'

/** 只隔离失败的工作区或弹层，保留其他区域的编辑状态。 */
export class SectionBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  render() {
    if (!this.state.failed) return this.props.children
    return <div className="notice compact" role="alert">
      此区域未能打开。若重试仍失败，请先保存其他草稿再刷新页面。
      <NativeButton onClick={() => this.setState({ failed: false })}>重试</NativeButton>
      <NativeButton onClick={() => window.location.reload()}>刷新页面</NativeButton>
    </div>
  }
}