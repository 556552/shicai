// 中文注释：是什么：nativeClassNames 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 nativeClassNames 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function nativeClassNames(...parts: Array<false | null | string | undefined>) {
  return parts.filter(Boolean).join(' ')
}
