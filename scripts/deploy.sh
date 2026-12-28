#!/usr/bin/env bash
# Deploy Рюрик without breaking open pages: the new build goes into the idle slot (.next-a / .next-b) while the
# site keeps serving the current one; only the restart switches over (a few seconds).
# CompDeb starts a separate loopback-only director on :3082 before restarting the CRM.
# First release must work even when the update timer started an older update-compdeb.sh.
set -euo pipefail
cd "$(dirname "$0")/.."
umask 077
mkdir -p .data
exec 7>.data/deploy.lock
flock -n 7 || { echo "Выпуск уже выполняется" >&2; exit 1; }
current=$(grep -s '^NEXT_DIST_DIR=' .data/dist.env | cut -d= -f2 || true)
current=${current:-.next}
case "$current" in
  .next|.next-a|.next-b) ;;
  *) echo "Проверьте NEXT_DIST_DIR в .data/dist.env" >&2; exit 1 ;;
esac
next=.next-a
[ "$current" = ".next-a" ] && next=.next-b

director=0
unit=ryurik-director.service
unit_dir="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"
unit_file="$unit_dir/$unit"
was_active=0
was_enabled=0
installed=0
switched=0
restarting=0
previous=.data/dist.env.before-release
fail() { echo "✗ $*" >&2; exit 1; }
# With an https APP_URL the app redirects every other Host, so local probes must name the configured one.
app_host() {
  local url
  url=$(sed -n 's/^APP_URL=//p' "$@" 2>/dev/null | tail -n 1 | tr -d "\"'\r")
  url=${url#*://}
  echo "${url%%/*}"
}
if [[ . -ef "$HOME/ryurik" ]]; then
  # Never take ownership of an existing local service, drop-in or occupied port.
  systemctl --user show-environment >/dev/null
  if systemctl --user is-active --quiet "$unit"; then was_active=1; fi
  if systemctl --user is-enabled --quiet "$unit" 2>/dev/null; then was_enabled=1; fi
  if [[ -e .data/disable-director ]]; then
    [[ $was_active == 0 && $was_enabled == 0 ]] || fail "Сначала отключите службу $unit"
    echo "Кабинет отключён владельцем установки."
  else
    director=1
    fragment=$(systemctl --user show -p FragmentPath --value "$unit" 2>/dev/null || true)
    [[ -z "$fragment" || "$fragment" == "$unit_file" ]] || fail "Уже существует другая служба $unit"
    if [[ -L "$unit_file" || -e "$unit_file" ]]; then
      [[ ! -L "$unit_file" ]] && cmp -s "deploy/$unit" "$unit_file" ||
        fail "Сохранён локальный вариант $unit_file. Проверьте конфигурацию."
    fi
    if [[ $was_active == 0 ]]; then
      /usr/bin/node -e 'const s=require("node:net").createServer();s.on("error",()=>process.exit(1));s.listen(3082,"127.0.0.1",()=>s.close())' ||
        fail "Не удалось занять локальный порт 3082. Проверьте запущенные службы."
    fi
  fi
fi

stamp=$(date +%Y%m%d-%H%M)
echo "→ копия базы /srv/ryurik/backups/pre-deploy-$stamp.sql.gz"
docker exec ryurik-dev-postgres-1 pg_dump -U ryurik ryurik | gzip > "/srv/ryurik/backups/pre-deploy-$stamp.sql.gz"
echo "→ миграции"
pnpm -s db:migrate
echo "→ сборка в $next (сайт работает из $current)"
rm -rf "$next"
NEXT_DIST_DIR="$next" pnpm -s build --webpack

# Fail before the slot switch if the Webpack action manifest is incompatible.
if [[ $director == 1 ]]; then
  RURIK_SURFACE=director /usr/bin/node --input-type=module -e \
    'import {createPortalGate} from "./src/server/director/portal-gate.mjs";createPortalGate(process.argv[1])' "$next"
fi

rollback() {
  local rc=$?
  trap - EXIT INT TERM
  set +e
  if [[ $switched == 1 ]]; then
    echo "✗ Возвращаю слот $current. Миграции БД и код worker автоматически не откатываются." >&2
    if [[ -f "$previous" ]]; then mv "$previous" .data/dist.env; else rm -f .data/dist.env; fi
    if [[ $restarting == 1 ]]; then systemctl --user restart ryurik-app ryurik-worker; fi
    if [[ $director == 1 ]]; then
      if [[ $was_active == 1 ]]; then systemctl --user restart "$unit"; else systemctl --user stop "$unit"; fi
      if [[ $was_enabled == 0 ]]; then systemctl --user disable "$unit"; fi
    fi
  fi
  if [[ $installed == 1 ]] && cmp -s "deploy/$unit" "$unit_file"; then
    rm -f "$unit_file"
    systemctl --user daemon-reload
  fi
  exit "$rc"
}
trap rollback EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
if [[ $director == 1 ]]; then
  if [[ ! -f "$unit_file" ]]; then
    mkdir -p "$unit_dir"
    install -m 0644 "deploy/$unit" "$unit_file"
    installed=1
  fi
  systemctl --user daemon-reload
  [[ $(systemctl --user show -p FragmentPath --value "$unit") == "$unit_file" ]] ||
    fail "Не удалось проверить источник $unit"
  [[ -z $(systemctl --user show -p DropInPaths --value "$unit") ]] ||
    fail "У $unit есть дополнительные настройки. Проверьте их перед запуском."
fi

# Keep the exact previous slot configuration, including a legacy install with no dist.env.
rm -f "$previous"
if [[ -f .data/dist.env ]]; then cp .data/dist.env "$previous"; fi
# The previous build stays next to it: pages opened before the deploy still get their script chunks (server.mjs).
{ echo "NEXT_DIST_DIR=$next"; if [ -d "$current" ]; then echo "PREV_DIST_DIR=$current"; fi; } > .data/dist.env.new
mv .data/dist.env.new .data/dist.env
switched=1
director_ready() {
  local host
  host=$(app_host .data/director.env)
  systemctl --user is-active --quiet "$unit" &&
    curl --noproxy '*' -fsS --max-time 4 -H "Host: ${host:-127.0.0.1:3082}" http://127.0.0.1:3082/login 2>/dev/null | grep -F 'Кабинет руководителя' >/dev/null &&
    [[ $(curl --noproxy '*' -s --max-time 4 -o /dev/null -w '%{http_code}' http://127.0.0.1:3082/clients) == 404 ]]
}
if [[ $director == 1 ]]; then
  systemctl --user restart "$unit"
  ready=0
  for i in $(seq 1 30); do
    if director_ready; then ready=1; break; fi
    sleep 1
  done
  [[ $ready == 1 ]] || fail "Не подтверждены вход и изоляция кабинета. CRM не перезапускалась."
  echo "✓ кабинет руководителя на 127.0.0.1:3082, опрос Telegram отключён"
fi
echo "→ перезапуск"
restarting=1
crm_host=$(app_host .env .env.production.local)
systemctl --user restart ryurik-app ryurik-worker
for i in $(seq 1 30); do
  code=$(curl --noproxy '*' -s --max-time 4 -o /dev/null -w '%{http_code}' -H "Host: ${crm_host:-127.0.0.1:3000}" http://127.0.0.1:3000/login || true)
  if [[ "$code" == 200 ]] && systemctl --user is-active --quiet ryurik-app &&
      systemctl --user is-active --quiet ryurik-worker; then
    if [[ $director == 1 ]]; then
      director_ready || fail "Кабинет не отвечает после перезапуска"
      if [[ $was_enabled == 0 ]]; then systemctl --user enable "$unit"; fi
      systemctl --user is-enabled --quiet "$unit"
    fi
    trap - EXIT INT TERM
    rm -f "$previous"
    echo "✓ работает из $next"
    exit 0
  fi
  sleep 1
done
fail "Сайт или worker не прошёл проверку запуска"
