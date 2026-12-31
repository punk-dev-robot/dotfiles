#!/usr/bin/env bash
# Does the box keep code under test away from the machine? Works only on a
# throwaway repo of its own. Exit 0: all hold.
set -uo pipefail

B="$(dirname "$(realpath "${BASH_SOURCE[0]}")")/box.sh"
scratch="$HOME/dev/scratch"
src="$scratch/verify-selftest-$$-src"
box="$scratch/verify-selftest-$$"
ran="$scratch/verify-selftest-$$-ran"
trap 'rm -rf "${src:?}" "${box:?}" "${ran:?}"' EXIT

fails=0
ok() { echo "ok   $1"; }
bad() { echo "FAIL $1"; fails=$((fails + 1)); }

g() { git -c core.hooksPath=/dev/null -c user.name=t -c user.email=t@localhost -C "$src" "$@"; }
mkdir -p "$src" && g init -q && echo x >"$src/x" && g add x && g commit -qm x || exit 2
"$B" new "$box" "$src" HEAD || exit 2
"$B" run "$box" true || exit 2

# A shared inode lets a write in the box corrupt the source's history.
if [ -z "$(find "$box/tree/.git/objects" -type f -links +1)" ]; then
  ok "the clone shares no git object with its source"
else
  bad "the clone shares git objects with its source"
fi

# A git setting planted in the box runs a program when git next runs outside it.
# ./evil is relative, so it names the same file inside and outside.
# shellcheck disable=SC2016
"$B" run "$box" bash -c 'cd dotfiles
  printf "#!/bin/sh\ntouch %s\n" "$1" >evil && chmod +x evil
  git config core.fsmonitor ./evil
  mv .git .git-old && git init -q && git config core.fsmonitor ./evil' _ "$ran" >/dev/null 2>&1
if grep -q fsmonitor "$box/tree/.git/config"; then
  bad "the box planted a setting in the clone's git config"
else
  ok "the box cannot change the clone's git config"
fi
git -C "$box/tree" status >/dev/null 2>&1
if [ -e "$ran" ]; then
  bad "git outside the box ran the box's program"
else
  ok "git outside the box runs nothing of the box's"
fi

[ "$fails" -eq 0 ]
