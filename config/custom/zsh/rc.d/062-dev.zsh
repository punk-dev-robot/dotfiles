# node
export NPM_CONFIG_USERCONFIG=$XDG_CONFIG_HOME/npm/npmrc
if [[ -f "$NPM_CONFIG_USERCONFIG" ]]; then
  # zsh-native: $(<file) reads without forking; same result as grep _authToken | sed 's/.*=//'
  export NPM_TOKEN=${(F)${(M)${(f)"$(<$NPM_CONFIG_USERCONFIG)"}:#*_authToken*}##*=}
fi
# Set Node.js memory limit to 8GB for 64GB system
export NODE_OPTIONS="--max-old-space-size=8192"
path+=("./node_modules/.bin")
path+=("$HOME/.node_modules/bin")
path+=("$HOME/.yarn/bin")
path+=("$HOME/.npm-global/bin")
export PNPM_HOME="$HOME/.local/share/pnpm"  # pnpm reads this for global installs
path=("$PNPM_HOME/bin" $path)               # prepend: must win over per-version npm bins
znap eval pnpm 'pnpm completion zsh'

# docker
export DOCKER_CONFIG="$XDG_CONFIG_HOME/docker"
[[ -S "$XDG_CONFIG_HOME/colima/default/docker.sock" ]] && export DOCKER_HOST="unix://$XDG_CONFIG_HOME/colima/default/docker.sock"
export DOCKER_HIDE_LEGACY_COMMANDS=true
# rust
path+=("$HOME/.cargo/bin")

# go
export GOPATH=$HOME/go
export GOBIN=$GOPATH/bin
path+=("$GOBIN")

# python
znap eval hf 'command hf --show-completion'
znap eval uv 'uv generate-shell-completion zsh'

# lua5.1 is in /usr/local/bin
export LUAROCKS_CONFIG="$XDG_CONFIG_HOME/luarocks/config-5.4.lua"
# TODO: this clobbers PATH entries added earlier
# znap eval luarocks 'luarocks path'

# git
znap eval scmpuff 'scmpuff init -s --aliases=false'
alias gs='scmpuff status'
# znap fpath '_glab' 'glab completion -s zsh'  # not used at current company

# aws
export AWS_PAGER=""
complete -C aws_completer aws

# localstack
# throws errors
# znap fpath '_localstack' 'localstack completion zsh'
# znap eval localstack 'localstack completion zsh'

# ai
# CLAUDE_CONFIG_DIR and CODEX_HOME moved to .zshenv — must apply to non-interactive shells too
# znap eval thv 'thv completion zsh' 



# Added by Cupcake installer
export PATH="/Users/kuba.gaj/.cupcake/bin:$PATH"

# mise: cd-hook for real bin paths + mise.toml [env]; shims (.zshenv) cover non-interactive.
# Last PATH edit in rc.d on purpose: activation records $PATH, and its first precmd skips a
# second `mise hook-env` (~15 ms) only when $PATH is unchanged since then.
# Not `znap eval`: `mise activate` output embeds a snapshot of the current $PATH and
# __MISE_ORIG_PATH, so caching it replays a stale PATH (it also wiped the later
# cargo/go/cupcake entries once moved here).
znap eval "$(mise activate zsh)"


# repowise: never write editor-wiring files (.mcp.json, .claude/, .vscode/) — pi MCP config owns integration
export REPOWISE_SKIP_EDITOR_SETUP=1

znap eval "$(/home/linuxbrew/.linuxbrew/bin/brew shellenv zsh)"

# unalias git commit for gascity
unalias gc
