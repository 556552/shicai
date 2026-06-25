#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."

node scripts/check-backend-parity.mjs
node --check server/lan-server.mjs
for script in scripts/*.sh; do
  bash -n "$script"
done
echo "shell scripts syntax ok"
ruby -ryaml -e 'YAML.load_file("docker-compose.yml"); puts "docker-compose.yml YAML ok"'

if command -v docker >/dev/null 2>&1; then
  MYSQL_ROOT_PASSWORD="${MYSQL_ROOT_PASSWORD:-validate-only}" docker compose config >/dev/null
  echo "docker compose config ok"
elif command -v docker-compose >/dev/null 2>&1; then
  MYSQL_ROOT_PASSWORD="${MYSQL_ROOT_PASSWORD:-validate-only}" docker-compose config >/dev/null
  echo "docker-compose config ok"
else
  echo "skip docker compose config: docker/docker-compose 未安装"
fi

if command -v caddy >/dev/null 2>&1; then
  caddy validate --config Caddyfile >/dev/null
  echo "Caddyfile ok"
else
  echo "skip Caddyfile validate: caddy 未安装"
fi
