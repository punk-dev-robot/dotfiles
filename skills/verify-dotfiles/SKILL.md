---
name: verify-dotfiles
description: "Prove that a change to this dotfiles repo works before handing it on: dotter mappings and templates, shell and scripts, Pi settings and extensions, Claude Code settings, Tessl skills, pinned packages such as pi-otel, desktop and system files. Everything runs in a throwaway HOME, never on the live setup. Only for this repo."
---

# Verify a dotfiles change

This repo is a live configuration. The owner's `~/dotfiles` is a checkout of it,
and most deployed files are symlinks into that checkout: a merged change acts
there as soon as it is pulled. So prove it in **the box**, a bubblewrap sandbox
with an empty HOME ([box.sh](box.sh), Linux only; `--net` also needs `pasta` and `nft`), before it gets there.

## Never

- Never run `dotter`, `upd`, `pi`, `claude`, `tessl`, a hook or a changed script
  outside the box. Not even `dotter -d`: with `-f` it writes.
- Never edit, pull, commit or switch branches in `~/dotfiles` or
  `~/dev/dotfiles`. Work in your own worktree from `origin/main`.
- Never read or print `.env*`, `.envrc`, `op` output, a token or the
  environment. The box sees no HOME, `/run`, `/var` or `/mnt` of this machine,
  only the system (`/etc`, `/usr`, `/opt`); keep it that way (no extra `--bind`).
- **A box that has run something is untrusted.** Outside it, never run git in
  its `home/` or `tree/`, never redirect or copy into them, never read through
  them: a planted git setting or link would act on the live machine. Use
  `box.sh run` for all of it (feed files on stdin). `render-*/` lists are yours.
- Never send telemetry to Logfire or any real backend, and never give the box a
  real credential. Keys and tokens for a check are made up inside the box.
- `--net` is for installing only. With it the box reaches the public internet
  over IPv4 (IPv6 is off in it; nothing of this machine, its containers, VPN or LAN), and install scripts of
  packages and of the change run with it: never drive a session or the changed
  code with `--net`.
- The repo is public: no internal names, addresses or local paths of others in
  files, evidence you publish, or the pull request.

## Launch

Commit first: the box checks what is committed. Every command runs in a new
shell, so start each with these, ended by `;`:

```bash
W=<your worktree>; BEAD=<work bead or branch name>
S=~/dev/scratch/verify-"${BEAD:?}"                     # all boxes of this check
B="${W:?}"/skills/verify-dotfiles/box.sh
BASE=$(git -C "$W" merge-base origin/main HEAD)
```

Two boxes, without and with the change:

```bash
"$B" new "$S/before" "$W" "$BASE"
"$B" new "$S/after"  "$W" HEAD
```

`box.sh` and its helpers come from your worktree (the box shows them at
`/tmp/verify`); the files under test are the clone at `~/dotfiles` in the box.
Its files can be changed there, its `.git` cannot: undo a trial break with
`git -C ~/dotfiles show HEAD:<file> > ~/dotfiles/<file>`.
If `origin/main` has no `skills/verify-dotfiles` yet, use the branch that adds it.

## Doctor

```bash
"$W"/skills/verify-dotfiles/box-test.sh             # the box still holds
git -C "${W:?}" status --porcelain                  # empty
git -C "$W" log --oneline "${BASE:?}"..HEAD         # your commits only
"$B" run "${S:?}/after" bash -c 'ls ~; git -C ~/dotfiles log --oneline -1; getent hosts github.com || echo "no network: good"'
```

`ls ~` shows only what the box made (`dotfiles`, `dev`, rendered files).

## Drive

1. Always [dotter](features/dotter.md): what the change would deploy.
2. Then the page of each thing you changed, from the
   [map](features/README.md). No page fits: run the real file in the box,
   success and failure, and add the page.
3. See the check fail without the change (the `before` box), and pass with it.
   A check you never saw fail proves nothing.

If a check finds a fault, fix it, commit, make the box again (`new`) and rerun.
Never undo a trial break with git in your worktree; break things in the box.

## When a change takes effect

Say which of these the change needs. Nothing here is done by you.

| Changed | Acts after |
| --- | --- |
| a symlinked file (most scripts and configs) | the owner pulls `~/dotfiles` |
| a `type = "template"` file, or a new mapping | `dotter deploy` on each machine |
| Pi settings, extensions, steering | a new session or `/reload`; city agents at their next start |
| a pinned Pi package | git pin: pull, `pi update --extensions`, new session. npm pin (`npm:x@1.2.3`): pull, new session, which installs it; `pi update` skips it |
| `tessl.json` | `tessl install --global`, then `tessl-cock-prefix` |
| zsh files | a new shell; `.zshenv` also new services after re-login |
| `environment.d` | re-login |
| systemd user units | deploy, `systemctl --user daemon-reload`, restart or enable (`post_deploy.sh` enables only those it lists) |
| `etc/`, `system/` | deploy with sudo by the owner, then reload, restart or reboot |

## Evidence

Note on the work bead: each command, its exit code, the lines that show the
result (before and after), and the guide's version
(`git -C "$W" rev-parse --short HEAD:skills/verify-dotfiles`). In a Gas City
workspace save and publish it with `"$GC_CITY"/assets/scripts/proof.sh`, in the
form the city's own verification skill gives (`evidence.md`).

No proof alone: exit 0 with errors in the output, a stub (it proves your logic,
not the real tool), "it parses", reading the code, or a check you skipped.
State what stays open as `Not proven: <what>, <why>`. These always stay open
unless you did more than the box can:

- anything on macOS: only the `kubas-mac` render is checked;
- the desktop as it looks and behaves (Hyprland, shell, keys, fonts, audio);
- hardware, mounts, timers firing, anything that needs sudo or a reboot;
- `.dotter/local.toml` values and `.dotter/cache.toml` state on real machines;
- files an app has rewritten on the live machine (dotter then skips them);
- real models, accounts, MCP servers and telemetry backends;
- package versions already installed there (the box installs today's).

## Cleanup

`rm -rf ~/dev/scratch/verify-"${BEAD:?}"`. Nothing else was started: processes
in the box die with it. Evidence is in the bead's notes, so copy the lines
there before you delete.

## Helpers

- [box-test.sh](box-test.sh): proves on a throwaway repo that a box cannot reach
  the source's git objects, plant a git setting in its clone, or reach this
  machine's services with `--net`. Run it after any change to `box.sh`.
- [box.sh](box.sh): `new <box> <tree> <ref>`, `run [--net] <box> <cmd...>`,
  `render <box> omarchy|kubas-mac`, `pi-setup <box>`. Boxes are
  `~/dev/scratch/verify-*` only. `render` empties the box's HOME.
- [probe.mjs](probe.mjs): a stand-in model and telemetry receiver for Pi and
  Claude Code ([pi](features/pi.md)).
- [upd-drive.sh](upd-drive.sh): runs `upd`'s script with stubbed tools
  ([scripts](features/scripts.md)).
