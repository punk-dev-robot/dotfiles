---
kind: briefing
when:
  tools: ["repowise_*"]
---
## Codebase intelligence routing (repowise)

In indexed repos, use Repowise first for concept, history and risk questions.
At a `.repowise-workspace.yaml` root, select the member with `repo="<alias>"`.
For exact text or an absent or stale index, use `grep` and `find`.

- Where/how → `repowise_search_codebase` or `repowise_get_answer`.
- File or symbol context → `repowise_get_context` with `targets`; add `include=["references"]` for usages.
- Full source → `repowise_get_symbol` with a returned `symbol_id`.
- Change rationale → `repowise_get_why`; touch risk → `repowise risk --target <path>`.
