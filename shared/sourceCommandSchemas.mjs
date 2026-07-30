import {
  allowedValue,
  booleanValue,
  boundedInteger,
  objectOrEmpty,
  optionalString,
  plainObject,
  requiredString,
  stringArray,
} from './commandSchemaUtils.mjs'

const CODE_REPOSITORY_SPLIT_MODES = new Set(['symbol', 'file'])

function validateSnapshotCodeRepository(payload) {
  const source = plainObject(payload)
  const options = objectOrEmpty(source.options, '代码仓库导入选项')
  const limits = objectOrEmpty(source.limits, '代码仓库转换限制')
  return {
    source: requiredString(source.source, '代码仓库地址', 4000),
    ref: optionalString(source.ref, 'Git 分支、标签或提交', 200) ?? 'HEAD',
    options: {
      splitMode: allowedValue(options.splitMode, CODE_REPOSITORY_SPLIT_MODES, '代码拆分方式', 'symbol'),
      includeGlobs: stringArray(options.includeGlobs ?? [], '包含路径规则', 100),
      excludeGlobs: stringArray(options.excludeGlobs ?? [], '排除路径规则', 100),
      extensions: stringArray(options.extensions ?? [], '代码扩展名', 100),
      maxChunkChars: boundedInteger(options.maxChunkChars, '单块字符数', 2000, 180000, 24000),
      includeGenerated: booleanValue(options.includeGenerated, '包含生成目录', false),
    },
    limits: {
      maxFiles: boundedInteger(limits.maxFiles, '最大代码文件数', 1, 20000, 2000),
      maxFileBytes: boundedInteger(limits.maxFileBytes, '单文件大小', 4096, 16 * 1024 * 1024, 1024 * 1024),
      maxTotalBytes: boundedInteger(limits.maxTotalBytes, '代码正文总大小', 64 * 1024, 256 * 1024 * 1024, 32 * 1024 * 1024),
      maxArchiveBytes: boundedInteger(limits.maxArchiveBytes, '仓库快照大小', 1024 * 1024, 2 * 1024 * 1024 * 1024, 256 * 1024 * 1024),
      maxChunks: boundedInteger(limits.maxChunks, '最大内容块数', 1, 50000, 5000),
      gitTimeoutMs: boundedInteger(limits.gitTimeoutMs, 'Git 操作超时', 5000, 10 * 60 * 1000, 90000),
    },
  }
}

export const SOURCE_COMMAND_PAYLOAD_SCHEMAS = {
  snapshot_code_repository: validateSnapshotCodeRepository,
}
