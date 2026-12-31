// Deployed as ~/.config/pi/agent/extensions/secret-guard.ts: loads the installed
// secret guard (local/bin/secret-guard-install). A missing or broken guard must
// stop Pi with the file's name, which an auto-discovered dangling link would not.
// Get by with `pi -ne`. Docs: docs/reference/pi-secret-guard.md
import { homedir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

export default async function (pi: ExtensionAPI) {
  const file = join(homedir(), ".config/pi/agent/secret-guard/index.ts");
  const guard = await import(file);
  guard.default(pi);
}
