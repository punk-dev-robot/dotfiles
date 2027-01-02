// node --test config/custom/pi-secret-guard/test/*.test.mjs
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { cases, loginFile, madeUpMask, pem, tokens } from "./fixtures.mjs";

const source = process.env.GUARD ?? fileURLToPath(new URL("../index.ts", import.meta.url));
const guard = await import(pathToFileURL(source));
const { checkCommand, checkToolCall, mask, maskDeep, withholdLines } = guard;
const all = cases();
const MARKERS = /^(PI_HERDSMAN_|GC_)/;

const WITHHELD = /secret guard: lines that look like secrets withheld from this search; the read tool shows/;

// A stand-in for Pi: what the extension registers and what it emits.
async function load(env = {}, file = source) {
  const saved = { ...process.env };
  for (const k of Object.keys(process.env)) if (MARKERS.test(k)) delete process.env[k];
  Object.assign(process.env, env);
  const handlers = {};
  const commands = {};
  const records = [];
  const status = {};
  const mod = await import(`${pathToFileURL(file)}?${Math.random()}`);
  mod.default({
    on: (name, fn) => (handlers[name] = fn),
    registerCommand: (name, def) => (commands[name] = def),
    events: { emit: (_channel, data) => records.push(data) },
  });
  process.env = saved;
  const ctx = {
    // An empty folder: a search test must never read env files of this machine.
    cwd: fs.mkdtempSync(path.join(os.tmpdir(), "guard-cwd-")),
    sessionManager: { getSessionFile: () => "/s/2026_abc.jsonl", getSessionId: () => "abc" },
    ui: { setStatus: (k, v) => (status[k] = v), notify: () => {} },
  };
  const call = (toolName, input) => handlers.tool_call({ toolName, input, toolCallId: "c1" }, ctx);
  const result = (toolName, input, content, extra) =>
    handlers.tool_result({ toolName, input, toolCallId: "c1", content, ...extra }, ctx);
  const end = (message) => handlers.message_end({ message }, ctx);
  return { handlers, commands, records, status, ctx, call, result, end };
}
const text = (t) => [{ type: "text", text: t }];

test("refuses every command that prints a secret, with the right rule", () => {
  for (const [rule, command] of all.refused) {
    assert.equal(checkToolCall("bash", { command })?.rule, rule, `should refuse: ${JSON.stringify(command)}`);
  }
});

test("lets daily commands through: a wrong refusal gets in the way of work", () => {
  for (const command of all.allowed) {
    assert.equal(checkToolCall("bash", { command })?.rule, undefined, `should allow: ${JSON.stringify(command)}`);
  }
});

test("covers the read, grep, write, edit and context-mode tools", () => {
  for (const [rule, tool, input] of all.refusedTools)
    assert.equal(checkToolCall(tool, input)?.rule, rule, `${tool} ${JSON.stringify(input)}`);
  for (const [tool, input] of all.allowedTools)
    assert.equal(checkToolCall(tool, input), null, `${tool} ${JSON.stringify(input)}`);
});

test("the suggested commands are allowed themselves and print no value", async () => {
  const g = await load();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "guard-"));
  const secret = tokens().github;
  fs.writeFileSync(path.join(dir, ".env"), `export GITHUB_TOKEN=${secret}\nDB_PASSWORD=hunter2hunter2\n`);
  fs.mkdirSync(path.join(dir, "app"));
  fs.copyFileSync(path.join(dir, ".env"), path.join(dir, "app/.env"));
  fs.writeFileSync(path.join(dir, "auth.json"), loginFile(secret));
  fs.mkdirSync(path.join(dir, "bin"));
  fs.writeFileSync(path.join(dir, "bin/gh"), `#!/bin/sh\n[ "$2" = token ] && echo ${secret} || echo Logged in\n`, { mode: 0o755 });
  const env = { PATH: `${dir}/bin:${process.env.PATH}`, API_KEY: secret, HOME: dir };
  const run = (command) => execFileSync("bash", ["-c", command], { cwd: dir, env, encoding: "utf8" });
  for (const [command, pattern] of [
    ["cat .env", /names only: (.+?) ; a count or hash: (.+?) or (.+?)\n/],
    ['cat "$HOME/app/.env"', /names only: (.+?) ; a count or hash: (.+?) or (.+?)\n/],
    ["cat app/.env*", /names only: (.+?) ; a count or hash: (.+?) or (.+?)\n/],
    ["env", /names only: (.+?)\n/],
    ["echo $API_KEY", /its length: (.+?) ; a hash: (.+?) ; is it set: (.+?)\n/],
    ["cat auth.json", /the providers: (.+?) ; their field names: (.+?) ; type and expiry: (.+?) ; is it there: (.+?)\n/],
    ["gh auth token", /is there a login: (.+?)\n/],
    ["gh auth status --show-token", /without their tokens: (.+?)\n/],
  ]) {
    const { reason } = g.call("bash", { command });
    const suggested = pattern.exec(reason)?.slice(1);
    assert.ok(suggested, `no suggestion in: ${reason}`);
    for (const s of suggested) {
      assert.equal(checkCommand(s), null, `the guard refuses its own suggestion: ${s}`);
      const out = run(s);
      assert.ok(!out.includes(secret) && !out.includes("hunter2"), `value printed by: ${s}`);
    }
  }
  fs.rmSync(dir, { recursive: true });
});

