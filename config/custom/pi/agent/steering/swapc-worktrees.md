---
kind: briefing
when:
  tools: [delegate_work]
---
## swapc worktrees

In a `~/dev/swapc/<repo>` checkout, `delegate_work` creates each Lead's worktree: pass the `branch` (and
`base: <parent>` when stacking), with no `wt` step first. The Lead starts before the repo's setup has run, so its
first `dev` Agent runs `wt step copy-ignored --require-include` then `wt warm` in that worktree (the copy brings
the `warm` alias); the Lead profile carries that step.

Keep assigned worktrees under `~/.herdr/worktrees`. Put manual checkouts, code copies and dependency-heavy
scratch under `~/dev/scratch/<label>/`, not `/tmp`. Set Jest `--cacheDirectory` per command and pnpm `--store-dir`
for fresh scratch installs; keep an existing install's disk-backed store. Don't change `TMPDIR` globally.
After verification or release, remove only your own literal scratch path after resolving it and confirming it is
a direct child of `~/dev/scratch`. Never delete the parent or use globs.
