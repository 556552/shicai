/** 读取声明中的默认双色，用户覆写变量只决定运行期颜色，不改变原生构建基准。 */
export function defaultSemanticColorPair(tokens, name) {
  if (!/^[a-z][a-z0-9-]*$/.test(name)) throw new Error(`无效 Apple 语义色角色：${name}`)
  let value = tokens.match(new RegExp(`--semantic-${name}:\\s*([^;]+);`, 'i'))?.[1].trim()
  // 可配置色允许逐层 var() fallback；未提供实际默认双色时继续阻断检查。
  while (/^var\(/i.test(value ?? '')) {
    const fallback = value.match(/^var\(\s*--[\w-]+\s*,\s*([\s\S]+)\)$/i)
    if (!fallback) break
    value = fallback[1].trim()
  }
  const pair = value?.match(/^light-dark\(\s*#([0-9a-f]{6})\s*,\s*#([0-9a-f]{6})\s*\)$/i)
  if (!pair) throw new Error(`Apple 语义色缺少有效默认双色：${name}`)
  return pair.slice(1).map((hex) => hex.toLowerCase())
}