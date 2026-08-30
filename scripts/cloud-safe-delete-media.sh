#!/usr/bin/env bash
set -euo pipefail

SERVER_DATA_ROOT="${1:-}"
CANDIDATE_PATHS_FILE="${2:-}"
CLEANUP_IMAGE="${3:-}"

if [[ -z "${SERVER_DATA_ROOT}" || -z "${CANDIDATE_PATHS_FILE}" || -z "${CLEANUP_IMAGE}" || ! -f "${CANDIDATE_PATHS_FILE}" ]]; then
  echo "安全媒体清理缺少 server-data 根目录、候选文件或隔离容器镜像" >&2
  exit 1
fi

skip_all() {
  echo "$1" >&2
  printf '0\n'
  exit 0
}

# 中文注释：备份任务常以 root 运行；任一边界目录是符号链接时宁可留下孤儿文件，也不能跟随到宿主机其他位置。
if [[ -L "${SERVER_DATA_ROOT}" ]]; then
  skip_all "跳过媒体文件清理：server-data 根目录是符号链接"
fi
if [[ ! -d "${SERVER_DATA_ROOT}" ]]; then
  printf '0\n'
  exit 0
fi

UPLOADS_ROOT="${SERVER_DATA_ROOT}/uploads"
MATERIALS_ROOT="${UPLOADS_ROOT}/materials"
if [[ -L "${UPLOADS_ROOT}" || -L "${MATERIALS_ROOT}" ]]; then
  skip_all "跳过媒体文件清理：素材目录边界包含符号链接"
fi
if [[ ! -d "${MATERIALS_ROOT}" ]]; then
  printf '0\n'
  exit 0
fi

SERVER_DATA_REAL="$(cd "${SERVER_DATA_ROOT}" && pwd -P)"
MATERIALS_REAL="$(cd "${MATERIALS_ROOT}" && pwd -P)"
if [[ "${MATERIALS_REAL}" != "${SERVER_DATA_REAL}/uploads/materials" ]]; then
  skip_all "跳过媒体文件清理：素材目录真实路径越出 server-data"
fi
case "${SERVER_DATA_REAL}" in
  *','*|*$'\n'*) skip_all "跳过媒体文件清理：server-data 真实路径不能安全传给 Docker mount" ;;
esac
if [[ "${CLEANUP_IMAGE}" == -* ]]; then
  echo "隔离清理容器镜像不能以连字符开头" >&2
  exit 1
fi
if ! command -v docker >/dev/null 2>&1; then
  echo "安全媒体清理需要 Docker" >&2
  exit 1
fi

SAFE_CANDIDATES="$(mktemp)"
cleanup() {
  rm -f "${SAFE_CANDIDATES}"
}
trap cleanup EXIT

