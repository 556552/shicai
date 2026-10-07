import { execFile, spawn } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdir, mkdtemp, readdir, stat } from 'node:fs/promises'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import {
  LIBRARY_FILE_CONVERSION_TIMEOUT_MS, LIBRARY_FILE_OFFICE_EXECUTABLE, LIBRARY_FILE_STAGING_ROOT,
} from './library-file-config.mjs'

const execute = promisify(execFile)
let officeProbe

function runOfficeProcess(argumentsList) {
  return new Promise((resolve, reject) => {
    const child = spawn(LIBRARY_FILE_OFFICE_EXECUTABLE, argumentsList, {
      detached: process.platform !== 'win32', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
    })
    let outputBytes = 0
    let failure = null
    const stop = (error) => {
      failure = error
      try {
        if (process.platform !== 'win32' && child.pid) process.kill(-child.pid, 'SIGKILL')
        else child.kill('SIGKILL')
      } catch { child.kill('SIGKILL') }
    }
    const timer = setTimeout(() => stop(new Error('Office 转换超时，原文件已保留')), LIBRARY_FILE_CONVERSION_TIMEOUT_MS)
    const collect = (chunk) => {
      outputBytes += chunk.length
      if (outputBytes > 64 * 1024) stop(new Error('Office 转换日志超过预算'))
    }
    child.stdout.on('data', collect); child.stderr.on('data', collect)
    child.once('error', (error) => { clearTimeout(timer); reject(error) })
    child.once('close', (code) => {
      clearTimeout(timer)
      if (failure) reject(failure)
      else if (code !== 0) reject(new Error(`Office 转换进程返回 ${code}`))
      else resolve()
    })
  })
}

export async function libraryOfficeCapability() {
  officeProbe ??= execute(LIBRARY_FILE_OFFICE_EXECUTABLE, ['--headless', '--version'], { timeout: 5000, maxBuffer: 32_768 })
    .then(({ stdout }) => ({ available: true, version: stdout.trim(), reason: '' }))
    .catch(() => ({ available: false, version: '', reason: '当前实例未配置可运行的 LibreOffice 转换程序；DOCX 可使用阅读副本，其他 Office 文件保留原件下载。' }))
  return officeProbe
}

export async function convertLibraryOfficePdf(sourcePath) {
  if (!(await libraryOfficeCapability()).available) throw new Error('Office 版式转换不可用，请配置 LIBRARY_FILE_OFFICE_EXECUTABLE')
  await mkdir(LIBRARY_FILE_STAGING_ROOT, { recursive: true })
  const directory = await mkdtemp(path.join(LIBRARY_FILE_STAGING_ROOT, 'office-'))
  const profile = pathToFileURL(path.join(directory, 'profile')).href
  // 每项独立配置目录和进程，禁用宏执行与链接更新；超时强制结束转换，原件不参与覆盖。
  const { writeFile } = await import('node:fs/promises')
  await mkdir(path.join(directory, 'profile', 'user'), { recursive: true })
  await writeFile(path.join(directory, 'profile', 'user', 'registrymodifications.xcu'),
    '<?xml version="1.0"?><oor:items xmlns:oor="http://openoffice.org/2001/registry"><item oor:path="/org.openoffice.Office.Common/Security/Scripting"><prop oor:name="MacroSecurityLevel" oor:op="fuse"><value>3</value></prop><prop oor:name="DisableMacrosExecution" oor:op="fuse"><value>true</value></prop><prop oor:name="DisableActiveContent" oor:op="fuse"><value>true</value></prop><prop oor:name="BlockUntrustedRefererLinks" oor:op="fuse"><value>true</value></prop></item><item oor:path="/org.openoffice.Office.Writer/Content/Update"><prop oor:name="Link" oor:op="fuse"><value>2</value></prop></item></oor:items>')
  try {
    await runOfficeProcess([`-env:UserInstallation=${profile}`, '--headless', '--nologo', '--nodefault', '--nolockcheck', '--norestore',
      '--convert-to', 'pdf', '--outdir', directory, sourcePath])
    const name = (await readdir(directory)).find((entry) => entry.toLowerCase().endsWith('.pdf'))
    if (!name) throw new Error('Office 转换未输出 PDF，原文件已保留')
    const filePath = path.join(directory, name)
    if (!(await stat(filePath)).size) throw new Error('Office 转换输出为空，原文件已保留')
    return { sourcePath: filePath, temporaryDirectory: directory }
  } catch (error) {
    const { rm } = await import('node:fs/promises')
    await rm(directory, { recursive: true, force: true })
    throw new Error(error.killed ? 'Office 转换超时，原文件已保留' : `Office 预览转换失败：${error.message}`, { cause: error })
  }
}