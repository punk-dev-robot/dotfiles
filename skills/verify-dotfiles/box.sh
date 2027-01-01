#!/usr/bin/env bash
# A throwaway HOME for checking dotfiles changes (Linux, bubblewrap).
#
#   box.sh new <box> <tree> <ref>     clone <ref> of <tree> into <box>
#   box.sh run [--net] <box> <cmd...> run a command in the box
#   box.sh pi-setup <box>             render omarchy, then install Pi's packages and
#                                     pi-lsp's modules (needs the network)
#   box.sh render <box> <profile>     deploy omarchy|kubas-mac into an empty HOME,
#                                     list the result in <box>/render-<profile>/
#
# Inside the box HOME has the real path but is <box>/home, the clone is
# ~/dotfiles, the rest of /home, /run, /tmp, /var and /mnt is empty (/etc, /usr
# and /opt can be read), the environment is new, and there is no network unless
# --net: then the public internet over IPv4 through pasta, and nothing private:
# not this machine, its containers or VPN, or the LAN. Telemetry points nowhere.
# Once something has run in a box, its home and tree are untrusted: read and
# write them only through `run`, never with git or a redirect from outside.
set -euo pipefail

die() { echo "box: $*" >&2; exit 2; }

# <box> must be a folder of its own under ~/dev/scratch: new and render delete.
box_dir() {
  local d
  d="$(realpath -m -- "$1")"
  [[ "$d" == "$HOME"/dev/scratch/verify-* ]] || die "the box must be ~/dev/scratch/verify-<something>, not $d"
  echo "$d"
}

run() {
  local net=""
  [ "$1" != --net ] || { net=1; shift; }
  local d
  d="$(box_dir "$1")"
  shift
  [ -d "$d/tree" ] && [ ! -L "$d/tree" ] || die "no box at $d (run new first)"
  mkdir -p "$d/home"

  local node="$HOME/.local/share/mise/installs/node/26/bin"
  local args=(--die-with-parent --new-session --unshare-all --ro-bind / /
    --dev /dev --proc /proc --tmpfs /tmp --tmpfs /run --tmpfs /var
    --tmpfs /root --tmpfs /home
    --bind "$d/home" "$HOME" --bind "$d/tree" "$HOME/dotfiles"
    --ro-bind "$d/tree/.git" "$HOME/dotfiles/.git"
    --ro-bind "$(dirname "$(realpath "${BASH_SOURCE[0]}")")" /tmp/verify)
  local p
  for p in /mnt /media /srv; do
    [ ! -d "$p" ] || args+=(--tmpfs "$p")
  done
  # Programs only, read-only. Never a whole config or data folder.
  for p in /home/linuxbrew "$HOME/.local/share/mise/installs" "$HOME/.local/share/mise/shims" \
    "$HOME/.local/share/tessl/versions" ${GC_CITY:+"$GC_CITY/assets"}; do
    [ ! -e "$p" ] || args+=(--ro-bind "$p" "$p")
  done
  local wrap=()
  if [ -n "$net" ]; then
    # A network of its own (pasta): the host's loopback and Unix sockets are not
    # in it, and --share-net below shares this one, not the host's. The host's
    # other addresses would still be reachable, so nftables in that network
    # rejects the private ranges and every subnet of this machine. The box
    # cannot change those rules; if they do not load, nothing runs.
    { command -v pasta && command -v nft; } >/dev/null || die "--net needs pasta and nft"
    echo "nameserver 192.0.2.1" >"$d/resolv.conf"
    {
      echo "table ip box {"
      echo " chain out {"
      echo "  type filter hook output priority 0;"
      echo "  ip daddr { 10.0.0.0/8, 100.64.0.0/10, 169.254.0.0/16, 172.16.0.0/12, 192.168.0.0/16 } reject"
      ip -4 -o addr show scope global | awk '{ print "  ip daddr " $4 " reject" }'
      echo " }"
      echo "}"
    } >"$d/net.nft"
    # shellcheck disable=SC2016
    wrap=(pasta -q -4 --config-net --no-map-gw --dns-forward 192.0.2.1 -t none -u none -T none -U none --
      sh -c 'nft -f "$1" && shift && exec "$@"' box "$d/net.nft")
    args+=(--share-net --ro-bind "$d/resolv.conf" "$(readlink -m /etc/resolv.conf)")
  fi
  "${wrap[@]}" bwrap "${args[@]}" --clearenv \
    --setenv HOME "$HOME" --setenv USER "$(id -un)" \
    --setenv PATH "$node:$HOME/.local/bin:/usr/bin:/home/linuxbrew/.linuxbrew/bin" \
    --setenv TERM xterm-256color --setenv LANG C.UTF-8 --setenv XDG_RUNTIME_DIR /tmp \
    --setenv VERIFY_BOX 1 --setenv PI_SKIP_VERSION_CHECK 1 \
    --setenv OTEL_EXPORTER_OTLP_ENDPOINT http://127.0.0.1:9 \
    --chdir "$HOME" "$@"
}