test("the jq programs let through on a login file print none of its tokens", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "guard-"));
  const secret = tokens().anthropic;
  fs.writeFileSync(path.join(dir, "auth.json"), loginFile(secret));
  const programs = all.allowed.map((c) => /^jq ((?:-\w+ )?(?:'[^']*'|keys)) ~\/.*auth\.json$/.exec(c)?.[1]).filter(Boolean);
  assert.ok(programs.length > 8);
  for (const p of programs) {
    const out = execFileSync("bash", ["-c", `jq ${p} auth.json`], { cwd: dir, encoding: "utf8" });
    assert.ok(out.trim() && !out.includes(secret), `value printed by: ${p}`);
  }
  fs.rmSync(dir, { recursive: true });
});

test("2 Jan: a token that gh or a shell trace prints is masked where no command names it", async () => {
  // A test run called the real gh, and a script traced its own GH_TOKEN: the guard
  // cannot see that beforehand, so the mask has to hold.
  const g = await load();
  const token = tokens().github.replace("ghp_", "gho_");
  for (const out of [`${token}\n`, `+ GH_TOKEN=${token}\n+ true\n`, `++ gh auth token\n+ export 'GH_TOKEN=${token}'\n`]) {
    assert.equal(g.call("bash", { command: "bash tests/run.sh" }), undefined);
    assert.ok(!JSON.stringify(g.result("bash", { command: "bash tests/run.sh" }, text(out))).includes(token));
  }
});

test("masks each provider token and private keys, with a short fingerprint", () => {
  for (const [kind, token] of Object.entries(tokens())) {
    const out = mask(`before ${token} after`);
    assert.match(out, new RegExp(`^before \\[REDACTED:${kind}:[0-9a-f]{8}\\] after$`), kind);
  }
  const key = pem();
  const out = mask(`x\n${key}\ny`);
  assert.match(out, /\[REDACTED:pem:[0-9a-f]{8}\]/);
  assert.ok(!out.includes(key.split("\n")[1]));
});

test("leaves passwords and ordinary text alone: the wide patterns are too noisy", () => {
  const plain = "PASSWORD=hunter2hunter2\nmax_tokens=4096\nsk-learn-and-other-things-without-digits\n";
  assert.equal(mask(plain), plain);
});

test("masks content, details and structured output; images stay", async () => {
  const g = await load();
  const t = tokens();
  const image = { type: "image", data: "aGVsbG8=" };
  const patch = g.result("bash", { command: "echo" }, [...text(`a ${t.ops}`), image], {
    details: { nested: [{ out: t.slack }] },
    structuredContent: { key: t.aws },
  });
  const seen = JSON.stringify(patch);
  for (const k of ["ops", "slack", "aws"]) assert.ok(!seen.includes(t[k]), k);
  assert.equal(patch.content[1], image);
  assert.equal(g.result("bash", { command: "ls" }, text("clean")), undefined, "clean output is not touched");
  const cycle = { a: t.ops };
  cycle.self = cycle;
  assert.ok(!maskDeep(cycle, new Set()).a.includes(t.ops));
});

test("masks what a later extension adds to the finished message", async () => {
  const g = await load();
  const token = tokens().anthropic;
  const patch = g.end({ role: "toolResult", toolName: "edit", toolCallId: "c1", content: text(`diag ${token}`), details: {} });
  assert.equal(patch.message.role, "toolResult");
  assert.ok(!JSON.stringify(patch).includes(token));
  assert.equal(g.end({ role: "assistant", content: text(token) }), undefined);
});

