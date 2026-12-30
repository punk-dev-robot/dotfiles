#!/bin/zsh

if [[ ! -o interactive ]]; then
    echo "This script is meant to be run interactively, try \`upd\` instead"
    exit 1
fi

# Colors
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
CYAN='\033[0;36m'
BOLD='\033[1m'
RESET='\033[0m'

is_mac=false
[[ "$OSTYPE" == darwin* ]] && is_mac=true

# Counters
if $is_mac; then
    total_steps=12
else
    total_steps=10
fi
current_step=0
failed_steps=0

# Functions
print_header() {
    echo
    echo -e "${CYAN}╔══════════════════════════════════════════════════════════════════════════════╗${RESET}"
    echo -e "${CYAN}║${BOLD}                           System Update Manager                              ${CYAN}║${RESET}"
    echo -e "${CYAN}╚══════════════════════════════════════════════════════════════════════════════╝${RESET}"
    echo -e "${BLUE}                             $(date '+%Y-%m-%d %H:%M:%S')${RESET}"
    echo
}

print_section() {
    ((current_step++))
    echo
    echo -e "${BLUE}[$current_step/$total_steps]${RESET} ${BOLD}===== $1 =====${RESET}"
}

print_success() {
    echo -e "${GREEN}[✓]${RESET} $1"
}

print_error() {
    echo -e "${RED}[✗]${RESET} $1"
    ((failed_steps++))
}

print_info() {
    echo -e "${BLUE}[*]${RESET} $1"
}

print_separator() {
    echo -e "${CYAN}────────────────────────────────────────────────────────────────────────────────${RESET}"
}

# Start
print_header

if $is_mac; then
    # No brew env var silences tap DSL deprecation warnings (Homebrew/brew#22900);
    # filter only those lines from stderr, keep everything else.
    brew() {
        command brew "$@" 2> >(grep -vE "is deprecated!|Please report this issue to|/Library/Taps/.*\.rb:[0-9]+" >&2)
    }

    # Remove orphans
    print_section "Removing orphan packages"
    brew autoremove
    if [[ $? -eq 0 ]]; then
        print_success "Orphans removed"
    else
        print_error "Failed to remove some orphans"
    fi
    print_separator

    # Update system packages
    print_section "Updating Homebrew packages"
    export HOMEBREW_NO_ASK=1  # brew 6.0 made ask-mode default; keep upd non-interactive
    brew update && brew upgrade
    if [[ $? -eq 0 ]]; then
        print_success "Formulae updated"
    else
        print_error "Failed to update some formulae"
    fi
    brew upgrade --cask
    if [[ $? -eq 0 ]]; then
        print_success "Casks updated"
    else
        print_error "Failed to update some casks"
    fi
    brew cleanup
    print_separator

    # mise (node, terraform). omarchy-update does this on Linux.
    print_section "Updating mise tools"
    if MISE_MINIMUM_RELEASE_AGE=0 mise up; then
        print_success "mise tools updated"
    else
        print_error "Failed to update mise tools"
    fi
    print_separator

    # OS / App Store updates
    print_section "Checking OS and App Store updates"
    su_out=$(softwareupdate --list 2>&1)
    echo "$su_out"
    [[ "$su_out" != *"No new software available"* ]] \
        && print_info "Run 'softwareupdate --install --all' manually to apply (may restart)"
    if command -v mas >/dev/null 2>&1; then
        # list-only: mas upgrade surfaces account errors as blocking GUI dialogs (mas-cli/mas#46)
        mas outdated
        print_info "Run 'mas upgrade' or update via App Store manually"
    else
        print_info "mas not installed, skipping App Store updates"
    fi
    print_separator
fi

# Global node tools (shared)
print_section "Updating global node tools (pnpm)"
pnpm self-update  # pnpm manages its own binary; update -g deliberately skips @pnpm/exe
if [[ -f "$HOME/.config/pnpm/global-packages.txt" ]]; then
    grep -v '^#' "$HOME/.config/pnpm/global-packages.txt" | xargs -r pnpm add -g
fi
pnpm update -g
if [[ $? -eq 0 ]]; then
    print_success "Global node tools updated"
else
    print_error "Failed to update some global node tools"
fi
print_separator

# UV tools (shared)
print_section "Updating uv tools"
uv tool upgrade --all
if [[ $? -eq 0 ]]; then
    print_success "UV tools updated"
else
    print_info "UV tools update skipped or failed"
fi
print_separator

# Eget binaries (shared)
print_section "Updating eget binaries"
if command -v eget >/dev/null 2>&1; then
    eget --download-all
    if [[ $? -eq 0 ]]; then
        print_success "Eget binaries updated"
    else
        print_info "Some eget binaries failed to update"
    fi
else
    print_info "eget not installed, skipping"
fi
print_separator

# herdr (shared). brew (mac) / herdr-bin AUR (omarchy) own the binary and already updated it
# above; `herdr update` is only for self-installed copies (and refuses to run inside herdr).
print_section "Updating herdr"
herdr_bin=$(command -v herdr)
if [[ -z "$herdr_bin" ]]; then
    print_info "herdr not installed, skipping"
