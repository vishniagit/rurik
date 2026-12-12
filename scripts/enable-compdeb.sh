#!/usr/bin/env bash
# Run in the owner's session. The first release uses the same service as subsequent updates.
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."
fail() { echo "$*" >&2; exit 1; }
[[ . -ef "$HOME/ryurik" && -f .env ]] || fail "Запустите из установленного ~/ryurik с .env под владельцем служб"
[[ $(git branch --show-current) == main ]] || fail "Нужна ветка main"
[[ -z $(git status --porcelain --untracked-files=normal) ]] || fail "Сначала проверьте локальные изменения"
mkdir -p .data
exec 9>.data/enable-compdeb.lock
flock -n 9 || fail "Установка уже выполняется"
expected=$(git rev-parse HEAD)
unit_dir="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"
mkdir -p "$unit_dir"
for name in ryurik-update.service ryurik-update.timer; do
  file="$unit_dir/$name"
  if [[ -L $file || -e $file ]] && ! cmp -s "deploy/systemd/$name" "$file"; then
    fail "Сохранён локальный вариант $file. Сравните с deploy/systemd/$name перед установкой."
  fi
done
systemctl --user show-environment >/dev/null || fail "Нет доступа к пользовательскому systemd"
for name in ryurik-update.service ryurik-update.timer; do
  [[ -f $unit_dir/$name ]] || install -m 0644 "deploy/systemd/$name" "$unit_dir/$name"
done
systemctl --user daemon-reload
trap 'rm -f .data/initial-update-sha' EXIT
printf '%s\n' "$expected" >.data/initial-update-sha
echo "Проверка и выпуск $expected. Журнал в другом терминале — journalctl --user -fu ryurik-update.service"
if ! systemctl --user start ryurik-update.service; then
  journalctl --user -u ryurik-update.service -n 30 --no-pager >&2 || true
  fail "Выпуск не подтверждён. Состояние таймера не менялось."
fi
[[ $(cat .data/released-sha) == "$expected" ]] || fail "Нет подтверждения установки $expected"
rm -f .data/initial-update-sha
trap - EXIT
systemctl --user enable --now ryurik-update.timer
systemctl --user is-enabled --quiet ryurik-update.timer
systemctl --user is-active --quiet ryurik-update.timer
echo "Рюрик $expected установлен. Автообновление включено."
systemctl --user list-timers ryurik-update.timer --no-pager
if [[ $(loginctl show-user "$(id -un)" -p Linger --value 2>/dev/null || true) != yes ]]; then
  echo "Проверьте запуск без входа пользователя. Для постоянной работы выполните loginctl enable-linger $(id -un)"
fi