test("withholds env lines from a folder-wide search, in every output format", async () => {
  const builtin = "src/a.ts:3: const k = 1\n.env:1: TOKEN=abc\napp/.env.local-2- OTHER=def\n.env.example:1: TOKEN=";
  const grouped = "src/a.ts\n 3: k\n\nconfig/.env [modified]\n 1: TOKEN=abc\n 2- X=def\n\n.env.example\n 1: TOKEN=";
  const shell = "./.env:TOKEN=abc\n./.envrc:export T=def\n./.env:3\n./main.py:print";
  for (const out of [builtin, grouped, shell].map((o) => withholdLines(o))) {
    assert.ok(!/abc|def/.test(out), out);
    assert.match(out, WITHHELD);
  }
  assert.match(withholdLines(builtin), /src\/a\.ts:3[\s\S]*\.env\.example:1/);
  assert.match(withholdLines(shell), /\.env:3\n\.\/main\.py:print/);

  const g = await load();
  for (const [tool, input] of [["grep", { pattern: "T" }], ["bash", { command: "grep -rn T ." }]]) {
    const patch = g.result(tool, input, text(builtin));
    assert.ok(!patch.content[0].text.includes("abc"), tool);
  }
  assert.equal(g.result("bash", { command: "cat notes" }, text(builtin)), undefined);
});

test("no output format of a real search gets an env password through", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "guard-"));
  const password = `pw-${tokens().aws}`;
  fs.mkdirSync(path.join(dir, "app"));
  for (const f of [".env", "app/.env.local"]) fs.writeFileSync(path.join(dir, f), `export DB_PASSWORD="${password}"\nAPI_HOST=db\n`);
  fs.writeFileSync(path.join(dir, "main.py"), "DB_HOST = 1\n");
  const sh = (command) => execFileSync("bash", ["-c", command], { cwd: dir, encoding: "utf8" });
  sh("git init -q . && git add -A && git -c user.email=a@b -c user.name=a commit -qm x");
  const g = await load();
  g.ctx.cwd = dir;
  const searches = [
    "grep -r DB_ .",
    "grep -r -h DB_ .",
    "grep -r -B1 API_ .",
    "grep -r -h -A1 DB_ .",
    "grep -rZ DB_ .",
    "grep -r --color=always DB_ .",
    "grep -r DB_ . | cut -d: -f2",
    "find . -type f | xargs grep -n DB_",
    "find . -type f -print0 | xargs -0 grep -h DB_",
    "git ls-files | xargs grep DB_",
    "git grep -h DB_",
    "git grep DB_ HEAD",
    `grep -r DB_ ${dir}/app`,
    "grep -r -h DB_ . | tr -d '\"'",
    "grep -r -h DB_ . | cut -c1-36",
    "grep -h DB_ app/.[e]*",
    "for f in .en*; do grep -h DB_ \"$f\"; done",
    "grep -r --json DB_ . 2>/dev/null || grep -rn DB_ .",
    "grep -r DB_ . | cat -n",
    "grep -r -h DB_ . | sort | uniq -c",
    "case x in x) grep -rh DB_ . ;; esac",
  ];
  try {
    sh("rg --version");
    searches.push("rg --hidden --heading -n DB_ .", "rg --hidden -I DB_ .", "rg --hidden -o 'DB_.*' .", "rg --hidden --json DB_ .", "rg --hidden --vimgrep DB_ .");
  } catch {
    // No rg here: the grep formats cover the same code.
  }
  for (const command of searches) {
    assert.equal(g.call("bash", { command }), undefined, `searching is allowed: ${command}`);
    const out = sh(command);
    const shown = password.slice(0, 8);
    assert.ok(out.includes(shown), `the search itself finds it: ${command}`);
    const patch = g.result("bash", { command }, text(out), { structuredContent: { output: out } });
    assert.ok(patch && !JSON.stringify(patch).includes(shown), `password gets through: ${command}`);
    assert.match(patch.content[0].text, WITHHELD, command);
    assert.ok(patch.structuredContent, "codemode keeps its structured output");
  }
  assert.equal(g.result("bash", { command: "grep -rn DB_HOST ." }, text("./main.py:1:DB_HOST = 1\n")), undefined);
  const harmless = "see app/.env: set PORT\n  - ./.env:/app/.env\nsrc/.env.ts:1:export const a = 1\n";
  assert.equal(g.result("bash", { command: "grep -r env docs" }, text(harmless)), undefined, "text about env files stays");
  fs.rmSync(dir, { recursive: true });
});

