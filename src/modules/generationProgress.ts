/** 内容页与逐层结果页共用进度和取消操作。 */
export type GenerationProgressView = {
  cancelDisabled: boolean
  current: number
  detail: string
  label: string
  onCancel: () => void
  total: number
}