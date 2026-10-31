#!/usr/bin/env bash
set -euo pipefail

PROJECT_DIR="${1:?请提供项目目录}"
SOURCE_SHA="${2:?请提供发布提交 SHA}"
DEPLOY_REMOTE="${DEPLOY_REMOTE:-origin}"
DEPLOY_BRANCH="${DEPLOY_BRANCH:-main}"

# 查询实际远端分支，不能用可能过期的 origin/main 或仅校验工作区干净。
git -C "${PROJECT_DIR}" check-ref-format --branch "${DEPLOY_BRANCH}" >/dev/null
git -C "${PROJECT_DIR}" remote get-url "${DEPLOY_REMOTE}" >/dev/null
current_branch="$(git -C "${PROJECT_DIR}" symbolic-ref --quiet --short HEAD || true)"
if [[ "${current_branch}" != "${DEPLOY_BRANCH}" || "$(git -C "${PROJECT_DIR}" rev-parse HEAD)" != "${SOURCE_SHA}" ]]; then
  echo "发布来源必须是 ${DEPLOY_BRANCH} 分支上的当前提交" >&2
  exit 1
fi
remote_sha="$(git -C "${PROJECT_DIR}" ls-remote --exit-code --heads "${DEPLOY_REMOTE}" "refs/heads/${DEPLOY_BRANCH}" | awk 'NR == 1 { print $1 }')"
if [[ "${SOURCE_SHA}" != "${remote_sha}" ]]; then
  echo "发布提交与 ${DEPLOY_REMOTE}/${DEPLOY_BRANCH} 不一致；请先推送并核对远端" >&2
  exit 1
fi