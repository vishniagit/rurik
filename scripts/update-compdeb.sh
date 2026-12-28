#!/usr/bin/env bash
# Run as the owner of the existing CompDeb installation. No force checkout or changes to .env.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p .data
exec 8>.data/compdeb-update.lock
flock -n 8 || { echo "Обновление уже выполняется" >&2; exit 1; }
[[ $(git branch --show-current) == main ]] || { echo "Нужна ветка main" >&2; exit 1; }
[[ -z $(git status --porcelain --untracked-files=normal) ]] || { echo "Есть локальные изменения, обновление остановлено" >&2; exit 1; }
[[ -f .env ]] || { echo "Нет настроек установленного Рюрика" >&2; exit 1; }
case "$(git remote get-url origin)" in
  https://github.com/vishniagit/rurik|https://github.com/vishniagit/rurik.git|git@github.com:vishniagit/rurik.git) ;;
  *) echo "Проверьте origin проекта" >&2; exit 1;;
esac
export GIT_TERMINAL_PROMPT=0
git fetch origin refs/heads/main
target=$(git rev-parse FETCH_HEAD)
if [[ -n ${1:-} ]]; then
  [[ $1 =~ ^[a-f0-9]{7,40}$ && $target == "$1"* ]] || { echo "В main уже другая версия" >&2; exit 1; }
fi
if [[ -f .data/initial-update-sha && $(cat .data/initial-update-sha) != "$target" ]]; then
  echo "main изменилась во время установки. Проверьте версию перед включением таймера." >&2
  exit 1
fi
git merge-base --is-ancestor HEAD "$target" || { echo "Ветки разошлись, требуется проверка" >&2; exit 1; }
# With an https APP_URL the app redirects every other Host, so local probes must name the configured one.
app_host() {
  local url
  url=$(sed -n 's/^APP_URL=//p' "$@" 2>/dev/null | tail -n 1 | tr -d "\"'\r")
  url=${url#*://}
  echo "${url%%/*}"
}
healthy() {
  local host
  host=$(app_host .env .env.production.local)
  systemctl --user is-active --quiet ryurik-app && systemctl --user is-active --quiet ryurik-worker &&
    [[ $(curl -sS --max-time 8 -o /dev/null -w '%{http_code}' -H "Host: ${host:-127.0.0.1:3000}" http://127.0.0.1:3000/login) == 200 ]]
}
if [[ $(cat .data/released-sha 2>/dev/null || true) == "$target" && $(git rev-parse HEAD) == "$target" ]]; then
  healthy || { echo "Текущая версия не отвечает. Проверьте службы и журнал, повторная установка не запущена." >&2; exit 1; }
  echo "Уже установлено $target"
  exit 0
fi
git merge --ff-only "$target"
pnpm install --frozen-lockfile
pnpm lint
pnpm typecheck
pnpm test
[[ $(git rev-parse HEAD) == "$target" ]] && git diff --quiet && git diff --cached --quiet || exit 1
pnpm release
healthy || { echo "Проверьте ryurik-app и ryurik-worker" >&2; exit 1; }
printf '%s\n' "$target" > .data/released-sha.new
mv .data/released-sha.new .data/released-sha
echo "Рюрик обновлён до $target"
