#!/usr/bin/env bash
set -euo pipefail

# 中文注释：部署前在维护机本机跑与镜像内相同的生产编译门禁。
# 样式预算、Worker 外壳、产物体积等失败必须停在这里，不要等 docker build 或上传。
PROJECT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
cd "${PROJECT_DIR}"

DEPLOY_PREFLIGHT_COMMAND="${DEPLOY_PREFLIGHT_COMMAND:-npm run build}"

if ! command -v node >/dev/null 2>&1; then
  echo "部署前编译验证需要本机 Node.js" >&2
  exit 1
fi
if ! command -v npm >/dev/null 2>&1; then
  echo "部署前编译验证需要本机 npm" >&2
  exit 1
fi

# 只接受空格分隔的命令与参数，避免对任意 shell 字符串做 eval。
read -r -a preflight_cmd <<< "${DEPLOY_PREFLIGHT_COMMAND}"
if [[ ${#preflight_cmd[@]} -eq 0 ]]; then
  echo "DEPLOY_PREFLIGHT_COMMAND 不能为空" >&2
  exit 1
fi

echo "部署前编译验证：${preflight_cmd[*]}"
"${preflight_cmd[@]}"
echo "部署前编译验证通过"
