#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."

npm run check:backend-parity
npm run check:mysql-sql
while IFS= read -r -d '' file; do
  node --check "$file" >/dev/null
done < <(find server scripts -name '*.mjs' -print0)
echo "node mjs syntax ok"
for script in scripts/*.sh; do
  bash -n "$script"
done
echo "shell scripts syntax ok"
bash scripts/cloud-host-guard.test.sh
node --test scripts/cloud-release-safety.test.mjs scripts/cloud-release-health.test.mjs scripts/runtime-image.test.mjs
ruby -ryaml -e 'YAML.load_file("docker-compose.yml"); YAML.load_file("docker-compose.memory.yml"); puts "docker-compose.yml YAML ok"'

if command -v docker >/dev/null 2>&1; then
  MYSQL_ROOT_PASSWORD="${MYSQL_ROOT_PASSWORD:-validate-only}" MOBILE_ACCESS_PASSWORD="${MOBILE_ACCESS_PASSWORD:-validate-only-mobile-access-password}" docker compose config >/dev/null
  echo "docker compose config ok"
elif command -v docker-compose >/dev/null 2>&1; then
  MYSQL_ROOT_PASSWORD="${MYSQL_ROOT_PASSWORD:-validate-only}" MOBILE_ACCESS_PASSWORD="${MOBILE_ACCESS_PASSWORD:-validate-only-mobile-access-password}" docker-compose config >/dev/null
  echo "docker-compose config ok"
else
  echo "skip docker compose config: docker/docker-compose 未安装"
fi

if command -v caddy >/dev/null 2>&1; then
  SITE_ADDRESS="${SITE_ADDRESS:-:80}" caddy validate --config Caddyfile >/dev/null
  echo "Caddyfile ok"
else
  echo "skip Caddyfile validate: caddy 未安装"
fi
