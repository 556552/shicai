const ALERT_TEXT_PATTERN = /失败|错误|异常|无法|不能|请先|没有|缺少|不足|未授权|未连接|未配置|不支持|断开|取消|需要检查|需配置|连接失败|error|failed|failure|invalid|incorrect|exception|unauthorized|denied|refused|timeout/i

// 中文注释：是什么：liveRegionRole 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 liveRegionRole 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function liveRegionRole(message: string | null | undefined): 'alert' | 'status' {
  return message && ALERT_TEXT_PATTERN.test(message) ? 'alert' : 'status'
}
