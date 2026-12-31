// The guard must recognise secrets the way our telemetry does (pi-otel). This
// fails when a pi-otel update changes its patterns. It does not skip: no pi-otel,
// no pass. PI_OTEL_DIR and GUARD point elsewhere.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { pem, tokens } from "./fixtures.mjs";

const source = process.env.GUARD ?? fileURLToPath(new URL("../index.ts", import.meta.url));
const otel = process.env.PI_OTEL_DIR ?? path.join(os.homedir(), ".pi/agent/git/github.com/punk-dev-robot/pi-otel");

const code = (file) =>
  fs
    .readFileSync(file, "utf8")
    .split("\n")
    .filter((l) => l.trim() && !/^\s*\/[/*]/.test(l))
    .join("\n")
    .replace(/^export /gm, "");
const between = (s, from, to) => {
  const a = s.indexOf(from);
  const b = s.indexOf(to, a);
  assert.ok(a >= 0 && b > a, `no block from ${from} to ${to}`);
  return s.slice(a, b).trim();
};

test("same patterns as the installed pi-otel", () => {
  const theirs = code(path.join(otel, "src/redact.ts"));
  const ours = code(source);
  for (const [from, to] of [
    ["function marker(", "const START"],
    ["const START", "const TOKEN_PATTERNS"],
  ])
    assert.equal(between(ours, from, to), between(theirs, from, to));
  // pi-otel's last entry masks Authorization headers, which the guard leaves out.
  const patterns = between(theirs, "const TOKEN_PATTERNS", "\n];").replace(/\n {2}\[\n {4}"auth",[\s\S]*?\n {2}\],/, "");
  assert.equal(between(ours, "const TOKEN_PATTERNS", "\n];"), patterns);
  assert.equal(
    between(ours, "const PEM_MARK", "const ANSI"),
    between(theirs, "const PEM_MARK", "function redactSecrets("),
  );
});

// What the guard took from redactSecrets: the PEM pass, then the token patterns.
// A new pass there (another kind of secret) must be looked at here.
test("pi-otel masks in no more steps than we copied or left out", () => {
  const body = between(code(path.join(otel, "src/redact.ts")), "function redactSecrets(", "\n}");
  const calls = body.match(/redact\w+\(|\.replace\(|for \(const \[[^\]]*\] of \w+\)|\w+_ASSIGN/g);
  assert.deepEqual(calls, ["redactSecrets(", "redactPem(", "for (const [kind, re] of TOKEN_PATTERNS)", ".replace(", ".replace(", "JSON_ASSIGN", ".replace(", "SHELL_ASSIGN"]);
});

test("same output as the installed pi-otel", async () => {
  const { mask } = await import(pathToFileURL(source));
  const { redactSecrets } = await import(pathToFileURL(path.join(otel, "dist/redact.js")));
  const key = pem();
  const samples = [
    ...Object.values(tokens()).flatMap((t) => [t, `a ${t} b`, JSON.stringify({ a: `\n${t}` })]),
    key,
    JSON.stringify({ file: key }),
    Buffer.from(key).toString("base64"),
    key.slice(0, 120),
    key.slice(60),
  ];
  for (const [i, s] of samples.entries()) {
    const out = mask(s);
    assert.notEqual(out, s, `sample ${i} is not masked`);
    assert.equal(out, redactSecrets(s), `sample ${i}`);
  }
});