new() {
  local d tree="$2" ref="$3"
  d="$(box_dir "$1")"
  rm -rf -- "$d"
  mkdir -p "$d/home"
  # No hardlinks: the box can write its clone, and must not reach the source's
  # objects. No hooks: the machine's own must not run on the tree under test.
  git -c core.hooksPath=/dev/null clone -q --no-hardlinks --no-checkout "$tree" "$d/tree"
  # A ref of <tree> (origin/main, HEAD, a branch) is resolved there, not in the clone.
  git -c core.hooksPath=/dev/null -C "$d/tree" checkout -q --detach "$(git -C "$tree" rev-parse --verify "$ref^{commit}")"
}

render() {
  local d profile="$2" out
  d="$(box_dir "$1")"
  case "$profile" in omarchy | kubas-mac) ;; *) die "no profile $profile" ;; esac
  out="$d/render-$profile"
  rm -rf -- "${d:?}/home" "${out:?}"
  mkdir -p "$d/home" "$out/rendered"
  # /etc targets go under ~/rootfs, as plain files of this user: nothing outside
  # the box is written and dotter never asks for sudo. The hooks call sudo,
  # systemctl and another repo: they are switched off. The ~/.pi folder and link
  # are what pre_deploy.sh would have made.
  # shellcheck disable=SC2016
  run "$d" bash -c '
    set -e
    sed -E "s#target = \"/etc/#target = \"~/rootfs/etc/#; s#, owner = \"root\"##" \
      ~/dotfiles/.dotter/global.toml >~/global.toml
    mkdir -p ~/.pi ~/.config && ln -s "$HOME/.pi" ~/.config/pi
    cd ~/dotfiles && dotter -y -v -g ~/global.toml -l ".dotter/$1.toml" \
      --cache-file ~/.dotter-out/cache.toml --cache-directory ~/.dotter-out/cache \
      --pre-deploy /nonexistent --post-deploy /nonexistent deploy' _ "$profile" >"$out/dotter.log" 2>&1 ||
    { tail -n 20 "$out/dotter.log" >&2; die "dotter failed, see $out/dotter.log"; }
  # dotter writes "[ WARN]", with a space. An empty HOME always has no cache.
  ! grep -E '\[ *(ERROR|WARN)\]' "$out/dotter.log" | grep -v 'Cache file not found' ||
    die "dotter warned or failed, see $out/dotter.log"

  (
    cd "$d/home"
    find . \( -path ./.dotter-out -o -path ./dotfiles -o -path ./global.toml -o -path ./.config/pi \) -prune \
      -o -type l -printf 'link %P -> %l\n' -o -type f -printf 'file %P\n' | LC_ALL=C sort
  ) >"$out/targets.txt"
  local f
  sed -n 's/^file //p' "$out/targets.txt" | while IFS= read -r f; do
    mkdir -p "$out/rendered/$(dirname "$f")"
    cp -- "$d/home/$f" "$out/rendered/$f"
  done
  echo "$out: $(grep -c '^link ' "$out/targets.txt") links, $(grep -c '^file ' "$out/targets.txt") rendered files"
}

pi_setup() {
  local d
  d="$(box_dir "$1")"
  render "$d" omarchy
  # `pi update` skips an npm package pinned to a version, and a later start without
  # network cannot install it: `pi install` does, and leaves settings.json as it is.
  # The loader in extensions/ stops Pi without the installed secret guard: put the
  # box's own version where secret-guard-install would.
  # shellcheck disable=SC2016
  run --net "$d" bash -c '
    set -e
    pi update --extensions
    pinned="$(jq -r ".packages[] | if type == \"object\" then .source else . end
      | select(test(\"^npm:@?[^@]+@\"))" ~/.pi/agent/settings.json)"
    for p in $pinned; do pi install "$p" </dev/null; done
    guard=~/dotfiles/config/custom/pi-secret-guard/index.ts
    [ ! -f "$guard" ] || install -D -m 644 "$guard" ~/.config/pi/agent/secret-guard/index.ts
    cd ~/dotfiles/config/custom/pi-lsp && npm ci --no-audit --no-fund'
}

cmd="${1:-}"
case "$cmd:$#" in
  new:4) new "$2" "$3" "$4" ;;
  render:3) render "$2" "$3" ;;
  pi-setup:2) pi_setup "$2" ;;
  run:*) [ $# -ge 3 ] || die "usage: run [--net] <box> <cmd...>"; shift; run "$@" ;;
  *) die "usage: new <box> <tree> <ref> | run [--net] <box> <cmd...> | render <box> <profile> | pi-setup <box>" ;;
esac
