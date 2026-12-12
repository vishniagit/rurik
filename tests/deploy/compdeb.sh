#!/usr/bin/env bash
# Real local Git operations and both release scripts. No network, user services or production data.
set -euo pipefail
cd "$(dirname "$0")/../.."
d=$(mktemp -d)
trap 'rm -rf "$d"' EXIT
export HOME=$d XDG_CONFIG_HOME=$d/.config PATH=$d/bin:$PATH
export GIT_CONFIG_NOSYSTEM=1 GIT_AUTHOR_NAME=Test GIT_AUTHOR_EMAIL=test@example.org
export GIT_COMMITTER_NAME=Test GIT_COMMITTER_EMAIL=test@example.org
unset GIT_DIR GIT_INDEX_FILE GIT_WORK_TREE
mkdir -p "$d"/{bin,ryurik/scripts,ryurik/deploy/systemd}
cp scripts/{enable,update}-compdeb.sh "$d/ryurik/scripts"
cp deploy/systemd/ryurik-update.* "$d/ryurik/deploy/systemd/"
cat >"$d/bin/systemctl" <<'STUB'
#!/usr/bin/env bash
set -eu
case "$2" in
  start) bash scripts/update-compdeb.sh ;;
  enable) test -f .data/released-sha && touch "$HOME/timer" ;;
  is-active|is-enabled)
    if [[ $4 == ryurik-update.timer ]]; then test -f "$HOME/timer"
    else test ! -f "$HOME/unhealthy"; fi ;;
  daemon-reload|show-environment|list-timers) ;;
  *) exit 99 ;;
esac
STUB
cat >"$d/bin/pnpm" <<'STUB'
#!/usr/bin/env bash
echo "$*" >>"$HOME/calls"
[[ $1 != test || ! -e $HOME/fail-test ]]
STUB
printf '#!/bin/sh\necho 200\n' >"$d/bin/curl"
printf '#!/bin/sh\necho yes\n' >"$d/bin/loginctl"
printf '#!/bin/sh\nexit 0\n' >"$d/bin/journalctl"
chmod +x "$d"/bin/*
cd "$d/ryurik"
git init -q -b main
printf '.data/\n.env\n' >.gitignore
git add .
git commit -qm initial
git remote add origin https://github.com/vishniagit/rurik.git
git clone -q --bare . "$d/origin.git"
# Substitute just the transport. Keep the origin check, merge and history verification real.
export REAL_GIT=$(command -v git)
cat >"$d/bin/git" <<'STUB'
#!/usr/bin/env bash
if [[ $1 == fetch ]]; then exec "$REAL_GIT" fetch -q "$HOME/origin.git" refs/heads/main; fi
exec "$REAL_GIT" "$@"
STUB
chmod +x "$d/bin/git"
reject() { if bash "scripts/$1-compdeb.sh" >"$d/out" 2>&1; then echo "Unexpected success: $1"; exit 1; fi; }
reject enable
ln -s .gitignore .env
touch local-change
reject enable
rm local-change
touch "$d/fail-test"
reject enable
[[ ! -e $d/timer && ! -e .data/released-sha && ! -e .data/initial-update-sha ]]
rm "$d/fail-test"
bash scripts/enable-compdeb.sh
test -e "$d/timer"
bash scripts/enable-compdeb.sh
touch "$d/unhealthy"
reject update
rm "$d/unhealthy"
[[ $(grep -c ^release "$d/calls") == 1 ]]
git clone -q "$d/origin.git" "$d/source"
git -C "$d/source" commit --allow-empty -qm next
git -C "$d/source" push -q origin main
old=$(git rev-parse HEAD)
reject enable
[[ $(git rev-parse HEAD) == "$old" && ! -e .data/initial-update-sha ]]
bash scripts/update-compdeb.sh
[[ $(git rev-parse HEAD) == "$(git -C "$d/source" rev-parse HEAD)" ]]
[[ $(cat .data/released-sha) == "$(git rev-parse HEAD)" && $(grep -c ^release "$d/calls") == 2 ]]
echo "PASS — first release, guard checks, repeat and scheduled fast-forward"
