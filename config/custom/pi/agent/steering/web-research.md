---
kind: briefing
when:
  tools: [web_enable, web_search, fetch_content]
---
## Web research routing

- If the web tools aren't loaded, call `web_enable` first.
- Search with `web_search`; read a URL, PDF, video or GitHub repo with `fetch_content`.
- Search or page through stored results with `get_search_content` using the returned `responseId`.
