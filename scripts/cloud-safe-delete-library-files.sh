#!/usr/bin/env bash
set -euo pipefail

SERVER_DATA_ROOT="${1:-}"
CANDIDATE_PATHS_FILE="${2:-}"
CLEANUP_IMAGE="${3:-}"
if [[ -z "${SERVER_DATA_ROOT}" || -z "${CANDIDATE_PATHS_FILE}" || -z "${CLEANUP_IMAGE}" || ! -f "${CANDIDATE_PATHS_FILE}" || "${CLEANUP_IMAGE}" == -* ]]; then
  echo "文件原件清理参数无效" >&2
  exit 1
fi
# 独立文件域的清理入口；不扩宽旧图片清理脚本允许删除的 uploads/materials 边界。
if [[ -L "${SERVER_DATA_ROOT}" || -L "${SERVER_DATA_ROOT}/uploads" || -L "${SERVER_DATA_ROOT}/uploads/library-files" || ! -d "${SERVER_DATA_ROOT}/uploads/library-files" ]]; then
  printf '0\n'
  exit 0
fi
SERVER_DATA_REAL="$(cd "${SERVER_DATA_ROOT}" && pwd -P)"
case "${SERVER_DATA_REAL}" in
  *','*|*$'\n'*) echo "文件根目录无法安全挂载" >&2; exit 1 ;;
esac
OWNER="$(stat -c '%u:%g' "${SERVER_DATA_REAL}" 2>/dev/null || stat -f '%u:%g' "${SERVER_DATA_REAL}")"
IDENTITY="$(stat -c '%d:%i' "${SERVER_DATA_REAL}" 2>/dev/null || stat -f '%d:%i' "${SERVER_DATA_REAL}")"
if [[ ! "${OWNER}" =~ ^[0-9]+:[0-9]+$ || ! "${IDENTITY}" =~ ^[0-9]+:[0-9]+$ ]]; then
  echo "文件根目录身份无法确认" >&2
  exit 1
fi
DELETE_PROGRAM="$(cat <<'NODE'
import { lstat, realpath, stat, unlink } from 'node:fs/promises'
import path from 'node:path'
const root = '/data'
const rootStat = await stat(root)
if (`${rootStat.dev}:${rootStat.ino}` !== process.argv[1]) throw new Error('文件清理挂载身份发生变化')
const libraryRoot = path.join(root, 'uploads', 'library-files')
for (const boundary of [root, path.join(root, 'uploads'), libraryRoot]) {
  if ((await lstat(boundary)).isSymbolicLink()) throw new Error('文件清理边界不能是符号链接')
}
const realRoot = await realpath(libraryRoot)
if (realRoot !== libraryRoot) throw new Error('文件清理目录真实路径越界')
let input = ''
process.stdin.setEncoding('utf8')
for await (const chunk of process.stdin) input += chunk
let removed = 0
for (const storedPath of input.split('\n')) {
  if (!storedPath.startsWith('uploads/library-files/')) continue
  const parts = storedPath.slice('uploads/library-files/'.length).split('/')
  if (parts.some((part) => !part || part === '.' || part === '..' || part.includes('\\'))) continue
  let current = libraryRoot
  let info = null
  let unsafe = false
  for (const part of parts) {
    current = path.join(current, part)
    try { info = await lstat(current) } catch (error) {
      if (error.code !== 'ENOENT') throw error
      info = null
      break
    }
    if (info.isSymbolicLink()) { unsafe = true; break }
  }
  if (unsafe || !info?.isFile()) continue
  const resolved = await realpath(current)
  if (!resolved.startsWith(`${realRoot}/`)) continue
  await unlink(resolved)
  removed += 1
}
process.stdout.write(`${removed}\n`)
NODE
)"
docker run --rm -i --network none --read-only --cap-drop ALL \
  --security-opt no-new-privileges:true --user "${OWNER}" \
  --mount "type=bind,src=${SERVER_DATA_REAL},dst=/data" \
  --label com.random-token-studio.library-file-cleanup=true --entrypoint node \
  -- "${CLEANUP_IMAGE}" --input-type=module -e "${DELETE_PROGRAM}" "${IDENTITY}" < "${CANDIDATE_PATHS_FILE}"