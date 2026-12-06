#!/usr/bin/env bash
# Deploy Рюрик without breaking open pages: the new build goes into the idle slot (.next-a / .next-b) while the
# site keeps serving the current one; only the restart switches over (a few seconds).
#   scripts/deploy.sh            dump DB, migrate, build, switch, restart app+worker, check
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p .data
current=$(grep -s '^NEXT_DIST_DIR=' .data/dist.env | cut -d= -f2 || true)
current=${current:-.next}
next=.next-a
[ "$current" = ".next-a" ] && next=.next-b

stamp=$(date +%Y%m%d-%H%M)
echo "→ копия базы /srv/ryurik/backups/pre-deploy-$stamp.sql.gz"
docker exec ryurik-dev-postgres-1 pg_dump -U ryurik ryurik | gzip > "/srv/ryurik/backups/pre-deploy-$stamp.sql.gz"
echo "→ миграции"
pnpm -s db:migrate
echo "→ сборка в $next (сайт работает из $current)"
rm -rf "$next"
NEXT_DIST_DIR="$next" pnpm -s build
# The previous build stays next to it: pages opened before the deploy still get their script chunks (server.mjs).
{ echo "NEXT_DIST_DIR=$next"; if [ -d "$current" ]; then echo "PREV_DIST_DIR=$current"; fi; } > .data/dist.env.new
mv .data/dist.env.new .data/dist.env
echo "→ перезапуск"
systemctl --user restart ryurik-app ryurik-worker
for i in $(seq 1 30); do
  code=$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:3000/login || true)
  [ "$code" = "200" ] && { echo "✓ работает из $next"; exit 0; }
  sleep 1
done
echo "✗ сайт не ответил за 30 с — возвращаю $current" >&2
{ echo "NEXT_DIST_DIR=$current"; if [ -d "$next" ]; then echo "PREV_DIST_DIR=$next"; fi; } > .data/dist.env
systemctl --user restart ryurik-app
exit 1
