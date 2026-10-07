export type LibraryDirectorySelection = { files: File[]; directories: string[] }
type DirectoryLimits = { maxResources?: number; maxDirectories?: number; maxBundleBytes?: number }
type PickedFileHandle = { kind: 'file'; name: string; getFile: () => Promise<File> }
type PickedDirectoryHandle = { kind: 'directory'; name: string; values: () => AsyncIterable<PickedFileHandle | PickedDirectoryHandle> }

function collector(limits: DirectoryLimits) {
  const result: LibraryDirectorySelection = { files: [], directories: [] }
  let totalBytes = 0
  return {
    result,
    directory(path: string) {
      if (limits.maxDirectories && result.directories.length >= limits.maxDirectories) throw new Error('目录数量超过当前保存上限')
      result.directories.push(path)
    },
    file(file: File, path: string) {
      if (limits.maxResources && result.files.length >= limits.maxResources + 1) throw new Error('文件包资源数量超过当前保存上限')
      totalBytes += file.size
      if (limits.maxBundleBytes && totalBytes > limits.maxBundleBytes) throw new Error('文件包总大小超过当前保存上限')
      Object.defineProperty(file, 'webkitRelativePath', { value: path, configurable: true })
      result.files.push(file)
    },
  }
}

/** 原生目录选择可以列出空目录；不支持该 API 的浏览器退回文件选择，并明确告知 ZIP 的完整目录能力。 */
export async function pickLibraryDirectory(limits: DirectoryLimits): Promise<LibraryDirectorySelection | null> {
  const picker = (window as unknown as { showDirectoryPicker?: () => Promise<PickedDirectoryHandle> }).showDirectoryPicker
  if (!picker) return null
  const collected = collector(limits)
  async function visit(handle: PickedDirectoryHandle, parent: string) {
    const path = parent ? `${parent}/${handle.name}` : handle.name
    collected.directory(path)
    for await (const entry of handle.values()) {
      if (entry.kind === 'directory') await visit(entry, path)
      else collected.file(await entry.getFile(), `${path}/${entry.name}`)
    }
  }
  await visit(await picker.call(window), '')
  return collected.result
}

export function libraryFileDirectories(files: readonly File[]) {
  const paths = new Set<string>()
  for (const file of files) {
    const parts = (file.webkitRelativePath || file.name).split('/')
    for (let index = 1; index < parts.length; index += 1) paths.add(parts.slice(0, index).join('/'))
  }
  return [...paths]
}

/** 拖放目录逐页读取，单独记录目录项，空目录也进入保存清单。 */
export async function droppedLibraryFiles(data: DataTransfer, limits: DirectoryLimits): Promise<LibraryDirectorySelection> {
  const entries = Array.from(data.items).map((item) => item.webkitGetAsEntry?.()).filter((entry): entry is FileSystemEntry => Boolean(entry))
  if (!entries.some((entry) => entry.isDirectory)) return { files: Array.from(data.files), directories: [] }
  const collected = collector(limits)
  async function visit(entry: FileSystemEntry, parent: string) {
    const path = parent ? `${parent}/${entry.name}` : entry.name
    if (entry.isFile) { collected.file(await new Promise<File>((resolve, reject) => (entry as FileSystemFileEntry).file(resolve, reject)), path); return }
    collected.directory(path)
    const reader = (entry as FileSystemDirectoryEntry).createReader()
    while (true) {
      const children = await new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject))
      if (!children.length) break
      for (const child of children) await visit(child, path)
    }
  }
  for (const entry of entries) await visit(entry, '')
  return collected.result
}

/** 只有目录没有文件时以小 ZIP 保存原始目录树，仍走同一原件/回收/备份流程。 */
export async function emptyLibraryDirectoryArchive(directories: string[]) {
  const { zip } = await import('fflate')
  const bytes = await new Promise<Uint8Array>((resolve, reject) => zip(Object.fromEntries(directories.map((path) => [`${path}/`, new Uint8Array()])), (error, result) => error ? reject(error) : resolve(result)))
  return new File([new Uint8Array(bytes)], `${directories[0]?.split('/')[0] || '空目录'}.zip`, { type: 'application/zip' })
}