while IFS= read -r file_path; do
  [[ -n "${file_path}" ]] || continue
  case "${file_path}" in
    uploads/materials/*) ;;
    *) echo "跳过非素材媒体路径：${file_path}" >&2; continue ;;
  esac

  relative_path="${file_path#uploads/materials/}"
  case "/${relative_path}/" in
    *'//'*|*'/./'*|*'/../'*) echo "跳过不安全媒体路径：${file_path}" >&2; continue ;;
  esac

  current_path="${MATERIALS_ROOT}"
  unsafe_path=0
  IFS='/' read -r -a components <<< "${relative_path}"
  for component in "${components[@]}"; do
    if [[ -z "${component}" || "${component}" == "." || "${component}" == ".." ]]; then
      unsafe_path=1
      break
    fi
    current_path="${current_path}/${component}"
    if [[ -L "${current_path}" ]]; then
      unsafe_path=1
      break
    fi
  done
  if [[ "${unsafe_path}" == "1" ]]; then
    echo "跳过包含符号链接的媒体路径：${file_path}" >&2
    continue
  fi
  if [[ ! -f "${current_path}" ]]; then
    continue
  fi

  resolved_path="$(realpath "${current_path}" 2>/dev/null || true)"
  case "${resolved_path}" in
    "${MATERIALS_REAL}"/*) ;;
    *) echo "跳过真实路径越界的媒体文件：${file_path}" >&2; continue ;;
  esac

  printf '%s\n' "${file_path}" >> "${SAFE_CANDIDATES}"
done < "${CANDIDATE_PATHS_FILE}"

if [[ ! -s "${SAFE_CANDIDATES}" ]]; then
  printf '0\n'
  exit 0
fi

server_data_owner="$(stat -c '%u:%g' "${SERVER_DATA_REAL}" 2>/dev/null || stat -f '%u:%g' "${SERVER_DATA_REAL}")"
if [[ ! "${server_data_owner}" =~ ^[0-9]+:[0-9]+$ ]]; then
  echo "无法确定 server-data 的 UID/GID" >&2
  exit 1
fi
server_data_identity="$(stat -c '%d:%i' "${SERVER_DATA_REAL}" 2>/dev/null || stat -f '%d:%i' "${SERVER_DATA_REAL}")"
if [[ ! "${server_data_identity}" =~ ^[0-9]+:[0-9]+$ ]]; then
  echo "无法确定 server-data 的设备号和 inode" >&2
  exit 1
fi

delete_program="$(cat <<'NODE'
import { lstat, realpath, stat, unlink } from 'node:fs/promises'
import path from 'node:path'

const serverDataRoot = process.argv[1]
const expectedIdentity = process.argv[2]
const serverDataStats = await stat(serverDataRoot)
if (`${serverDataStats.dev}:${serverDataStats.ino}` !== expectedIdentity) {
  throw new Error('server-data 挂载身份在清理前发生变化')
}
const materialsRoot = path.join(serverDataRoot, 'uploads', 'materials')
const serverDataReal = await realpath(serverDataRoot)
const materialsReal = await realpath(materialsRoot)
if (materialsReal !== path.join(serverDataReal, 'uploads', 'materials')) {
  throw new Error('素材目录真实路径越出 server-data')
}

let input = ''
process.stdin.setEncoding('utf8')
for await (const chunk of process.stdin) input += chunk

let removedFiles = 0
for (const filePath of input.split('\n')) {
  if (!filePath) continue
  if (!filePath.startsWith('uploads/materials/')) {
    console.error(`跳过非素材媒体路径：${filePath}`)
    continue
  }

  const relativePath = filePath.slice('uploads/materials/'.length)
  const components = relativePath.split('/')
  if (components.some((component) => !component || component === '.' || component === '..')) {
    console.error(`跳过不安全媒体路径：${filePath}`)
    continue
  }

  let currentPath = materialsRoot
  let finalStats = null
  let unsafePath = false
  for (const component of components) {
    currentPath = path.join(currentPath, component)
    try {
      finalStats = await lstat(currentPath)
    } catch (error) {
      if (error?.code === 'ENOENT') {
        finalStats = null
        break
      }
      throw error
    }
    if (finalStats.isSymbolicLink()) {
      unsafePath = true
      break
    }
  }
  if (unsafePath) {
    console.error(`跳过包含符号链接的媒体路径：${filePath}`)
    continue
  }
  if (!finalStats?.isFile()) continue

  const resolvedPath = await realpath(currentPath)
  if (!resolvedPath.startsWith(`${materialsReal}/`)) {
    console.error(`跳过真实路径越界的媒体文件：${filePath}`)
    continue
  }
  await unlink(resolvedPath)
  removedFiles += 1
}

process.stdout.write(`${removedFiles}\n`)
NODE
)"

# 中文注释：最终 unlink 在只挂载 server-data 的无网络容器内降权执行；竞态最多影响该挂载边界，不能触达宿主其他目录。
docker run --rm -i \
  --network none \
  --read-only \
  --cap-drop ALL \
  --security-opt no-new-privileges:true \
  --user "${server_data_owner}" \
  --mount "type=bind,src=${SERVER_DATA_REAL},dst=/data" \
  --label com.random-token-studio.media-cleanup=true \
  --entrypoint node \
  -- "${CLEANUP_IMAGE}" \
  --input-type=module \
  -e "${delete_program}" \
  /data "${server_data_identity}" < "${SAFE_CANDIDATES}"