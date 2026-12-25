---
kind: guard
level: observe
when:
  tools: [read]
tool: read
field: path
deny:
  - '(node_modules|site-packages|\.local/share|/tmp)/'
strikes: 3
---
For installed packages and external source, read only the relevant range with `offset` and `limit`.
