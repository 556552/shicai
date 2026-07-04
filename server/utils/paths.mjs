import path from 'node:path'

// 中文注释：是什么：判断目标路径是否位于基础目录内；为什么：静态资源、上传文件和暂存文件都必须防目录穿越；用处：解析服务端文件路径前统一检查；目的：集中处理路径安全边界。
export function isPathInside(basePath, targetPath) {
  const relativePath = path.relative(path.resolve(basePath), path.resolve(targetPath))
  return !relativePath || (!relativePath.startsWith('..') && !path.isAbsolute(relativePath))
}

// 中文注释：是什么：清洗单个路径片段；为什么：客户端 ID、会话号等会参与生成相对路径；用处：导入暂存文件名和目录名；目的：避免特殊字符进入服务端文件路径。
export function safePathSegment(value, fallback = 'item', maxLength = 120) {
  return `${value ?? ''}`.replace(/[^A-Za-z0-9_-]/g, '').slice(0, maxLength) || fallback
}

// 中文注释：是什么：清洗 ZIP 内部路径；为什么：备份包条目不能包含绝对路径或上级目录；用处：备份 ZIP 创建与恢复解析；目的：防止压缩包路径穿越。
export function safeZipPath(filePath) {
  const normalized = `${filePath ?? ''}`.replace(/\\/g, '/').replace(/^\/+/, '')
  if (
    !normalized ||
    normalized.includes('\0') ||
    // 中文注释：是什么：some 的内联回调；为什么：回调用于检查任一路径片段是否越界；用处：发现 ZIP 条目里的 .. 片段；目的：阻止备份恢复写出目标目录。
    normalized.split('/').some((part) => part === '..')
  ) {
    throw new Error(`备份包路径不安全：${filePath}`)
  }
  return normalized
}
