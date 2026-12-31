# Claude Code settings and Tessl skills

## Sub-features

- `claude`: `settings.json` (a template), hooks, permissions, skills.
- `tessl`: the global skill manifest and the `cock-` renaming.

## How to get to it (user POV)

`claude` in a terminal; `tessl install --global` or `upd`, then Pi or Claude
lists the skills.

## Driving it with box.sh and probe.mjs

Preconditions: both boxes rendered for the machine in question.

**Claude Code**

```bash
"$B" run "$S/after" jq -e . .config/claude/settings.json >/dev/null
"$B" run "$S/after" node /tmp/verify/probe.mjs out/claude --claude
```

`out/claude/summary.txt` (`"$B" run "$S/after" cat out/claude/summary.txt`) lists exit code, first-call size, tools, skills and the
start hooks with their exit codes; compare with `before`. For a hook on a tool,
run its command in the box and give it the JSON Claude would send on stdin, once
to pass and once to block. A permission rule: `claude -p` in the box cannot
prove what the user is asked; say so.

**Tessl** (the box needs no login; installing needs `--net`):

```bash
"$B" run --net "$S/after" bash -c 'cd ~ && "$(ls -d ~/.local/share/tessl/versions/tessl-* | tail -n 1)" install --global --yes'
"$B" run "$S/after" dotfiles/local/bin/tessl-cock-prefix      # the changed script: no --net
"$B" run "$S/after" bash -c 'ls ~/.agents/skills; grep -h "^name: cock-" ~/.agents/skills/*/SKILL.md; git -C ~/dotfiles status --short'
```

Every skill you added is listed (folders are `tessl__<name>`), none you removed,
and Matt Pocock's have `name: cock-...` in their `SKILL.md`. Then count what Pi now sees: [pi](pi.md) (after `pi-setup`, install
again, as `pi-setup` empties HOME). Read the text of a new or updated skill: it
is instructions that agents will follow.

## Gotchas

- Plugins from marketplaces are not installed in the box: plugin skills, hooks
  and MCP servers stay `Not proven`.
- A start hook that fails in the box with "No such file" may be written by a
  plugin at run time, or may be a real broken path. Compare with `before` and
  name it.
- Claude rewrites its own `settings.json`, so it is a template: the live copy
  can differ from the repo, and dotter then skips it.
- `--yes` is right for an install of pinned versions. Never for `tessl update`.
