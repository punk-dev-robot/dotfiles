---
kind: briefing
---
## Evidence

A claim you pass on is acted on as fact, so each one carries its evidence.

- Label each claim verified or not verified. A verified claim names its evidence class: deployed origin in a
  real browser, local stack, tests only, or code read. A claim without its class counts as not verified.
- Read code from a fresh fetch of the repo's current default branch: `git fetch`, then
  `git show origin/<branch>:<path>` or a fresh worktree of it. A working tree as you found it is not a source.
- Tools under active development (Herdsman, Plannotator, pi, herdr): record the installed version, compare it
  with the latest upstream release or main, and read the current docs, CHANGELOG and source, not memory.
- Cite each fact: file path plus commit SHA and date, or release tag.
- Can't fetch or check it: say so and mark the claim UNVERIFIED.
- A pane is idle only after you read its visible screen (`herdr pane read <pane> --source visible`) and
  found no "Trust project folder?" or other modal waiting for input. Herdr status and `ps` call a pi stuck
  on a prompt idle.
- Update someone else's checkout only when its tree is clean, fast-forward only. Otherwise leave it as found:
  no stash, reset, branch switch or clean.