elif [[ "$herdr_bin" == /opt/homebrew/* ]] || pacman -Qo "$herdr_bin" >/dev/null 2>&1; then
    print_info "herdr owned by package manager — already updated"
elif herdr update; then
    print_success "herdr updated"
else
    print_error "Failed to update herdr (self-update must run outside herdr)"
fi
print_separator

# pi + extensions (shared). piewf is installed as local path packages from this checkout,
# so the pull IS its update; pi update --extensions only covers the npm: extensions.
print_section "Updating pi"
piewf_dir="$HOME/dev/oss/pi-extensible-workflows"
if [[ -d "$piewf_dir" ]]; then
    if [[ "$(git -C "$piewf_dir" branch --show-current)" != "main" ]]; then
        print_info "piewf on a feature branch — skipping pull"
    elif [[ -n "$(git -C "$piewf_dir" status --porcelain -uno)" ]]; then
        print_info "piewf checkout dirty (WIP) — skipping pull, update manually"
    else
        piewf_head=$(git -C "$piewf_dir" rev-parse HEAD)
        if git -C "$piewf_dir" pull --ff-only; then
            if [[ "$(git -C "$piewf_dir" rev-parse HEAD)" != "$piewf_head" ]]; then
                (cd "$piewf_dir" && npm ci) \
                    && print_success "piewf updated (pulled + deps)" \
                    || print_error "piewf npm ci failed"
            else
                print_info "piewf already up to date"
            fi
        else
            print_error "Failed to pull piewf"
        fi
    fi
fi
if command -v pi >/dev/null 2>&1; then
    pi update --extensions \
        && print_success "pi extensions updated" \
        || print_error "Failed to update pi extensions"
else
    print_info "pi not installed, skipping"
fi
print_separator

# znap packages (shared)
print_section "Updating znap packages"
znap pull
if [[ $? -eq 0 ]]; then
    print_success "Znap packages updated"
else
    print_error "Failed to update znap packages"
fi
print_separator

# tessl agent skills (shared). No --yes: with it a security check blocks every update and tessl
# still exits 0. Without it tessl asks what to take; the diff then shows what changed in the texts.
print_section "Updating agent skills (tessl)"
if ! command -v tessl >/dev/null 2>&1; then
    print_info "tessl not installed, skipping"
elif [[ ! -t 0 || ! -t 1 ]]; then
    print_info "no terminal to ask in, skipping tessl update"
else
    skills_tmp=$(mktemp -d)
    snapshot_skills() {
        local skill
        command mkdir "$1"
        for skill in "$HOME"/.agents/skills/tessl__*(N); do
            command cp -RL "$skill" "$1/"
        done
    }
    snapshot_skills "$skills_tmp/old"
    command cp -L "$HOME/.tessl/tessl.json" "$skills_tmp/tessl.json"
    print_info "Space ticks, a = all, Enter. A security warning asks once more. Esc takes nothing."
    # tessl exits 0 when it cannot read a source; only stderr says so, so keep a copy of it.
    (
        unsetopt multios # or zsh would send stdout into the pipe too, and tessl needs the terminal
        cd "$HOME" && tessl update --global 2>&1 >&3 | command tee "$skills_tmp/err" >&2
        exit $pipestatus[1]
    ) 3>&1
    tessl_status=$?
    snapshot_skills "$skills_tmp/new"
    (cd "$skills_tmp" && command diff -ruN old new)
    case $? in
        0) print_info "No skill text changed" ;;
        1) if read -q "?Keep these skill changes? [y/N] "; then
               echo
           else
               echo
               cat "$skills_tmp/tessl.json" >| "$HOME/.tessl/tessl.json" && (cd "$HOME" && tessl install --global --yes) \
                   || print_error "Could not go back, restore tessl.json in dotfiles, then tessl install --global --yes"
           fi ;;
        *) print_error "Could not compare skill texts" ;;
    esac
    if [[ $tessl_status -ne 0 ]]; then
        print_error "tessl update failed"
    elif command grep -q "Could not read" "$skills_tmp/err"; then
        print_error "tessl could not read some skill sources, those were not checked"
    else
        print_success "tessl update finished"
    fi
    \rm -rf "$skills_tmp"
    unfunction snapshot_skills
fi
print_separator

# Linux system update last: omarchy-update may prompt to reboot at the end
if ! $is_mac; then
    # omarchy-update: snapshot, keyring, pacman -Syu, migrations, AUR (-git via
    # `yay --devel --save`), mise up, orphans, reboot check. Direct `yay -Syu` is
    # blocked by omarchy's pacman guard hook.
    print_section "Omarchy update"
    if omarchy-update; then
        print_success "Omarchy updated"
    else
        print_error "omarchy-update failed (see /tmp/omarchy-update.log)"
    fi
    print_separator

    print_section "Updating firmware"
    if omarchy-update-firmware; then
        print_success "Firmware checked"
    else
        print_error "Firmware update failed"
    fi
    print_separator
fi

# Clear caches (last, so next shell re-evals against the updated world)
print_section "Clearing caches"
\rm -f "$XDG_CACHE_HOME"/zsh-snap/eval/* 2>/dev/null
print_info "Znap eval cache cleared"
if ! $is_mac; then
    \rm -f "$XDG_CACHE_HOME"/cliphist/db 2>/dev/null
    print_info "Cliphist cache cleared"
fi
print_separator

# Summary
echo
print_separator
echo
echo -e "${BOLD}===== Update Summary =====${RESET}"
if [[ $failed_steps -eq 0 ]]; then
    echo -e "${GREEN}[✓] All updates completed successfully!${RESET}"
else
    echo -e "${YELLOW}[!] Update completed with $failed_steps errors${RESET}"
fi
echo -e "${BLUE}$(date '+%Y-%m-%d %H:%M:%S')${RESET}"
echo
