// Secret guard: stops agents from printing secrets by mistake (ko-7yvmt).
// Refuses the obvious commands that print secrets and masks provider tokens and
// private keys in tool output. It guards against mistakes, not against an agent
// that wants around it. One file on purpose: every agent loads an installed copy
// (local/bin/secret-guard-install). Docs: docs/reference/pi-secret-guard.md
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

// ─── Masking ─────────────────────────────────────────────────────────────────
// Copied from pi-otel src/redact.ts, so the model and the telemetry recognise the
// same secrets. test/drift.test.mjs fails when the two differ. Only the provider
// tokens and private keys: pi-otel's password patterns are too noisy here.

function marker(kind: string, secret: string): string {
  const h = createHash("sha256").update(secret).digest("hex").slice(0, 8);
  return `[REDACTED:${kind}:${h}]`;
}

// Token must start at a non-token char, or right after a JSON escape such as
// `\n` / `\t` / `\r` (JSON-stringified content keeps those as two chars, so a
// plain negative lookbehind on [A-Za-z0-9] would miss `\nghp_…`).
const START = String.raw`(?:(?<=\\[nrt])|(?<![A-Za-z0-9_\-]))`;

export const TOKEN_PATTERNS: Array<[kind: string, re: RegExp]> = [
  // 1Password service-account tokens: ops_ + long base64(url) blob (~800 chars).
  ["ops", new RegExp(String.raw`${START}ops_[A-Za-z0-9_\-+/=.]{50,}`, "g")],
  // Anthropic before OpenAI: sk-ant- would otherwise be tagged openai.
  [
    "anthropic",
    new RegExp(String.raw`${START}sk-ant-[A-Za-z0-9_\-]{20,}`, "g"),
  ],
  // OpenAI sk-, sk-proj-, sk-svcacct-, sk-admin-. Must contain a digit so
  // hyphenated prose like "sk-learn-and-other-..." does not match.
  [
    "openai",
    new RegExp(
      String.raw`${START}sk-(?=[A-Za-z0-9_\-]*[0-9])[A-Za-z0-9_\-]{20,}`,
      "g",
    ),
  ],
  [
    "github",
    new RegExp(
      `${START}(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{22,})`,
      "g",
    ),
  ],
  ["slack", new RegExp(String.raw`${START}xox[abpr]-[A-Za-z0-9\-]{10,}`, "g")],
  ["aws", /(?<![A-Z0-9])AKIA[0-9A-Z]{16}(?![A-Z0-9])/g],
  // Pydantic Logfire: pylf_v1_<region>_...
  ["logfire", new RegExp(String.raw`${START}pylf_[A-Za-z0-9_\-]{20,}`, "g")],
];

