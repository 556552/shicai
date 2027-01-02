#!/usr/bin/env bash
# 部署、回滚与完整备份共用应用目录外的锁，避免 rsync --delete 删除正在持有的 inode。
# 在已设置 APP_DIR 后 source。Linux 用 flock；无 flock 时用目录锁（本机测试）。

ops_lock_file() {
  local lock="${OPS_LOCK_FILE:-}"
  if [[ -z "${lock}" && -f "${APP_DIR}/.env" ]]; then
    lock="$(. "${APP_DIR}/.env"; printf '%s' "${OPS_LOCK_FILE:-}")" || return 1
  fi
  lock="${lock:-$(dirname "${APP_DIR}")/.ops.lock}"
  local app_root lock_root
  mkdir -p "${APP_DIR}" "$(dirname "${lock}")" || return 1
  app_root="$(cd "${APP_DIR}" && pwd -P)" || return 1
  lock_root="$(cd "$(dirname "${lock}")" && pwd -P)" || return 1
  # 自定义路径也必须在发布目录之外；解析目录符号链接并拒绝锁文件本身的符号链接。
  case "${lock_root}/" in
    "${app_root}/"*) echo "OPS_LOCK_FILE 必须放在 APP_DIR 之外" >&2; return 1 ;;
  esac
  if [[ -L "${lock}" ]]; then
    echo "OPS_LOCK_FILE 不能是符号链接" >&2
    return 1
  fi
  printf '%s/%s' "${lock_root}" "$(basename "${lock}")"
}

# 回滚可能恢复仍使用应用内锁的备份脚本；同时持有旧锁，兼容其互斥协议。
acquire_legacy_ops_lock() {
  local legacy="${APP_DIR}/.ops.lock"
  if [[ -L "${legacy}" ]]; then
    echo "旧运维锁不能是符号链接：${legacy}" >&2
    return 1
  fi
  if command -v flock >/dev/null 2>&1; then
    exec 201>"${legacy}"
    flock -n 201 || { echo "旧版操作仍占用运维锁：${legacy}" >&2; return 1; }
  else
    mkdir "${legacy}.holding" 2>/dev/null || { echo "旧版操作仍占用运维锁：${legacy}" >&2; return 1; }
    OPS_LEGACY_LOCK_DIR="${legacy}.holding"
    export OPS_LEGACY_LOCK_DIR
    echo $$ > "${OPS_LEGACY_LOCK_DIR}/pid"
  fi
}

# SSH 断开后 exec sleep 会成为孤儿并持续持锁；跟随会话父进程退出以释放文件描述符。
hold_ops_lock_for_parent() {
  local owner_pid="${1:-$PPID}"
  while kill -0 "${owner_pid}" 2>/dev/null; do sleep 1; done
}

release_ops_lock() {
  if [[ -n "${OPS_LEGACY_LOCK_DIR:-}" && -d "${OPS_LEGACY_LOCK_DIR}" ]]; then
    rm -rf "${OPS_LEGACY_LOCK_DIR}"
    OPS_LEGACY_LOCK_DIR=""
  fi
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
  lock="$(ops_lock_file)" || return 1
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
  if ! acquire_legacy_ops_lock; then
    release_ops_lock
    return 1
  fi
  OPS_LOCK_HELD=1
  export OPS_LOCK_HELD
}

# 在切换应用镜像前检查目标镜像自身的迁移清单。子 shell 隔离两版环境变量。
prepare_catalog_rollback() (
  local current="$1" target="$2" project="$3" image plan
  image="$(cd "$target" && . ./.release.env && printf '%s' "${APP_IMAGE:?}")"
  plan="$(docker run --rm --network none "$image" node --input-type=module -e '
    import { SCHEMA_MIGRATIONS as migrations } from "./server/runtime/schema.mjs"
    const version = migrations.at(-1).version
    if (version < 91) throw Error("目标版本过旧，需要人工恢复预检")
    if (version === 91 || version === 92) console.log(JSON.stringify(migrations.map(({version,name,fingerprint})=>({version,name,fingerprint}))))
  ')"
  if [[ -n "$plan" ]]; then
    cd "$current"
    set -a
    . ./.release.env
    . ./.env
    set +a
    compose -p "$project" run --rm --no-deps -T db-init node server/db/prepare-catalog-rollback.mjs "$plan"
  fi
)