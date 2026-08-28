#!/usr/bin/env bash
set -euo pipefail

# 宿主机加固：缺内存时优先保住 SSH，限制 Docker 日志撑盘，并安装 host-guard 巡检。
# 可重复执行。不删除 volume、不改生产 .env 密码、不 down -v。
# 不能把 2GiB 变成 8GiB；只降低 MySQL/应用把整机卡死的概率。

APP_DIR="${APP_DIR:-/opt/random-token-studio/app}"
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
VM_MIN_FREE_KBYTES="${VM_MIN_FREE_KBYTES:-65536}"
DOCKER_LOG_MAX_SIZE="${DOCKER_LOG_MAX_SIZE:-10m}"
DOCKER_LOG_MAX_FILE="${DOCKER_LOG_MAX_FILE:-3}"
SYSCTL_FILE="/etc/sysctl.d/99-random-token-studio-host-guard.conf"
DOCKER_DAEMON_JSON="/etc/docker/daemon.json"

if [[ "$(id -u)" -ne 0 ]]; then
  echo "cloud-harden-host.sh 需要 root" >&2
  exit 1
fi

ssh_unit() {
  if systemctl cat ssh.service >/dev/null 2>&1; then
    printf 'ssh'
    return 0
  fi
  if systemctl cat sshd.service >/dev/null 2>&1; then
    printf 'sshd'
    return 0
  fi
  echo "找不到 ssh/sshd systemd 单元" >&2
  return 1
}

protect_sshd() {
  local unit drop_dir drop_file
  unit="$(ssh_unit)"
  drop_dir="/etc/systemd/system/${unit}.service.d"
  drop_file="${drop_dir}/oom.conf"
  mkdir -p "${drop_dir}"
  cat > "${drop_file}" <<'EOF'
[Service]
OOMScoreAdjust=-1000
EOF
  systemctl daemon-reload
  systemctl restart "${unit}"
  echo "已为 ${unit} 设置 OOMScoreAdjust=-1000"
}

apply_sysctl() {
  if [[ ! "${VM_MIN_FREE_KBYTES}" =~ ^[1-9][0-9]*$ ]]; then
    echo "VM_MIN_FREE_KBYTES 必须是正整数" >&2
    return 1
  fi
  printf 'vm.min_free_kbytes = %s\n' "${VM_MIN_FREE_KBYTES}" > "${SYSCTL_FILE}"
  sysctl -p "${SYSCTL_FILE}" >/dev/null
  echo "已设置 vm.min_free_kbytes=${VM_MIN_FREE_KBYTES}"
}

merge_docker_logging() {
  local tmp result
  tmp="$(mktemp)"
  result="$(python3 - "${DOCKER_DAEMON_JSON}" "${DOCKER_LOG_MAX_SIZE}" "${DOCKER_LOG_MAX_FILE}" "${tmp}" <<'PY'
import json, os, sys
path, max_size, max_file, tmp = sys.argv[1:5]
data = {}
if os.path.exists(path) and os.path.getsize(path) > 0:
    with open(path, encoding='utf-8') as handle:
        data = json.load(handle)
    if not isinstance(data, dict):
        raise SystemExit('Docker daemon.json 不是对象，拒绝覆盖')
changed = False
if 'log-driver' not in data:
    data['log-driver'] = 'json-file'
    changed = True
driver = data.get('log-driver') or 'json-file'
opts = data.get('log-opts')
if not isinstance(opts, dict):
    opts = {}
    changed = True
if driver == 'json-file':
    if opts.get('max-size') != max_size:
        opts['max-size'] = max_size
        changed = True
    if str(opts.get('max-file')) != str(max_file):
        opts['max-file'] = str(max_file)
        changed = True
data['log-opts'] = opts
os.makedirs(os.path.dirname(path) or '.', exist_ok=True)
with open(tmp, 'w', encoding='utf-8') as handle:
    json.dump(data, handle, indent=2)
    handle.write('\n')
print('changed' if changed else 'unchanged')
PY
)"
  install -m 0644 "${tmp}" "${DOCKER_DAEMON_JSON}"
  rm -f "${tmp}"
  if [[ "${result}" == "changed" ]]; then
    echo "已合并 Docker 日志上限，重启 docker"
    systemctl restart docker
  else
    echo "Docker 日志上限已符合，无需重启 docker"
  fi
}

check_swap() {
  local swap_bytes
  swap_bytes="$(awk '/^SwapTotal:/ { print $2 * 1024 }' /proc/meminfo 2>/dev/null || echo 0)"
  if [[ "${swap_bytes}" =~ ^[0-9]+$ ]] && (( swap_bytes > 0 )); then
    echo "已有 swap $((swap_bytes / 1024 / 1024))MiB，不重建"
  else
    echo "警告：没有 swap。2GiB 单机假死风险更高，但不自动建 swap 文件以免误伤磁盘规划" >&2
  fi
}

install_guard_cron() {
  if [[ ! -x "${SCRIPT_DIR}/cloud-install-host-guard-cron.sh" && ! -f "${SCRIPT_DIR}/cloud-install-host-guard-cron.sh" ]]; then
    echo "缺少 cloud-install-host-guard-cron.sh" >&2
    return 1
  fi
  APP_DIR="${APP_DIR}" bash "${SCRIPT_DIR}/cloud-install-host-guard-cron.sh"
}

protect_sshd
apply_sysctl
merge_docker_logging
check_swap
install_guard_cron
echo "宿主机加固完成"
