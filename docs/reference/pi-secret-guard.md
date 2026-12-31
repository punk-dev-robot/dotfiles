# Pi secret guard

Stops agents from printing secrets by mistake. It does **not** stop an agent that
wants to get around it.

One file: [`config/custom/pi-secret-guard/index.ts`](../../config/custom/pi-secret-guard/index.ts).
Loaded by your own Pi and by every pi-herdsman agent on the PC. Not on the Mac,
not in the Gas City agents yet (own changes), not in Claude Code or Codex.

## What it does

- **Refuses before it runs** (bash, `read`, `grep`/`ffgrep`, context-mode tools):
  showing a `.env*` or `.envrc` file; `env`, `printenv`, `set`, `export -p`,
  `declare -x` dumps, and a process's environment (`/proc/*/environ`) unless
  `grep '^NAME'` narrows it to variables that are not secrets; `op read`, `op item get`, `op inject`, `op document get` that
  print; `echo`/`printf` of a variable named like a key, token, secret or
  password. The refusal names a command that shows only names, a length or a hash.
- **Lets through** `.env.example`/`.sample`/`.template`; output reduced to names, a
  count or a hash; `op` output into a variable, file or other command; `op run`;
  searching code for `process.env`; such commands as mere text.
- **Masks** in every tool's output: 1Password, Anthropic, OpenAI, GitHub, Slack
  and Logfire tokens, AWS access key ids (`AKIA…`) and private keys, as
  `[REDACTED:<kind>:<8 hex>]`, the same way pi-otel does (also when colour codes
  split them; the colours then go). The model and the session file get only the
  mask.
- **A mask never lands in a file**: `write`, `edit` or a command with a complete
  mask in its new text is refused. The rest of such a file can be edited.
- A folder-wide search cannot be refused beforehand: it runs, and lines from env
  files are withheld, by the file name in the output or because they repeat a
  `NAME=value` line of an env file below the searched folders. For that the guard
  reads those env files (in memory only). In a tree of more than 5,000 folders it
  says that it could not look at all of them.

## Your own Pi

- `!` and `!!` commands are never refused or masked.
- `/secret-guard off` switches it off for this session; the footer says so.
  `/secret-guard on` or `/reload` switches it on. Agents have no switch.
- `pi -ne` starts Pi without any extension.

## When it fails

- A check that crashes refuses that command, or withholds that output, and tells
  the agent to report it.
- A missing or broken installed file stops Pi at start, with the file's name.
  Running sessions go on.

## Install and update

Everyone loads an installed copy, `~/.config/pi/agent/secret-guard/index.ts`, not
the checkout, so an unfinished edit cannot stop an agent. A change counts after
merge, pull and install, then at each next start.

```bash
dotter deploy           # first time: the loader link and the helper definitions
secret-guard-install    # later: takes origin/main, loads it in Pi, then swaps it in
herdsman-defs-check
```

`post_deploy.sh` runs `secret-guard-install` on Linux. If the new file does not
load, the old copy stays and the script says so.

**First deploy:** `dotter deploy` links the loader before the copy is installed.
If that first install fails, your own Pi does not start: `pi -ne` does, and
`secret-guard-install` says why.

**Undo:** revert the change, `dotter deploy`. `dotter` removes the loader link and
the helper entries; `rm -r ~/.config/pi/agent/secret-guard` removes the copy.

## Counting

One Logfire record per refusal, mask and failure, through pi-otel (no pi-otel, no
record): `span_name = 'pi.secret_guard'` with `secret_guard.action`, `.rule`,
`.program`, `.agent_type` and `pi.session.id`. Never a command, file name or value.

```sql
SELECT date_trunc('day', start_timestamp) AS day, attributes->>'secret_guard.action' AS action,
       attributes->>'secret_guard.rule' AS rule, count(*)
FROM records WHERE span_name = 'pi.secret_guard'
GROUP BY 1, 2, 3 ORDER BY 1, 2, 3
```

## What it misses

- Plain passwords, and tokens of other services, read in a way the list misses:
  `bash -c`, `eval`, `ssh host '...'`, Python or Node, a copy of the file, a file
  name in a variable or a glob (`cat .e*`), `cp .env /dev/stdout`, `set -x`,
  process lists, container or cluster inspection.
- Encoded or reversed secrets; AWS secret access keys and temporary (`ASIA…`)
  ids; a token glued to a `_` or `-` before it.
- A search whose later steps rewrite the `=`, or a symlinked folder met on the
  way (not named).
- `grep '^PREFIX'` on `/proc/*/environ` also shows a secret variable that starts
  with that prefix.
- A search that prints only the values (`grep -o`, `cut -d= -f2`), or values of
  env files outside the searched folders without their file name; `git diff` or
  `git log -p` that shows a tracked env file without naming it; `diff -r`.
- Text that is not tool output: what you paste, mail put into a prompt.
- A value can show on your screen while a command still runs, and Pi's temporary
  file of a very long output is not masked.

## Tests

```bash
node --test config/custom/pi-secret-guard/test/*.test.mjs   # cases, and no drift from pi-otel
node config/custom/pi-secret-guard/test/real-pi.mjs         # the real Pi, a stand-in model, made-up secrets
```

`cases.json` holds what is refused and what is allowed: add a case there first.
The drift test fails when pi-otel changes how it recognises a secret: copy the
change into the guard.