test("a search's secret-like lines go wherever they come from: the guard reads no file to know", async () => {
  const g = await load();
  const value = `pw-${tokens().aws}`;
  // Every way a search prefixes a line. No file of these names exists.
  const hidden = [
    `DB_PASSWORD=${value}`,
    `  export DB_PASSWORD="${value}"`,
    `conf/app.ini:DB_PASSWORD=${value}`,
    `conf/app.ini:12:DB_PASSWORD=${value}`,
    `conf/app.ini:12:1:DB_PASSWORD=${value}`,
    `conf/app.ini-12-DB_PASSWORD=${value}`,
    `./app.ini-DB_PASSWORD=${value}`,
    `HEAD:app.ini:DB_PASSWORD=${value}`,
    `my notes/app.ini:12:DB_PASSWORD=${value}`,
    `a.env.md:# DB_PASSWORD=${value}`,
    `Dockerfile:3:ENV API_KEY=${value}`,
    `a.sh:4:  local API_KEY=${value}`,
    `declare -x API_KEY="${value}"`,
    // More than a reference: a default or text beside it can be the secret.
    `API_KEY=\${X:-${value}}`,
    `API_KEY=$X${value}`,
    `API_KEY=\${X}${value}`,
    `API_KEY="$X ${value}"`,
    `API_KEY=${value}$X`,
    `app.ini:DB_PASSWORD=${value}\r`,
    `app.ini\0DB_PASSWORD=${value}`,
    `12:DB_PASSWORD=${value}`,
    ` 12- DB_PASSWORD=${value}`,
    `     3\tDB_PASSWORD=${value}`,
    `\x1b[35mapp.ini\x1b[0m:\x1b[32mDB_PASSWORD\x1b[0m=${value}`,
  ];
  const kept = [
    "src/a.py:3:DB_PASSWORD = os.environ['X']",
    "src/a.ts:3:const API_KEY=base",
    'package.json:9:  "build": "API_KEY=x vite build"',
    "a.sh:4:if [ \"$TOKEN\" == 1 ]; then",
    "a.sh:5:TOKEN=",
    "a.sh:6:token=0",
    "Makefile:2:\tcmake -DCMAKE_BUILD_TYPE=Release",
    "docker run -e API_KEY=x image",
    "x.md:1:set API_KEY=... in your shell",
    "a.ts:1:if (KEY==B) {}",
    // Names that say nothing of a secret. LOGIN is a known miss.
    "a.sh:1:RETRIES=3",
    "a.sh:2:W=/home/x/repo",
    "a.sh:3:PWD=/home/x",
    "a.sh:4:OLDPWD=/home/x",
    `app.ini:5:LOGIN=${value}`,
    "app.ini:6:DATABASE_URL=postgres://db:5432/app",
    // A compose list item: a known miss.
    "- DB_PASSWORD=secret",
    `compose.yml:7:      - DB_PASSWORD=${value}`,
    // Only a reference to another variable: nothing secret to show.
    "API_KEY=$X",
    "API_KEY=${X}",
    'API_KEY="$X"',
    "API_KEY='${X}'",
    'app.ini:7:DB_PASSWORD="${DB_PASSWORD}"',
    "export GH_TOKEN=$GH_TOKEN  ",
  ];
  for (const name of ["DB_PW", "ADMINPW", "DB_PWD", "PRIVATE_PEM", "GH_TOKEN", "API_KEY", "CLIENT_SECRET", "DB_PASS", "BASIC_AUTH", "CREDS", "SENTRY_DSN"])
    hidden.push(`app.ini:1:${name}=${value}`);
  for (const url of [`postgres://app:${value}@db/x`, `redis://:${value}@cache:6379`]) hidden.push(`app.ini:1:DATABASE_URL=${url}`);
  for (const line of hidden) assert.ok(!withholdLines(line).includes(value), JSON.stringify(line));
  for (const line of kept) assert.equal(withholdLines(line), line);
  const patch = g.result("bash", { command: "grep -r x ." }, text([...kept, ...hidden].join("\n")));
  assert.ok(!patch.content[0].text.includes(value));
  assert.ok(g.records.some((r) => r.attributes["secret_guard.rule"] === "search-lines"));
});

