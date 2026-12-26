#!/bin/zsh
#
# This file, .zshenv, is the first file sourced by zsh for EACH shell, whether
# it's interactive or not.
# This includes non-interactive sub-shells!
# So, put as little in this file as possible, to avoid performance impact.
#

# Note: The shebang #!/bin/zsh is strictly necessary for executable scripts
# only, but without it, you might not always get correct syntax highlighting
# when viewing the code.

# Tell zsh where to look for our dotfiles.
# By default, Zsh will look for dotfiles in $HOME (and find this file), but
# once $ZDOTDIR is defined, it will start looking in that dir instead.
# ${X:=Y} specifies a default value Y to use for parameter X, if X has not been
# set or is null. This will actually create X, if necessary, and assign the
# value to it.
# To set a default value that is returned *without* setting X, use ${X:-Y}
# As in other shells, ~ expands to $HOME _at the beginning of a value only._

export XDG_CONFIG_HOME=$HOME/.config
export XDG_DATA_HOME=$HOME/.local/share
export XDG_CACHE_HOME=$HOME/.cache
export PI_CODING_AGENT_DIR=$XDG_CONFIG_HOME/pi/agent
# Must be here, not rc.d: Claude Code launched non-interactively (IDE, GUI, scripts)
# otherwise falls back to ~/.claude.json, a separate config with different MCP servers.
export CLAUDE_CONFIG_DIR=$XDG_CONFIG_HOME/claude
export CODEX_HOME=$XDG_CONFIG_HOME/codex
# pi-fff replaces built-in grep/find instead of adding ffgrep/fffind alongside them.
# Precedence is --fff-mode flag > PI_FFF_MODE > default(tools-and-ui); there is no
# persistent config key, so the env var is the only route that survives a new session.
export PI_FFF_MODE=override
# Extended prompt cache: Anthropic 1h, OpenAI 24h. In .zshenv so non-interactive pi gets it too.
export PI_CACHE_RETENTION=long
export ZDOTDIR=${XDG_CONFIG_HOME:=~/.config}/zsh

# Setting it here as I have some local scripts that need to be on a path for hyprland, like firefox workspaces
# $PATH and $path (and also $FPATH and $fpath, etc.) are "tied" to each other.
# Modifying one will also modify the other.
# Note that each value in an array is expanded separately. Thus, we can use ~
# for $HOME in each $path entry.
path=(
    ~/.local/bin
    ~/.local/share/mise/shims  # node etc. via mise; here (not rc.d) so ssh/scripts see it too; must beat homebrew node
    /opt/homebrew/bin
    /opt/homebrew/sbin
    $path
)

# Linuxbrew on PATH for non-interactive shells too. The only other place is the interactive
# `brew shellenv` in rc.d/062-dev.zsh, so processes that never start an interactive zsh (systemd
# user services like Gas City supervisor and beads-ui, cron, ssh commands) otherwise can't find
# bd and other brew tools. Appended (not prepended) so system tools and mise shims still win.
# typeset -U: nested shells inherit PATH that already has these, and 062-dev.zsh runs
# `brew shellenv` again later; without it each pass would add duplicates.
typeset -U path
path+=(
    /home/linuxbrew/.linuxbrew/bin
    /home/linuxbrew/.linuxbrew/sbin
)

# trash-cli is keg-only on macOS (conflicts with macos-trash/osx-trash formulas)
[[ "$OSTYPE" == darwin* ]] && path+=( /opt/homebrew/opt/trash-cli/bin )

if [ -f $ZDOTDIR/.zshenv.priv ]; then
  source $ZDOTDIR/.zshenv.priv
fi
