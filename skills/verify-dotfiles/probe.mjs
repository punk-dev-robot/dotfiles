#!/usr/bin/env node
// Start Pi (or Claude Code) against a local stand-in for the model and keep what
// it sends.
// Inside the box only:  node /tmp/verify/probe.mjs <out> [pi arguments...]
//                       node /tmp/verify/probe.mjs <out> --claude [claude arguments...]
//   PROBE_PROMPT  what to say to Pi (default "hi")
//   PROBE_BASH    make the stand-in model call the bash tool with this command once
// <out> gets first-call.json (the first model request), requests.jsonl (all of
// them), otlp/ (every telemetry export, as JSON) and summary.txt (also printed).
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

// Outside the box this would overwrite the live models.json.
if (process.env.VERIFY_BOX !== "1") {
  console.error("probe: run me with box.sh run <box> node /tmp/verify/probe.mjs ...");
  process.exit(2);
}
const [outArg, ...piArgs] = process.argv.slice(2);
const claude = piArgs[0] === "--claude" && piArgs.shift() !== undefined;
if (!outArg) {
  console.error("probe: usage: probe.mjs <out> [pi arguments...]");
  process.exit(2);
}
const out = path.resolve(outArg);
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(path.join(out, "otlp"), { recursive: true });

const requests = [];
let exports = 0;
const server = http.createServer((req, res) => {
  const chunks = [];
  req.on("data", (c) => chunks.push(c));
  req.on("end", () => {
    const body = Buffer.concat(chunks);
    if (claude && req.url.split("?")[0] === "/v1/messages") return messages(body, res);
    if (!req.url.endsWith("/chat/completions")) {
      const name = `${String(++exports).padStart(3, "0")}${req.url.replaceAll("/", "-")}`;
      fs.writeFileSync(path.join(out, "otlp", name), body);
      res.writeHead(200, { "content-type": "application/json" });
      return res.end("{}");
    }
    const sent = JSON.parse(body);
    requests.push(sent);
    fs.appendFileSync(path.join(out, "requests.jsonl"), `${body}\n`);
    const callTool = process.env.PROBE_BASH && !sent.messages.some((m) => m.role === "tool");
    const delta = callTool
      ? {
          role: "assistant",
          tool_calls: [{ index: 0, id: "call_1", type: "function",
            function: { name: "bash", arguments: JSON.stringify({ command: process.env.PROBE_BASH }) } }],
        }
      : { role: "assistant", content: "probe-answer" };
    const event = (choice, extra) =>
      `data: ${JSON.stringify({ id: "probe", object: "chat.completion.chunk", choices: [choice], ...extra })}\n\n`;
    res.writeHead(200, { "content-type": "text/event-stream" });
    res.write(event({ index: 0, delta, finish_reason: null }));
    res.write(event({ index: 0, delta: {}, finish_reason: callTool ? "tool_calls" : "stop" },
      { usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } }));
    res.end("data: [DONE]\n\n");
  });
});
// The same stand-in for Claude Code's API (text answer only).
function messages(body, res) {
  const sent = JSON.parse(body);
  requests.push(sent);
  fs.appendFileSync(path.join(out, "requests.jsonl"), `${body}\n`);
  res.writeHead(200, { "content-type": "text/event-stream" });
  const send = (type, data) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
  send("message_start", { message: { id: "probe", type: "message", role: "assistant", model: sent.model,
    content: [], stop_reason: null, usage: { input_tokens: 1, output_tokens: 1 } } });
  send("content_block_start", { index: 0, content_block: { type: "text", text: "" } });
  send("content_block_delta", { index: 0, delta: { type: "text_delta", text: "probe-answer" } });
  send("content_block_stop", { index: 0 });
  send("message_delta", { delta: { stop_reason: "end_turn" }, usage: { output_tokens: 1 } });
  send("message_stop", {});
  res.end();
}

await new Promise((r) => server.listen(0, "127.0.0.1", r));
const url = `http://127.0.0.1:${server.address().port}`;

