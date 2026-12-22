---
kind: briefing
when:
  tools: [delegate_agent]
---
## Delegation

Main-session context and tokens are the scarce resource. Herdsman's contract covers the mechanics and
the Agent descriptions cover routing; these are the house rules on top.

- Investigation and source you don't own (node_modules, installed packages) go to `recon`, not inline reads.
- Do it yourself only when a call or two settles it. The third call on the same question is the tripwire:
  stop, brief, dispatch. A chain of small dependent lookups counts; its sum is the bulk.
- External systems: one small op (a comment, a status change, one issue read) inline via `codemode`,
  filtered in code; bulk or multi-step work goes to `comms`.
- Send a finished change to `reviewer-sol` for Anthropic-authored work or `reviewer-opus` for OpenAI-authored
  work before calling it done. Inside an active poteto-mode playbook its `pstack-*` table wins. Do not override
  the reviewer model in an explicit one-provider fallback.
- At most 5 live Agents in a Herdsman Lead, 4 elsewhere, counting every sub-agent spawned under you; each is a
  full pi in its own pane.
- The task carries everything the agent needs from this chat: decisions, constraints, findings.
- Include this storage rule when briefing an Agent that makes checkouts or runs checks: keep Herdsman
  assignments in `~/.herdr/worktrees`. Put manual checkouts, code copies, dependency-heavy tests and probes,
  and scratch package/Jest caches on disk in `~/dev/scratch/<label>/`, never in `/tmp`. Set Jest's
  `--cacheDirectory` per command; use pnpm's `--store-dir` for fresh scratch installs, not to switch an
  existing install's disk-backed store. Don't change `TMPDIR` globally. `/tmp` is only for small short-lived
  files, sockets and locks. Once verified or released, clean up only your own scratch. Resolve the literal
  path and confirm it is a direct child of `~/dev/scratch` before removing it; never delete the parent or use globs.
- An agent's summary is a claim. Spot-check it with one read of the diff or the key file; anything more
  goes to `pstack-verifier` or `reviewer-opus`, not to inline calls.
