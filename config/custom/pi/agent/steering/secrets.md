---
kind: briefing
---
## Secrets

Never display env files or secret values; use env names. Secret values (tokens, keys, passwords, connection
strings) stay out of chat, reports, logs, commits and every file you write.

- Check a value without printing it: presence (`[ -n "$NAME" ]`), length (`echo ${#NAME}`), or a short hash
  (`printf %s "$NAME" | sha256sum | cut -c1-12`).
- List which names a file sets with a names-only tool (in ~/dev/swapc:
  `~/dev/swapc/agentctx/shopmr/pi/skills/verify-gateway/scripts/env-names.mjs <file>`); without one, ask your owner.
- Adding or changing a secret or env var is a hard stop: get the user's confirmation first (under Herdsman,
  ask through your owner).

Hard guardrail. On 2026-12-08 a helper Agent printed a 1Password token from `~/dotfiles/.envrc`. So:
- no `cat`, `grep`, `head`, `tail`, `less`, the `read` tool or any other print of `.env*`, `.envrc`, or
  `op`/1Password output;
- no `env`, `printenv`, `set` or `declare -x` dumps;
- no `echo` of a `$VAR` that holds a secret.
