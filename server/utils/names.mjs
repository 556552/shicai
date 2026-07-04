// 中文注释：是什么：校验并返回非空名称；为什么：分组、预设、语录等名称必须有可展示文本；用处：创建和重命名入口的参数校验；目的：复用统一错误文案和 trim 行为。
export function nonEmptyName(value, field) {
  const name = `${value ?? ''}`.trim()
  if (!name) throw new Error(`${field}不能为空`)
  return name
}

// 中文注释：是什么：把可选标签文本归一化；为什么：日志和随机元数据允许空值但需要长度限制；用处：actor、summary、seed 等短文本字段；目的：统一空字符串转 null 的行为。
export function optionalLabel(value) {
  const label = `${value ?? ''}`.trim().slice(0, 120)
  return label || null
}

// 中文注释：是什么：把多行文本拆成有效行；为什么：批量导入素材和语录时需要过滤空行；用处：rawText 类接口参数；目的：集中处理换行兼容和 trim。
export function parseLines(rawText) {
  return `${rawText ?? ''}`
    .split(/\r\n|\r|\n/)
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前集合清洗步骤封装为可传入函数；用处：统一修剪每一行文本；目的：让批量输入解析结果稳定。
    .map((line) => line.trim())
    .filter(Boolean)
}

// 中文注释：是什么：生成不冲突的分组名称；为什么：恢复备份时软删除或已有分组可能占用原名称；用处：素材库和语录库恢复流程；目的：保持名称可读并自动追加序号。
export function uniqueGroupName(name, usedNames) {
  const baseName = nonEmptyName(name || '素材库', '素材库名称')
  if (!usedNames.has(baseName)) {
    usedNames.add(baseName)
    return baseName
  }

  let index = 2
  let nextName = `${baseName} ${index}`
  while (usedNames.has(nextName)) {
    index += 1
    nextName = `${baseName} ${index}`
  }
  usedNames.add(nextName)
  return nextName
}
