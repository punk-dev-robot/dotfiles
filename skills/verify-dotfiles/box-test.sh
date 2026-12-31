#!/usr/bin/env bash
# Does the box keep code under test away from the machine? Works only on a
# throwaway repo of its own. Exit 0: all hold.
set -uo pipefail

B="$(dirname "$(realpath "${BASH_SOURCE[0]}")")/box.sh"
scratch="$HOME/dev/scratch"
src="$scratch/verify-selftest-$$-src"
box="$scratch/verify-selftest-$$"
ran="$scratch/verify-selftest-$$-ran"
port_file="$scratch/verify-selftest-$$-port"
listener=""
trap '[ -z "$listener" ] || kill "$listener"; rm -rf "${src:?}" "${box:?}" "${ran:?}" "${port_file:?}"' EXIT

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

# A --net box must not reach a service of this machine, at any of its addresses.
python3 -c 'import socket, sys
s = socket.socket(socket.AF_INET6)
s.setsockopt(socket.IPPROTO_IPV6, socket.IPV6_V6ONLY, 0)
s.bind(("::", 0))
s.listen(64)
open(sys.argv[1], "w").write(str(s.getsockname()[1]))
while True:
    s.accept()[0].close()' "$port_file" &
listener=$!
for _ in $(seq 50); do [ -s "$port_file" ] && break; sleep 0.1; done
[ -s "$port_file" ] || exit 2
mapfile -t addrs < <(printf '%s\n' 127.0.0.1 ::1; ip -o addr show scope global | awk '{ sub("/.*", "", $4); print $4 }')
# shellcheck disable=SC2016
reached="$("$B" run --net "$box" bash -c 'port=$1; shift
  for a in "$@"; do timeout 3 bash -c "exec 3<>/dev/tcp/$a/$port" 2>/dev/null && echo open; done
  echo "done"' _ "$(cat "$port_file")" "${addrs[@]}")" || exit 2
if [ "$reached" = "done" ]; then
  ok "a --net box reaches none of this machine's ${#addrs[@]} addresses"
else
  bad "a --net box reaches $(grep -c open <<<"$reached") of this machine's ${#addrs[@]} addresses"
fi

[ "$fails" -eq 0 ]
