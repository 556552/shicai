#!/usr/bin/env bash
# 部署、回滚与完整备份共用 ${APP_DIR}/.ops.lock，覆盖停写与目录切换窗口。
# 在已设置 APP_DIR 后 source。Linux 用 flock；无 flock 时用目录锁（本机测试）。

ops_lock_file() {
  printf '%s' "${OPS_LOCK_FILE:-${APP_DIR}/.ops.lock}"
}

release_ops_lock() {
  if [[ -n "${OPS_LOCK_DIR:-}" && -d "${OPS_LOCK_DIR}" ]]; then
    rm -rf "${OPS_LOCK_DIR}"
    OPS_LOCK_DIR=""
  fi
}

acquire_ops_lock() {
  if [[ "${OPS_LOCK_HELD:-}" == "1" ]]; then
    return 0
  fi
  local lock
  lock="$(ops_lock_file)"
  mkdir -p "$(dirname "${lock}")"
  if command -v flock >/dev/null 2>&1; then
    exec 200>"${lock}"
    if ! flock -n 200; then
      echo "已有部署、回滚或备份占用运维锁：${lock}" >&2
      exit 1
    fi
  else
    if ! mkdir "${lock}.holding" 2>/dev/null; then
      echo "已有部署、回滚或备份占用运维锁：${lock}" >&2
      exit 1
    fi
    OPS_LOCK_DIR="${lock}.holding"
    export OPS_LOCK_DIR
    echo $$ > "${OPS_LOCK_DIR}/pid"
  fi
  OPS_LOCK_HELD=1
  export OPS_LOCK_HELD
}