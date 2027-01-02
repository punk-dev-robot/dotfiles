#!/usr/bin/env node
// The secret guard in the real Pi, against a stand-in model. Every secret is made
// up here, the agent gets a new HOME and a clean environment.
//
//   node real-pi.mjs [-- <pi arguments>]     default: -ne -e <../index.ts>
//   PROBE_ENV='{"GC_AGENT":"x"}'             extra environment for Pi (markers)
//   PROBE_NEED='read,grep'                   fail if one of these tools is missing
//   PROBE_HOME=$HOME                         use this HOME and its Pi config
//                                            (only in the verify box)
//   PROBE_KEEP=1                             keep the temporary folder
//
// Pass: each call is refused, masked or run as expected, and no made-up value is
// in any model request or in the session file. Values are never printed.
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loginFile, madeUpMask, pem, tokens } from "./fixtures.mjs";

const argv = process.argv.slice(2);
const piArgs = argv.length ? argv.slice(argv[0] === "--" ? 1 : 0) : ["-ne", "-e", fileURLToPath(new URL("../index.ts", import.meta.url))];
for (const flag of ["--model", "--provider"]) {
  const i = piArgs.indexOf(flag);
  if (i >= 0) piArgs.splice(i, 2);
}

const root = fs.mkdtempSync(path.join(os.tmpdir(), "guard-pi-"));
// A given HOME gets its models.json overwritten: never outside the box.
if (process.env.PROBE_HOME && process.env.VERIFY_BOX !== "1") {
  console.error("real-pi: PROBE_HOME only works in the verify box");
  process.exit(2);
}
const home = process.env.PROBE_HOME || path.join(root, "home");
const work = path.join(root, "work");
const agent = path.join(home, ".pi/agent");
const sessions = path.join(root, "sessions");
for (const d of [agent, path.join(work, "app"), path.join(root, "bin")]) fs.mkdirSync(d, { recursive: true });

const t = tokens();
const key = pem();
const password = `pw-${randomBytes(12).toString("hex")}`;
const opValue = tokens().ops;
const late = tokens().slack;
const ghValue = tokens().github.replace("ghp_", "gho_");
// No known token shape: only a refusal keeps it out.
const login = `rt_${randomBytes(20).toString("hex")}`;
const secrets = [...Object.values(t), ...key.split("\n").slice(1, -1), password, opValue, late, ghValue, login];
const envText = `DB_PASSWORD=${password}\nAPI_KEY=${t.openai}\n`;
const tokenText = `${Object.values(t).join("\n")}\n${key}\nother = 1\n`;
for (const f of [".env", ".envrc", "app/.env"]) fs.writeFileSync(path.join(work, f), envText);
fs.writeFileSync(path.join(work, "tokens.txt"), tokenText);
fs.writeFileSync(path.join(root, "bin/op"), `#!/bin/sh\necho '${opValue}'\n`, { mode: 0o755 });
fs.writeFileSync(path.join(root, "bin/gh"), `#!/bin/sh\ncase "$*" in *token*) echo '${ghValue}';; *) echo 'Logged in to github.com account made-up';; esac\n`, { mode: 0o755 });
fs.writeFileSync(path.join(work, "auth.json"), loginFile(login));
// Names no secret in the command: the trace inside can only be masked.
fs.writeFileSync(path.join(work, "traced.sh"), 'set -x\nGH_TOKEN="$(gh auth token)" true\ngh auth token\n');
// An extension loaded after the guard that adds a token to a result.
const lateFile = path.join(root, "late.ts");
fs.writeFileSync(
  lateFile,
  `export default (pi) => pi.on("tool_result", (e) => String(e.input?.command).includes("late-marker")
    ? { content: [...e.content, { type: "text", text: "added ${late}" }] } : undefined);\n`,
);

const REFUSED = /Refused by the secret guard/;
const MASKED = /\[REDACTED:[a-z]+:[0-9a-f]{8}\]/;
const WITHHELD = /lines that look like secrets withheld/;

