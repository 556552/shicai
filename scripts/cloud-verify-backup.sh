#!/usr/bin/env bash
set -euo pipefail

BACKUP_DIR="${BACKUP_DIR:-/opt/random-token-studio/backups}"
ALLOW_UNVERIFIED_BACKUP="${ALLOW_UNVERIFIED_BACKUP:-0}"
ARCHIVE_PATH="${1:-}"
OUTPUT_DIR="${2:-}"
METRICS_PATH="${3:-}"

if [[ -z "${ARCHIVE_PATH}" ]]; then
  ARCHIVE_PATH="$(find "${BACKUP_DIR}" -maxdepth 1 -name 'random_token_studio_full-*.tar.gz' -print 2>/dev/null | sort | tail -1 || true)"
fi

if [[ -z "${ARCHIVE_PATH}" || ! -f "${ARCHIVE_PATH}" ]]; then
  echo "未找到备份文件"
  exit 1
fi

TMP_DIR="$(mktemp -d)"
cleanup() {
  rm -rf "${TMP_DIR}"
}
trap cleanup EXIT
VERIFIED_ARCHIVE_PATH="${TMP_DIR}/archive.tar.gz"
EXTRACTED_DIR="${OUTPUT_DIR:-${TMP_DIR}/payload}"
LOCAL_METRICS_PATH="${TMP_DIR}/archive-metrics.txt"
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
cp "${ARCHIVE_PATH}" "${VERIFIED_ARCHIVE_PATH}"

sha256_digest() {
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$1" | awk '{print $1}'
  else
    shasum -a 256 "$1" | awk '{print $1}'
  fi
}

if [[ ! -f "${ARCHIVE_PATH}.sha256" ]]; then
  if [[ "${ALLOW_UNVERIFIED_BACKUP}" != "1" ]]; then
    echo "备份缺少 SHA256 校验文件：${ARCHIVE_PATH}.sha256" >&2
    exit 1
  fi
  echo "警告：ALLOW_UNVERIFIED_BACKUP=1，正在校验没有 SHA256 的旧备份" >&2
else
  expected_sha256="$(awk 'NR == 1 { print $1 }' "${ARCHIVE_PATH}.sha256")"
  if [[ ! "${expected_sha256}" =~ ^[a-fA-F0-9]{64}$ ]]; then
    echo "备份 SHA256 校验文件格式无效：${ARCHIVE_PATH}.sha256" >&2
    exit 1
  fi
  actual_sha256="$(sha256_digest "${VERIFIED_ARCHIVE_PATH}")"
  normalized_expected_sha256="$(printf '%s' "${expected_sha256}" | tr '[:upper:]' '[:lower:]')"
  if [[ "${actual_sha256}" != "${normalized_expected_sha256}" ]]; then
    echo "备份 SHA256 不匹配：${ARCHIVE_PATH}" >&2
    exit 1
  fi
  echo "$(basename "${ARCHIVE_PATH}"): SHA256 通过"
fi

# 中文注释：检查与展开使用同一份已校验副本；Node 流式读取 TAR，预算超限时不会把成员写到目标目录。
node "${SCRIPT_DIR}/inspect-cloud-backup.mjs" \
  "${VERIFIED_ARCHIVE_PATH}" "${EXTRACTED_DIR}" > "${LOCAL_METRICS_PATH}"
test -s "${EXTRACTED_DIR}/random_token_studio.sql.gz"
test -s "${EXTRACTED_DIR}/server-data.tgz"

if [[ -n "${METRICS_PATH}" ]]; then
  cp "${LOCAL_METRICS_PATH}" "${METRICS_PATH}"
fi
if [[ -f "${EXTRACTED_DIR}/manifest.txt" ]]; then
  sed -n '1,20p' "${EXTRACTED_DIR}/manifest.txt"
fi
cat "${LOCAL_METRICS_PATH}"
echo "备份校验通过：${ARCHIVE_PATH}"
