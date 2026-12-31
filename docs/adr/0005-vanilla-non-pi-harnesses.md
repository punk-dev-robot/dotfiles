# Claude Code, codex and opencode run vanilla; pi is the only customised harness

pi is where the setup lives: skills, steering, MCP, hooks, global context. The other three harnesses
get none of it, so they behave as shipped and a skill or plugin never shows up somewhere it was not
meant to (2026-12-31).

What "vanilla" removes for each: plugins and marketplaces, skills, hooks, MCP servers, custom commands,
the status line and the global `AGENTS.md`/`CLAUDE.md`. Kept: settings that only change how the app
behaves (permissions, env, model, UI), each vendor's own built-ins (Codex's bundled OpenAI plugins and
their `node_repl` MCP, Codex system skills, Claude's synced built-in skills) and `secrets.env` (agentgateway
and shell aliases read it).

`~/.agents/skills` stays pi's folder, but codex and opencode read it on their own:
- opencode: `permission.skill = "deny"` in `config/shared/opencode/opencode.jsonc`.
- codex: one `[[skills.config]] enabled = false` entry per skill in `config/custom/codex/config.toml`.
  Codex 0.180 can't switch off a folder, and `skills.enabled = false` also drops its bundled plugin
  skills. A new skill in `~/.agents/skills` shows up in codex until it is added to the list.

Rejected: moving pi's skills out of `~/.agents/skills` (tessl, omarchy and other installers write there).

Exception: herdr's agent-state integration stays. It is installed live with
`herdr integration install claude|codex|opencode`; rerun it on a new host. Its lines in the two
templated files are kept in the repo templates (claude `hooks.SessionStart`, codex `features.hooks = true`),
because dotter refuses to deploy a template whose target was changed.

Consequences: project-level config in other repos (`.mcp.json`, `.codex/hooks.json`) still
applies there.
