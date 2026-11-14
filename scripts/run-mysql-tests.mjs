import { readdir, readFile } from 'node:fs/promises'
import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'

const projectRoot = resolve(import.meta.dirname, '..')
const port = Number(process.env.MYSQL_TEST_PORT)
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error('请显式设置独立测试库的 MYSQL_TEST_PORT，避免 MySQL 用例静默跳过')
}

// 跟随测试显式声明的 MySQL 开关发现文件，新用例无需维护第二份文件清单。
const candidates = (await readdir(resolve(projectRoot, 'server'), { recursive: true }))
  .filter((name) => name.endsWith('.test.mjs')).sort()
const files = (await Promise.all(candidates.map(async (name) => {
  const file = resolve(projectRoot, 'server', name)
  return (await readFile(file, 'utf8')).includes('MYSQL_TEST_PORT') ? file : null
}))).filter(Boolean)
if (!files.length) throw new Error('没有找到声明 MYSQL_TEST_PORT 的后端测试文件')

console.log(`MySQL regressions: ${files.length} files; concurrency=2`)
const result = spawnSync(process.execPath, ['--test', '--test-concurrency=2', ...process.argv.slice(2), ...files], {
  cwd: projectRoot,
  stdio: 'inherit',
})
if (result.error) throw result.error
process.exitCode = result.status ?? 1