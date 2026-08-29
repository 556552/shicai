import os from 'node:os'
import path from 'node:path'

const port = Math.max(1, Math.min(65_535, Math.trunc(Number(process.argv[2]) || 4_197)))
process.env.MOBILE_PORT = `${port}`
process.env.MOBILE_ACCESS_PASSWORD = 'e2e-test'
process.env.DB_DRIVER = 'sqlite'
process.env.SQLITE_PATH = path.join(os.tmpdir(), `random-token-studio-e2e-${port}.sqlite3`)
// 中文注释：普通 E2E 聚焦应用主链路，不下载本地模型；搜索索引由专项测试覆盖，调用方显式配置时仍原样尊重。
process.env.SEARCH_HYBRID_ENABLED ??= '0'
process.env.SEARCH_EMBEDDING_PROVIDER ??= 'disabled'
process.env.SEARCH_RERANK_PROVIDER ??= 'disabled'

// 中文注释：由 Node 设置跨平台测试环境，避免 Windows cmd.exe 无法解析 POSIX KEY=value 前缀。
await import('../server/lan-server.mjs')
