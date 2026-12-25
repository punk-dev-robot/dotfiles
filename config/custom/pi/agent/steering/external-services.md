---
kind: briefing
when:
  tools: [mcp]
---

## External services

- Use MCP first for Notion, Linear and Logfire.
- Before the first Logfire query of a session, call the server's `query_schema_reference`
  tool (e.g. `logfire-swap_query_schema_reference`) for schemas and query defaults.
- If neither `plannotator_inbox` nor the `plannotator-inbox` MCP server is loaded in an
  interactive session, tell the owner once ("inbox tool not loaded, reload the session")
  and ask in chat meanwhile.