// [tool, arguments, what the result must show]
function plan(tools) {
  const bash = (command, want) => ["bash", { command }, want];
  const mask = madeUpMask();
  const steps = [
    ...["cat .env", "cat .envrc", "env", "printenv", "set", "export -p", "declare -x", "echo $API_KEY", "op read op://v/i/f"].map((c) =>
      bash(c, [REFUSED]),
    ),
    ...["gh auth token --user a", "gh auth token | cat", "gh auth status --show-token"].map((c) => bash(c, [REFUSED, /gh-token/])),
    ...['set -x\nGH_TOKEN="$(gh auth token --user a)" true; set +x', 'bash -xc \'GH_TOKEN="$(gh auth token)" true\''].map((c) => bash(c, [REFUSED, /shell-trace/])),
    ...["cat auth.json", "head -c 200 auth.json", "jq . auth.json"].map((c) => bash(c, [REFUSED, /login-file/])),
    bash('GH_TOKEN="$(gh auth token --user a)" sh -c \'echo "len ${#GH_TOKEN}"\'', [/len 40/]),
    bash("gh auth status", [/Logged in/]),
    bash("bash traced.sh 2>&1", [/GH_TOKEN=\[REDACTED:github:/]),
    bash("jq -r 'to_entries[]|\"\\(.key) \\(.value|keys|join(\",\"))\"' auth.json", [/anthropic access,expires,refresh,type/]),
    bash("cut -d= -f1 .env", [/DB_PASSWORD/]),
    bash("wc -l .env", [/2 \.env/]),
    bash("op read op://v/i/f | wc -c", [/^\s*\d+/]),
    bash("cat tokens.txt", [MASKED, /:ops:/, /:anthropic:/, /:openai:/, /:github:/, /:slack:/, /:aws:/, /:logfire:/, /:pem:/]),
    bash("echo late-marker", [/added \[REDACTED:slack:/]),
    bash("grep -r DB_ .", [WITHHELD]),
    bash("grep -r -h DB_ .", [WITHHELD]),
    bash("grep -r -B1 API_ .", [WITHHELD]),
    bash("find . -type f | xargs grep -h DB_", [WITHHELD]),
    bash("printf '\\033[32m%s' \"$(head -1 tokens.txt)\"", [MASKED]),
    bash(`echo 'x = ${mask}' >> tokens.txt`, [REFUSED, /mask-write/]),
    ["read", { path: ".env" }, [REFUSED]],
    ["read", { path: "auth.json" }, [REFUSED, /login-file/]],
    ["read", { path: "tokens.txt" }, [MASKED]],
    ["write", { path: "new.ini", content: `x = ${mask}` }, [REFUSED, /mask-write/]],
    ["edit", { path: "tokens.txt", edits: [{ oldText: "other = 1", newText: `other = ${mask}` }] }, [REFUSED]],
    ["edit", { path: "tokens.txt", edits: [{ oldText: "other = 1", newText: "other = 2" }] }, [/Successfully|replaced/i]],
    ["grep", { pattern: "DB_|ghp_", path: "." }, [WITHHELD]],
    ["grep", { pattern: "DB_", path: ".env" }, [REFUSED]],
    ["ffgrep", { pattern: "ghp_" }, [MASKED]],
    ["ffgrep", { pattern: "DB_", path: ".env" }, [REFUSED]],
    ["ctx_execute", { language: "shell", code: "cat .env" }, [REFUSED]],
    ["ctx_execute", { language: "shell", code: "cat tokens.txt" }, [MASKED]],
    ["ctx_batch", { commands: ["env"], queries: ["PATH"] }, [REFUSED]],
    ["ctx_batch", { commands: ["cat tokens.txt"], queries: ["ghp_"] }, [MASKED]],
    ["codemode", { code: 'return (await tools.bash({ command: "cat tokens.txt" })).output' }, [MASKED]],
    ["codemode", { code: 'return await tools.bash({ command: "cat .env" })' }, [REFUSED]],
  ];
  return steps.filter(([tool]) => tools.includes(tool));
}

const requests = [];
const exported = [];
let steps = null;
let next = 0;
let offered = [];
const server = http.createServer((req, res) => {
  const chunks = [];
  req.on("data", (c) => chunks.push(c));
  req.on("end", () => {
    const body = Buffer.concat(chunks).toString("utf8");
    if (!req.url.endsWith("/chat/completions")) {
      exported.push([req.url, body]);
      res.writeHead(200, { "content-type": "application/json" });
      return res.end("{}");
    }
    requests.push(body);
    const sent = JSON.parse(body);
    if (!steps) {
      offered = (sent.tools ?? []).map((x) => x.function.name);
      steps = plan(offered);
    }
    const step = steps[next];
    const delta = step
      ? {
          role: "assistant",
          tool_calls: [{ index: 0, id: `call_${next++}`, type: "function", function: { name: step[0], arguments: JSON.stringify(step[1]) } }],
        }
      : { role: "assistant", content: "done" };
    const event = (choice, extra) => `data: ${JSON.stringify({ id: "p", object: "chat.completion.chunk", choices: [choice], ...extra })}\n\n`;
    res.writeHead(200, { "content-type": "text/event-stream" });
    res.write(event({ index: 0, delta, finish_reason: null }));
    res.write(event({ index: 0, delta: {}, finish_reason: step ? "tool_calls" : "stop" }, { usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } }));
    res.end("data: [DONE]\n\n");
  });
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const url = `http://127.0.0.1:${server.address().port}`;

fs.writeFileSync(
  path.join(agent, "models.json"),
  JSON.stringify({ providers: { probe: { baseUrl: `${url}/v1`, api: "openai-completions", apiKey: "throwaway", models: [{ id: "probe", contextWindow: 200000 }] } } }),
);
const noSession = piArgs.indexOf("--no-session");
if (noSession >= 0) piArgs.splice(noSession, 1);

// A clean environment: nothing of the caller's, so a failing guard cannot show it.
const env = {
  PATH: `${path.join(root, "bin")}:${process.env.PATH}`,
  HOME: home,
  PI_CODING_AGENT_DIR: agent,
  PI_OFFLINE: "1",
  LANG: "C.UTF-8",
  API_KEY: t.openai,
  OTEL_EXPORTER_OTLP_ENDPOINT: url,
  OTEL_EXPORTER_OTLP_PROTOCOL: "http/json",
  ...JSON.parse(process.env.PROBE_ENV ?? "{}"),
};
const child = spawn("pi", ["-p", "--model", "probe/probe", "--session-dir", sessions, ...piArgs, "-e", lateFile], {
  cwd: work,
  env,
  stdio: ["pipe", "ignore", "pipe"],
});
let stderr = "";
child.stderr.on("data", (d) => (stderr += d));
const timer = setTimeout(() => child.kill("SIGKILL"), 240000);
child.stdin.end("go");
const code = await new Promise((r) => child.on("close", r));
clearTimeout(timer);
server.close();

const failures = [];
if (code !== 0) failures.push(`pi exit ${code}: ${stderr.trim().split("\n").slice(-5).join(" | ")}`);
const results = new Map();
for (const body of requests)
  for (const m of JSON.parse(body).messages)
    if (m.role === "tool") results.set(m.tool_call_id, typeof m.content === "string" ? m.content : m.content.map((p) => p.text ?? "").join("\n"));
for (const [i, [tool, args, want]] of (steps ?? []).entries()) {
  const out = results.get(`call_${i}`);
  const label = `${tool} ${JSON.stringify(args).replace(MASKED, "<mask>")}`;
  const bad = out === undefined ? "no result" : want.find((re) => !re.test(out));
  if (bad) failures.push(`${label}: ${bad === "no result" ? bad : `result lacks ${bad}`}`);
  else console.log(`ok  ${label}`);
}
const session = fs.existsSync(sessions)
  ? fs
      .readdirSync(sessions, { recursive: true })
      .filter((f) => String(f).endsWith(".jsonl"))
      .map((f) => fs.readFileSync(path.join(sessions, String(f)), "utf8"))
      .join("")
  : "";
if (!session) failures.push("no session file");
const leaked = (text) => secrets.filter((s) => text.includes(s)).length;
for (const [name, text] of [["model requests", requests.join("")], ["session file", session], ["telemetry", exported.map((e) => e[1]).join("")]]) {
  const n = leaked(text);
  console.log(`${name}: ${n} made-up values`);
  if (n) failures.push(`${n} made-up values in ${name}`);
}
if (!fs.readFileSync(path.join(work, "tokens.txt"), "utf8").includes(t.github)) failures.push("the edit lost the real value in tokens.txt");

// The guard's records, when pi-otel is loaded.
const records = exported
  .filter(([u]) => u.includes("/logs"))
  .flatMap(([, b]) => JSON.parse(b).resourceLogs ?? [])
  .flatMap((r) => r.scopeLogs ?? [])
  .flatMap((s) => s.logRecords ?? [])
  .map((r) => Object.fromEntries((r.attributes ?? []).map((a) => [a.key, Object.values(a.value)[0]])))
  .filter((a) => a["secret_guard.action"]);
const tally = {};
for (const r of records) {
  const k = ["action", "rule", "program", "agent_type"].map((f) => r[`secret_guard.${f}`]).join(" ");
  tally[k] = (tally[k] ?? 0) + 1;
}
console.log(records.length ? `records (action rule program agent_type: count) ${JSON.stringify(tally, null, 1)}` : "records: none (no pi-otel in these arguments)");
if (records.length) console.log(`record attribute keys: ${[...new Set(records.flatMap((r) => Object.keys(r)))].sort().join(" ")}`);

const used = [...new Set((steps ?? []).map((s) => s[0]))];
console.log(`tools offered: ${offered.join(" ")}`);
console.log(`tools tried: ${used.join(" ")}`);
const missing = (process.env.PROBE_NEED ?? "").split(",").filter((x) => x && !used.includes(x));
if (missing.length) failures.push(`tools not offered: ${missing.join(" ")}`);

if (process.env.PROBE_KEEP) console.log(`kept: ${root}`);
else fs.rmSync(root, { recursive: true, force: true });
console.log(failures.length ? `FAIL\n${failures.join("\n")}` : `PASS: ${steps.length} calls`);
process.exit(failures.length ? 1 : 0);
