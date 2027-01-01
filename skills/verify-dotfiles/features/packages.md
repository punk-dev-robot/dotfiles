# Pinned packages, first of all the pi-otel fork

`settings.json` pins `punk-dev-robot/pi-otel` to a commit. A change there is
proven twice: the fork's own tests, and an export from a real Pi session to a
local receiver.

## Sub-features

- `fork`: a change in pi-otel's source (with its built `dist/`, which Pi runs).
- `pin`: the commit hash in `settings.json`.

## How to get to it (user POV)

`pi update --extensions` installs the pin; every Pi session then exports.

## Driving it with box.sh and probe.mjs

Preconditions: `"$B" pi-setup "$S/after"`, then a copy of the fork in the box at
the commit under test. `F` is your fork worktree (commit first); for a pushed
commit, clone the public fork to `"$S/pi-otel-src"`, outside any box, and use
that.

```bash
F=<pi-otel tree>; C=<commit>
git -C "$F" archive "$C" | "$B" run "$S/after" bash -c 'mkdir pi-otel && tar -x -C pi-otel &&
  cd pi-otel && git init -q && git add -A && git -c user.name=box -c user.email=box@localhost commit -qm base'
"$B" run --net "$S/after" bash -c 'cd ~/pi-otel && npm ci --no-audit --no-fund'
"$B" run "$S/after" bash -c 'cd ~/pi-otel && npm test && git status --short'
```

`npm test` builds first. A changed `dist/` afterwards means the commit ships a
stale build: that is a fault.

Point Pi at that clone (skip this to check the pinned install as it is):

```bash
"$B" run "$S/after" bash -c 'd=~/.pi/agent/git/github.com/punk-dev-robot/pi-otel; rm -rf "$d" && ln -s ~/pi-otel "$d"'
```

End to end, with a made-up token and private key. First switch off the box's
secret guard: it masks tool output itself, so a leak in pi-otel would not show.

```bash
"$B" run "$S/after" bash -c 'echo "export default () => {};" >~/.config/pi/agent/secret-guard/index.ts'
"$B" run "$S/after" bash -c 'cat >otel.sh' <<'EOF'
openssl genpkey -algorithm ed25519 -out ~/throwaway.pem 2>/dev/null
token="pylf_v1_eu_$(openssl rand -hex 20)"
PROBE_PROMPT="my token is $token" PROBE_BASH="cat ~/throwaway.pem" node /tmp/verify/probe.mjs out/otel | grep -E '^(pi exit|telemetry)'
line=$(sed -n 2p ~/throwaway.pem)
for f in out/otel/requests.jsonl out/otel/otlp; do
  echo "$f: key $(grep -rhoF "$line" "$f" | wc -l), token $(grep -rhoF "$token" "$f" | wc -l)"
done
grep -rhoE '\[REDACTED:[a-z-]+' out/otel/otlp | sort | uniq -c
EOF
"$B" run "$S/after" bash otel.sh
```

- `requests.jsonl` must hold both (the secrets really went through Pi).
  `key 0` there means the secret guard masked the key before pi-otel saw it.
- `otlp` is what would have left the machine: 0 for everything that has to be
  masked, plus the `REDACTED` markers. Run the same in a box on the old pin and
  see the leak there.
- `telemetry exports:` above 0. `out/otel/otlp/*-v1-traces` and `-logs` are
  JSON: check the spans or log records your change is about.
- For another kind of secret or attribute, change the two inputs and the greps.

A changed `pin` also needs the pushed commit: `pi-setup` in `after` must install
it, and `git -C ~/.pi/agent/git/github.com/punk-dev-robot/pi-otel log -1` in the
box must show it.

## Gotchas

- Run `pi-setup` again before any other check: it puts the guard back.
- The pin `a9cff8a` masks provider tokens, PEM private keys and the command
  line. The pin before it, `49ca0b7`, masked only tokens: `key` above 0 there.
- pi-otel also exports the process command line. `probe.mjs` sends the prompt on
  stdin for that reason; a secret given as an argument is a separate check
  (give it after `<out>`, it goes to Pi's command line).
- pi-otel reads `~/.pi/agent/settings.json`; environment variables win. The box
  always sets the endpoint to a dead local port unless `probe.mjs` sets its own.
- The real backend's limits and view are `Not proven`.
- `pi-lsp` (vendored in `config/custom/pi-lsp`): `pi-setup` installs it, then
  [pi](pi.md).
