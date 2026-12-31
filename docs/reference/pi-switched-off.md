# pi: switched off, one line to bring back

Three things are off in pi (31 Dec 2026). Together they cost about 8.8k tokens in the first
call of every terminal session. Nothing was uninstalled.

| Off | To bring it back, delete this line | In |
|---|---|---|
| Context tools (`ctx_*`, the `context-mode` package) | `"autoload": false,` in the `npm:context-mode` entry | `config/custom/pi/agent/settings.json` |
| Advisor (`ask_advisor`, `/advisor*`, and its plan, failure, completion and loop gates) | `"autoload": false,` in the `npm:pi-advisor-flow` entry | `config/custom/pi/agent/settings.json` |
| Repowise (`repowise_*` tools and the `repowise-augment.ts` notes) | `"disabled": true,` in the `repowise` entry | `config/custom/pi/agent/mcp-adapter.json` |

Then `/reload` or start a new session.

- `advisor.json` and the `repowise-index-*` / `repowise-routing` steering rules stay. They do
  nothing while their tools are off.
- The Gas City agents load their own extension list and are not affected.
- The pi-herdsman agent definitions load the context tools and the Advisor by path, so those two
  are still on in Herdsman children. Repowise is off there too.
