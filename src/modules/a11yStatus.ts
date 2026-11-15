const ALERT_TEXT_PATTERN = /失败|错误|异常|故障|警告|告警|崩溃|中断|超时|危险|无法|不能|请先|没有|缺少|不足|未授权|未连接|未配置|不支持|断开|需要检查|需配置|连接失败|error|failed|failure|invalid|incorrect|exception|unauthorized|denied|refused|timeout/i

export type NoticeTone = 'alert' | 'status'
export type NoticeSetter = (message: string, tone?: NoticeTone) => void

/** 新调用显式声明语义；旧字符串沿用错误识别，正常取消不再升级为警报。 */
export function liveRegionRole(message: string | null | undefined, tone?: NoticeTone): NoticeTone {
  if (tone) return tone
  return message && ALERT_TEXT_PATTERN.test(message) ? 'alert' : 'status'
}

export function shouldAutoDismissNotice(message: string | null | undefined, tone?: NoticeTone) {
  return Boolean(message) && liveRegionRole(message, tone) === 'status'
}
