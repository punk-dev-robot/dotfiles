# Shell and scripts

Run the changed path for real in the box, and make it fail.

## Sub-features

- `tool`: a script in `local/bin/`.
- `upd`: the `upd` alias, `local/bin/update-system.zsh`.
- `shell`: zsh startup files, functions, aliases.
- `hook`: git hooks, `.dotter/pre_deploy.sh`, `post_deploy.sh`.

## How to get to it (user POV)

A command typed in a terminal, a new shell, `git commit`, `dotter deploy`.

## Driving it with box.sh

Preconditions: `"$B" render "$S/after" omarchy` (and `before`), so that
`~/.local/bin` and the config links exist.

- **A tool:** call it in the box by the name a user types. Put stubs that log
  their arguments first in `PATH` for every program that would change something;
  put the driver in with `"$B" run "$S/after" bash -c 'cat >drive.sh' <<'EOF'`
  and run `"$B" run "$S/after" bash drive.sh`. Make each step it relies on fail once
  (stub `exit 1`, missing file, no network) and check exit code, message and
  what was left behind. A script with a test: `tests/url-open.test.sh`, run as
  `"$B" run "$S/after" bash dotfiles/tests/url-open.test.sh`.
- **upd:** [upd-drive.sh](../upd-drive.sh) runs the whole script in a real
  terminal (tmux) with every updating tool stubbed:

  ```bash
  "$B" run "$S/after" /tmp/verify/upd-drive.sh                  # all good, answers n
  "$B" run "$S/after" env TESSL=fail STUB_FAIL="pnpm uv" /tmp/verify/upd-drive.sh
  "$B" run "$S/after" env TESSL=unreadable ANSWER=y /tmp/verify/upd-drive.sh
  "$B" run "$S/after" /tmp/verify/upd-drive.sh --mac            # the macOS branch
  ```

  Run each line in `before` too. Read the step lines (`[✓]`, `[✗]`, the summary's error count), the calls, and
  whether `tessl.json` was put back. Every failure you asked for must show as
  `[✗]` where the script counts it. The script ends 0 even with errors.
- **A new external command in `upd`:** add it to the stubs in `upd-drive.sh`,
  or its step runs the real program or fails with "command not found".
- **zsh files:** `"$B" run "$S/after" zsh -n <file>` is only a first look. Start
  a shell and use what changed: `zsh -i -c '<command>'` in the box. The first
  start clones plugins, so `--net` once, then run without it and compare the
  errors with the `before` box.
- **mise in a new shell** (after any zsh change): shims keep tools running when
  activation is lost, so nothing else shows it. Both lines must say `1`, not
  `LOST` (the cd hook and `[env]` of `mise.toml`):

  ```bash
  "$B" run "$S/after" bash -c 'mkdir -p m && printf "[env]\nVERIFY_MISE=1\n" >m/mise.toml
    for f in -ic -ilc; do MISE_TRUSTED_CONFIG_PATHS=$HOME/m zsh $f \
      "cd ~/m; echo mise \$0 $f: \${VERIFY_MISE:-LOST}"; done'
  ```
- **git hooks:** in the box, `git init` a scratch repo, set `core.hooksPath` to
  `~/.config/git/hooks`, commit and merge.
- **dotter hooks:** run the hook in the box with stubs for `sudo`, `systemctl`
  and `omarchy-shell`, on an empty HOME and again on the result.

## Gotchas

- `zsh-snap/eval/*: no matches found` in `upd-drive` comes from the empty cache.
- A stub proves what the script does with the tool, not what the tool does: that
  is `Not proven`.
- `shellcheck` and `bash -n` are welcome and are not proof.
- `post_deploy.sh` warns `secret guard not installed` when the box's clone has no
  `origin/main` (that is your worktree's local `main`): not your change.
- The box has no user systemd, no D-Bus, no compositor and no `sudo`.
