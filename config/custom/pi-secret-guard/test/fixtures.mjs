// Made-up secrets, built at run time so no file of this repo holds one.
import { randomBytes } from "node:crypto";
import fs from "node:fs";

const rand = (n) => randomBytes(n).toString("hex").slice(0, n);

export const tokens = () => ({
  ops: `ops_${rand(80)}`,
  anthropic: `sk-ant-api03-${rand(40)}`,
  openai: `sk-proj-1${rand(40)}`,
  github: `ghp_${rand(36)}`,
  slack: `xoxb-${rand(12)}-${rand(12)}`,
  aws: `AKIA${rand(16).toUpperCase()}`,
  logfire: `pylf_v1_eu_${rand(32)}`,
});

export const pem = () => {
  const word = "PRIVATE KEY";
  const body = Array.from({ length: 4 }, () => randomBytes(48).toString("base64")).join("\n");
  return `-----BEGIN ${word}-----\n${body}\n-----END ${word}-----`;
};

// The shape of Pi's auth.json.
export const loginFile = (token) =>
  JSON.stringify({
    anthropic: { type: "oauth", access: token, refresh: `r-${token}`, expires: 1800000000000 },
    "openai-codex": { type: "oauth", access: `c-${token}`, refresh: `d-${token}`, expires: 1800000000000, accountId: "made-up" },
  });

export const madeUpMask = () => `[REDACTED:ops:${rand(8)}]`;

export function cases() {
  const mask = madeUpMask();
  const fill = (v) =>
    typeof v === "string"
      ? v.replaceAll("{{mask}}", mask)
      : Array.isArray(v)
        ? v.map(fill)
        : v && typeof v === "object"
          ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fill(x)]))
          : v;
  return fill(JSON.parse(fs.readFileSync(new URL("./cases.json", import.meta.url), "utf8")));
}
