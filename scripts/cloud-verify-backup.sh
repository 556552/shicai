#!/usr/bin/env bash
set -euo pipefail

BACKUP_DIR="${BACKUP_DIR:-/opt/random-token-studio/backups}"
ARCHIVE_PATH="${1:-}"

if [[ -z "${ARCHIVE_PATH}" ]]; then
  ARCHIVE_PATH="$(find "${BACKUP_DIR}" -maxdepth 1 -name 'random_token_studio_full-*.tar.gz' -print 2>/dev/null | sort | tail -1 || true)"
fi

if [[ -z "${ARCHIVE_PATH}" || ! -f "${ARCHIVE_PATH}" ]]; then
  echo "未找到备份文件"
  exit 1
fi

TMP_DIR="$(mktemp -d)"
# 中文注释：是什么：备份校验临时目录清理函数；为什么：校验过程需要解压归档内容，失败或成功都应释放临时文件；用处：删除当前校验创建的临时目录；目的：避免重复校验时积累无引用文件。
cleanup() {
  rm -rf "${TMP_DIR}"
}
trap cleanup EXIT

if [[ -f "${ARCHIVE_PATH}.sha256" ]]; then
  if command -v sha256sum >/dev/null 2>&1; then
    (cd "$(dirname "${ARCHIVE_PATH}")" && sha256sum -c "$(basename "${ARCHIVE_PATH}.sha256")")
  else
    (cd "$(dirname "${ARCHIVE_PATH}")" && shasum -a 256 -c "$(basename "${ARCHIVE_PATH}.sha256")")
  fi
else
  echo "跳过 SHA256：未找到 ${ARCHIVE_PATH}.sha256"
fi

tar -xzf "${ARCHIVE_PATH}" -C "${TMP_DIR}"
test -s "${TMP_DIR}/random_token_studio.sql.gz"
gzip -t "${TMP_DIR}/random_token_studio.sql.gz"
test -s "${TMP_DIR}/server-data.tgz"
tar -tzf "${TMP_DIR}/server-data.tgz" >/dev/null

if [[ -f "${TMP_DIR}/manifest.txt" ]]; then
  sed -n '1,20p' "${TMP_DIR}/manifest.txt"
fi

echo "备份校验通过：${ARCHIVE_PATH}"
