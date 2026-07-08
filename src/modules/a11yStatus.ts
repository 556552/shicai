const ALERT_TEXT_PATTERN = /失败|错误|异常|无法|不能|请先|没有|缺少|不足|未授权|未连接|未配置|不支持|断开|取消|需要检查|需配置|连接失败|error|failed|failure|invalid|incorrect|exception|unauthorized|denied|refused|timeout/i

export function liveRegionRole(message: string | null | undefined): 'alert' | 'status' {
  return message && ALERT_TEXT_PATTERN.test(message) ? 'alert' : 'status'
}
