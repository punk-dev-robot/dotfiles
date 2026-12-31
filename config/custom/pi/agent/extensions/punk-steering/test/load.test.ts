// Run: node --test config/custom/pi/agent/extensions/punk-steering/test/load.test.ts
// One bad rule file must never switch off the other rules, and never fail silently.
import assert from "node:assert/strict";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after } from "node:test";

const agent = mkdtempSync(join(tmpdir(), "steering-"));
process.env.PI_CODING_AGENT_DIR = agent; // read once, when the extension is imported
const { default: extension } = await import("../index.ts");
after(() => rmSync(agent, { recursive: true, force: true }));

const dir = join(agent, "steering");
const GUARD = "---\nkind: guard\ndeny: ['^cat\\b']\n---\nUse read.";
const file = (name: string, text: string) => writeFileSync(join(dir, name), text);
const dead = (name: string) => symlinkSync(join(agent, "gone", name), join(dir, name));
const unreadable = (name: string) => {
	file(name, GUARD);
	chmodSync(join(dir, name), 0);
};

/** Fresh session over the given rule files → what the user saw, and whether `cat x` was stopped. */
async function session(setup: () => void, hasUI = true, trusted = false) {
	rmSync(dir, { recursive: true, force: true });
	mkdirSync(dir);
	setup();
	const on: Record<string, (event: any, ctx: any) => any> = {};
	const seen: { text: string; type: string }[] = [];
	extension({
		on: (name: string, handler: (typeof on)[string]) => (on[name] = handler),
		registerCommand: () => {},
		events: { emit: () => {} },
		getActiveTools: () => ["bash"],
	} as any);
	const ctx = {
		cwd: agent,
		hasUI,
		isProjectTrusted: () => trusted,
		sessionManager: { getSessionId: () => "s" },
		ui: { notify: (text: string, type: string) => seen.push({ text, type }) },
	};
	await on.session_start({}, ctx);
	await on.before_agent_start({ systemPrompt: "" }, ctx);
	const call = await on.tool_call({ toolName: "bash", input: { command: "cat x" } }, ctx);
	return { seen, blocked: call?.block === true };
}

test("normal case: guard is active and nothing is warned", async () => {
	const { seen, blocked } = await session(() => file("guard.md", GUARD));
	assert.ok(blocked);
	assert.deepEqual(seen, []);
});

test("one dead link: the other rules stay active and the warning names it", async () => {
	const { seen, blocked } = await session(() => {
		dead("delegation.md"); // sorts before guard.md
		file("guard.md", GUARD);
	});
	assert.ok(blocked);
	assert.equal(seen[0].type, "warning");
	assert.match(seen[0].text, /1 rule file\(s\) SKIPPED, 1 other/);
	assert.match(seen[0].text, /delegation: ENOENT/);
});

test("one unreadable or malformed file: skipped by name, the guard still blocks", async () => {
	const { seen, blocked } = await session(() => {
		unreadable("locked.md");
		file("typo.md", "---\nkind: gaurd\n---\n");
		file("guard.md", GUARD);
	});
	assert.ok(blocked);
	assert.match(seen[0].text, /locked: EACCES/);
	assert.match(seen[0].text, /typo: kind must be/);
});

test("all broken: said loudly, as an error, with every file named", async () => {
	const { seen, blocked } = await session(() => {
		dead("a.md");
		file("b.md", "---\nkind: nope\n---\n");
	});
	assert.ok(!blocked);
	assert.equal(seen[0].type, "error");
	assert.match(seen[0].text, /NO RULES LOADED/);
	assert.match(seen[0].text, /a: ENOENT/);
	assert.match(seen[0].text, /b: kind must be/);
});

test("no rule files at all is also said, not taken as fine", async () => {
	const { seen } = await session(() => {});
	assert.match(seen[0].text, /NO RULES LOADED/);
});

test("a steering folder that is a dead link is reported, though project rules still load", async () => {
	const project = join(agent, ".pi", "steering");
	mkdirSync(project, { recursive: true });
	writeFileSync(join(project, "mine.md"), GUARD);
	const { seen } = await session(
		() => {
			rmSync(dir, { recursive: true });
			symlinkSync(join(agent, "gone"), dir);
		},
		true,
		true,
	);
	rmSync(join(agent, ".pi"), { recursive: true });
	assert.match(seen[0]?.text ?? "", /steering: ENOENT/);
});

test("without a UI the warning goes to stderr", async (t) => {
	const stderr = t.mock.method(console, "error", () => {});
	await session(() => {
		dead("delegation.md");
		file("guard.md", GUARD);
	}, false);
	assert.match(String(stderr.mock.calls[0]?.arguments[0]), /delegation: ENOENT/);
});
