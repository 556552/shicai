#!/usr/bin/env bash
set -euo pipefail

# 中文注释：部署前在维护机本机跑与镜像内相同的生产编译门禁。
# 样式预算、Worker 外壳、产物体积等失败必须停在这里，不要等 docker build 或上传。
PROJECT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
cd "${PROJECT_DIR}"

if ! command -v node >/dev/null 2>&1; then
  echo "部署前编译验证需要本机 Node.js" >&2
  exit 1
fi
if ! command -v npm >/dev/null 2>&1; then
  echo "部署前编译验证需要本机 npm" >&2
  exit 1
fi

echo "部署前编译验证：npm run build"
# 中文注释：生产发布门禁固定为仓库版本化的完整构建，不接受环境变量替换或跳过。
npm run build
echo "部署前编译验证通过"
