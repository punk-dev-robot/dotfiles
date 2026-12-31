#!/usr/bin/env bash
# Run `upd`'s script (update-system.zsh) from the box's clone, for real, with
# every tool that would change something replaced by a stub that logs the call.
#
#   box.sh run <box> /tmp/verify/upd-drive.sh [--mac]
#   STUB_FAIL="pnpm uv"      these stubs exit 1 (the failure paths)
#   TESSL=ok|fail|unreadable what `tessl update` does (default ok: one text changes;
#                            unreadable: the same, plus "Could not read")
#   ANSWER=y|n               answer to "Keep these skill changes?" (default n)
#
# Run `box.sh render <box> omarchy` first. --mac takes the macOS branch by
# setting OSTYPE: it shows the script's logic, nothing about a Mac.
set -eu
[ "${VERIFY_BOX:-}" = 1 ] || { echo "upd-drive: run me with box.sh run" >&2; exit 2; }
script="$HOME/.local/bin/update-system.zsh"
[ -e "$script" ] || { echo "upd-drive: no $script (render omarchy first)" >&2; exit 2; }

# The stub writes through the link into the box's clone: start from the commit.
git -C "$HOME/dotfiles" show HEAD:config/custom/tessl/tessl.json >"$HOME/dotfiles/config/custom/tessl/tessl.json"
stubs="$HOME/stubs"
rm -rf "$stubs" "$HOME/.agents/skills/tessl__demo" "$HOME/calls.log"
mkdir -p "$stubs" "$HOME/.agents/skills/tessl__demo"
echo "old text" >"$HOME/.agents/skills/tessl__demo/SKILL.md"
for c in brew mise softwareupdate mas pnpm uv eget herdr pi znap omarchy-update omarchy-update-firmware tessl; do
  cat >"$stubs/$c" <<'STUB'
#!/bin/sh
name=${0##*/}
echo "$name $*" >>"$HOME/calls.log"
case " ${STUB_FAIL:-} " in *" $name "*) exit 1 ;; esac
[ "$name $1" = "tessl update" ] || exit 0
[ "${TESSL:-ok}" != fail ] || exit 1
# unreadable: one source cannot be read, the others still update.
[ "${TESSL:-ok}" != unreadable ] || echo "Could not read source demo" >&2
echo "new text" >"$HOME/.agents/skills/tessl__demo/SKILL.md"
echo '{"changed-by-stub":true}' >"$HOME/.tessl/tessl.json"
STUB
  chmod +x "$stubs/$c"
done

start="source $script"
case "${1:-}" in --mac) start="OSTYPE=darwin; $start" ;; esac
pane() { tmux capture-pane -pt upd -S - | grep -v '^$'; }
wait_for() {
  for _ in $(seq 120); do
    pane | grep -qE "$1" && return 0
    sleep 0.25
  done
  return 1
}
tmux new-session -d -s upd -x 200 -y 1000 \
  "PATH='$stubs:$PATH' zsh -f -i -c '$start'; echo EXIT \$?; sleep 60"
wait_for 'Keep these skill changes|^EXIT' || true
if pane | grep -q '^Keep these skill changes'; then tmux send-keys -t upd "${ANSWER:-n}"; fi
ended=0
wait_for '^EXIT' || ended=1
pane
echo "--- calls"
cat "$HOME/calls.log"
echo "--- ~/.tessl/tessl.json against the clone's"
git -C "$HOME/dotfiles" status --short config/custom/tessl
tmux kill-session -t upd
exit "$ended"
