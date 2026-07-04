// 中文注释：是什么：判断输入是否为普通对象；为什么：参数归一化经常需要排除数组、null 和基础类型；用处：为 JSON、随机规则等入口提供统一对象校验；目的：减少重复的 typeof/Array.isArray 判断。
export function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

// 中文注释：是什么：把未知输入收敛为普通对象；为什么：业务参数缺失或类型错误时应落到空对象继续走默认值；用处：简化各类 normalize*Payload 函数的入口处理；目的：保持参数校验逻辑一致且可复用。
export function objectOrEmpty(value) {
  return isPlainObject(value) ? value : {}
}

// 中文注释：是什么：按白名单返回合法值；为什么：枚举参数在接口边界需要统一 fallback；用处：状态、模式、排序字段等参数归一化；目的：避免散落的 includes 三元表达式反复出现。
export function allowedValue(value, allowedValues, fallback) {
  return allowedValues.includes(value) ? value : fallback
}
