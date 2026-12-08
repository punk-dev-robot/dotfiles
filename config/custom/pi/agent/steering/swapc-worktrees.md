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
