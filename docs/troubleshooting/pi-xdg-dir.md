# `~/.pi` keeps reappearing (pi config lives in `~/.config/pi`)

## Symptom

`~/.pi/` exists again (or config from `~/.config/pi/agent` is silently ignored) even though `.zshenv` exports `PI_CODING_AGENT_DIR=$XDG_CONFIG_HOME/pi/agent`.

## Cause

pi core honors `PI_CODING_AGENT_DIR` (`docs/environment-variables.md`), but many
extensions hardcode `homedir() + ".pi"`. Some **write** there (creating the dir),
others only **read** there (losing our config). Audit as of 2026-09-12 (KUB-80/KUB-95):

| Package | Path | R/W | Status |
|---|---|---|---|
| pi-extensible-workflows | `~/.pi/workflows` | W | fixed in fork, branch `xdg-pi-dir` |
| context-mode | `~/.pi/context-mode` | W | upstream issue drafted |
| pi-readseek | `~/.pi/readseek` | W | upstream issue drafted |
| @plannotator/pi-extension | `~/.pi/plannotator-review-status.json` | W | upstream issue drafted |
| @raquezha/noheadroom | `~/.pi/agent/headroom/settings.json` | R+W | upstream issue drafted |
| pi-skills-manager | `~/.pi/agent/skills` | R+W | upstream issue drafted |
| pine-of-glass | `~/.pi/agent/pi-{cachemire,contextimate,meantime,traceline}.json` | R | upstream issue drafted |
| @firstpick/pi-utils | `~/.pi/webui/settings.json` | R | env override `PI_WEBUI_SETTINGS_FILE` |
| pi-fancy-footer | `~/.pi/agent/auth.json` | R | cosmetic, upstream issue drafted |

Already env-aware (no action): pi-caveman, pi-web-access (via `XDG_CONFIG_HOME`),
@plannotator `config.ts`, pi-cymbal/pi-mcp-adapter (use pi's `CONFIG_DIR_NAME`),
pi-tool-display, pi-rtk-optimizer, pi-observational-memory, pi-advisor-flow, pi-claude-auth.

## Fix (current)

Stopgap: `~/.pi` is the real directory and `.dotter/post_deploy.sh` keeps
`~/.config/pi → ~/.pi` as a symlink, so every hardcoded `~/.pi` path and every
`PI_CODING_AGENT_DIR=$XDG_CONFIG_HOME/pi/agent` path resolve to the same tree.
dotter keeps deploying to `~/.config/pi/agent/…` through the link.

The link points this way because pi-herdsman >= 0.58 keeps account-wide Manager
authority at `<OS account home>/.pi/agent/pi-herdsman/account/…` and refuses any
symlink on that path (ADR 0049, `extension/supervision.ts` @ v0.58.4). It reads the
OS account home, so neither `HOME` nor `PI_CODING_AGENT_DIR` moves it.

**Do not make `~/.pi` a symlink again**, and keep the `~/.config/pi` link: the
`PI_CODING_AGENT_DIR` value in `.zshenv`, every dotter target and pi/Herdsman records
use `~/.config/pi/…` paths, and they resolve through it.

Back to a real `~/.config/pi` (preferred XDG layout) only if pi-herdsman lets the
account-wide Manager store live outside `~/.pi` (upstream issue drafted 2026-12-08;
see the E thread). Until then the alternative is dropping `~/.config/pi` entirely
(`PI_CODING_AGENT_DIR` unset, dotter targets moved to `~/.pi`).

If `~/.config/pi` is a *real directory* (link got clobbered), stop every pi
session, then merge and relink:

```sh
rsync -a ~/.config/pi/ ~/.pi/ && rm -rf ~/.config/pi && ln -s ~/.pi ~/.config/pi
```

## Re-audit

```sh
cd ~/.config/pi/agent/npm/node_modules
grep -rn 'homedir()[^;]*"\.pi"\|homedir()[^;]*\.pi/\|homePath("\.pi' --include=*.ts --include=*.mjs --include=*.js . \
  | grep -v '/dist/\|/test/\|\.test\.\|/node_modules/.*/node_modules/' | grep -v PI_CODING_AGENT_DIR
```

Anything listed is a candidate blocker for dropping the symlink. Issue drafts:
`docs/.scratch/pi-xdg-upstream-issues.md`, `docs/.scratch/context-mode-issue-xdg.md`.
