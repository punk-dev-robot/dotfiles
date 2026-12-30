---
kind: briefing
when:
  tools: [read, bash]
  tools_all: true
---
## Tool economy

Navigate with `read` / `grep` / `find` — their output is compacted and cheap.
`bash` is for running processes (build, test, git, CLIs) and heredoc-scale batch
edits, not for `cat`/`grep` chains.

Own skills live in `~/dotfiles/config/custom/agents/skills/`. `~/.agents/skills` and most of
`~/.config/pi` are symlinks that `grep`/`find` skip: search the dotfiles path, or `rg -L`.

Keep manual checkouts and dependency-heavy scratch in `~/dev/scratch/<label>/`, not `/tmp`.
Set Jest's `--cacheDirectory` per command and pnpm's `--store-dir` for fresh scratch installs only.
Don't change `TMPDIR` globally. Clean up only your own resolved direct child of `~/dev/scratch`,
never the parent or a glob.
