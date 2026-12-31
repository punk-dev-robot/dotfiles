// The install script and the loader, with the real Pi in a throwaway HOME. They
// decide whether agents start at all, so a break here must fail a test.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const repo = fileURLToPath(new URL("../../../../", import.meta.url));
const guard = "config/custom/pi-secret-guard/index.ts";

test("installs from origin/main only, keeps the old copy on failure, and Pi stops without one", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "guard-install-"));
  const home = path.join(root, "home");
  const clone = path.join(root, "repo");
  for (const d of [home, path.join(clone, "local/bin"), path.join(clone, path.dirname(guard))]) fs.mkdirSync(d, { recursive: true });
  for (const f of [guard, "local/bin/secret-guard-install", "config/custom/pi-secret-guard/load.ts"])
    fs.copyFileSync(path.join(repo, f), path.join(clone, f));
  const env = { PATH: process.env.PATH, HOME: home, PI_OFFLINE: "1", GIT_CONFIG_GLOBAL: "/dev/null" };
  const run = (command, args, input = "") => spawnSync(command, args, { cwd: clone, env, input, encoding: "utf8", timeout: 90000 });
  const commit = () => {
    for (const args of [["add", "-A"], ["-c", "user.email=a@b", "-c", "user.name=a", "commit", "-qm", "x"], ["update-ref", "refs/remotes/origin/main", "HEAD"]])
      assert.equal(run("git", args).status, 0, args.join(" "));
  };
  run("git", ["init", "-q"]);
  const pi = (...args) => run("pi", ["--mode", "rpc", "--no-session", ...args], '{"id":"c","type":"get_commands"}\n');
  const install = () => run("bash", ["local/bin/secret-guard-install"]);
  const installed = path.join(home, ".config/pi/agent/secret-guard/index.ts");
  const loader = () => pi("-ne", "-e", path.join(clone, "config/custom/pi-secret-guard/load.ts"));

  commit();
  const missing = loader();
  assert.notEqual(missing.status, 0, "Pi must not start when the installed file is missing");
  assert.match(missing.stderr, /secret-guard/);

  assert.equal(install().status, 0);
  const good = fs.readFileSync(installed, "utf8");
  assert.match(loader().stdout, /"name":"secret-guard"/, "the loader registers the guard");

  fs.appendFileSync(path.join(clone, guard), "broken (\n");
  assert.equal(install().status, 0, "an unfinished edit in the checkout is not installed");
  assert.equal(fs.readFileSync(installed, "utf8"), good);

  commit();
  const failed = install();
  assert.equal(failed.status, 1);
  assert.match(failed.stderr, /installed copy was not changed/);
  assert.equal(fs.readFileSync(installed, "utf8"), good);
  assert.match(loader().stdout, /"name":"secret-guard"/);

  fs.rmSync(installed);
  assert.match(install().stderr, /`pi -ne` does/, "a failed first install says how to get Pi back");
  assert.equal(pi("-ne").status, 0);
  fs.rmSync(root, { recursive: true, force: true });
});
