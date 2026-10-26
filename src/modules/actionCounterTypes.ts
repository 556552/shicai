export type ActionCounterState = {
  actionWords: string[]
  animationEnabled: boolean
  clickCount: number
  configRevision: number
  counterEpoch: number
  createdAtMs: number | null
  effectPreset: 'float'
  hapticEnabled: boolean
  lastClickedAtMs: number | null
  /** 旧服务及旧客户端可省略；名称与自由备注独立保存。 */
  name?: string
  note: string
  scopeKey: string
  scopeType: string
  updatedAtMs: number | null
}