if (claude) {
  const child = spawn("claude", ["-p", "--output-format", "stream-json", "--verbose", "--include-hook-events", ...piArgs], {
    env: { ...process.env, ANTHROPIC_BASE_URL: url, ANTHROPIC_API_KEY: "throwaway",
      CLAUDE_CONFIG_DIR: path.join(os.homedir(), ".config", "claude") },
    stdio: ["pipe", "pipe", "pipe"],
  });
  let stdout = "";
  let stderr = "";
  child.stdout.on("data", (d) => (stdout += d));
  child.stderr.on("data", (d) => (stderr += d));
  const timer = setTimeout(() => child.kill("SIGKILL"), 120000);
  child.stdin.end(process.env.PROBE_PROMPT ?? "hi");
  const code = await new Promise((r) => child.on("close", r));
  clearTimeout(timer);
  server.close();
  fs.writeFileSync(path.join(out, "claude.jsonl"), stdout);
  const events = stdout.split("\n").flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } });
  const init = events.find((e) => e.type === "system" && e.subtype === "init") ?? {};
  const first = requests.find((r) => r.tools?.length) ?? requests[0];
  if (first) fs.writeFileSync(path.join(out, "first-call.json"), JSON.stringify(first, null, 2));
  const hooks = events.filter((e) => e.type === "system" && e.subtype === "hook_response")
    .map((e) => `${e.hook_name} exit ${e.exit_code}${e.exit_code ? `: ${(e.stderr ?? "").trim().split("\n")[0]}` : ""}`)
    .sort();
  const summary = [
    `claude exit: ${code}`,
    first ? `first call: ${JSON.stringify(first).length} bytes` : "first call: NONE, Claude sent nothing to the model",
    `tools (${init.tools?.length ?? 0}): ${(init.tools ?? []).join(" ")}`,
    `skills (${init.skills?.length ?? 0}): ${(init.skills ?? []).join(" ")}`,
    `plugins (${init.plugins?.length ?? 0}): ${(init.plugins ?? []).map((p) => p.name).join(" ")}`,
    `hooks run: ${hooks.join("; ") || "none"}`,
    `stderr:\n${stderr.trim() || "(empty)"}`,
  ].join("\n");
  fs.writeFileSync(path.join(out, "summary.txt"), `${summary}\n`);
  console.log(summary);
  process.exit(code === 0 && first ? 0 : 1);
}

const agent = path.join(os.homedir(), ".pi", "agent");
fs.mkdirSync(agent, { recursive: true });
fs.writeFileSync(path.join(agent, "models.json"), JSON.stringify({
  providers: { probe: { baseUrl: `${url}/v1`, api: "openai-completions", apiKey: "throwaway",
    models: [{ id: "probe", contextWindow: 200000 }] } },
}));

const env = { ...process.env, OTEL_EXPORTER_OTLP_ENDPOINT: url, OTEL_EXPORTER_OTLP_PROTOCOL: "http/json" };
const common = ["--model", "probe/probe", "--no-session", ...piArgs];

function pi(args, stdin) {
  return new Promise((resolve) => {
    const child = spawn("pi", args, { env, stdio: ["pipe", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => (stdout += d));
    child.stderr.on("data", (d) => (stderr += d));
    const timer = setTimeout(() => child.kill("SIGKILL"), 120000);
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr });
    });
    child.stdin.end(stdin ?? "");
  });
}

// The prompt goes on stdin: pi-otel exports the command line too.
const run = await pi(["-p", ...common], process.env.PROBE_PROMPT ?? "hi");
const rpc = await pi(["--mode", "rpc", ...common], `${JSON.stringify({ id: "c", type: "get_commands" })}\n`);
server.close();

const commands = rpc.stdout.split("\n").flatMap((line) => {
  try {
    const m = JSON.parse(line);
    return m.command === "get_commands" ? m.data.commands : [];
  } catch {
    return [];
  }
});
const names = (source) => commands.filter((c) => c.source === source).map((c) => c.name).sort();

const first = requests[0];
// Pi goes on with a broken settings file, and exits 0.
const broken = /Invalid settings file|Failed to load/.test(run.stderr + rpc.stderr);
const lines = [`pi exit: ${run.code}`, `rpc exit: ${rpc.code}`];
if (first) {
  fs.writeFileSync(path.join(out, "first-call.json"), JSON.stringify(first, null, 2));
  const text = (m) => (typeof m.content === "string" ? m.content : (m.content ?? []).map((p) => p.text ?? "").join(""));
  const system = first.messages.filter((m) => m.role === "system" || m.role === "developer").map(text).join("\n");
  const tools = first.tools ?? [];
  lines.push(
    `first call: ${JSON.stringify(first).length} bytes (system ${system.length}, tools ${JSON.stringify(tools).length})`,
    `tools (${tools.length}): ${tools.map((t) => t.function.name).sort().join(" ")}`,
  );
} else {
  lines.push("first call: NONE, Pi sent nothing to the model");
}
lines.push(
  `skills (${names("skill").length}): ${names("skill").join(" ")}`,
  `extension commands (${names("extension").length}): ${names("extension").join(" ")}`,
  `telemetry exports: ${exports}`,
  // Sorted and once each: MCP servers fail in any order, and the two runs repeat.
  `stderr:\n${[...new Set(`${run.stderr}\n${rpc.stderr}`.split("\n").filter((l) => l.trim()))].sort().join("\n") || "(empty)"}`,
);
const summary = `${lines.join("\n")}\n`;
fs.writeFileSync(path.join(out, "summary.txt"), summary);
process.stdout.write(summary);
if (broken) console.error("probe: Pi started with something broken, see stderr above");
process.exit(run.code === 0 && first && !broken ? 0 : 1);
