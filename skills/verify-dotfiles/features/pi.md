# Pi: settings, extensions, steering, context

A real Pi session on the changed files, against a stand-in model that records
the first request. No account, no cost, no network.

## Sub-features

- `start`: Pi starts and every extension loads.
- `tools`: the tools the model gets.
- `skills`: the skills and extension commands.
- `size`: the first call, before and after.
- `city`: the same for Gas City agents, which load some of these files.

## How to get to it (user POV)

`pi` in a terminal. City agents start Pi with their own extension list.

## Driving it with probe.mjs

Preconditions, in both boxes (this installs the packages `settings.json` names
and `pi-lsp`'s modules; about half a minute):

```bash
"$B" pi-setup "$S/before"; "$B" pi-setup "$S/after"
```

Owner's terminal session, then compare:

```bash
for s in before after; do "$B" run "$S/$s" node /tmp/verify/probe.mjs out/pi; done
diff <("$B" run "$S/before" cat out/pi/summary.txt) <("$B" run "$S/after" cat out/pi/summary.txt)
```

- `pi exit: 0`, `rpc exit: 0`, and `first call:` with a size. A broken
  extension ends here with `Failed to load extension`.
- `tools`, `skills`, `extension commands`: exactly the ones you meant to add or
  remove differ. Name them in the evidence.
- `first call: N bytes`: give before and after (about 4 bytes a token).
- `out/pi/first-call.json` (read it with `box.sh run`) has the whole request: look for your steering text,
  `AGENTS.md` line or tool description in it.
- A rule or extension that acts on a tool call: make the model call the shell,
  `"$B" run "$S/after" env PROBE_BASH='<command>' node /tmp/verify/probe.mjs out/x`,
  and read `requests.jsonl` (the second request has the result) or `otlp/`.
  `PROBE_PROMPT` sets what the user says.
- Arguments after `<out>` go to Pi. Something that depends on which tools are on
  needs a second run with `--tools read` (or the set it is about).
- `probe: Pi started with something broken`: an extension did not load or
  `settings.json` does not parse (Pi then goes on without your settings).

**City agents** (when `GC_CITY` is set). Take their arguments from the city,
read-only, and run them in this repo's clone:

```bash
gc config show 2>/dev/null | python3 -c 'import sys,tomllib,shlex
a=tomllib.loads(sys.stdin.read())["providers"]["pi"]["args_append"]
i=a.index("--model"); del a[i:i+2]; print(shlex.join(a))' > "$S/city.args"
for s in before after; do "$B" run "$S/$s" bash -c 'cat >city.args' <"$S/city.args"
  "$B" run "$S/$s" bash -c 'eval "set -- $(cat ~/city.args)"; cd ~/dotfiles && node /tmp/verify/probe.mjs ~/out/city "$@"'
done
diff <("$B" run "$S/before" cat out/city/summary.txt) <("$B" run "$S/after" cat out/city/summary.txt)
```

Run it with `GC_CITY` set, so the box sees the city's own extension files
(read-only). Other roles: replace `"pi"` by `pi-scout`, `pi-planner`, and so on.
Say whether the city's result changed; "no difference" is a result.

## Secret guard

Before every merge that changes `config/custom/pi-secret-guard`, after
`pi-setup` in the `after` box:

```bash
"$B" run "$S/after" bash -c 'cd ~/dotfiles && node --test config/custom/pi-secret-guard/test/*.test.mjs'
"$B" run "$S/after" bash -c 'PROBE_HOME=$HOME PROBE_NEED=bash,read,edit node ~/dotfiles/config/custom/pi-secret-guard/test/real-pi.mjs --'
```

- `PASS`, and `0 made-up values` in model requests, session file and telemetry.
  The arguments after `--` are Pi's: none means the box's own config, which is
  the owner's session once the installed copy is there
  (`git -C ~/dotfiles show HEAD:config/custom/pi-secret-guard/index.ts >
  ~/.config/pi/agent/secret-guard/index.ts`, after `mkdir -p`). A helper: the
  `-e` list of its rendered definition, `PROBE_ENV` with
  `PI_HERDSMAN_AGENT_DEFINITION`.
- A missing or broken installed file must end Pi with exit 1 and the file's
  name; `pi -ne` must start.
- See it fail: the same run in the `before` box reports the made-up values.

## Gotchas

- `MCP: Failed to connect` lines are expected: no network, no servers, no
  tokens. They show which servers Pi tried, so a server you add, remove or
  disable in `mcp-adapter.json` appears or disappears in the diff. Its tools are
  not counted and stay `Not proven`. These lines name private services: keep
  them out of published evidence.
- A new line in stderr that the `before` box does not have is yours.
- The size is a comparison, not the bill: the real provider formats differently.
- Both boxes install today's package versions; only pins stay fixed. If
  `pi-setup` ran days apart, make both again.
- Pi can write to `settings.json` (in the box: the clone). Look at
  `"$B" run "$S/after" git -C dotfiles status` for a rewrite your change causes.
- `pi-herdsman` agent definitions are templates: check them in the
  [render](dotter.md). Starting one is not covered; say so.
- The terminal UI is not driven here. For a theme, key or widget change, start
  `pi` in tmux inside the box and capture the pane; looks stay for the owner.