// PEM private keys. A separate pass, run before the token patterns.
const PEM_MARK = String.raw`[A-Z0-9 ]{0,40}PRIVATE KEY(?: BLOCK)?-----`;
const PEM_B64 = String.raw`[A-Za-z0-9+/=]`;
// Armour header lines of legacy encrypted and PGP keys.
const PEM_HEADER = String.raw`(?:Proc-Type: *4, *ENCRYPTED|DEK-Info: *[A-Z0-9-]+, *[0-9A-F]+|(?:Version|Comment|Charset):[^\r\n"\\]{0,100}?(?=  |\r|\n))`;
// A whole block, else BEGIN and whatever still looks like a key body (cut off).
const PEM_BLOCK = new RegExp(
  String.raw`-----BEGIN ${PEM_MARK}(?:(?:(?!-----BEGIN )[\s\S]){0,100000}?-----END ${PEM_MARK}|(?:\s+|${PEM_HEADER}|${PEM_B64}{16,}|${PEM_B64}{1,15}(?=\s+${PEM_B64}{16,})|${PEM_B64}+(?=\s*(?:["'\\…\[\-]|$)))*)`,
  "g",
);
const PEM_END = new RegExp(String.raw`-----END ${PEM_MARK}`, "g");
// Body lines before an END whose BEGIN was cut off, matched on reversed text.
const PEM_TAIL_REVERSED = new RegExp(
  // Up to two short lines next to END: the last data line and PGP's checksum.
  String.raw`^\s*(?:${PEM_B64}+\s+){0,2}(?:${PEM_B64}{1,15}\s+(?=${PEM_B64}{16,}))?(?:${PEM_B64}{16,}\s+(?:${PEM_B64}{1,15}\s+(?=${PEM_B64}{16,}))?)*(?:${PEM_B64}{16,})?`,
);
const PEM_BODY = /[A-Za-z0-9+/]{16}/;
// A base64 run, possibly wrapped over lines, that may decode to a PEM block.
const B64_RUN =
  /[A-Za-z0-9+/]{40,}(?:(?:[ \t]*\r?\n[ \t]*|[ \t]{2,}|[ \t](?=[A-Za-z0-9+/]{40}|[A-Za-z0-9+/]+={0,2}\s*(?:["'\\]|$)))[A-Za-z0-9+/]+)*={0,2}/g;
const DECODED_PEM = /-----(?:BEGIN|END) [A-Z0-9 ]{0,40}PRIVATE KEY/;

function decodesToPem(run: string): boolean {
  const b64 = run.replace(/\s/g, "");
  // The run may start in the middle of a 4-character group.
  return [0, 1, 2, 3].some((o) =>
    DECODED_PEM.test(Buffer.from(b64.slice(o), "base64").toString("latin1")),
  );
}

function redactPem(input: string): string {
  // JSON-escaped newlines become blanks of the same length: offsets stay valid.
  const s = input.replace(/(?<!\\)\\+[nrt]/g, (m) => " ".repeat(m.length));
  const hits: Array<[number, number]> = [];
  for (const m of s.matchAll(PEM_BLOCK))
    if (PEM_BODY.test(m[0])) hits.push([m.index, m.index + m[0].length]);
  let block = 0;
  const blocks = hits.length;
  for (const m of s.matchAll(PEM_END)) {
    const end = m.index;
    // Already covered by a block above (both lists are in text order).
    while (block < blocks && hits[block][1] <= end) block++;
    if (block < blocks && hits[block][0] <= end) continue;
    if (!PEM_BODY.test(s.slice(Math.max(0, end - 200), end))) continue;
    let tail = "";
    // Widen the look-back only while the body fills it.
    for (let w = 256; ; w *= 4) {
      const before = [...s.slice(Math.max(0, end - w), end)].reverse().join("");
      tail = PEM_TAIL_REVERSED.exec(before)?.[0] ?? "";
      if (tail.length < w - 100 || w >= end || w >= 16384) break;
    }
    if (PEM_BODY.test(tail))
      hits.push([end - tail.trimEnd().length, end + m[0].length]);
  }
  for (const m of s.matchAll(B64_RUN))
    if (decodesToPem(m[0])) hits.push([m.index, m.index + m[0].length]);
  if (!hits.length) return input;

  hits.sort((x, y) => x[0] - y[0]);
  let out = "";
  let done = 0;
  let [from, to] = hits[0];
  const flush = () => {
    out += input.slice(done, from) + marker("pem", input.slice(from, to));
    done = to;
  };
  for (const [a, b] of hits.slice(1)) {
    if (a <= to) to = Math.max(to, b);
    else {
      flush();
      [from, to] = [a, b];
    }
  }
  flush();
  return out + input.slice(done);
}

// ─── end of the pi-otel copy ─────────────────────────────────────────────────

// Terminal codes, also as JSON writes them.
const ANSI = /\x1b(?:\[[0-?]*[ -\/]*[@-~]|\][^\x07\x1b]*(?:\x07|\x1b\\)|[()][A-Z0-9])|\\u001[bB]\[[0-9;]*[A-Za-z]/g;

export function mask(input: string, found?: Set<string>): string {
  if (!input) return input;
  // Colour codes split a token or sit right before it. If it only shows without
  // them, the colours go.
  const plain = input.replace(ANSI, "");
  if (plain === input) return maskPlain(input, found);
  const masked = maskPlain(plain, found);
  return masked === plain ? input : masked;
}

function maskPlain(input: string, found?: Set<string>): string {
  let s = redactPem(input);
  if (s !== input) found?.add("pem");
  for (const [kind, re] of TOKEN_PATTERNS) {
    s = s.replace(re, (m) => {
      found?.add(kind);
      return marker(kind, m);
    });
  }
  return s;
}

// Masks every string in a value. Returns the value itself when nothing matched.
export function maskDeep(v: any, found: Set<string>, seen = new Map<object, any>(), before = (s: string) => s): any {
  if (typeof v === "string") return mask(before(v), found);
  if (!v || typeof v !== "object" || v.type === "image" || ArrayBuffer.isView(v)) return v;
  if (seen.has(v)) return seen.get(v);
  seen.set(v, v);
  const src = typeof v.toJSON === "function" ? v.toJSON() : v;
  if (typeof src !== "object" || src === null) return maskDeep(src, found, seen, before);
  const out: any = Array.isArray(src) ? [] : {};
  let changed = false;
  for (const [k, x] of Object.entries(src)) {
    out[k] = maskDeep(x, found, seen, before);
    if (out[k] !== x) changed = true;
  }
  const result = changed ? out : v;
  seen.set(v, result);
  return result;
}

const COMPLETE_MASK = /\[REDACTED:(?:ops|anthropic|openai|github|slack|aws|logfire|pem):[0-9a-f]{8}\]/;

// ─── Shell parser ────────────────────────────────────────────────────────────
// Just enough of the shell to tell commands from quoted text: pipelines, groups,
// substitutions, redirects and here-documents. Lenient: it never rejects input.

type Sub = { list: List; process: boolean };
type Word = { v: string; vars: { name: string; value: boolean }[]; subs: Sub[] };
type Redir = { op: string; fd: string; target: Word };
type Cmd = { words: Word[]; redirs: Redir[]; group?: List };
type List = Cmd[][];

const newWord = (): Word => ({ v: "", vars: [], subs: [] });
const META = " \t\n;&|()<>";

class Parser {
  i = 0;
  s: string;
  heredocs: { delim: string; strip: boolean; quoted: boolean; word: Word }[] = [];
  constructor(s: string) {
    this.s = s;
  }

  // `branch`: the commands of one `case` branch, ending at `;;` or `esac`.
  list(closer?: ")", branch = false): List {
    const s = this.s;
    const list: List = [];
    let pipe: Cmd[] = [];
    let cmd: Cmd = { words: [], redirs: [] };
    let word: Word | null = null;
    const endWord = () => {
      if (word) cmd.words.push(word);
      word = null;
    };
    const endCmd = () => {
      endWord();
      if (cmd.words.length || cmd.redirs.length || cmd.group) pipe.push(cmd);
      cmd = { words: [], redirs: [] };
    };
    const endPipe = () => {
      endCmd();
      if (pipe.length) list.push(pipe);
      pipe = [];
    };
    while (this.i < s.length) {
      const c = s[this.i];
      const next = s[this.i + 1];
      if (branch && !word && !cmd.words.length && !cmd.group && /^esac(?!\w)/.test(s.slice(this.i, this.i + 5))) break;
      if (branch && c === ";" && (next === ";" || next === "&")) {
        this.i += s[this.i + 2] === "&" ? 3 : 2;
        break;
      }
      if (c === " " || c === "\t" || c === "\n") {
        endWord();
        const w = cmd.words;
        if (!cmd.group && w[w.length - 1]?.v === "in" && w[w.length - 3]?.v === "case") {
          cmd.group = this.caseBody();
          continue;
        }
      }
      const test = cmd.words.findIndex((w) => w.v === "[[");
      // Inside [[ ]] the operators and parentheses are part of the test.
      if (test >= 0 && cmd.words.slice(0, test).every((w) => KEYWORDS.has(w.v)) && "()|<>&".includes(c) && !cmd.words.some((w) => w.v === "]]") && (word as Word | null)?.v !== "]]") {
        word ??= newWord();
        word.v += c;
        this.i++;
      } else if (c === "(" && next === "(" && !word && this.arithmetic()) {
        // nothing in it runs
      } else if (c === " " || c === "\t") {
        endWord();
        this.i++;
      } else if (c === "\\" && next === "\n") {
        this.i += 2;
      } else if (c === "#" && !word) {
        while (this.i < s.length && s[this.i] !== "\n") this.i++;
      } else if (c === "\n") {
        endWord();
        // A newline right after `|` continues the pipeline.
        if (cmd.words.length || cmd.redirs.length || cmd.group) endPipe();
        this.i++;
        this.bodies();
      } else if ((c === "<" || c === ">") && next === "(") {
        this.i += 2;
        word ??= newWord();
        word.subs.push({ list: this.list(")"), process: true });
        word.v += "<()";
      } else if (c === "<" || c === ">" || (c === "&" && next === ">")) {
        let fd = "";
        const w = word as Word | null;
        if (w && /^\d+$/.test(w.v)) {
          fd = w.v;
          word = null;
        }
        endWord();
        const op = /^(<<<|<<-|<<|<&|<>|<|&>>|&>|>>|>&|>\||>)/.exec(s.slice(this.i, this.i + 3))![0];
        this.i += op.length;
        while (s[this.i] === " " || s[this.i] === "\t") this.i++;
        const quoted = /^[^\s;&|<>()]*["'\\]/.test(s.slice(this.i));
        let target = this.word();
        if (op === "<<" || op === "<<-") {
          const body = newWord();
          this.heredocs.push({ delim: target.v, strip: op === "<<-", quoted, word: body });
          target = body;
        }
        cmd.redirs.push({ op, fd, target });
      } else if (c === ";" || c === "&") {
        endPipe();
        this.i += next === c ? 2 : 1;
      } else if (c === "|") {
        if (next === "|") {
          endPipe();
          this.i += 2;
        } else {
          endCmd();
          this.i += next === "&" ? 2 : 1;
        }
      } else if (c === "(") {
        const w = word as Word | null;
        this.i++;
        if (w?.v.endsWith("=")) {
          // Array assignment: its words are data.
          for (const p of this.list(")")) for (const x of p) for (const y of x.words) w.subs.push(...y.subs);
        } else if (!w && !cmd.words.length) {
          cmd.group = this.list(")");
        } else if (s[this.i] === ")") {
          this.i++; // function definition
          endPipe();
        }
      } else if (c === ")") {
        this.i++;
        endPipe();
        // Without an opener it closes nothing that we track.
        if (closer) return list;
      } else {
        word ??= newWord();
        this.piece(word);
      }
    }
    endPipe();
    return list;
  }

  // Skips `((...))`, where `<<` shifts and starts no here-document. Only when it
  // ends in `))`: `((cmd) )` is two subshells.
  arithmetic(): boolean {
    let depth = 0;
    let j = this.i;
    do {
      if (this.s[j] === "(") depth++;
      else if (this.s[j] === ")") depth--;
      j++;
    } while (depth && j < this.s.length);
    if (depth || this.s[j - 2] !== ")") return false;
    this.i = j;
    return true;
  }

  // The branches after `case x in`, up to `esac`: patterns are not commands.
  caseBody(): List {
    const s = this.s;
    const all: List = [];
    for (;;) {
      for (;;) {
        if (/^(\s|\\\n)/.test(s.slice(this.i, this.i + 2))) this.i++;
        else if (s[this.i] === "#") while (this.i < s.length && s[this.i] !== "\n") this.i++;
        else break;
      }
      if (this.i >= s.length) return all;
      if (/^esac(?!\w)/.test(s.slice(this.i, this.i + 5))) {
        this.i += 4;
        return all;
      }
      if (s[this.i] === "(") this.i++;
      while (this.i < s.length && s[this.i] !== ")") {
        if (META.includes(s[this.i])) this.i++;
        else this.piece(newWord());
      }
      this.i++;
      all.push(...this.list(undefined, true));
    }
  }

  bodies(): void {
    for (const h of this.heredocs.splice(0)) {
      let body = "";
      while (this.i < this.s.length) {
        let end = this.s.indexOf("\n", this.i);
        if (end < 0) end = this.s.length;
        const line = this.s.slice(this.i, end);
        this.i = end + 1;
        if ((h.strip ? line.replace(/^\t+/, "") : line) === h.delim) break;
        body += `${line}\n`;
      }
      if (h.quoted) h.word.v = body;
      else new Parser(body).expand(h.word);
    }
  }

  // Text where only `$` and backticks mean something (a here-document body).
  expand(w: Word): void {
    while (this.i < this.s.length) {
      const c = this.s[this.i];
      if (c === "\\") {
        w.v += this.s[this.i + 1] ?? "";
        this.i += 2;
      } else if (c === "$") this.dollar(w);
      else if (c === "`") this.backtick(w);
      else {
        w.v += c;
        this.i++;
      }
    }
  }

  word(): Word {
    const w = newWord();
    while (this.i < this.s.length && !META.includes(this.s[this.i])) this.piece(w);
    return w;
  }

  piece(w: Word): void {
    const s = this.s;
    const c = s[this.i];
    if (c === "'") {
      let end = s.indexOf("'", this.i + 1);
      if (end < 0) end = s.length;
      w.v += s.slice(this.i + 1, end);
      this.i = end + 1;
    } else if (c === '"') {
      this.i++;
      while (this.i < s.length && s[this.i] !== '"') {
        if (s[this.i] === "\\" && '$`"\\\n'.includes(s[this.i + 1] ?? " ")) {
          if (s[this.i + 1] !== "\n") w.v += s[this.i + 1];
          this.i += 2;
        } else if (s[this.i] === "$" && s[this.i + 1] !== "'") this.dollar(w);
        else if (s[this.i] === "`") this.backtick(w);
        else w.v += s[this.i++];
      }
      this.i++;
    } else if (c === "$") this.dollar(w);
    else if (c === "`") this.backtick(w);
    else if (c === "\\") {
      w.v += s[this.i + 1] ?? "";
      this.i += 2;
    } else {
      w.v += c;
      this.i++;
    }
  }

  dollar(w: Word): void {
    const s = this.s;
    const rest = s.slice(this.i + 1, this.i + 3);
    if (rest === "((") {
      this.i++;
      if (this.arithmetic()) return;
      this.i--;
    }
    if (rest[0] === "(") {
      this.i += 2;
      w.subs.push({ list: this.list(")"), process: false });
      w.v += "$()";
    } else if (rest[0] === "{") {
      let depth = 1;
      let j = this.i + 2;
      for (; j < s.length && depth; j++) {
        if (s[j] === "{") depth++;
        else if (s[j] === "}") depth--;
      }
      const body = s.slice(this.i + 2, depth ? j : j - 1);
      this.i = j;
      const m = /^([#!]?)([A-Za-z_]\w*)(.*)$/s.exec(body);
      if (m) {
        const [, pre, name, op] = m;
        // ${#X} is a length, ${X:+y} a presence check, ${!X*} a list of names.
        const value = pre !== "#" && !/^:?\+/.test(op) && !(pre === "!" && /^[*@]|^\[[@*]\]/.test(op));
        w.vars.push({ name, value });
        if (op.includes("$") || op.includes("`")) new Parser(op).expand(w);
      }
      w.v += `\${${body}}`;
    } else if (rest[0] === "'") {
      let j = this.i + 2;
      while (j < s.length && s[j] !== "'") j += s[j] === "\\" ? 2 : 1;
      w.v += s.slice(this.i + 2, j);
      this.i = j + 1;
    } else {
      const m = /^[A-Za-z_]\w*/.exec(s.slice(this.i + 1));
      if (m) {
        w.vars.push({ name: m[0], value: true });
        w.v += `$${m[0]}`;
        this.i += 1 + m[0].length;
      } else {
        w.v += "$";
        this.i++;
      }
    }
  }

  backtick(w: Word): void {
    let j = this.i + 1;
    let inner = "";
    while (j < this.s.length && this.s[j] !== "`") {
      if (this.s[j] === "\\" && "`$\\".includes(this.s[j + 1] ?? " ")) j++;
      inner += this.s[j++];
    }
    this.i = j + 1;
    w.subs.push({ list: new Parser(inner).list(), process: false });
    w.v += "$()";
  }
}

export const parse = (command: string): List => new Parser(command).list();

// ─── What prints a secret ────────────────────────────────────────────────────

export type Finding = { rule: string; program: string; hint?: string };

export function isEnvPath(p: string): boolean {
  const base = p.replace(/\/+$/, "").split(/[/:=]/).pop() ?? "";
  // .env*, but not .envoy.yaml, .environment or code such as .env.ts.
  return base.startsWith(".env") && !/^\.(envoy|environment)|\.(example|sample|template|[cm]?[jt]sx?|py|md)$/.test(base);
}

export function isSecretName(name: string): boolean {
  if (/_(PATH|FILE|DIR|NAME|LEN|COUNT|ID|URL|URI|ARN)$/i.test(name) || /^keys?$/.test(name)) return false;
  if (/^(issue|cache|sort|primary|foreign|partition|project|idempotency)_?key$/i.test(name)) return false;
  if (/(TOKEN(?!S|IZ)|SECRET|PASSWORD|PASSWD|APIKEY)/i.test(name)) return true;
  const parts = name.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toUpperCase().split("_");
  return parts.some((p) => p === "KEY" || p === "CREDENTIAL" || p === "CREDENTIALS");
}

const GREPS = new Set(["grep", "egrep", "fgrep", "rg", "ag"]);
const SCRIPTED = new Set(["sed", "awk", "gawk", "jq", "yq"]);
const PRINTERS = new Set([
  ...GREPS,
  ...SCRIPTED,
  ..."cat head tail less more most bat batcat nl tac rev strings xxd od hexdump base64 base32 paste column sort uniq fold fmt pr expand zcat cut tr diff comm".split(" "),
]);
const HASHES = new Set("wc sha1sum sha224sum sha256sum sha384sum sha512sum md5sum b2sum cksum shasum".split(" "));
const KEYWORDS = new Set("if then elif else do while until ! { } fi done esac".split(" "));
// Wrappers that run another command, with their options that take a value.
const WRAPPERS: Record<string, string[]> = {
  sudo: ["-u", "-g", "-h", "-p", "-C", "-D", "-r", "-t", "-U"],
  doas: ["-u", "-C"],
  builtin: [],
  command: [],
  exec: ["-a"],
  nohup: [],
  setsid: [],
  time: [],
  nice: ["-n"],
  ionice: ["-c", "-n"],
  stdbuf: ["-i", "-o", "-e"],
  timeout: ["-s", "-k", "--signal", "--kill-after"],
  env: ["-u", "-C", "--unset", "--chdir"],
};

const baseName = (p: string) => p.split("/").pop() ?? p;

// The command a simple command really runs, past keywords, assignments and wrappers.
function unwrap(words: Word[]): { name: string; args: Word[] } {
  let i = 0;
  const skip = () => {
    while (i < words.length && (KEYWORDS.has(words[i].v) || /^[A-Za-z_]\w*\+?=/.test(words[i].v))) i++;
  };
  skip();
  for (;;) {
    const name = baseName(words[i]?.v ?? "");
    const rest = words.slice(i + 1);
    if (name === "op" && rest[0]?.v === "run") {
      const dash = words.findIndex((w, j) => j > i && w.v === "--");
      if (dash < 0) return { name, args: rest };
      i = dash + 1;
    } else if (name === "mise" && /^(x|exec)$/.test(rest[0]?.v ?? "") && words.some((w) => w.v === "--")) {
      i = words.findIndex((w) => w.v === "--") + 1;
    } else if (Object.hasOwn(WRAPPERS, name)) {
      if (name === "command" && /^-[vV]$/.test(rest[0]?.v ?? "")) return { name, args: rest };
      let j = i + 1;
      while (j < words.length && (words[j].v.startsWith("-") || (name === "env" && words[j].v.includes("=")))) {
        j += WRAPPERS[name].includes(words[j].v) ? 2 : 1;
      }
      if (name === "timeout") j++; // the duration
      // With nothing left to run, the wrapper is the command (`env` is a dump).
      if (j >= words.length) return { name, args: rest };
      i = j;
    } else return { name, args: rest };
    skip();
  }
}

// Flags and operands of a command. `valued` options take the next word.
function split(args: Word[], valued: string[]) {
  const flags: string[] = [];
  const values: [string, string][] = [];
  const operands: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i].v;
    if (a === "--") {
      operands.push(...args.slice(i + 1).map((w) => w.v));
      break;
    }
    if (!a.startsWith("-") || a === "-") {
      operands.push(a);
      continue;
    }
    flags.push(a);
    const long = /^(--[\w-]+)=(.*)$/s.exec(a);
    if (long) values.push([long[1], long[2]]);
    else if (valued.includes(a)) values.push([a, args[++i]?.v ?? ""]);
    else if (!a.startsWith("--") && valued.includes(a.slice(0, 2))) values.push([a.slice(0, 2), a.slice(2)]);
  }
  return { flags, values, operands };
}

const VALUED: Record<string, string[]> = {
  grep: ["-e", "-f", "-m", "-A", "-B", "-C", "-d", "-D"],
  rg: ["-e", "-f", "-m", "-A", "-B", "-C", "-g", "-t", "-T", "-M", "-E", "-j", "-d", "-r"],
  sed: ["-e", "-f"],
  awk: ["-F", "-v", "-f"],
  jq: ["-f", "--arg", "--argjson", "--indent"],
  cut: ["-d", "-f", "-c", "-b"],
  head: ["-n", "-c"],
  tail: ["-n", "-c"],
  diff: ["-x", "-X"],
  sort: ["-o", "-k", "-t"],
};
const valuedFor = (name: string) =>
  VALUED[name === "egrep" || name === "fgrep" ? "grep" : name === "gawk" ? "awk" : name === "ag" ? "rg" : name] ?? [];

// A pattern that can only match a name at the start of a line, for grep -o.
const NAME_PART = String.raw`(?:\[(?:A-Z|a-z|0-9|_|\[:(?:upper|lower|alpha|alnum|digit):\])+\]|\\w|[A-Za-z0-9_])(?:[*+?]|\{\d*,?\d*\})?`;
const NAMES_ONLY_GREP = new RegExp(String.raw`^\^(?:\(export (?:[+*])?\)\?|export )?(?:${NAME_PART})+=?\$?$`);

const NAMES_ONLY_JQ =
  /^\s*(?:(?:\.[\w.[\]]*)?\s*\|\s*)?(?:keys(?:_unsorted)?(?:\[\])?|length)\s*$|^\s*\.[\w.[\]]*\.(?:label|title|name|id)\s*$/;

// True when the command's output holds names, counts or hashes, not values.
function reduces(name: string, args: Word[]): boolean {
  if (HASHES.has(name)) return true;
  const { flags, values, operands } = split(args, valuedFor(name));
  // Letters after an option that takes a value are its value: `-eclient`.
  const short = (letters: string) =>
    flags.some((f) => {
      if (!/^-[A-Za-z]/.test(f)) return false;
      for (const l of f.slice(1)) {
        if (letters.includes(l)) return true;
        if (valuedFor(name).includes(`-${l}`)) return false;
      }
      return false;
    });
  const value = (...opts: string[]) => values.find(([o]) => opts.includes(o))?.[1];
  const script = value("-e") ?? operands[0] ?? "";
  if (GREPS.has(name)) {
    if (short(name === "rg" || name === "ag" ? "clq" : "clqL")) return true;
    if (flags.some((f) => /^--(count|quiet|silent|files-with(out)?-match(es)?)$/.test(f))) return true;
    return (short("o") || flags.includes("--only-matching")) && NAMES_ONLY_GREP.test(value("--regexp") ?? script);
  }
  // Writing into a file prints nothing.
  if (name === "sed" && flags.some((f) => /^(-[nEr]*i|--in-place)/.test(f))) return true;
  if (name === "sort") return !/^(\/dev\/(stdout|stderr|tty))?$/.test(value("-o", "--output") ?? "");
  if (name === "diff") return short("q") || flags.includes("--brief");
  if (name === "cut") return value("-d", "--delimiter") === "=" && value("-f", "--fields") === "1";
  if (name === "sed") return /^s([/|#,:])=\.\*\$?\1[^\\&]*\1g?p?$/.test(script) || script === "$=";
  if (name === "awk" || name === "gawk") {
    const program = operands[0] ?? "";
    if (/^\s*END\s*\{\s*print\s+NR\s*\}\s*$/.test(program)) return true;
    return value("-F") === "=" && /^\s*(!?\/[^\/]*\/\s*)?\{\s*print\s+\$1\s*\}\s*$/.test(program);
  }
  if (name === "jq") return NAMES_ONLY_JQ.test((operands[0] ?? "").replace(/^\s*\[(.*)\]\s*$/s, "$1"));
  return false;
}

// Does the command send its standard output into a file?
const toFile = (cmd: Cmd) =>
  cmd.redirs.some(
    (r) =>
      (r.op === "&>" || r.op === "&>>" || (/^(>>?|>\|)$/.test(r.op) && (r.fd === "" || r.fd === "1"))) &&
      !/^\/(dev\/(stdout|stderr|tty)|(dev|proc\/self)\/fd\/[12])$/.test(r.target.v),
  );

// What a later stage of a pipeline does with a secret on its input.
function passesOn(cmd: Cmd): boolean {
  if (cmd.group) return cmd.group.some((pipe) => pipe.some(passesOn));
  const { name, args } = unwrap(cmd.words);
  if (reduces(name, args)) return false;
  if (name === "read") return cmd.words[0].v === "while";
  if (name === "xargs") {
    const inner = split(args, ["-I", "-n", "-P", "-d", "-L", "-a", "-E", "-s"]).operands[0];
    return inner === undefined || PRINTERS.has(baseName(inner)) || /^(echo|printf)$/.test(inner);
  }
  // Anything else consumes the input: `docker login --password-stdin`, curl, ...
  return PRINTERS.has(name) || name === "tee";
}

const envFileHint = (path: string) =>
  `names only: grep -oE '^(export )?[A-Z_][A-Z0-9_]*=' ${quote(path)} ; a count or hash: wc -l ${quote(path)} or sha256sum ${quote(path)}`;
// Variables and globs in the path must still work in the suggested command.
const quote = (s: string): string =>
  s.includes("$()") ? quote(s.replace(/^.*\$\(\)/, "<folder>")) : /^[\w./~*?-]+$/.test(s) ? s : /^[\w./~${}-]+$/.test(s) ? `"${s}"` : `'${s.replaceAll("'", `'\\''`)}'`;
const envFile = (program: string, path: string): Finding => ({ rule: "env-file", program, hint: envFileHint(path) });
const envDump = (program: string): Finding => ({ rule: "env-dump", program, hint: "names only: compgen -e" });
const secretVar = (program: string, name: string): Finding => ({
  rule: "secret-var",
  program,
  hint: `its length: echo \${#${name}} ; a hash: printf %s "$${name}" | sha256sum ; is it set: [ -n "$${name}" ] && echo set`,
});

// The words of a command that can name a file to use: not those that leave one
// out (`find ! -name X`, `-path X -prune`, `grep -v X`).
function named(words: Word[]): string[] {
  const w = words.map((x) => x.v);
  if (GREPS.has(unwrap(words).name) && w.some((a) => /^-[a-zA-Z]*v/.test(a))) return [];
  const pruned = (i: number) => w.slice(i + 1).find((x) => /^-(prune|exec|execdir|ok|print0?|delete)$/.test(x)) === "-prune";
  return w.filter((_, i) => !(/^-i?(name|path|wholename|regex)$/.test(w[i - 1] ?? "") && (/^(!|-not)$/.test(w[i - 2] ?? "") || pruned(i))));
}

// A grep that keeps only variables named at the start of the line, none secret.
function selectsNames(cmd: Cmd): boolean {
  const { name, args } = unwrap(cmd.words);
  if (!GREPS.has(name)) return false;
  const { flags, values, operands } = split(args, valuedFor(name));
  const pattern = values.find(([o]) => o === "-e")?.[1] ?? operands[0] ?? "";
  const patterns = values.filter(([o]) => o === "-e").map(([, v]) => v);
  if (!patterns.length) patterns.push(pattern);
  // -v keeps the rest, -A -B -C add lines of other variables.
  if (flags.some((f) => /^-([a-zA-Z]*[vABC]|\d)|^--(invert|after|before|context)/.test(f))) return false;
  return patterns.every((p) => /^\^\(?[A-Za-z_]/.test(p) && !/TOKEN|KEY|SECRET|PASS|AUTH|CRED/i.test(p));
}

// The finding for a command whose output is shown, or null.
function source(cmd: Cmd, name: string, args: Word[], earlier: Cmd[], later: () => Cmd[]): Finding | null {
  const inputs = cmd.redirs.filter((r) => r.op === "<").map((r) => r.target.v);
  const plain = args.map((w) => w.v);
  const operandsOf = () => split(args, valuedFor(name));

  const environ = (p: string) => /^\/proc\/[^/]+\/environ$/.test(p);
  // Another process's environment: fine when narrowed to named variables, which
  // is how agents look up their own settings there.
  if (PRINTERS.has(name) && !reduces(name, args) && [...plain, ...inputs].some(environ) && !later().some(selectsNames)) return envDump(name);
  if (name === "jq" || name === "awk" || name === "gawk") {
    const program = split(args, valuedFor(name)).operands[0] ?? "";
    const dumps = name === "jq" ? /^\s*\[?\s*(env|\$ENV)\s*\]?\s*($|\|(?!\s*keys))/ : /for\s*\([^)]*\bin\s+ENVIRON\b/;
    if (dumps.test(program)) return envDump(name);
    const wanted = name === "jq" ? /(?<![.\w])(?:env|\$ENV)\.([A-Za-z_]\w*)/.exec(program)?.[1] : undefined;
    if (wanted && isSecretName(wanted)) return secretVar(name, wanted);
  }

  // `$(< file)` prints the file like cat.
  if (!cmd.words.length && inputs.some(isEnvPath)) return envFile("cat", inputs.find(isEnvPath)!);

  if (name === "env") return envDump(name);
  if (name === "printenv") {
    const names = plain.filter((a) => !a.startsWith("-"));
    if (!names.length) return envDump(name);
    const secret = names.find(isSecretName);
    return secret ? secretVar(name, secret) : null;
  }
  if (name === "set") return plain.length ? null : envDump(name);
  if (name === "export") {
    if (plain.every((a) => a === "-p")) return envDump(name);
    const secret = plain.includes("-p") ? plain.find(isSecretName) : undefined;
    return secret ? secretVar(name, secret) : null;
  }
  if (name === "declare" || name === "typeset") {
    const flags = plain.filter((a) => /^[-+]/.test(a)).join("");
    if (/[fF]/.test(flags)) return null;
    const names = plain.filter((a) => !/^[-+]/.test(a));
    if (!names.length) return envDump(name);
    const secret = flags.includes("p") ? names.find(isSecretName) : undefined;
    return secret ? secretVar(name, secret) : null;
  }

  const printsArgs = /^(echo|printf|print)$/.test(name);
  if (printsArgs || PRINTERS.has(name) || name === "tee") {
    const fed = cmd.redirs.filter((r) => r.op.startsWith("<<")).map((r) => r.target);
    const shown = printsArgs ? (plain[0] === "-v" ? [] : [...args, ...fed]) : fed;
    for (const w of shown) {
      const v = w.vars.find((x) => x.value && isSecretName(x.name));
      if (v) return secretVar(name, v.name);
    }
  }

  if (name === "op") {
    const { operands, flags } = split(args, ["--account", "--vault", "--session", "--config", "--format", "--fields", "--encoding", "--in-file", "-i", "--file-mode", "--cache", "-o", "--out-file", "--output"]);
    const sub = `${operands[0]} ${operands[1]}`;
    const prints = operands[0] === "read" || operands[0] === "inject" || sub === "item get" || sub === "document get";
    if (!prints || flags.some((f) => /^(-o|--out-file|--output|--help|-h)\b/.test(f))) return null;
    return { rule: "op-output", program: name, hint: `a length or hash: op read 'op://<vault>/<item>/<field>' | wc -c (or | sha256sum); to use it: VALUE="$(op read ...)" or op run -- <command>` };
  }

  if (name === "git") {
    const { operands, flags } = split(args, ["-C", "-c", "--git-dir", "--work-tree", "--grep", "-S", "-G", "--author"]);
    const sub = operands[0];
    const shows =
      /^(show|diff|blame|cat-file|grep|annotate)$/.test(sub ?? "") ||
      (sub === "log" && flags.some((f) => /^(-p|-u|--patch)$/.test(f)));
    if (!shows || flags.some((f) => /^(--stat|--name-only|--name-status|--no-patch|--quiet|--exit-code-only|-l|-c|--count)$/.test(f))) return null;
    if (sub === "show" && flags.includes("-s")) return null;
    if (sub === "cat-file" && flags.some((f) => /^-[ets]$/.test(f))) return null;
    // `:!x`, `:^x` and `:(exclude)x` are pathspecs that leave files out.
    const path = (sub === "grep" ? operands.slice(2) : operands.slice(1)).find((p) => !/^:([!^]|\([^)]*exclude)/.test(p) && isEnvPath(p));
    return path ? envFile(`git`, path.split(":").pop()!) : null;
  }

  if (name === "dd") {
    const input = plain.find((a) => a.startsWith("if="))?.slice(3) ?? inputs[0];
    return input && isEnvPath(input) && !plain.some((a) => a.startsWith("of=")) ? envFile(name, input) : null;
  }

  if (name === "find") {
    const exec = plain.findIndex((a) => /^-(exec|execdir|ok)$/.test(a));
    if (exec < 0 || !PRINTERS.has(baseName(plain[exec + 1] ?? ""))) return null;
    const inner = args.slice(exec + 2);
    if (reduces(baseName(plain[exec + 1]), inner)) return null;
    const hit = named(args.slice(0, exec)).find(isEnvPath);
    return hit ? envFile(name, hit) : null;
  }

  if (name === "xargs") {
    const { operands, values } = split(args, ["-I", "-n", "-P", "-d", "-L", "-a", "-E", "-s"]);
    const inner = operands[0];
    // Without a command, or with echo, xargs prints what it reads.
    if (inner === undefined || /^(echo|printf)$/.test(inner)) {
      if (inputs.some(environ)) return envDump(name);
      const read = [...values.filter(([o]) => o === "-a" || o === "--arg-file").map(([, v]) => v), ...inputs].find(isEnvPath);
      return read ? envFile(name, read) : null;
    }
    if (!PRINTERS.has(baseName(inner))) return null;
    if (reduces(baseName(inner), args.slice(plain.indexOf(inner) + 1))) return null;
    const hit = [...earlier, cmd].flatMap((c) => named(c.words)).find(isEnvPath);
    return hit ? envFile(name, hit) : null;
  }

  if (!PRINTERS.has(name) && name !== "tee") return null;
  if (reduces(name, args)) return null;
  const { operands, values, flags } = operandsOf();
  let files = operands;
  // The first operand of grep, sed, awk and jq is a pattern or script, not a file.
  if ((GREPS.has(name) || SCRIPTED.has(name)) && !values.some(([o]) => /^(-e|-f|--regexp|--file)$/.test(o))) files = operands.slice(1);
  if (name === "tee" || name === "tr") files = [];
  if (GREPS.has(name)) {
    const globs = values.filter(([o]) => o === "-g" || o === "--glob" || o === "--include").map(([, v]) => v);
    files = [...files, ...globs.filter((g) => !g.startsWith("!"))];
  }
  if (GREPS.has(name) && flags.includes("--files")) return null;
  const hit = [...files, ...inputs].find(isEnvPath);
  return hit ? envFile(name, hit) : null;
}

function analyze(list: List, visible: boolean): Finding | null {
  for (const pipe of list) {
    // through[i]: what stage i prints gets through all later stages.
    const through: boolean[] = [];
    for (let i = pipe.length - 1, all = visible; i >= 0; i--) {
      through[i] = all;
      all = all && passesOn(pipe[i]) && !toFile(pipe[i]);
    }
    for (let i = 0; i < pipe.length; i++) {
      const cmd = pipe[i];
      const shown = !toFile(cmd) && through[i];
      const { name, args } = unwrap(cmd.words);
      const printsArgs = /^(echo|printf|print)$/.test(name);
      const prints = PRINTERS.has(name);
      // Substitutions first: their output is an argument of this command.
      const words = [...cmd.words.map((w) => [w, false] as const), ...cmd.redirs.map((r) => [r.target, r.op.startsWith("<")] as const)];
      for (const [w, input] of words) {
        for (const sub of w.subs) {
          const found = analyze(sub.list, shown && (printsArgs || (prints && (input || sub.process))));
          if (found) return found;
        }
      }
      if (cmd.group) {
        const found = analyze(cmd.group, shown);
        if (found) return found;
      } else if (shown) {
        const found = source(cmd, name, args, name === "xargs" ? pipe.slice(0, i) : [], () => pipe.slice(i + 1));
        if (found) return found;
      }
    }
  }
  return null;
}

export const checkCommand = (command: string): Finding | null => analyze(parse(command), true);

// ─── Tool calls ──────────────────────────────────────────────────────────────

const SHELLS = new Set(["bash", "powershell"]);
const GREP_TOOLS = new Set(["grep", "ffgrep", "multi_grep", "fff-multi-grep"]);
const CONTEXT_TOOLS = /^ctx_(execute|execute_file|batch|batch_execute|index)$/;

// The shell commands a tool call runs.
function commandsOf(tool: string, input: any): string[] {
  if (SHELLS.has(tool)) return [String(input?.command ?? "")];
  if (!CONTEXT_TOOLS.test(tool)) return [];
  if (tool.startsWith("ctx_batch"))
    return (input?.commands ?? []).map((c: any) => String(typeof c === "string" ? c : (c?.command ?? "")));
  return /^(shell|bash|sh)$/.test(input?.language ?? "") ? [String(input?.code ?? "")] : [];
}

// The text a tool call would put into a file or run.
function newTextOf(tool: string, input: any): string[] {
  if (tool === "write") return [input?.content];
  if (tool === "edit") return [input?.newText, ...(input?.edits ?? []).map((e: any) => e?.newText)];
  if (tool.startsWith("ctx_execute")) return [input?.code];
  return commandsOf(tool, input);
}

export function checkToolCall(tool: string, input: any): Finding | null {
  if (newTextOf(tool, input).some((t) => typeof t === "string" && COMPLETE_MASK.test(t)))
    return { rule: "mask-write", program: programOf(tool, input) };
  for (const command of commandsOf(tool, input)) {
    const found = checkCommand(command);
    if (found) return found;
  }
  const paths: unknown[] =
    tool === "read" ? [input?.path] : GREP_TOOLS.has(tool) ? [input?.path, input?.glob] : CONTEXT_TOOLS.test(tool) ? [input?.path, input?.file] : [];
  const hit = paths.find((p): p is string => typeof p === "string" && isEnvPath(p.replace(/^@/, "")));
  return hit ? envFile(tool, hit.replace(/^@/, "")) : null;
}

// A program name that is safe to count: never a path, file name or argument.
const COUNTED = new Set([...PRINTERS, ..."env printenv set export declare typeset echo printf op git dd find xargs gc bd gh kubectl docker curl ssh python python3 node npm make just".split(" ")]);
function programOf(tool: string, input: any): string {
  const command = commandsOf(tool, input)[0];
  if (command === undefined) return tool;
  const name = unwrap(parse(command)[0]?.[0]?.words ?? []).name;
  return COUNTED.has(name) ? name : "other";
}

// ─── Lines of env files in the output of a folder-wide search ─────────────────
// Two tests, because output formats differ: a line under an env file's name, and
// a line that holds an assignment from an env file below the searched folders
// (`grep -h`, `xargs grep`, `rg --heading` and context lines drop the name).

const WITHHELD = "[secret guard: lines from env files withheld]";
const UNCHECKED = "[secret guard: too many folders to find every env file; lines of one may be shown. Search a smaller folder.]";

// Quotes and escapes differ between output formats.
const unquoted = (s: string) => s.replace(/["'\\]/g, "");
// Values that are settings, not secrets.
const COMMON = /^(\$.*|\d+|true|false|production|development|staging|localhost|127\.0\.0\.1|utf-?8|warning)$/i;

// The start of every `NAME=value` line of the env files below `roots`, nearest
// first. `complete` is false when there were too many folders to look at all.
export function envAssignments(roots: string[]): { lines: string[]; complete: boolean } {
  const found = new Set<string>();
  const seen = new Set<string>();
  let budget = 5000; // folders, so that a search of $HOME stays quick
  const read = (file: string) => {
    try {
      const info = statSync(file);
      if (!info.isFile() || info.size > 262144) return;
      for (const line of readFileSync(file, "utf8").split("\n")) {
        const m = /^\s*(?:export\s+)?([A-Za-z_]\w*)=(.*?)\s*$/.exec(line);
        const value = unquoted(m?.[2] ?? "");
        // Only the start of the value: a later step may cut the line short.
        if (m && value.length >= 6 && !COMMON.test(value)) found.add(`${m[1]}=${value.slice(0, 12)}`);
      }
    } catch {
      // Unreadable: the search cannot read it either.
    }
  };
  const queue = roots.map((dir) => ({ dir, depth: 0 }));
  for (let i = 0; i < queue.length; i++) {
    const { dir, depth } = queue[i];
    if (seen.has(dir)) continue;
    if (--budget < 0) return { lines: [...found], complete: false };
    seen.add(dir);
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of entries) {
      const path = join(dir, e.name);
      if (e.isDirectory()) {
        if (depth < 10 && e.name !== ".git" && e.name !== "node_modules") queue.push({ dir: path, depth: depth + 1 });
      } else if (isEnvPath(e.name)) read(path);
    }
  }
  return { lines: [...found], complete: true };
}

export function withholdEnvLines(text: string, assignments: string[] = []): string {
  const out: string[] = [];
  let inEnvFile = false;
  let changed = false;
  for (const line of text.split("\n")) {
    const bare = line.replace(ANSI, "");
    let hide = false;
    const grouped = /^ ?\d+[:-]/.test(bare);
    // `path:line`, `path:12: line`, `path-12- line`, `rev:path:line`, `path\0line`
    const prefixed = grouped ? null : /^([^\s\0]+?)(?:\0|:|-\d+-)(.*)$/.exec(bare);
    const file = prefixed && (isEnvPath(prefixed[1]) || isEnvPath(/^([^\s:]+)/.exec(prefixed[2])?.[1] ?? ""));
    if (grouped) hide = inEnvFile;
    else if (file) hide = !/^\d*$/.test(prefixed![2]); // a count stays
    else if (bare && !bare.startsWith("[")) inEnvFile = !/\s/.test(bare.replace(/\s+[[(].*$/, "")) && isEnvPath(bare.replace(/\s+[[(].*$/, ""));
    else inEnvFile = false;
    if (!hide && assignments.length) {
      const plain = unquoted(bare);
      hide = assignments.some((a) => plain.includes(a));
    }
    if (!hide) out.push(line);
    else {
      changed = true;
      if (out[out.length - 1] !== WITHHELD) out.push(WITHHELD);
    }
  }
  return changed ? out.join("\n") : text;
}

const searches = (list: List): boolean =>
  list.some((pipe) =>
    pipe.some((c) => {
      const { name, args } = unwrap(c.words);
      return (
        GREPS.has(name) ||
        (name === "git" && args.some((a) => a.v === "grep")) ||
        ((name === "find" || name === "xargs" || name === "fd") && args.some((a) => GREPS.has(baseName(a.v)))) ||
        (!!c.group && searches(c.group)) ||
        c.words.some((w) => w.subs.some((s) => searches(s.list)))
      );
    }),
  );

// The folders a search may read: every folder it names, then the working one.
function searchRoots(cwd: string, words: string[]): string[] {
  const roots: string[] = [];
  for (const word of words) {
    const path = resolve(cwd, word.replace(/^(~|\$HOME|\$\{HOME\})(?=\/|$)/, homedir()));
    try {
      if (!word.startsWith("-") && statSync(path).isDirectory()) roots.push(path);
    } catch {
      // Not a path.
    }
  }
  return [...roots, cwd];
}

const wordsOf = (list: List): string[] =>
  list.flatMap((pipe) => pipe.flatMap((c) => [...c.words.map((w) => w.v), ...(c.group ? wordsOf(c.group) : [])]));

// ─── Extension ───────────────────────────────────────────────────────────────

const RULES: Record<string, string> = {
  "env-file": "this would print the content of an env file (.env*, .envrc)",
  "env-dump": "this would print every environment variable, secrets included",
  "secret-var": "this would print the value of a variable named like a key, token, secret or password",
  "op-output": "this would print a 1Password secret",
  "mask-write": "the text holds a mask ([REDACTED:...]) in place of a real value, and writing it would destroy that value",
};

function refusal(f: Finding): string {
  const way =
    f.rule === "mask-write"
      ? "The real value is still in the file: edit other parts and leave that one alone. To mention a mask, leave out its brackets."
      : `Instead, ${f.hint}`;
  return `Refused by the secret guard (${f.rule}): ${RULES[f.rule]}. ${way}\nDo not work around it; if you need the value itself, ask your owner.`;
}

const BROKE = "The secret guard broke on this call. Report that to your owner; do not work around it.";

export default function secretGuard(pi: ExtensionAPI): void {
  const env = process.env;
  const herdsman = ["PI_HERDSMAN_AGENT_DEFINITION", "PI_HERDSMAN_LABEL", "PI_HERDSMAN_OWNER_SESSION_ID"].some((n) => env[n]);
  const city = ["GC_AGENT", "GC_SESSION_NAME", "GC_SESSION_ID"].some((n) => env[n]);
  const agentType = env.GC_TEMPLATE || env.PI_HERDSMAN_AGENT_DEFINITION || env.GC_AGENT || "user";
  let off = false;

  const record = (ctx: any, action: "refused" | "masked" | "failed", rule: string, program: string) => {
    try {
      const file: string | undefined = ctx?.sessionManager?.getSessionFile?.();
      pi.events.emit("pi-otel:log", {
        eventName: "pi.secret_guard",
        severity: action === "failed" ? "error" : "info",
        body: `secret guard: ${action}`,
        attributes: {
          "secret_guard.action": action,
          "secret_guard.rule": rule,
          "secret_guard.program": program,
          "secret_guard.agent_type": agentType,
          // pi-otel's key: the session file's name, else the bare id.
          "pi.session.id": file ? baseName(file).replace(/\.jsonl$/, "") : (ctx?.sessionManager?.getSessionId?.() ?? ""),
        },
      });
    } catch {
      // Counting must never change what is refused or masked.
    }
  };

  // Only Kuba's own Pi gets the switch: city and herdsman agents have none.
  if (!city && !herdsman) {
    pi.registerCommand("secret-guard", {
      description: "Secret guard for this session: off | on",
      handler: async (args: string, ctx: any) => {
        const arg = args.trim();
        if (arg === "off" || arg === "on") off = arg === "off";
        ctx.ui.setStatus("secret-guard", off ? "⚠ secret guard OFF" : undefined);
        ctx.ui.notify(`Secret guard is ${off ? "OFF for this session (/reload or /secret-guard on)" : "on"}`, off ? "warning" : "info");
      },
    });
  }

  pi.on("session_start", (_event, ctx: any) => {
    off = false;
    ctx?.ui?.setStatus?.("secret-guard", undefined);
  });

  pi.on("tool_call", (event: any, ctx: any) => {
    if (off) return undefined;
    try {
      const found = checkToolCall(event.toolName, event.input);
      if (!found) return undefined;
      record(ctx, "refused", found.rule, found.program);
      return { block: true, reason: refusal(found) };
    } catch {
      record(ctx, "failed", "guard-broke", "other");
      return { block: true, reason: `Refused: ${BROKE}` };
    }
  });

  // Returns the changed parts of a tool result, or null when it is clean.
  const clean = (result: any, tool: string, input: any, ctx: any) => {
    const found = new Set<string>();
    const commands = commandsOf(tool, input);
    let withheld = false;
    let complete = true;
    let withhold = (text: string) => text;
    if (GREP_TOOLS.has(tool) || commands.some((c) => searches(parse(c)))) {
      const named = [...commands.flatMap((c) => wordsOf(parse(c))), ...(typeof input?.path === "string" ? [input.path] : [])];
      const env = envAssignments(searchRoots(ctx?.cwd ?? process.cwd(), named));
      complete = env.complete;
      withhold = (text) => {
        const kept = withholdEnvLines(text, env.lines);
        if (kept !== text) withheld = true;
        return kept;
      };
    }
    const patch: Record<string, unknown> = {};
    for (const key of ["content", "details", "structuredContent"]) {
      const value = maskDeep(result[key], found, new Map(), withhold);
      if (value !== result[key]) patch[key] = value;
    }
    // Never silent about what was not checked.
    const content = (patch.content ?? result.content) as any[] | undefined;
    if (!complete && !content?.some((p) => p?.text === UNCHECKED)) patch.content = [...(content ?? []), { type: "text", text: UNCHECKED }];
    // Pi drops the structured output when only the content is replaced.
    if (patch.content && !patch.structuredContent && result.structuredContent !== undefined) patch.structuredContent = result.structuredContent;
    if (withheld) record(ctx, "refused", "env-lines", GREP_TOOLS.has(tool) ? tool : "grep");
    for (const kind of found) record(ctx, "masked", `mask:${kind}`, programOf(tool, input));
    return Object.keys(patch).length ? patch : null;
  };

  const withheldResult = () => ({
    content: [{ type: "text" as const, text: `[Output withheld: ${BROKE}]` }],
    details: {},
    structuredContent: undefined,
    isError: true,
  });

  const inputs = new Map<string, any>();

  pi.on("tool_result", (event: any, ctx: any) => {
    if (off) return undefined;
    try {
      inputs.set(event.toolCallId, event.input);
      return clean(event, event.toolName, event.input, ctx) ?? undefined;
    } catch {
      record(ctx, "failed", "guard-broke", "other");
      return withheldResult();
    }
  });

  // Again on the finished message: a later extension may have added text to it.
  pi.on("message_end", (event: any, ctx: any) => {
    const message = event.message;
    if (off || message?.role !== "toolResult") return undefined;
    try {
      const patch = clean(message, message.toolName, inputs.get(message.toolCallId), ctx);
      inputs.delete(message.toolCallId);
      return patch ? { message: { ...message, ...patch } } : undefined;
    } catch {
      record(ctx, "failed", "guard-broke", "other");
      return { message: { ...message, ...withheldResult() } };
    }
  });
}
