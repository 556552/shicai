import { spawn } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const separator = process.argv.indexOf('--', 2)
const environmentArguments = process.argv.slice(2, separator < 0 ? 2 : separator)
const playwrightArguments = separator < 0 ? process.argv.slice(2) : process.argv.slice(separator + 1)
const environment = { ...process.env }
for (const argument of environmentArguments) {
  const match = /^([A-Z][A-Z0-9_]*)=(.*)$/.exec(argument)
  if (!match) throw new Error(`测试环境变量格式无效：${argument}`)
  environment[match[1]] = match[2]
}

const cli = path.join(projectRoot, 'node_modules', '@playwright', 'test', 'cli.js')
const child = spawn(process.execPath, [cli, 'test', ...playwrightArguments], {
  cwd: projectRoot,
  env: environment,
  stdio: 'inherit',
})
child.once('error', (error) => {
  console.error(error)
  process.exitCode = 1
})
child.once('exit', (code, signal) => {
  process.exitCode = signal ? 1 : Number(code ?? 1)
})
