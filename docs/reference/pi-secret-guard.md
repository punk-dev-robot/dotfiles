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
- **Also refuses:**
  - `gh auth token` when its output is shown. Captured is fine:
    `GH_TOKEN="$(gh auth token --user x)" gh pr view 1`, `X=$(gh auth token)`,
    `>/dev/null`, a pipe into a program that uses it;
  - `gh auth status --show-token` (`-t`), captured or not;
  - a shell trace (`set -x`, `set -o xtrace`, `bash -x`, `sh -x`) in a command
    that also uses a secret anywhere: a variable named like one (`$X` or `X=...`),
    `gh auth token`, `op`, an env file or a login file. Also when the trace goes
    into a file, or is switched off before the secret: use two commands;
  - showing Pi's login files: `auth.json` in Pi's folder, with no folder or behind
    a variable, `multiprovider-auth.json`, `pi-multi-account-proxy-oauth.json`, and
    parked copies (`.off`, `.bak`). `jq` may show names, types, dates and labels:
    `jq keys`, `jq 'map_values({type, expires})'`. An `auth.json` in another named
    folder is not one of them.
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
- A folder-wide search cannot be refused beforehand: `grep -r`, `rg`,
  `git grep`, `find`/`xargs` with a grep, a grep over a glob or a variable, and
  the `grep`/`ffgrep` tools. It runs, and two kinds of line are withheld from its
  output, with a note that the `read` tool shows the file:
  - lines under an env file's name (but see the next two limits);
  - `NAME=value` lines (upper-case name) that look like a secret, from any file:
    the name holds `KEY`, `TOKEN`, `SECRET`, `PASS`, `AUTH`, `CRED`, `DSN` or
    `PRIVATE`, or ends in `PW` or `_PWD`, or the value is a URL with a password.
    The name must start the line, or follow only `# `, `ENV `, `local `,
    `declare -x ` or `export `. A value that is only `$NAME` or `${NAME}` is
    shown.

  Two limits. A context line of `grep` without `-n` (`-A`, `-B`, `-C`:
  `./.env-LOGIN=x`) is not tied to its file, so it counts like a line of any
  file: an innocent name, or a value shaped like `$word`, is shown, even when it
  is a real password. In `rg --json` output only secret-like lines are withheld,
  whichever file they come from, and only `export ` may stand before the name:
  `# NAME=`, `local NAME=` and the others are shown.

  The guard reads no file for this. The whole output of such a command is
  filtered, also what its other commands print.
- A command with `case`, `[[ ]]`, `(( ))` or something left open is also checked
  piece by piece, quoted or not. So text such as `; env` inside a string of such
  a command can be refused.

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

First install, in this order:

```bash
# 1. merge the change, then:
git -C ~/dotfiles pull
~/dotfiles/local/bin/secret-guard-install   # must say "installed" or "already current"
dotter deploy                               # the loader link and the helper definitions
herdsman-defs-check                         # then start a new pi; `cat .env` must be refused
```

Do not deploy before the install says so: the loader that `dotter deploy` links
stops your own Pi while there is no installed copy. `pi -ne` still starts, and
`secret-guard-install` says why.

Later changes: merge and pull, then `secret-guard-install` (`post_deploy.sh` also
runs it on Linux). If the new file does not load, the old copy stays and the
script says so.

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
  name in a variable or a glob (`cat .e*`), `cp .env /dev/stdout`, a
  script that switches `set -x` on itself, process lists, container or cluster inspection.
- Pi's login files read by Python or Node, or found by a folder-wide search.
  Anthropic tokens are masked then, the Codex ones are not. Codex's and Claude
  Code's own login files are not covered.
- Encoded or reversed secrets; AWS secret access keys and temporary (`ASIA…`)
  ids; a token glued to a `_` or `-` before it.
- **A folder search that hides file names (`-h`, `cut` and the like) can still
  show a password under an innocent name such as `LOGIN=`.** Also under a
  lower-case name (`password=`), or in another form (`name: value`, JSON).
- In a search's output: **a list item such as `- DB_PASSWORD=x` in a compose
  file**, a `NAME=value` after anything else than the words listed above
  (`readonly NAME=value`, `docker run -e NAME=value`), or after a path with a
  space but no `/`; and a password that looks like a reference (`$word`).
- A quoted string holding `[[ ` right after `(`, `;`, `&`, `|`, `!`, a new line,
  `if`, `elif`, `while`, `until`, `then` or `do`, and later `]]`, can hide the
  command between them: `echo '; [[ ' && env && echo ' ]]'` is allowed.
- The other way round, `[[ $m =~ (dev|env) ]]` right after `{`, `else` or a
  `case` pattern is refused although it prints nothing.
- A search whose later steps rewrite the `=`, or that prints only the values
  (`grep -o`, `cut -d= -f2`).
- A loop that reads an env file through a redirect and prints it
  (`while read -r l; do echo "$l"; done < .env`).
- What a search wrote into a file and a later command shows.
- A search inside `bash -c`, or by a program that is not `grep`, `rg`, `ag` or
  `git grep`.
- `grep '^PREFIX'` on `/proc/*/environ` also shows a secret variable that starts
  with that prefix.
- `git diff` or `git log -p` that shows a tracked env file without naming it;
  `diff -r`.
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