test("an env file with CRLF line endings is still known by its name", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "guard-"));
  // LOGIN says nothing of a secret: only the file's name can withhold it.
  fs.writeFileSync(path.join(dir, ".env.crlf"), "LOGIN=hunter2hunter2\r\n");
  for (const command of ["grep -r LOGIN .", "grep -rn LOGIN ."]) {
    const out = execFileSync("bash", ["-c", command], { cwd: dir, encoding: "utf8" });
    assert.ok(out.includes("hunter2"), command);
    assert.ok(!withholdLines(out).includes("hunter2"), command);
  }
  assert.ok(!withholdLines(".env.crlf\r\n1:LOGIN=hunter2hunter2\r\n").includes("hunter2"), "under a heading");
  fs.rmSync(dir, { recursive: true });
});

test("only a search of a folder loses lines: output of a named file or a pipe stays", async () => {
  const g = await load();
  const out = text("API_KEY=abc123");
  for (const command of [
    "grep -rn x .",
    "rg x",
    "rg x src",
    "git grep x",
    "find . -type f -exec grep x {} +",
    "ls | xargs grep x",
    "grep x *",
    "grep -h x \"$f\"",
    "grep -h x {a,b}/c",
    "cd a && grep -R x",
    "out=$(grep -r x .); echo \"$out\"",
  ])
    assert.ok(g.result("bash", { command }, out), `a folder search: ${command}`);
  for (const command of [
    "cat build.sh",
    "grep x build.sh",
    "grep -n -A3 x build.sh Makefile",
    "cat build.sh | grep x",
    "./build.sh | rg x",
    "rg x < build.log",
    "make 2>&1 | grep -E 'x|y'",
  ])
    assert.equal(g.result("bash", { command }, out), undefined, `not a folder search: ${command}`);
});

test("what the guard lets grep do with a process environment prints no value", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "guard-"));
  const token = tokens().github;
  // What /proc/<pid>/environ looks like: entries ended by NUL.
  fs.writeFileSync(path.join(dir, "environ"), `HOME=/x\0GH_TOKEN=${token}\0`);
  for (const flags of ["", "-h", "-o", "-n", "-r", "-E"]) {
    assert.equal(checkCommand(`grep ${flags} TOKEN /proc/1/environ`), null, flags);
    const out = execFileSync("bash", ["-c", `grep ${flags} TOKEN environ 2>&1`], { cwd: dir, encoding: "utf8" });
    assert.ok(!out.includes(token), `grep ${flags} printed the value`);
  }
  fs.rmSync(dir, { recursive: true });
});

test("reading a command stays quick, however it is built", () => {
  // A check runs before every command: a slow one stalls the agent.
  for (const command of [
    "echo " + "[[ ".repeat(40000),
    "[[ a ]] ".repeat(20000),
    "case x in " + " ".repeat(100000),
    "case x in x);;" + "\n".repeat(100000),
    "case x in x);; " + "a|".repeat(50000),
    "echo case; " + "x; ".repeat(40000),
    "echo " + "((".repeat(2000),
    "x" + " ".repeat(100000) + "[[ a",
    "set -x; " + "a=b ".repeat(50000),
    "set -x; " + "a".repeat(200000),
    "set -x; op " + "--a ".repeat(50000),
    `jq '${".a|".repeat(30000)}.b' auth.json`,
    `jq '${"[".repeat(1000)}.b${"]".repeat(1000)}' auth.json`,
    `jq '${'"'.repeat(50001)}' auth.json`,
  ]) {
    const start = performance.now();
    checkCommand(command);
    assert.ok(performance.now() - start < 1000, `${command.slice(0, 20)}...: ${Math.round(performance.now() - start)} ms`);
  }
  for (const line of ["a.".repeat(100000) + "-X=1", "./".repeat(100000) + " X=1", "x:".repeat(100000) + "X=1", " ".repeat(100000) + "1 " + " ".repeat(100000) + "X=1", "1 ".repeat(100000) + "X=1"]) {
    const start = performance.now();
    withholdLines(line);
    assert.ok(performance.now() - start < 1000, line.slice(0, 20));
  }
});

test("colour codes do not hide a token", () => {
  const token = tokens().github;
  for (const s of [`\x1b[32m${token}\x1b[0m`, `\x1b[01;31m\x1b[K${token.slice(0, 4)}\x1b[m\x1b[K${token.slice(4)}`])
    assert.match(mask(s), /^\[REDACTED:github:[0-9a-f]{8}\]$/);
  for (const s of [`\x1b(B\x1b[m${token}`, `"\\u001b[32m${token}"`]) assert.ok(!mask(s).includes(token));
  assert.equal(mask("\x1b[32mok\x1b[0m"), "\x1b[32mok\x1b[0m", "coloured output without a token stays as it is");
});

