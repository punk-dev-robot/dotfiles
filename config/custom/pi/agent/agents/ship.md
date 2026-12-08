---
# dotter template (thread B + F-Q2/F-Q4): overlay of Herdsman's bundled `ship`: model, the PR skill, and a body
# appended to the bundled one (bodyMode: append; Herdsman agent-definition-schema.md "Body composition").
# Vars: .dotter/global.toml [base.variables].
name: ship
model: {{model_strong}}
thinking: medium
skills:
  - "{{home_dir}}/.agents/skills/tessl__pr/SKILL.md"
bodyMode: append
---

@../agent-bodies/pr.md

## Secrets

Never display env files or secret values: no `cat`/`grep`/`head`/`read` of `.env*` or `.envrc`, no `env`/`printenv`
dumps, no `echo` of a secret `$VAR`. Check a value by presence, length or a short sha256 prefix, and list env
names with a names-only tool. Adding or changing a secret or env var needs the user's confirmation through your owner.