test("a broken check refuses the call and withholds the output, and says so", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "guard-"));
  const broken = path.join(dir, "broken.ts");
  const code = fs.readFileSync(source, "utf8");
  const crash = 'throw new Error("made-up crash");';
  const changed = code
    .replace("export function checkToolCall(tool: string, input: any): Finding | null {", `$&\n  ${crash}`)
    .replace(/export function maskDeep\(.*\{$/m, `$&\n  ${crash}`);
  assert.equal(changed.split(crash).length, 3, "both crashes injected");
  fs.writeFileSync(broken, changed);
  const g = await load({}, broken);
  const before = g.call("bash", { command: "ls" });
  assert.equal(before.block, true);
  assert.match(before.reason, /guard broke.*Report/s);
  const secret = tokens().github;
  for (const out of [
    g.result("bash", { command: "ls" }, text(secret)),
    g.end({ role: "toolResult", toolName: "bash", toolCallId: "c1", content: text(secret) }).message,
  ]) {
    assert.ok(!JSON.stringify(out).includes(secret));
    assert.match(out.content[0].text, /withheld.*guard broke/s);
  }
  assert.deepEqual([...new Set(g.records.map((r) => r.attributes["secret_guard.action"]))], ["failed"]);
  fs.rmSync(dir, { recursive: true });
});

test("counts refusals and masks without command, file name or value", async () => {
  const g = await load({ GC_TEMPLATE: "rig/worker", GC_AGENT: "rig/worker-1" });
  const token = tokens().openai;
  g.call("bash", { command: "cat private-app/.env" });
  g.call("read", { path: "private-app/.envrc" });
  g.result("bash", { command: "./deploy-private.sh" }, text(token));
  assert.equal(g.records.length, 3);
  assert.deepEqual(
    g.records.map((r) => [r.attributes["secret_guard.action"], r.attributes["secret_guard.rule"], r.attributes["secret_guard.program"]]),
    [["refused", "env-file", "cat"], ["refused", "env-file", "read"], ["masked", "mask:openai", "other"]],
  );
  for (const r of g.records) {
    assert.deepEqual(Object.keys(r.attributes).sort(), ["pi.session.id", "secret_guard.action", "secret_guard.agent_type", "secret_guard.program", "secret_guard.rule"]);
    assert.equal(r.attributes["secret_guard.agent_type"], "rig/worker");
    assert.equal(r.attributes["pi.session.id"], "2026_abc");
    assert.ok(!/private|\.env|deploy/.test(JSON.stringify(r)) && !JSON.stringify(r).includes(token));
  }
});

test("only the owner's own Pi has the switch, and it says when it is off", async () => {
  for (const env of [{ GC_AGENT: "a" }, { GC_SESSION_NAME: "s" }, { PI_HERDSMAN_AGENT_DEFINITION: "dev" }])
    assert.deepEqual(Object.keys((await load(env)).commands), [], JSON.stringify(env));
  const g = await load({ GC_CITY: "/a/city/in/my/shell" });
  const run = (arg) => g.commands["secret-guard"].handler(arg, g.ctx);
  assert.equal(g.call("bash", { command: "env" }).block, true);
  await run("off");
  assert.match(g.status["secret-guard"], /OFF/);
  assert.equal(g.call("bash", { command: "env" }), undefined);
  const token = tokens().ops;
  assert.equal(g.result("bash", { command: "x" }, text(token)), undefined);
  await run("on");
  assert.equal(g.status["secret-guard"], undefined);
  assert.equal(g.call("bash", { command: "env" }).block, true);
  await run("off");
  g.handlers.session_start({}, g.ctx);
  assert.equal(g.call("bash", { command: "env" }).block, true, "a new session or /reload has it on");
  assert.ok(!("user_bash" in g.handlers), "! commands are never touched");
});

test("a mask is refused only when complete", () => {
  const m = madeUpMask();
  assert.equal(checkToolCall("write", { content: `x ${m}` }).rule, "mask-write");
  assert.equal(checkToolCall("write", { content: m.slice(0, -1) }), null);
  assert.equal(checkToolCall("edit", { edits: [{ oldText: m, newText: "gone" }] }), null);
});
